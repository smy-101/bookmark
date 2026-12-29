import { describe, expect, it } from 'vitest';
import { resolveCurrentFolder } from '~/src/domain/current-folder';
import { buildBookmarkSnapshot } from '~/src/domain/snapshot';
import type { RawBookmarkNode } from '~/src/domain/raw-tree';

const TREE: readonly RawBookmarkNode[] = [
  {
    id: '0',
    title: '',
    children: [
      {
        id: '1',
        title: '书签栏',
        children: [
          { id: 'a', title: 'A', url: 'https://a.example/' },
          { id: 'w', title: '工作', children: [] },
        ],
      },
      { id: '2', title: '其他书签', children: [{ id: 'o', title: 'O', url: 'https://o.example/' }] },
    ],
  },
];

describe('当前文件夹解析', () => {
  const snapshot = buildBookmarkSnapshot(TREE, 1);

  it('上次浏览的文件夹还在，就回到它，不提示', () => {
    expect(resolveCurrentFolder(snapshot, 'w')).toEqual({ folderId: 'w', missingFolderId: null });
  });

  it('上次浏览的文件夹已被删除，回退到书签栏，并报告是哪个文件夹没了', () => {
    expect(resolveCurrentFolder(snapshot, 'gone')).toEqual({ folderId: '1', missingFolderId: 'gone' });
  });

  it('首次打开没有记录，直接用书签栏，不算回退', () => {
    expect(resolveCurrentFolder(snapshot, null)).toEqual({ folderId: '1', missingFolderId: null });
  });

  it('记录的是书签而不是文件夹，当作文件夹不存在', () => {
    expect(resolveCurrentFolder(snapshot, 'a')).toEqual({ folderId: '1', missingFolderId: 'a' });
  });

  it('一个根文件夹都没有时没有当前文件夹（界面显示「暂无书签」）', () => {
    const empty = buildBookmarkSnapshot([{ id: '0', title: '', children: [] }], 1);
    expect(resolveCurrentFolder(empty, null)).toEqual({ folderId: null, missingFolderId: null });
    expect(resolveCurrentFolder(empty, 'gone')).toEqual({ folderId: null, missingFolderId: 'gone' });
  });
});
