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

/**
 * 把书签标题转成拼音序列（spec「搜索引擎」）：每个汉字一个无声调音节（`pinyin-pro` 默认读音，
 * 多音字不展开），每个英文字母保留自身，数字、空格、标点、符号全部丢弃。
 */
export function toPinyinUnits(title: string): readonly PinyinUnit[] {
  const units: PinyinUnit[] = [];
  for (const item of pinyin(title, { toneType: 'none', type: 'all' })) {
    if (item.isZh) {
      if (item.pinyin !== '') units.push({ kind: 'syllable', pinyin: item.pinyin.toLowerCase() });
    } else if (ASCII_LETTER.test(item.origin)) {
      units.push({ kind: 'letter', letter: item.origin.toLowerCase() });
    }
  }
  return units;
}

/**
 * 查询是否是拼音序列的前缀：每个音节要么被完整拼出、要么只取首字母，英文字母位置必须精确相等。
 * 递归匹配加记忆化，避免多音/多路径的指数回溯。
 */
function matchesPrefix(units: readonly PinyinUnit[], query: string): boolean {
  const memo = new Map<number, boolean>();
  const width = query.length + 1;
  const canMatch = (unitIndex: number, queryIndex: number): boolean => {
    if (queryIndex === query.length) return true;
    if (unitIndex === units.length) return false;
    const key = unitIndex * width + queryIndex;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;

    const unit = units[unitIndex];
    const char = query[queryIndex];
    let matched = false;
    if (unit !== undefined && char !== undefined) {
      if (unit.kind === 'letter') {
        matched = unit.letter === char && canMatch(unitIndex + 1, queryIndex + 1);
      } else {
        const full =
          query.startsWith(unit.pinyin, queryIndex) &&
          canMatch(unitIndex + 1, queryIndex + unit.pinyin.length);
        const first = char === unit.pinyin[0] && canMatch(unitIndex + 1, queryIndex + 1);
        matched = full || first;
      }
    }
    memo.set(key, matched);
    return matched;
  };
  return canMatch(0, 0);
}

/**
 * 拼音匹配层（spec「搜索引擎」）：标题里没有汉字的书签不进拼音层；
 * 查询必须是纯英文字母，从标题开头按拼音序列前缀匹配，命中等级是 `SEARCH_RANK.pinyin`。
 */
export function createPinyinLayer(snapshot: BookmarkSnapshot): SearchLayer {
  const sequences = new Map<string, readonly PinyinUnit[]>();
  for (const bookmark of snapshot.allBookmarks()) {
    if (!containsHan(bookmark.displayName)) continue;
    const units = toPinyinUnits(bookmark.displayName);
    if (units.length > 0) sequences.set(bookmark.id, units);
  }

  return {
    match(bookmarkId: string, term: string): number | null {
      if (!PURE_LETTER_QUERY.test(term)) return null;
      const units = sequences.get(bookmarkId);
      if (units === undefined) return null;
      return matchesPrefix(units, term) ? SEARCH_RANK.pinyin : null;
    },
  };
}
