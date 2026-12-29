import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { effectiveTheme, type Preferences, type ThemePreference } from '~/src/domain/preferences';
import {
  applyDocumentTheme,
  prefersDarkScheme,
  subscribeSystemTheme,
} from '~/src/platform/browser/theme';
import type { PreferencesStore } from '~/src/preferences/preferences-store';

/** 订阅偏好存储；挂载时 start()（幂等），页面关闭前一直监听跨标签页变更。 */
export function usePreferences(store: PreferencesStore): Preferences {
  const preferences = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  useEffect(() => {
    store.start();
  }, [store]);
  return preferences;
}

/**
 * 把主题偏好落到根元素：显式浅色 / 深色直接生效；跟随系统时监听 prefers-color-scheme 变化并立刻反映。
 * data-theme 与 color-scheme 一起更新（用 layout effect，避免首屏闪烁）。
 */
export function useDocumentTheme(theme: ThemePreference): void {
  const [systemPrefersDark, setSystemPrefersDark] = useState(prefersDarkScheme);
  const effective = effectiveTheme(theme, systemPrefersDark);

  useLayoutEffect(() => {
    applyDocumentTheme(effective);
  }, [effective]);

  useEffect(() => {
    // 始终监听系统深浅：显式主题期间也记下系统值，之后切回「跟随系统」不会用到过期的系统偏好。
    return subscribeSystemTheme((prefersDark) => {
      setSystemPrefersDark(prefersDark);
      // 跟随系统时直接更新 DOM，不等 React 重渲染，系统主题变化当帧就生效。
      if (theme === 'system') applyDocumentTheme(effectiveTheme('system', prefersDark));
    });
  }, [theme]);
}
