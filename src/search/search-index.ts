import type { BookmarkSnapshot } from '~/src/domain/snapshot';

/** 结果最多返回的条数（spec「搜索引擎」）。 */
export const SEARCH_RESULT_LIMIT = 100;

/**
 * 基础层匹配等级：数字越小越相关，同等级按快照里的前序（即 Chrome 顺序）。
 * 附加层（票 06 的拼音层）用更大的数字（见 `SEARCH_RANK.pinyin`）。
 */
export const SEARCH_RANK = {
  titlePrefix: 0,
  titleContains: 1,
  hostPrefix: 2,
  hostContains: 3,
  /** 票 06 拼音层：排在域名包含之后。 */
  pinyin: 4,
} as const;

export interface SearchResult {
  /** 命中的书签 id，按相关性排序；界面按 id 再到当前快照里查书签。 */
  readonly ids: readonly string[];
  /** 命中数超过上限，只返回了前 `SEARCH_RESULT_LIMIT` 条。 */
  readonly truncated: boolean;
}

/**
 * 附加匹配层（票 06 拼音层）：对单个查询词返回命中等级（数字越大越弱），未命中返回 null。
 * `term` 已经去首尾空白并转小写。基础层与附加层同时命中时取更相关（更小）的等级。
 */
export interface SearchLayer {
  match(bookmarkId: string, term: string): number | null;
}

export interface SearchIndex {
  /** 构建这个索引时的快照 revision。 */
  readonly revision: number;
  search(query: string): SearchResult;
}

interface SearchEntry {
  readonly id: string;
  /** 小写标题（显示名，无标题书签是「无标题」）。 */
  readonly title: string;
  /** 小写显示域名：可打开书签是去掉 www. 的主机名（非默认端口带 `:端口`），不可打开书签是显示地址。 */
  readonly host: string;
}

const EMPTY_RESULT: SearchResult = Object.freeze({ ids: Object.freeze([]), truncated: false });

function baseRank(entry: SearchEntry, term: string): number | null {
  if (entry.title.startsWith(term)) return SEARCH_RANK.titlePrefix;
  if (entry.title.includes(term)) return SEARCH_RANK.titleContains;
  if (entry.host.startsWith(term)) return SEARCH_RANK.hostPrefix;
  if (entry.host.includes(term)) return SEARCH_RANK.hostContains;
  return null;
}

/**
 * 从快照构建搜索索引（spec「搜索引擎」）。基础层立刻构建：每条书签的小写标题与域名（含端口）。
 * 快照不可变、每次提交整体重建，所以索引也随快照重建；旧索引不受新快照影响。
 * 附加层（票 06 拼音层）由 `layers` 传入，等级排在基础层之后。
 */
export function buildSearchIndex(snapshot: BookmarkSnapshot, layers: readonly SearchLayer[] = []): SearchIndex {
  const entries: readonly SearchEntry[] = Object.freeze(
    snapshot.allBookmarks().map((bookmark) =>
      Object.freeze({
        id: bookmark.id,
        title: bookmark.displayName.toLowerCase(),
        host: bookmark.classification.displayHost.toLowerCase(),
      }),
    ),
  );
  const layerList = Object.freeze([...layers]);

  return {
    revision: snapshot.revision,
    search(query: string): SearchResult {
      const normalized = query.trim().toLowerCase();
      if (normalized === '') return EMPTY_RESULT;
      const terms = normalized.split(/\s+/);
      const matched: { readonly id: string; readonly rank: number; readonly order: number }[] = [];
      for (const [order, entry] of entries.entries()) {
        let worstRank = -Infinity;
        let matchedAll = true;
        for (const term of terms) {
          let rank = baseRank(entry, term);
          for (const layer of layerList) {
            const layerRank = layer.match(entry.id, term);
            if (layerRank !== null && (rank === null || layerRank < rank)) rank = layerRank;
          }
          if (rank === null) {
            matchedAll = false;
            break;
          }
          if (rank > worstRank) worstRank = rank;
        }
        if (matchedAll) matched.push({ id: entry.id, rank: worstRank, order });
      }
      matched.sort((a, b) => a.rank - b.rank || a.order - b.order);
      const truncated = matched.length > SEARCH_RESULT_LIMIT;
      return {
        ids: matched.slice(0, SEARCH_RESULT_LIMIT).map((match) => match.id),
        truncated,
      };
    },
  };
}
