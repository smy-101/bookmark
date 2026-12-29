/**
 * 偏好存储（spec「偏好与首帧」）：主题 / 视图 / 侧栏状态。
 * chrome.storage.local 是权威来源；读取有约 1.5 s 超时，超时先用默认值，权威值晚到仍以权威值为准。
 * 首帧主题缓存只在权威值确认后写入（读取结果、跨标签页变更、写入确认），永不反向写回 chrome.storage.local。
 */
import {
  DEFAULT_PREFERENCES,
  normalizePreferences,
  type Preferences,
  type ThemePreference,
  type ViewPreference,
} from '~/src/domain/preferences';

export const PREFERENCES_READ_TIMEOUT_MS = 1_500;

export interface PreferencesStorage {
  /** 读整份偏好；没写过返回 undefined。 */
  read(): Promise<unknown>;
  write(preferences: Preferences): Promise<void>;
  /** 订阅其他标签页（以及本页）对偏好的修改；回调收到已经规范化的偏好。 */
  subscribe(listener: (preferences: Preferences) => void): () => void;
}

/** 主题首帧缓存的写入端：只在权威值确认后写，永不反向写回 chrome.storage.local。 */
export interface ThemeCache {
  write(theme: ThemePreference): void;
}

export interface PreferencesStoreOptions {
  readonly storage: PreferencesStorage;
  readonly themeCache: ThemeCache;
  /** 首帧缓存里的主题偏好（由调用方用缓存的读取函数读出）：只影响首次渲染，权威值到达后会被覆盖。 */
  readonly initialTheme?: ThemePreference | null;
  /** 读取超时（毫秒）；测试可缩短或配合假计时器。 */
  readonly readTimeoutMs?: number;
}

export interface PreferencesStore {
  /** 订阅偏好变化；返回取消订阅函数。 */
  subscribe(listener: () => void): () => void;
  /** 当前偏好（引用稳定，直到有变化）。 */
  getState(): Preferences;
  /** 开始读取权威值并监听跨标签页变更；幂等。 */
  start(): void;
  setTheme(theme: ThemePreference): void;
  setView(view: ViewPreference): void;
  setSidebarCollapsed(collapsed: boolean): void;
  toggleSidebar(): void;
}

function samePreferences(a: Preferences, b: Preferences): boolean {
  return a.theme === b.theme && a.view === b.view && a.sidebarCollapsed === b.sidebarCollapsed;
}

export function createPreferencesStore(options: PreferencesStoreOptions): PreferencesStore {
  const { storage, themeCache } = options;
  const readTimeoutMs = options.readTimeoutMs ?? PREFERENCES_READ_TIMEOUT_MS;

  let state: Preferences = {
    ...DEFAULT_PREFERENCES,
    theme: options.initialTheme ?? DEFAULT_PREFERENCES.theme,
  };
  let started = false;
  /** 本地用户操作（或跨标签页权威变更）的版本号：晚到的初始读取不能覆盖更新的值。 */
  let mutationVersion = 0;
  const listeners = new Set<() => void>();
  let readTimer: ReturnType<typeof setTimeout> | undefined;

  const emit = (): void => {
    for (const listener of listeners) listener();
  };

  const setState = (next: Preferences): void => {
    if (samePreferences(state, next)) return;
    state = next;
    emit();
  };

  /** 采用一份权威值：更新状态并写首帧缓存；绝不写回 chrome.storage.local。 */
  const adoptAuthoritative = (value: unknown): void => {
    const next = normalizePreferences(value);
    const changed = !samePreferences(state, next);
    state = next;
    themeCache.write(next.theme);
    if (changed) emit();
  };

  const clearReadTimer = (): void => {
    if (readTimer === undefined) return;
    clearTimeout(readTimer);
    readTimer = undefined;
  };

  /** 超时或读取失败时回退默认值；此时没有权威确认，不碰首帧缓存。 */
  const fallbackToDefaults = (): void => {
    setState(DEFAULT_PREFERENCES);
  };

  const applyLocal = (next: Preferences): void => {
    mutationVersion += 1;
    const version = mutationVersion;
    clearReadTimer();
    setState(next);
    void Promise.resolve()
      .then(() => storage.write(next))
      .then(
        () => {
          // 写入确认后这个值就是权威值，可以更新首帧缓存；只缓存仍是最后一次写入的主题。
          if (mutationVersion === version) themeCache.write(next.theme);
        },
        () => undefined,
      );
  };

  const start = (): void => {
    if (started) return;
    started = true;

    storage.subscribe((preferences) => {
      mutationVersion += 1;
      clearReadTimer();
      adoptAuthoritative(preferences);
    });

    const versionAtRead = mutationVersion;
    readTimer = setTimeout(() => {
      readTimer = undefined;
      if (mutationVersion !== versionAtRead) return;
      fallbackToDefaults();
    }, readTimeoutMs);

    void Promise.resolve()
      .then(() => storage.read())
      .then(
        (stored) => {
          clearReadTimer();
          if (mutationVersion !== versionAtRead) return;
          adoptAuthoritative(stored);
        },
        () => {
          clearReadTimer();
          if (mutationVersion !== versionAtRead) return;
          fallbackToDefaults();
        },
      );
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    subscribe,
    getState: () => state,
    start,
    setTheme: (theme) => {
      applyLocal({ ...state, theme });
    },
    setView: (view) => {
      applyLocal({ ...state, view });
    },
    setSidebarCollapsed: (sidebarCollapsed) => {
      applyLocal({ ...state, sidebarCollapsed });
    },
    toggleSidebar: () => {
      applyLocal({ ...state, sidebarCollapsed: !state.sidebarCollapsed });
    },
  };
}
