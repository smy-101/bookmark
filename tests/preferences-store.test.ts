import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PREFERENCES,
  PREFERENCES_STORAGE_KEY,
  THEME_CACHE_KEY,
  type Preferences,
} from '~/src/domain/preferences';
import { readThemeCache, writeThemeCache } from '~/src/platform/browser/theme-cache';
import { resolveFirstFrameTheme } from '~/src/platform/browser/theme';
import { chromePreferencesStorage } from '~/src/platform/chrome/preferences';
import {
  PREFERENCES_READ_TIMEOUT_MS,
  createPreferencesStore,
  type PreferencesStore,
} from '~/src/preferences/preferences-store';

function fakeStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

interface StorageChange {
  readonly oldValue?: unknown;
  readonly newValue?: unknown;
}

type ChangedListener = (changes: Record<string, StorageChange>, areaName: string) => void;

interface FakeChromeOptions {
  /** 预置在 chrome.storage.local[PREFERENCES_STORAGE_KEY] 的偏好对象。 */
  readonly stored?: unknown;
  /** 自定义读取行为（超时用例用未决 Promise）；返回原始存储值。 */
  readonly read?: () => Promise<unknown>;
}

interface FakeChrome {
  readonly fakeChrome: {
    readonly storage: {
      readonly local: {
        get(key: string): Promise<Record<string, unknown>>;
        set(items: Record<string, unknown>): Promise<void>;
      };
      readonly onChanged: {
        addListener(listener: ChangedListener): void;
        removeListener(listener: ChangedListener): void;
      };
    };
  };
  readonly data: Map<string, unknown>;
  readonly calls: { get: number; set: number };
}

function installFakeChrome(options: FakeChromeOptions = {}): FakeChrome {
  const data = new Map<string, unknown>();
  if (options.stored !== undefined) data.set(PREFERENCES_STORAGE_KEY, structuredClone(options.stored));
  const listeners = new Set<ChangedListener>();
  const calls = { get: 0, set: 0 };

  const local = {
    get(key: string): Promise<Record<string, unknown>> {
      calls.get += 1;
      if (options.read !== undefined) {
        return options.read().then((value) => (value === undefined ? {} : { [key]: value }));
      }
      if (!data.has(key)) return Promise.resolve({});
      return Promise.resolve({ [key]: structuredClone(data.get(key)) });
    },
    set(items: Record<string, unknown>): Promise<void> {
      calls.set += 1;
      const changes: Record<string, StorageChange> = {};
      for (const [key, value] of Object.entries(items)) {
        const oldValue = data.get(key);
        const newValue = structuredClone(value);
        data.set(key, newValue);
        changes[key] = { oldValue, newValue: structuredClone(newValue) };
      }
      for (const listener of [...listeners]) listener(changes, 'local');
      return Promise.resolve();
    },
  };

  const onChanged = {
    addListener(listener: ChangedListener): void {
      listeners.add(listener);
    },
    removeListener(listener: ChangedListener): void {
      listeners.delete(listener);
    },
  };

  const fakeChrome = { storage: { local, onChanged } };
  vi.stubGlobal('chrome', fakeChrome);
  return { fakeChrome, data, calls };
}

function deferred<T>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (error: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

function createStore(initialTheme?: Preferences['theme'] | null): PreferencesStore {
  return createPreferencesStore({
    storage: chromePreferencesStorage,
    themeCache: { write: writeThemeCache },
    ...(initialTheme === undefined ? {} : { initialTheme }),
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('偏好存储（chrome.storage.local 权威 + localStorage 首帧缓存）', () => {
  it('没有存储记录时默认值：跟随系统 / 网格 / 侧栏展开', async () => {
    const fake = installFakeChrome();
    const cache = fakeStorage();
    vi.stubGlobal('localStorage', cache);
    const store = createStore();
    store.start();
    await flushMicrotasks();

    expect(store.getState()).toEqual({ theme: 'system', view: 'grid', sidebarCollapsed: false });
    expect(fake.calls.set).toBe(0);
    expect(cache.getItem(THEME_CACHE_KEY)).toBe('system');
  });

  it('写入后读回：主题 / 视图 / 侧栏状态落到 chrome.storage.local，重建存储能读回，主题缓存同步更新', async () => {
    const fake = installFakeChrome();
    const cache = fakeStorage();
    vi.stubGlobal('localStorage', cache);
    const store = createStore();
    store.start();
    await flushMicrotasks();

    store.setTheme('dark');
    store.setView('list');
    store.setSidebarCollapsed(true);
    await flushMicrotasks();

    expect(fake.data.get(PREFERENCES_STORAGE_KEY)).toEqual({
      theme: 'dark',
      view: 'list',
      sidebarCollapsed: true,
    });
    expect(cache.getItem(THEME_CACHE_KEY)).toBe('dark');
    expect(store.getState()).toEqual({ theme: 'dark', view: 'list', sidebarCollapsed: true });

    const reloaded = createStore();
    reloaded.start();
    await flushMicrotasks();
    expect(reloaded.getState()).toEqual({ theme: 'dark', view: 'list', sidebarCollapsed: true });
  });

  it('主题缓存只在写入权威存储确认后才更新', async () => {
    const fake = installFakeChrome();
    const cache = fakeStorage();
    vi.stubGlobal('localStorage', cache);
    const store = createStore();
    store.start();
    await flushMicrotasks();

    const gate = deferred<void>();
    const originalSet = fake.fakeChrome.storage.local.set;
    fake.fakeChrome.storage.local.set = async (items) => {
      await gate.promise;
      return originalSet(items);
    };

    store.setTheme('dark');
    await flushMicrotasks();
    expect(store.getState().theme).toBe('dark');
    expect(cache.getItem(THEME_CACHE_KEY)).toBe('system');

    gate.resolve();
    await flushMicrotasks();
    expect(cache.getItem(THEME_CACHE_KEY)).toBe('dark');
  });

  it('storage.onChanged 触发跨标签页同步，并且收到权威变更不回写 chrome.storage.local', async () => {
    const fake = installFakeChrome();
    const cache = fakeStorage();
    vi.stubGlobal('localStorage', cache);
    const tabA = createStore();
    const tabB = createStore();
    tabA.start();
    tabB.start();
    await flushMicrotasks();

    const setsBefore = fake.calls.set;
    tabA.setTheme('dark');
    tabA.setView('list');
    tabA.toggleSidebar();
    await flushMicrotasks();

    expect(fake.calls.set).toBe(setsBefore + 3);
    expect(tabB.getState()).toEqual({ theme: 'dark', view: 'list', sidebarCollapsed: true });
    expect(cache.getItem(THEME_CACHE_KEY)).toBe('dark');
  });

  it(`读取超时约 ${PREFERENCES_READ_TIMEOUT_MS} ms 先用默认值，权威值晚到仍以权威值为准`, async () => {
    vi.useFakeTimers();
    const pendingRead = deferred<unknown>();
    const fake = installFakeChrome({ read: () => pendingRead.promise });
    const cache = fakeStorage();
    vi.stubGlobal('localStorage', cache);
    const store = createStore();
    store.start();
    await flushMicrotasks();

    expect(store.getState()).toEqual(DEFAULT_PREFERENCES);
    await vi.advanceTimersByTimeAsync(PREFERENCES_READ_TIMEOUT_MS - 1);
    expect(store.getState()).toEqual(DEFAULT_PREFERENCES);
    expect(cache.getItem(THEME_CACHE_KEY)).toBeNull();

    await vi.advanceTimersByTimeAsync(1);
    expect(store.getState()).toEqual(DEFAULT_PREFERENCES);
    // 超时只是回退默认值，没有权威确认，不写首帧缓存。
    expect(cache.getItem(THEME_CACHE_KEY)).toBeNull();

    pendingRead.resolve({ theme: 'dark', view: 'list', sidebarCollapsed: true });
    await flushMicrotasks();
    expect(store.getState()).toEqual({ theme: 'dark', view: 'list', sidebarCollapsed: true });
    expect(cache.getItem(THEME_CACHE_KEY)).toBe('dark');
    expect(fake.calls.set).toBe(0);
  });

  it('首帧缓存损坏时最多回退到系统主题，且不会反向写回 chrome.storage.local', async () => {
    const fake = installFakeChrome({ stored: { theme: 'dark', view: 'list', sidebarCollapsed: true } });
    const cache = fakeStorage({ [THEME_CACHE_KEY]: '{not-a-theme' });
    vi.stubGlobal('localStorage', cache);

    expect(readThemeCache()).toBeNull();
    expect(resolveFirstFrameTheme(readThemeCache(), true)).toBe('dark');
    expect(resolveFirstFrameTheme(readThemeCache(), false)).toBe('light');

    const store = createStore(readThemeCache());
    expect(store.getState().theme).toBe('system');
    store.start();
    await flushMicrotasks();

    expect(store.getState()).toEqual({ theme: 'dark', view: 'list', sidebarCollapsed: true });
    expect(cache.getItem(THEME_CACHE_KEY)).toBe('dark');
    expect(fake.calls.set).toBe(0);
  });

  it('存储里的损坏字段逐个回退默认值，合法字段保留', async () => {
    installFakeChrome({ stored: { theme: 'neon', view: 'list', sidebarCollapsed: 'yes' } });
    vi.stubGlobal('localStorage', fakeStorage());
    const store = createStore();
    store.start();
    await flushMicrotasks();
    expect(store.getState()).toEqual({ theme: 'system', view: 'list', sidebarCollapsed: false });
  });

  it('首帧缓存读完即用：显式浅色 / 深色直接采用，缓存值永不写进 chrome.storage.local', () => {
    const fake = installFakeChrome();
    const cache = fakeStorage({ [THEME_CACHE_KEY]: 'dark' });
    vi.stubGlobal('localStorage', cache);
    expect(readThemeCache()).toBe('dark');
    expect(resolveFirstFrameTheme('dark', false)).toBe('dark');
    expect(resolveFirstFrameTheme('light', true)).toBe('light');
    expect(resolveFirstFrameTheme('system', true)).toBe('dark');
    expect(fake.calls.set).toBe(0);
    expect(fake.data.has(PREFERENCES_STORAGE_KEY)).toBe(false);
  });
});
