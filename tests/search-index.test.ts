import { describe, expect, it } from 'vitest';
import type { RawBookmarkNode } from '~/src/domain/raw-tree';
import { buildBookmarkSnapshot } from '~/src/domain/snapshot';
import { buildSearchIndex, SEARCH_RANK, SEARCH_RESULT_LIMIT } from '~/src/search/search-index';

function bookmark(id: string, title: string, url: string): RawBookmarkNode {
  return { id, title, url };
}

function treeOf(children: readonly RawBookmarkNode[]): readonly RawBookmarkNode[] {
  return [{ id: '0', title: '', children: [{ id: '1', title: '书签栏', children: [...children] }] }];
}

function snapshotOf(children: readonly RawBookmarkNode[], revision = 1) {
  return buildBookmarkSnapshot(treeOf(children), revision);
}

describe('搜索引擎基础层：排序与查询处理', () => {
  it('标题前缀 > 标题包含 > 域名前缀 > 域名包含；同等级按快照顺序', () => {
    const index = buildSearchIndex(
      snapshotOf([
        bookmark('host-contains', '项目备用', 'https://mygit.example.org/'),
        bookmark('title-prefix-2', 'GitLab 文档', 'https://gitlab.com/'),
        bookmark('host-prefix', '某网页', 'https://git.example.org/'),
        bookmark('title-contains', '用 Git 做版本控制', 'https://example.org/'),
        bookmark('title-prefix-1', 'GitHub', 'https://github.com/'),
      ]),
    );

    expect(index.search('git').ids).toEqual([
      'title-prefix-2',
      'title-prefix-1',
      'title-contains',
      'host-prefix',
      'host-contains',
    ]);
  });

  it('大小写不敏感：查询去首尾空白、转小写后匹配标题与域名', () => {
    const index = buildSearchIndex(
      snapshotOf([
        bookmark('a', 'GitHub', 'https://github.com/'),
        bookmark('b', '内网 GitLab', 'http://gitlab.internal:8080/'),
      ]),
    );

    expect(index.search('  GITHUB  ').ids).toEqual(['a']);
    expect(index.search('GitLab').ids).toEqual(['b']);
  });

  it('端口可搜：用端口或带端口的主机名都能找到内网地址', () => {
    const index = buildSearchIndex(
      snapshotOf([
        bookmark('gitlab', '内网 GitLab', 'http://gitlab.internal:8080/'),
        bookmark('jenkins', 'Jenkins', 'http://192.168.1.10:8080/job/build'),
        bookmark('plain', 'Example', 'https://example.com/'),
      ]),
    );

    expect(index.search('8080').ids).toEqual(['gitlab', 'jenkins']);
    expect(index.search('gitlab.internal:8080').ids).toEqual(['gitlab']);
    expect(index.search('192.168').ids).toEqual(['jenkins']);
    expect(index.search('9999').ids).toEqual([]);
  });

  it('多个词（空格分隔）每个词都必须命中至少一个字段，整体排序取最弱那个词的等级', () => {
    const index = buildSearchIndex(
      snapshotOf([
        bookmark('both-title', 'alpha beta', 'https://one.example/'),
        bookmark('title-and-host', 'alpha 文档', 'https://beta.example/'),
        bookmark('only-alpha', 'alpha only', 'https://two.example/'),
        bookmark('both-title-host', 'beta 手册', 'https://alpha.example/'),
      ]),
    );

    expect(index.search('alpha beta').ids).toEqual(['both-title', 'title-and-host', 'both-title-host']);
    expect(index.search('alpha').ids).toEqual(['both-title', 'title-and-host', 'only-alpha', 'both-title-host']);
  });

  it('空查询与只有空白返回空结果', () => {
    const index = buildSearchIndex(snapshotOf([bookmark('a', 'Alpha', 'https://alpha.example/')]));
    expect(index.search('')).toEqual({ ids: [], truncated: false });
    expect(index.search('   \t ')).toEqual({ ids: [], truncated: false });
  });

  it('结果只携带书签 id 与截断标记，界面按 id 再到当前快照里查书签', () => {
    const index = buildSearchIndex(snapshotOf([bookmark('a', 'Alpha', 'https://alpha.example/')]));
    expect(index.search('alpha')).toEqual({ ids: ['a'], truncated: false });
  });

  it('无标题书签按显示名「无标题」参与标题匹配', () => {
    const index = buildSearchIndex(snapshotOf([bookmark('a', '', 'https://example.com/')]));
    expect(index.search('无标题').ids).toEqual(['a']);
  });

  it('不可打开书签也进入索引（可按标题搜到），打开前的核对负责拦住它们', () => {
    const index = buildSearchIndex(
      snapshotOf([bookmark('manager', '书签管理器', 'chrome://bookmarks/')]),
    );
    expect(index.search('书签管理').ids).toEqual(['manager']);
  });
});

describe('搜索引擎基础层：结果上限与索引重建', () => {
  it(`结果最多 ${SEARCH_RESULT_LIMIT} 条，超出时带截断标记，同等级按快照顺序`, () => {
    const many = Array.from({ length: SEARCH_RESULT_LIMIT + 5 }, (_, i) =>
      bookmark(`id-${i}`, `条目 ${i}`, `https://site${i}.example/`),
    );
    const index = buildSearchIndex(snapshotOf(many));

    const result = index.search('条目');
    expect(result.ids).toHaveLength(SEARCH_RESULT_LIMIT);
    expect(result.ids.slice(0, 3)).toEqual(['id-0', 'id-1', 'id-2']);
    expect(result.ids.at(-1)).toBe(`id-${SEARCH_RESULT_LIMIT - 1}`);
    expect(result.truncated).toBe(true);

    const exactly = buildSearchIndex(snapshotOf(many.slice(0, SEARCH_RESULT_LIMIT))).search('条目');
    expect(exactly.ids).toHaveLength(SEARCH_RESULT_LIMIT);
    expect(exactly.truncated).toBe(false);

    expect(index.search('不存在')).toEqual({ ids: [], truncated: false });
  });

  it('索引随快照重建：新快照的新索引反映增删改，旧索引不受影响', () => {
    const before = buildBookmarkSnapshot(treeOf([bookmark('a', '旧标题 Alpha', 'https://alpha.example/')]), 1);
    const after = buildBookmarkSnapshot(
      treeOf([
        bookmark('a', '新标题 Alpha', 'https://alpha.example/'),
        bookmark('b', 'Beta', 'https://beta.example/'),
      ]),
      2,
    );

    const oldIndex = buildSearchIndex(before);
    const newIndex = buildSearchIndex(after);

    expect(oldIndex.revision).toBe(1);
    expect(newIndex.revision).toBe(2);
    expect(oldIndex.search('beta').ids).toEqual([]);
    expect(newIndex.search('beta').ids).toEqual(['b']);
    expect(newIndex.search('新标题').ids).toEqual(['a']);
    expect(newIndex.search('旧标题').ids).toEqual([]);
    expect(oldIndex.search('旧标题').ids).toEqual(['a']);
  });
});

describe('搜索引擎：附加层接缝（票 06 拼音层）', () => {
  it('附加层命中排在域名包含之后；域名命中比附加层更相关；同等级按快照顺序', () => {
    const index = buildSearchIndex(
      snapshotOf([
        bookmark('pinyin-1', '小红书', 'https://xiaohongshu.com/'),
        bookmark('host-match', '某站', 'https://xhs.example/'),
        bookmark('pinyin-2', '小黄书', 'https://xiaohuangshu.com/'),
      ]),
      [
        {
          match: (bookmarkId, term) =>
            term === 'xhs' && (bookmarkId === 'pinyin-1' || bookmarkId === 'pinyin-2')
              ? SEARCH_RANK.pinyin
              : null,
        },
      ],
    );

    // host-match 域名前缀（2）比两个附加层命中（4）更相关；两个附加层命中按快照顺序。
    expect(index.search('xhs').ids).toEqual(['host-match', 'pinyin-1', 'pinyin-2']);
  });
});

describe('搜索引擎：不可打开书签排在后面、查询拆词', () => {
  it('可打开书签一律排在不可打开书签前面，各自内部仍按命中等级与快照顺序', () => {
    const index = buildSearchIndex(
      snapshotOf([
        bookmark('open-contains', '用 Git 做版本控制', 'https://example.org/'),
        bookmark('blocked-prefix', 'Git 归档', 'chrome://bookmarks/'),
        bookmark('open-prefix', 'GitHub', 'https://github.com/'),
        bookmark('blocked-other', '备份', 'file:///D:/git.html'),
      ]),
    );

    expect(index.search('git').ids).toEqual(['open-prefix', 'open-contains', 'blocked-prefix', 'blocked-other']);
  });

  it('全部都不可打开时照常返回，只是没法打开', () => {
    const index = buildSearchIndex(snapshotOf([bookmark('manager', '书签管理器', 'chrome://bookmarks/')]));
    expect(index.search('书签').ids).toEqual(['manager']);
  });

  it('拆词与搜索共用一套：去首尾空白、转小写、按空白拆分；空查询没有词', () => {
    const index = buildSearchIndex(snapshotOf([bookmark('a', 'GitHub', 'https://github.com/')]));
    expect(index.terms('  Git Hub ')).toEqual(['git', 'hub']);
    expect(index.terms(' \t ')).toEqual([]);
  });
});
