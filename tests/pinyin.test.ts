import { describe, expect, it } from 'vitest';
import type { RawBookmarkNode } from '~/src/domain/raw-tree';
import { buildBookmarkSnapshot } from '~/src/domain/snapshot';
import { createPinyinLayer, toPinyinUnits } from '~/src/search/pinyin';
import { buildSearchIndex, SEARCH_RANK } from '~/src/search/search-index';

function bookmark(id: string, title: string, url: string): RawBookmarkNode {
  return { id, title, url };
}

function treeOf(children: readonly RawBookmarkNode[]): readonly RawBookmarkNode[] {
  return [{ id: '0', title: '', children: [{ id: '1', title: '书签栏', children: [...children] }] }];
}

function snapshotOf(children: readonly RawBookmarkNode[], revision = 1) {
  return buildBookmarkSnapshot(treeOf(children), revision);
}

describe('拼音序列：汉字音节 + 英文字母，丢弃数字空格标点符号', () => {
  it('汉字转成默认读音的无声调音节', () => {
    expect(toPinyinUnits('小红书')).toEqual([
      { kind: 'syllable', pinyin: 'xiao' },
      { kind: 'syllable', pinyin: 'hong' },
      { kind: 'syllable', pinyin: 'shu' },
    ]);
  });

  it('多音字只取默认读音，不展开其他读音', () => {
    expect(toPinyinUnits('重庆')).toEqual([
      { kind: 'syllable', pinyin: 'chong' },
      { kind: 'syllable', pinyin: 'qing' },
    ]);
  });

  it('英文字母保留自身（逐个字母），汉字仍是音节', () => {
    expect(toPinyinUnits('B站')).toEqual([
      { kind: 'letter', letter: 'b' },
      { kind: 'syllable', pinyin: 'zhan' },
    ]);
    expect(toPinyinUnits('腾讯云 API 文档')).toEqual([
      { kind: 'syllable', pinyin: 'teng' },
      { kind: 'syllable', pinyin: 'xun' },
      { kind: 'syllable', pinyin: 'yun' },
      { kind: 'letter', letter: 'a' },
      { kind: 'letter', letter: 'p' },
      { kind: 'letter', letter: 'i' },
      { kind: 'syllable', pinyin: 'wen' },
      { kind: 'syllable', pinyin: 'dang' },
    ]);
  });

  it('数字、空格、标点、符号全部丢弃', () => {
    expect(toPinyinUnits('小红书 2024!')).toEqual([
      { kind: 'syllable', pinyin: 'xiao' },
      { kind: 'syllable', pinyin: 'hong' },
      { kind: 'syllable', pinyin: 'shu' },
    ]);
    expect(toPinyinUnits('C++ 入门')).toEqual([
      { kind: 'letter', letter: 'c' },
      { kind: 'syllable', pinyin: 'ru' },
      { kind: 'syllable', pinyin: 'men' },
    ]);
    expect(toPinyinUnits('无标题 2.0')).toEqual([
      { kind: 'syllable', pinyin: 'wu' },
      { kind: 'syllable', pinyin: 'biao' },
      { kind: 'syllable', pinyin: 'ti' },
    ]);
  });
});

describe('拼音匹配：全拼 / 首字母 / 混输', () => {
  const snapshot = snapshotOf([
    bookmark('xhs', '小红书', 'https://example.org/'),
    bookmark('tencent', '腾讯云 API 文档', 'https://example.net/'),
    bookmark('bilibili', '哔哩哔哩', 'https://example.com/'),
    bookmark('b-station', 'B站', 'https://example.edu/'),
    bookmark('github', 'GitHub', 'https://github.com/'),
    bookmark('middle', '用小红书', 'https://example.io/'),
  ]);
  const layer = createPinyinLayer(snapshot);
  const index = buildSearchIndex(snapshot, [layer]);

  it('xiaohongshu / xhs / xiaohs 都能搜到「小红书」', () => {
    expect(index.search('xiaohongshu').ids).toEqual(['xhs']);
    expect(index.search('xhs').ids).toEqual(['xhs']);
    expect(index.search('xiaohs').ids).toEqual(['xhs']);
    expect(layer.match('xhs', 'xiaohongshu')).toBe(SEARCH_RANK.pinyin);
    expect(layer.match('xhs', 'xhs')).toBe(SEARCH_RANK.pinyin);
    expect(layer.match('xhs', 'xiaohs')).toBe(SEARCH_RANK.pinyin);
  });

  it('txyapi 命中「腾讯云 API 文档」', () => {
    expect(index.search('txyapi').ids).toEqual(['tencent']);
  });

  it('bz 命中「B站」', () => {
    expect(index.search('bz').ids).toEqual(['b-station']);
  });

  it('非纯字母查询不走拼音层', () => {
    expect(layer.match('xhs', 'xhs2')).toBeNull();
    expect(layer.match('xhs', 'x-h-s')).toBeNull();
    expect(layer.match('xhs', 'xh 红')).toBeNull();
    expect(layer.match('xhs', '红')).toBeNull();
    expect(index.search('xhs2').ids).toEqual([]);
    expect(index.search('x-h-s').ids).toEqual([]);
  });

  it('纯英文标题不进拼音层', () => {
    expect(toPinyinUnits('GitHub')).toEqual([
      { kind: 'letter', letter: 'g' },
      { kind: 'letter', letter: 'i' },
      { kind: 'letter', letter: 't' },
      { kind: 'letter', letter: 'h' },
      { kind: 'letter', letter: 'u' },
      { kind: 'letter', letter: 'b' },
    ]);
    expect(layer.match('github', 'git')).toBeNull();
    expect(layer.match('github', 'github')).toBeNull();
    // 基础层的标题前缀匹配仍然有效。
    expect(index.search('git').ids).toEqual(['github']);
  });

  it('匹配只从标题开头起算；标题中间的汉字仍可按标题子串搜到', () => {
    expect(layer.match('middle', 'xiaohongshu')).toBeNull();
    expect(layer.match('middle', 'xh')).toBeNull();
    expect(layer.match('middle', 'yong')).toBe(SEARCH_RANK.pinyin);
    expect(index.search('xiaohongshu').ids).toEqual(['xhs']);
    expect(index.search('小红').ids).toEqual(['xhs', 'middle']);
  });

  it('每个音节要么完整拼出、要么只取首字母：半截音节不算命中', () => {
    // xia 既不是 xiao 的完整音节，也不是首字母。
    expect(layer.match('xhs', 'xia')).toBeNull();
    expect(layer.match('xhs', 'x')).toBe(SEARCH_RANK.pinyin);
    expect(layer.match('xhs', 'xh')).toBe(SEARCH_RANK.pinyin);
  });
});

describe('拼音匹配：排序与多词', () => {
  it('拼音等级排在域名包含之后，同等级按快照顺序', () => {
    const snapshot = snapshotOf([
      bookmark('pinyin-1', '小红书', 'https://example.org/'),
      bookmark('host-contains', '某站', 'https://myxhs.example.org/'),
      bookmark('host-prefix', '某网页', 'https://xhs.example.net/'),
      bookmark('pinyin-2', '小黄书', 'https://example.io/'),
      bookmark('title-prefix', 'xhs 文档', 'https://example.com/'),
    ]);
    const index = buildSearchIndex(snapshot, [createPinyinLayer(snapshot)]);

    expect(index.search('xhs').ids).toEqual([
      'title-prefix',
      'host-prefix',
      'host-contains',
      'pinyin-1',
      'pinyin-2',
    ]);
  });

  it('多个词时每个词都要命中，整体取最弱那个词的等级', () => {
    const snapshot = snapshotOf([
      bookmark('xhs', '小红书', 'https://example.org/'),
      bookmark('guide', '小红书指南', 'https://example.net/'),
    ]);
    const index = buildSearchIndex(snapshot, [createPinyinLayer(snapshot)]);

    expect(index.search('xhs 指南').ids).toEqual(['guide']);
    expect(index.search('xhs 不存在').ids).toEqual([]);
  });
});

describe('拼音命中片段：给出标题前缀长度', () => {
  const snapshot = snapshotOf([
    bookmark('xhs', '小红书', 'https://example.org/'),
    bookmark('tencent', '腾讯云 API 文档', 'https://example.net/'),
    bookmark('github', 'GitHub', 'https://github.com/'),
  ]);
  const layer = createPinyinLayer(snapshot);

  it('命中时返回用掉的标题前缀长度（字符数）', () => {
    expect(layer.titlePrefixLength?.('xhs', 'xhs')).toBe(3);
    expect(layer.titlePrefixLength?.('xhs', 'xiaohongshu')).toBe(3);
    expect(layer.titlePrefixLength?.('xhs', 'xiaohong')).toBe(2);
    expect(layer.titlePrefixLength?.('xhs', 'x')).toBe(1);
    // 腾讯云 + "api"：到字母 i 为止，空格与后面的「文档」不算。
    expect(layer.titlePrefixLength?.('tencent', 'txyapi')).toBe(7);
  });

  it('没命中、非纯字母查询、不在拼音层的书签都返回 null', () => {
    expect(layer.titlePrefixLength?.('xhs', 'xia')).toBeNull();
    expect(layer.titlePrefixLength?.('xhs', '红')).toBeNull();
    expect(layer.titlePrefixLength?.('github', 'git')).toBeNull();
  });
});
