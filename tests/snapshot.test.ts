import { describe, expect, it } from 'vitest';
import { buildBookmarkSnapshot } from '~/src/domain/snapshot';
import type { RawBookmarkNode } from '~/src/domain/raw-tree';

/**
 * 一棵假想的 Chrome 原始书签树（chrome.bookmarks.getTree() 的形状）。
 * 根节点 id 是 0；它的子节点是根文件夹，顺序固定：书签栏、其他书签、移动设备书签。
 */
const ROOT: RawBookmarkNode = {
  id: '0',
  title: '',
  children: [
    {
      id: '1',
      title: '书签栏',
      children: [
        { id: '11', title: '小红书', url: 'https://www.xiaohongshu.com/' },
        { id: '12', title: '哔哩哔哩', url: 'https://www.bilibili.com/' },
      ],
    },
    {
      id: '2',
      title: '其他书签',
      children: [{ id: '21', title: 'MDN', url: 'https://developer.mozilla.org/' }],
    },
    { id: '3', title: '移动设备书签', children: [] },
  ],
};
const TREE: readonly RawBookmarkNode[] = [ROOT];

/** 换掉根节点的子节点，构造根文件夹数量不同的树。 */
function withRoots(...roots: readonly RawBookmarkNode[]): readonly RawBookmarkNode[] {
  return [{ ...ROOT, children: roots }];
}

describe('书签快照：根文件夹', () => {
  it('识别出书签栏、其他书签、移动设备书签三个根，顺序与 Chrome 一致', () => {
    const snapshot = buildBookmarkSnapshot(TREE, 1);
    const roots = snapshot.rootFolderIds.map((id) => snapshot.folder(id));

    expect(roots.map((folder) => folder?.id)).toEqual(['1', '2', '3']);
    expect(roots.map((folder) => folder?.type)).toEqual(['bookmark-bar', 'other', 'synced']);
  });

  it('「移动设备书签」为空时 Chrome / Edge 可能不返回第三个根，照样能用', () => {
    const roots = ROOT.children ?? [];
    const snapshot = buildBookmarkSnapshot(withRoots(roots[0] ?? ROOT, roots[1] ?? ROOT), 1);

    expect(snapshot.rootFolderIds).toEqual(['1', '2']);
    expect(snapshot.folder('1')?.type).toBe('bookmark-bar');
    expect(snapshot.folder('2')?.type).toBe('other');
  });
});

describe('书签快照：显示名', () => {
  const rootsOf = (snapshot: ReturnType<typeof buildBookmarkSnapshot>) =>
    snapshot.rootFolderIds.map((id) => snapshot.folder(id)?.displayName);

  it('根文件夹没改名时用简体中文默认名，不跟着 Chrome 的 locale 走（Edge 显示「收藏夹栏」）', () => {
    const snapshot = buildBookmarkSnapshot(
      withRoots(
        { id: '1', title: '收藏夹栏', children: [] },
        { id: '2', title: '其他收藏夹', children: [] },
        { id: '3', title: 'Mobile bookmarks', children: [] },
      ),
      1,
    );

    expect(rootsOf(snapshot)).toEqual(['书签栏', '其他书签', '移动设备书签']);
  });

  it('根文件夹标题为空时也用默认名', () => {
    const snapshot = buildBookmarkSnapshot(withRoots({ id: '1', title: '  ', children: [] }), 1);

    expect(rootsOf(snapshot)).toEqual(['书签栏']);
  });

  it('用户改过名的根文件夹保留用户起的名字', () => {
    const snapshot = buildBookmarkSnapshot(withRoots({ id: '1', title: '常用', children: [] }), 1);

    expect(rootsOf(snapshot)).toEqual(['常用']);
  });

  it('没有标题的书签显示为「无标题」，有标题的照原样显示', () => {
    const snapshot = buildBookmarkSnapshot(
      withRoots({
        id: '1',
        title: '书签栏',
        children: [
          { id: '11', title: '', url: 'https://example.com/' },
          { id: '12', title: '  GitHub  ', url: 'https://github.com/' },
        ],
      }),
      1,
    );

    const untitled = snapshot.bookmark('11');
    const titled = snapshot.bookmark('12');
    expect(untitled?.displayName).toBe('无标题');
    expect(untitled?.untitled).toBe(true);
    expect(titled?.displayName).toBe('GitHub');
    expect(titled?.untitled).toBe(false);
  });

  it('没有标题的普通文件夹也显示为「无标题」，不留空白行', () => {
    const snapshot = buildBookmarkSnapshot(
      withRoots({ id: '1', title: '书签栏', children: [{ id: '11', title: '', children: [] }] }),
      1,
    );

    expect(snapshot.folder('11')?.displayName).toBe('无标题');
  });
});

describe('书签快照：顺序与层级', () => {
  it('直属书签与子文件夹的顺序、位置都与 Chrome 一致，书签和文件夹交错时各数各的', () => {
    const snapshot = buildBookmarkSnapshot(
      withRoots({
        id: '1',
        title: '书签栏',
        children: [
          { id: 'a', title: 'A', url: 'https://a.example/' },
          { id: 'b', title: 'B 文件夹', children: [{ id: 'b1', title: 'B1', url: 'https://b1.example/' }] },
          { id: 'c', title: 'C', url: 'https://c.example/' },
        ],
      }),
      1,
    );
    const bar = snapshot.folder('1');

    expect(snapshot.directBookmarks('1').map((bookmark) => bookmark.id)).toEqual(['a', 'c']);
    expect(bar?.childFolderIds).toEqual(['b']);
    // 位置是各自在 Chrome 里的下标，不是重新编号。
    expect(snapshot.directBookmarks('1').map((bookmark) => bookmark.index)).toEqual([0, 2]);
    expect(snapshot.folder('b')?.index).toBe(1);
    expect(snapshot.bookmark('c')?.parentId).toBe('1');
    expect(snapshot.folder('b')?.parentId).toBe('1');
    expect(bar?.parentId).toBeNull();
  });
});

describe('书签快照：查询', () => {
  // 书签栏 (1)
  //   ├ a
  //   ├ 工作 (w)
  //   │   ├ w-a
  //   │   └ 前端 (f)：f-a、f-b
  //   └ c
  // 其他书签 (2)
  //   └ o-a
  const snapshot = buildBookmarkSnapshot(
    withRoots(
      {
        id: '1',
        title: '书签栏',
        children: [
          { id: 'a', title: 'A', url: 'https://a.example/' },
          {
            id: 'w',
            title: '工作',
            children: [
              { id: 'w-a', title: 'WA', url: 'https://wa.example/' },
              {
                id: 'f',
                title: '前端',
                children: [
                  { id: 'f-a', title: 'FA', url: 'https://fa.example/' },
                  { id: 'f-b', title: 'FB', url: 'https://fb.example/' },
                ],
              },
            ],
          },
          { id: 'c', title: 'C', url: 'https://c.example/' },
        ],
      },
      {
        id: '2',
        title: '其他书签',
        children: [{ id: 'o-a', title: 'OA', url: 'https://oa.example/' }],
      },
    ),
    1,
  );

  it('祖先链从根到自身，够面包屑用', () => {
    expect(snapshot.ancestors('f').map((folder) => folder.id)).toEqual(['1', 'w', 'f']);
    expect(snapshot.ancestors('1').map((folder) => folder.id)).toEqual(['1']);
  });

  it('后代书签数包含所有层级的直属书签，用于芯片上的数量', () => {
    expect(snapshot.descendantBookmarkCount('1')).toBe(5);
    expect(snapshot.descendantBookmarkCount('w')).toBe(3);
    expect(snapshot.descendantBookmarkCount('f')).toBe(2);
    expect(snapshot.descendantBookmarkCount('2')).toBe(1);
  });

  it('全部书签按 Chrome 前序遍历：先直属书签，再按子文件夹顺序递归，根文件夹依次排列', () => {
    expect(snapshot.allBookmarks().map((bookmark) => bookmark.id)).toEqual(['a', 'w-a', 'f-a', 'f-b', 'c', 'o-a']);
  });
});

describe('书签快照：网址分类', () => {
  it('构建快照时给每条书签算好网址分类，结果存在快照上', () => {
    const snapshot = buildBookmarkSnapshot(
      withRoots({
        id: '1',
        title: '书签栏',
        children: [
          { id: 'a', title: '小红书', url: 'https://www.xiaohongshu.com/' },
          { id: 'b', title: '书签管理器', url: 'chrome://bookmarks/' },
          { id: 'c', title: '带密码', url: 'https://user:{{PASSWORD_8qv3hgxw}}@example.com/' },
          { id: 'd', title: '坏地址', url: 'not a url' },
        ],
      }),
      1,
    );

    expect(snapshot.bookmark('a')?.url).toBe('https://www.xiaohongshu.com/');
    expect(snapshot.bookmark('a')?.classification).toEqual({
      openable: true,
      displayHost: 'xiaohongshu.com',
      hostname: 'xiaohongshu.com',
    });
    expect(snapshot.bookmark('b')?.classification).toEqual({
      openable: false,
      displayHost: 'chrome://bookmarks/',
      reason: '内部页面暂不支持打开',
    });
    expect(snapshot.bookmark('c')?.classification).toEqual({
      openable: false,
      displayHost: 'example.com',
      reason: '带账号密码的地址',
    });
    expect(snapshot.bookmark('d')?.classification).toEqual({ openable: false, displayHost: 'not a url', reason: '地址无效' });
  });
});

describe('书签快照：不可变', () => {
  const barChildren: RawBookmarkNode[] = [
    { id: 'a', title: 'A', url: 'https://a.example/' },
    { id: 'w', title: 'W', children: [{ id: 'w-a', title: 'WA', url: 'https://wa.example/' }] },
  ];
  const tree: readonly RawBookmarkNode[] = [{ id: '0', title: '', children: [{ id: '1', title: '书签栏', children: barChildren }] }];

  it('同一棵原始树构建两次，结果相等', () => {
    expect(buildBookmarkSnapshot(tree, 7)).toEqual(buildBookmarkSnapshot(tree, 7));
    expect(buildBookmarkSnapshot(tree, 7).revision).toBe(7);
  });

  it('构建后原始树再怎么变，快照都不受影响', () => {
    const snapshot = buildBookmarkSnapshot(tree, 1);
    barChildren.push({ id: 'late', title: '迟到', url: 'https://late.example/' });
    const inner = barChildren[1]?.children as RawBookmarkNode[];
    inner.push({ id: 'late-2', title: '迟到 2', url: 'https://late2.example/' });

    expect(snapshot.directBookmarks('1').map((bookmark) => bookmark.id)).toEqual(['a']);
    expect(snapshot.folder('1')?.childFolderIds).toEqual(['w']);
    expect(snapshot.allBookmarks().map((bookmark) => bookmark.id)).toEqual(['a', 'w-a']);
  });
});
