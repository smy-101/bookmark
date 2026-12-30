import { pinyin } from 'pinyin-pro';
import type { BookmarkSnapshot } from '~/src/domain/snapshot';
import { containsHan } from './han';
import { SEARCH_RANK, type SearchLayer } from './search-index';

/** 拼音序列的一个单元：汉字音节（无声调默认读音）或一个英文字母。 */
export type PinyinUnit =
  | { readonly kind: 'syllable'; readonly pinyin: string }
  | { readonly kind: 'letter'; readonly letter: string };

const ASCII_LETTER = /^[A-Za-z]$/;
const PURE_LETTER_QUERY = /^[a-z]+$/;

/** 拼音序列：单元列表，外加每个单元在标题里的结束偏移（字符下标，不含），用来把命中换算回标题的前缀长度。 */
interface PinyinSequence {
  readonly units: readonly PinyinUnit[];
  readonly ends: readonly number[];
}

function toPinyinSequence(title: string): PinyinSequence {
  const units: PinyinUnit[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const item of pinyin(title, { toneType: 'none', type: 'all' })) {
    const length = item.origin.length;
    if (item.isZh) {
      if (item.pinyin !== '') {
        units.push({ kind: 'syllable', pinyin: item.pinyin.toLowerCase() });
        ends.push(offset + length);
      }
    } else if (ASCII_LETTER.test(item.origin)) {
      units.push({ kind: 'letter', letter: item.origin.toLowerCase() });
      ends.push(offset + length);
    }
    offset += length;
  }
  return { units, ends };
}

/**
 * 把书签标题转成拼音序列（spec「搜索引擎」）：每个汉字一个无声调音节（`pinyin-pro` 默认读音，
 * 多音字不展开），每个英文字母保留自身，数字、空格、标点、符号全部丢弃。
 */
export function toPinyinUnits(title: string): readonly PinyinUnit[] {
  return toPinyinSequence(title).units;
}

/**
 * 查询是否是拼音序列的前缀：每个音节要么被完整拼出、要么只取首字母，英文字母位置必须精确相等。
 * 返回这个前缀用掉了多少个单元（从序列开头起），没命中返回 null；多条路径里取用掉单元最多的一条，
 * 这样标出的命中片段最长。递归匹配加记忆化，避免多音/多路径的指数回溯。
 */
function prefixUnits(units: readonly PinyinUnit[], query: string): number | null {
  const memo = new Map<number, number | null>();
  const width = query.length + 1;
  const consume = (unitIndex: number, queryIndex: number): number | null => {
    if (queryIndex === query.length) return 0;
    if (unitIndex === units.length) return null;
    const key = unitIndex * width + queryIndex;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;

    const unit = units[unitIndex];
    const char = query[queryIndex];
    let result: number | null = null;
    const better = (candidate: number | null): void => {
      if (candidate !== null && (result === null || candidate > result)) result = 1 + candidate;
    };
    if (unit !== undefined && char !== undefined) {
      if (unit.kind === 'letter') {
        if (unit.letter === char) better(consume(unitIndex + 1, queryIndex + 1));
      } else {
        if (query.startsWith(unit.pinyin, queryIndex)) better(consume(unitIndex + 1, queryIndex + unit.pinyin.length));
        if (char === unit.pinyin[0]) better(consume(unitIndex + 1, queryIndex + 1));
      }
    }
    memo.set(key, result);
    return result;
  };
  return consume(0, 0);
}

/**
 * 拼音匹配层（spec「搜索引擎」）：标题里没有汉字的书签不进拼音层；
 * 查询必须是纯英文字母，从标题开头按拼音序列前缀匹配，命中等级是 `SEARCH_RANK.pinyin`。
 */
export function createPinyinLayer(snapshot: BookmarkSnapshot): SearchLayer {
  const sequences = new Map<string, PinyinSequence>();
  for (const bookmark of snapshot.allBookmarks()) {
    if (!containsHan(bookmark.displayName)) continue;
    const sequence = toPinyinSequence(bookmark.displayName);
    if (sequence.units.length > 0) sequences.set(bookmark.id, sequence);
  }

  /** 纯字母查询才走拼音层；返回命中时用掉的单元数。 */
  const consumed = (bookmarkId: string, term: string): number | null => {
    if (!PURE_LETTER_QUERY.test(term)) return null;
    const sequence = sequences.get(bookmarkId);
    if (sequence === undefined) return null;
    return prefixUnits(sequence.units, term);
  };

  return {
    match(bookmarkId: string, term: string): number | null {
      return consumed(bookmarkId, term) === null ? null : SEARCH_RANK.pinyin;
    },
    titlePrefixLength(bookmarkId: string, term: string): number | null {
      const count = consumed(bookmarkId, term);
      if (count === null || count === 0) return null;
      const sequence = sequences.get(bookmarkId);
      return sequence?.ends[count - 1] ?? null;
    },
  };
}
