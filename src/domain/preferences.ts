/**
 * 偏好（spec「偏好与首帧」）：主题、视图、侧栏是否收起。
 * 权威来源是 chrome.storage.local；主题另外在 localStorage 留一份只供首帧使用的缓存。
 */

export type ThemePreference = 'system' | 'light' | 'dark';
export type ViewPreference = 'grid' | 'list';
export type EffectiveTheme = 'light' | 'dark';

export interface Preferences {
  readonly theme: ThemePreference;
  readonly view: ViewPreference;
  readonly sidebarCollapsed: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'system',
  view: 'grid',
  sidebarCollapsed: false,
};

/** chrome.storage.local 里保存整份偏好的键。 */
export const PREFERENCES_STORAGE_KEY = 'bookmark-newtab.preferences';

/** localStorage 里首帧主题缓存的键；值只在权威值确认后写，永不反向写回 chrome.storage.local。 */
export const THEME_CACHE_KEY = 'bookmark-newtab.theme-cache';

export function parseThemePreference(value: unknown): ThemePreference | null {
  return value === 'system' || value === 'light' || value === 'dark' ? value : null;
}

function parseViewPreference(value: unknown): ViewPreference | null {
  return value === 'grid' || value === 'list' ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** 任意存储值 → 合法偏好；缺失或损坏的字段单独回退到默认值。 */
export function normalizePreferences(value: unknown): Preferences {
  const record = asRecord(value);
  return {
    theme: parseThemePreference(record?.['theme']) ?? DEFAULT_PREFERENCES.theme,
    view: parseViewPreference(record?.['view']) ?? DEFAULT_PREFERENCES.view,
    sidebarCollapsed:
      typeof record?.['sidebarCollapsed'] === 'boolean'
        ? record['sidebarCollapsed']
        : DEFAULT_PREFERENCES.sidebarCollapsed,
  };
}

/** 主题偏好 + 系统当前深浅 → 实际生效的深浅（写到根元素 data-theme）。 */
export function effectiveTheme(theme: ThemePreference, systemPrefersDark: boolean): EffectiveTheme {
  if (theme === 'system') return systemPrefersDark ? 'dark' : 'light';
  return theme;
}
