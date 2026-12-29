/**
 * 偏好存储的 Chrome 适配器：chrome.storage.local 是主题 / 视图 / 侧栏状态的权威来源，并监听跨标签页变更。
 * 签名是普通函数对象，偏好存储（src/preferences/preferences-store.ts）只依赖接口，测试里可注入假 chrome.storage。
 */
import {
  normalizePreferences,
  PREFERENCES_STORAGE_KEY,
  type Preferences,
} from '~/src/domain/preferences';
import type { PreferencesStorage } from '~/src/preferences/preferences-store';

export const chromePreferencesStorage: PreferencesStorage = {
  async read(): Promise<unknown> {
    const stored: Record<string, unknown> = await chrome.storage.local.get(PREFERENCES_STORAGE_KEY);
    return stored[PREFERENCES_STORAGE_KEY];
  },

  async write(preferences: Preferences): Promise<void> {
    await chrome.storage.local.set({ [PREFERENCES_STORAGE_KEY]: preferences });
  },

  subscribe(listener: (preferences: Preferences) => void): () => void {
    const handleChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: chrome.storage.AreaName,
    ): void => {
      if (areaName !== 'local') return;
      const change = changes[PREFERENCES_STORAGE_KEY];
      if (change === undefined || !('newValue' in change)) return;
      listener(normalizePreferences(change.newValue));
    };
    chrome.storage.onChanged.addListener(handleChange);
    return () => {
      chrome.storage.onChanged.removeListener(handleChange);
    };
  },
};
