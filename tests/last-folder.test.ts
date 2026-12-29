import { afterEach, describe, expect, it, vi } from 'vitest';
import { readLastFolderId, writeLastFolderId } from '~/src/platform/browser/last-folder';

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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('上次浏览的文件夹（localStorage）', () => {
  it('写入后能读回同一个文件夹 id，键名固定', () => {
    const storage = fakeStorage();
    vi.stubGlobal('localStorage', storage);
    writeLastFolderId('12');
    expect(readLastFolderId()).toBe('12');
    expect(storage.getItem('bookmark-newtab.last-folder')).toBe('12');
  });

  it('没有记录时当作首次打开，返回 null', () => {
    vi.stubGlobal('localStorage', fakeStorage());
    expect(readLastFolderId()).toBeNull();
  });

  it('存储不可用（被禁用或抛错）时读返回 null、写不抛错，页面照常能用', () => {
    const broken: Storage = {
      ...fakeStorage(),
      getItem: () => {
        throw new Error('storage disabled');
      },
      setItem: () => {
        throw new Error('storage disabled');
      },
    };
    vi.stubGlobal('localStorage', broken);
    expect(() => writeLastFolderId('12')).not.toThrow();
    expect(readLastFolderId()).toBeNull();
  });
});
