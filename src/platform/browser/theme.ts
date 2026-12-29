/**
 * 主题落到 DOM：data-theme 与 color-scheme 必须一起更新（spec「偏好与首帧」「界面结构」）。
 * 首帧脚本与 React 应用共用这里的函数，保证两边行为一致。
 */
import { effectiveTheme, type EffectiveTheme, type ThemePreference } from '~/src/domain/preferences';

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

function systemDarkMediaQuery(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  return window.matchMedia(DARK_MEDIA_QUERY);
}

/** 系统当前是否偏好深色。 */
export function prefersDarkScheme(): boolean {
  return systemDarkMediaQuery()?.matches ?? false;
}

/** 监听系统深浅变化；返回取消订阅函数。跟随系统时用它把变化实时反映到已打开的页面。 */
export function subscribeSystemTheme(listener: (prefersDark: boolean) => void): () => void {
  const media = systemDarkMediaQuery();
  if (media === null) return () => undefined;
  const handleChange = (event: MediaQueryListEvent): void => listener(event.matches);
  media.addEventListener('change', handleChange);
  return () => {
    media.removeEventListener('change', handleChange);
  };
}

/** 把实际生效的深浅写到根元素的 data-theme，并同步更新 color-scheme。 */
export function applyDocumentTheme(theme: EffectiveTheme): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
}

/** 首帧解析：缓存里是显式浅色 / 深色就用它，缺省或损坏（null）或跟随系统都按系统偏好。 */
export function resolveFirstFrameTheme(cached: ThemePreference | null, systemPrefersDark: boolean): EffectiveTheme {
  return effectiveTheme(cached ?? 'system', systemPrefersDark);
}
