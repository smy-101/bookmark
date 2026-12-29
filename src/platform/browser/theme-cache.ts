/**
 * 首帧主题缓存：localStorage 里的主题偏好副本，只给首帧脚本和首次渲染用。
 * 权威值是 chrome.storage.local；这里只由偏好存储在权威值确认后调用 writeThemeCache 写入，永不反向写回。
 */
import {
  parseThemePreference,
  THEME_CACHE_KEY,
  type ThemePreference,
} from '~/src/domain/preferences';

/** 读首帧缓存；没有记录、值损坏或存储不可用都返回 null（调用方回退到系统主题）。 */
export function readThemeCache(): ThemePreference | null {
  try {
    return parseThemePreference(localStorage.getItem(THEME_CACHE_KEY));
  } catch {
    return null;
  }
}

/** 权威值确认后写首帧缓存；存储不可用（被禁用、配额满）就不写，不打断界面。 */
export function writeThemeCache(theme: ThemePreference): void {
  try {
    localStorage.setItem(THEME_CACHE_KEY, theme);
  } catch {
    // 忽略：首帧缓存写不进去最多让下一次首帧回退到系统主题
  }
}
