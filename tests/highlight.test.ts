import { describe, expect, it } from 'vitest';
import { highlightRanges, splitByRanges } from '~/src/search/highlight';
import { SEARCH_RANK, type SearchLayer } from '~/src/search/search-index';

const fields = { bookmarkId: 'a', title: 'GitHub - Git', host: 'github.com' };

describe('搜索命中片段', () => {
  it('标出每个词在标题与域名里的字面出现位置（不分大小写）', () => {
    expect(highlightRanges(fields, ['git'], null)).toEqual({
      title: [
        { start: 0, end: 3 },
        { start: 9, end: 12 },
      ],
      host: [{ start: 0, end: 3 }],
    });
  });

  it('多个词各自标出，相接或重叠的范围合并成一段', () => {
    expect(highlightRanges({ bookmarkId: 'a', title: 'abcde', host: 'x' }, ['abc', 'cde', 'bcd'], null).title).toEqual([{ start: 0, end: 5 }]);
  });

  it('字面没命中、只被附加层命中时，标出附加层给出的标题前缀', () => {
    const layer: SearchLayer = {
      match: () => SEARCH_RANK.pinyin,
      titlePrefixLength: (bookmarkId, term) => (bookmarkId === 'a' && term === 'xhs' ? 3 : null),
    };
    expect(highlightRanges({ bookmarkId: 'a', title: '小红书', host: 'xiaohongshu.com' }, ['xhs'], layer)).toEqual({
      title: [{ start: 0, end: 3 }],
      host: [],
    });
    // 字面已经命中的词不再找附加层。
    expect(highlightRanges(fields, ['git'], layer).title).toHaveLength(2);
    // 不提供前缀的附加层、或没命中时什么都不标。
    expect(highlightRanges({ bookmarkId: 'b', title: '小红书', host: 'x' }, ['xhs'], layer)).toEqual({ title: [], host: [] });
    expect(highlightRanges({ bookmarkId: 'a', title: '小红书', host: 'x' }, ['zzz'], { match: () => SEARCH_RANK.pinyin }).title).toEqual([]);
  });

  it('按范围切成普通段与命中段，拼起来是原文；范围越界也安全', () => {
    expect(splitByRanges('GitHub', [{ start: 0, end: 3 }])).toEqual([
      { text: 'Git', hit: true },
      { text: 'Hub', hit: false },
    ]);
    expect(splitByRanges('abc', [])).toEqual([{ text: 'abc', hit: false }]);
    expect(splitByRanges('abc', [{ start: 1, end: 99 }, { start: 0, end: 1 }])).toEqual([
      { text: 'a', hit: false },
      { text: 'bc', hit: true },
    ]);
  });
});
