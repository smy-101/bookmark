import type { SearchLayer } from './search-index';

/** 文字里的一段范围：`start` 含、`end` 不含，都是字符下标。 */
export interface TextRange {
  readonly start: number;
  readonly end: number;
}

/** 一条搜索结果里要标出的命中片段。 */
export interface SearchHighlight {
  readonly title: readonly TextRange[];
  readonly host: readonly TextRange[];
}

/** 按命中片段切开的一段文字：拼起来是原文，`hit` 为 true 的段是命中。 */
export interface HighlightPart {
  readonly text: string;
  readonly hit: boolean;
}

/** `text` 里 `term`（已转小写）的所有出现位置，不分大小写；转小写会改变长度时放弃标注。 */
function occurrences(text: string, term: string): readonly TextRange[] {
  if (term === '') return [];
  const lower = text.toLowerCase();
  if (lower.length !== text.length) return [];
  const ranges: TextRange[] = [];
  let from = 0;
  for (;;) {
    const at = lower.indexOf(term, from);
    if (at < 0) break;
    ranges.push({ start: at, end: at + term.length });
    from = at + term.length;
  }
  return ranges;
}

/** 范围排序并合并相接或重叠的。 */
function mergeRanges(ranges: readonly TextRange[]): readonly TextRange[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: TextRange[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last !== undefined && range.start <= last.end) {
      merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, range.end) };
    } else {
      merged.push(range);
    }
  }
  return merged;
}

/**
 * 算出一条书签的命中片段（纯逻辑，界面据此加 `<mark>`）：
 * 每个词在标题、域名里字面出现的位置都标出；字面没出现、只被附加层（拼音层）命中时，
 * 标出附加层给出的标题前缀。
 */
export function highlightRanges(
  fields: {
    readonly bookmarkId: string;
    readonly title: string;
    readonly host: string;
  },
  terms: readonly string[],
  layer: SearchLayer | null,
): SearchHighlight {
  const title: TextRange[] = [];
  const host: TextRange[] = [];
  for (const term of terms) {
    const inTitle = occurrences(fields.title, term);
    const inHost = occurrences(fields.host, term);
    title.push(...inTitle);
    host.push(...inHost);
    if (inTitle.length === 0 && inHost.length === 0 && layer?.titlePrefixLength !== undefined) {
      const length = layer.titlePrefixLength(fields.bookmarkId, term);
      if (length !== null && length > 0) title.push({ start: 0, end: length });
    }
  }
  return { title: mergeRanges(title), host: mergeRanges(host) };
}

/** 按命中片段把文字切成普通段与命中段；范围越界或重叠时按顺序尽量切，拼起来仍是原文。 */
export function splitByRanges(text: string, ranges: readonly TextRange[]): readonly HighlightPart[] {
  const parts: HighlightPart[] = [];
  let cursor = 0;
  for (const range of ranges) {
    const start = Math.max(cursor, range.start);
    const end = Math.max(start, Math.min(text.length, range.end));
    if (start > cursor) parts.push({ text: text.slice(cursor, start), hit: false });
    if (end > start) parts.push({ text: text.slice(start, end), hit: true });
    cursor = end;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), hit: false });
  return parts;
}
