import { describe, expect, it } from 'vitest';
import { buildBookmarkSnapshot } from '~/src/domain/snapshot';
import type { RawBookmarkNode } from '~/src/domain/raw-tree';
import { folderChips, folderGroups, folderPath, isEmptyFolder, sidebarRootFolderIds, sidebarRows, sidebarTree } from '~/src/domain/navigation';

/**
 * 一棵多级书签树：书签栏有直属书签和两个子文件夹，「工具」下还有「前端」，「前端」下还有「深度」；
 * 移动设备书签为空（界面不该显示这个空壳根）。
 */
const ROOT: RawBookmarkNode = {
  id: '0',
  title: '',
  children: [
    {
      id: '1',
      title: '书签栏',
      children: [
        { id: '11', title: '书签栏书签', url: 'https://bar.example/' },
        {
          id: '12',
          title: '工作',
          children: [
            { id: '121', title: 'GitLab', url: 'http://gitlab.internal:8080/' },
            { id: '122', title: 'Jenkins', url: 'http://jenkins.internal/' },
          ],
        },
        {
          id: '13',
          title: '工具',
          children: [
            { id: '131', title: 'GitHub', url: 'https://github.com/' },
            {
              id: '14',
              title: '前端',
              children: [
                { id: '141', title: 'Vite', url: 'https://vite.dev/' },
                { id: '142', title: '带密码的地址', url: 'https://user:{{PASSWORD_w2r5sd0o}}@example.com/' },
                {
                  id: '15',
                  title: '深度',
                  children: [{ id: '151', title: '深层书签', url: 'https://deep.example/' }],
                },
              ],
            },
          ],
        },
      ],
    },
    { id: '2', title: '其他书签', children: [{ id: '21', title: 'MDN', url: 'https://developer.mozilla.org/' }] },
    { id: '3', title: '移动设备书签', children: [] },
  ],
};
const TREE: readonly RawBookmarkNode[] = [ROOT];
const snapshot = buildBookmarkSnapshot(TREE, 1);

const ids = (list: readonly { readonly folderId: string }[]): string[] => list.map((row) => row.folderId);

describe('侧栏根文件夹', () => {
  it('空的移动设备书签不显示，书签栏与其他书签始终显示', () => {
    expect(sidebarRootFolderIds(snapshot)).toEqual(['1', '2']);
  });

  it('移动设备书签里有书签时显示它，仍在最后', () => {
    const withSynced = buildBookmarkSnapshot(
      [
        {
          ...ROOT,
          children: [
            ...(ROOT.children ?? []).slice(0, 2),
            { id: '3', title: '移动设备书签', children: [{ id: '31', title: '手机书签', url: 'https://m.example/' }] },
          ],
        },
      ],
      1,
    );
    expect(sidebarRootFolderIds(withSynced)).toEqual(['1', '2', '3']);
  });

  it('空的根文件夹只要是书签栏或其他书签也显示', () => {
    const empty = buildBookmarkSnapshot(
      [{ id: '0', title: '', children: [{ id: '1', title: '书签栏', children: [] }] }],
      1,
    );
    expect(sidebarRootFolderIds(empty)).toEqual(['1']);
  });
});

describe('侧栏树的行', () => {
  it('全部折叠时只有根文件夹行，标出哪些有子文件夹、当前文件夹', () => {
    const rows = sidebarRows(snapshot, new Set(), '1');
    expect(rows.map((row) => [row.folderId, row.displayName, row.depth, row.hasChildren, row.expanded, row.current])).toEqual([
      ['1', '书签栏', 1, true, false, true],
      ['2', '其他书签', 1, false, false, false],
    ]);
  });

  it('展开集合只影响对应子树，子文件夹按 Chrome 顺序接在下面，深度递增', () => {
    const rows = sidebarRows(snapshot, new Set(['1']), '1');
    expect(rows.map((row) => [row.folderId, row.depth, row.hasChildren, row.expanded])).toEqual([
      ['1', 1, true, true],
      ['12', 2, false, false],
      ['13', 2, true, false],
      ['2', 1, false, false],
    ]);
  });

  it('展开多级时按前序排开，当前文件夹在对应的行上', () => {
    const rows = sidebarRows(snapshot, new Set(['1', '13', '14']), '15');
    expect(ids(rows)).toEqual(['1', '12', '13', '14', '15', '2']);
    expect(rows.map((row) => row.depth)).toEqual([1, 2, 2, 3, 4, 1]);
    expect(rows.find((row) => row.current)?.folderId).toBe('15');
  });
});

describe('侧栏树的嵌套结构', () => {
  it('展开的子文件夹是父节点的 children（界面据此给子行包 role="group"）', () => {
    const tree = sidebarTree(snapshot, new Set(['1', '13']), '1');
    const shape = (nodes: ReturnType<typeof sidebarTree>): unknown => nodes.map((node) => [node.row.folderId, shape(node.children)]);
    expect(shape(tree)).toEqual([
      ['1', [['12', []], ['13', [['14', []]]]]],
      ['2', []],
    ]);
  });

  it('折叠的文件夹没有 children；当前文件夹行仍带 current 标记', () => {
    const tree = sidebarTree(snapshot, new Set(), '15');
    expect(tree.map((node) => [node.row.folderId, node.children.length, node.row.current])).toEqual([
      ['1', 0, false],
      ['2', 0, false],
    ]);
  });
});

describe('主视图的分组', () => {
  it('第一组是当前文件夹的直属书签，没有芯片；之后每个子文件夹按 Chrome 顺序各一组', () => {
    const groups = folderGroups(snapshot, '1');
    expect(groups.map((group) => [group.folderId, group.displayName, group.kind])).toEqual([
      ['1', '书签栏', 'direct'],
      ['12', '工作', 'folder'],
      ['13', '工具', 'folder'],
    ]);
    expect(groups[0]?.bookmarks.map((bookmark) => bookmark.id)).toEqual(['11']);
    expect(groups[0]?.chips).toEqual([]);
  });

  it('子文件夹分组的书签是它的直属书签，芯片是更深一层子文件夹与共含书签数', () => {
    const groups = folderGroups(snapshot, '1');
    const work = groups.find((group) => group.folderId === '12');
    const tools = groups.find((group) => group.folderId === '13');
    expect(work?.bookmarks.map((bookmark) => bookmark.id)).toEqual(['121', '122']);
    expect(work?.chips).toEqual([]);
    expect(tools?.bookmarks.map((bookmark) => bookmark.id)).toEqual(['131']);
    // 前端共含 3 条（Vite、带密码的地址、深层书签）
    expect(tools?.chips).toEqual([{ id: '14', displayName: '前端', bookmarkCount: 3 }]);
  });

  it('进入子文件夹后同样先排直属书签，再接它自己的子文件夹分组', () => {
    const groups = folderGroups(snapshot, '13');
    expect(groups.map((group) => [group.folderId, group.kind])).toEqual([
      ['13', 'direct'],
      ['14', 'folder'],
    ]);
    expect(groups[1]?.bookmarks.map((bookmark) => bookmark.id)).toEqual(['141', '142']);
    expect(groups[1]?.chips).toEqual([{ id: '15', displayName: '深度', bookmarkCount: 1 }]);
  });

  it('文件夹不存在时没有分组', () => {
    expect(folderGroups(snapshot, 'missing')).toEqual([]);
  });

  it('空的子文件夹不单独成组，而是作为直属书签组的芯片（数量 0，界面显示「空」）', () => {
    const withEmpty = buildBookmarkSnapshot(
      [
        {
          id: '0',
          title: '',
          children: [
            {
              id: '1',
              title: '书签栏',
              children: [
                { id: '11', title: '书签栏书签', url: 'https://bar.example/' },
                { id: '12', title: '会议', children: [] },
                { id: '13', title: '有书的', children: [{ id: '131', title: 'GitHub', url: 'https://github.com/' }] },
              ],
            },
          ],
        },
      ],
      1,
    );
    const groups = folderGroups(withEmpty, '1');
    expect(groups.map((group) => [group.folderId, group.kind])).toEqual([
      ['1', 'direct'],
      ['13', 'folder'],
    ]);
    expect(groups[0]?.chips).toEqual([{ id: '12', displayName: '会议', bookmarkCount: 0 }]);
    expect(groups[1]?.chips).toEqual([]);
  });

  it('芯片单独可用：一个文件夹更深一层子文件夹与共含书签数', () => {
    expect(folderChips(snapshot, '13')).toEqual([{ id: '14', displayName: '前端', bookmarkCount: 3 }]);
    expect(folderChips(snapshot, '12')).toEqual([]);
    expect(folderChips(snapshot, 'missing')).toEqual([]);
  });

  it('没有直属书签也没有子文件夹才算空文件夹；只有子文件夹不算空', () => {
    const onlyChildren = buildBookmarkSnapshot(
      [
        {
          id: '0',
          title: '',
          children: [{ id: '1', title: '书签栏', children: [{ id: '2', title: '空子文件夹', children: [] }] }],
        },
      ],
      1,
    );
    const bar = onlyChildren.folder('1');
    const child = onlyChildren.folder('2');
    if (bar === undefined || child === undefined) throw new Error('夹具缺文件夹');
    expect(isEmptyFolder(child)).toBe(true);
    expect(isEmptyFolder(bar)).toBe(false);
  });
});

describe('文件夹路径', () => {
  it('从根到自身的显示名用 ` / ` 连接，够搜索结果行上的路径标签用', () => {
    expect(folderPath(snapshot, '1')).toBe('书签栏');
    expect(folderPath(snapshot, '14')).toBe('书签栏 / 工具 / 前端');
    expect(folderPath(snapshot, 'missing')).toBe('');
  });
});
