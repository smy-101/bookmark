import { describe, expect, it } from 'vitest';
import type { RawBookmarkNode } from '~/src/domain/raw-tree';
import { buildBookmarkSnapshot } from '~/src/domain/snapshot';
import { resolveOpenTarget } from '~/src/search/open-target';

const TREE: readonly RawBookmarkNode[] = [
  {
    id: '0',
    title: '',
    children: [
      {
        id: '1',
        title: '书签栏',
        children: [
          { id: 'open', title: 'GitHub', url: 'https://github.com/' },
          { id: 'manager', title: '书签管理器', url: 'chrome://bookmarks/' },
        ],
      },
    ],
  },
];
const snapshot = buildBookmarkSnapshot(TREE, 1);

describe('打开搜索结果前的核对（会话隔离）', () => {
  it('会话号仍是当前会话且书签仍存在、可打开时，返回要打开的书签', () => {
    expect(resolveOpenTarget(snapshot, 3, { session: 3, bookmarkId: 'open' })?.url).toBe('https://github.com/');
  });

  it('过期会话（当前会话已经不同）不打开任何东西', () => {
    expect(resolveOpenTarget(snapshot, 4, { session: 3, bookmarkId: 'open' })).toBeNull();
  });

  it('面板已关闭（当前会话为 null）不打开任何东西', () => {
    expect(resolveOpenTarget(snapshot, null, { session: 3, bookmarkId: 'open' })).toBeNull();
  });

  it('书签 id 已不在当前快照里（被删除或从未存在）不打开任何东西', () => {
    expect(resolveOpenTarget(snapshot, 3, { session: 3, bookmarkId: 'gone' })).toBeNull();
  });

  it('不可打开书签即使被搜到也不能打开（只能展示）', () => {
    expect(resolveOpenTarget(snapshot, 3, { session: 3, bookmarkId: 'manager' })).toBeNull();
  });

  it('还没有快照时不打开任何东西', () => {
    expect(resolveOpenTarget(null, 3, { session: 3, bookmarkId: 'open' })).toBeNull();
  });
});
