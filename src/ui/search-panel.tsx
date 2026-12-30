import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  Fragment,
  type ChangeEvent,
  type JSX,
  type KeyboardEvent,
} from 'react';
import { folderPath } from '~/src/domain/navigation';
import type { BookmarkSnapshot } from '~/src/domain/snapshot';
import type { OpenResultOptions } from '~/src/hooks/use-search-panel';
import type { PinyinLoadState } from '~/src/search/pinyin-controller';
import { SEARCH_RESULT_LIMIT, type SearchIndex, type SearchResult, type SearchLayer } from '~/src/search/search-index';
import { highlightRanges, splitByRanges, type HighlightPart } from '~/src/search/highlight';
import { bookmarkViewOf, type BookmarkViewProps } from './bookmark-view';
import { SearchIcon } from './icons';
import { ModalDialog } from './modal-dialog';
import { SearchResultRow, searchOptionId } from './search-result-row';
import { NO_MATCH_HINT, PINYIN_LOADING_TEXT, SEARCH_PLACEHOLDER, SEARCH_SHORTCUT_HINTS, noMatchTitle } from './search-text';

interface SearchPanelProps {
  readonly snapshot: BookmarkSnapshot | null;
  readonly index: SearchIndex | null;
  /** 拼音层（就绪且对应同一 revision 时才有）：标出只被拼音命中的标题前缀。 */
  readonly highlightLayer: SearchLayer | null;
  /** 拼音索引加载状态：loading 时状态栏提示加载中，就绪后索引变化会让查询自动重跑。 */
  readonly pinyinStatus: PinyinLoadState;
  /** 本次打开面板的会话号；打开结果时带给外层核对。 */
  readonly session: number;
  readonly onClose: () => void;
  readonly onOpenResult: (bookmarkId: string, options: OpenResultOptions) => void;
}

interface SearchRowData extends BookmarkViewProps {
  readonly id: string;
  readonly folderPath: string;
  readonly titleParts: readonly HighlightPart[];
  readonly hostParts: readonly HighlightPart[];
  /** 在可打开结果里的序号（键盘只在它们之间循环）；不可打开书签是 -1。 */
  readonly selectablePosition: number;
}

/** 输入法保护窗口：compositionend 之后 35 ms 内的 Enter / Esc 一律忽略（spec「搜索面板」）。 */
const IME_GUARD_MS = 35;

const EMPTY_RESULT: SearchResult = { ids: [], truncated: false };

/**
 * 没有结果时面板正文里的空态：拼音索引还在加载就说明在加载；否则写出「没有找到」并给一句建议。
 * 还没输入时不显示（面板保持紧凑）。
 */
function SearchEmptyState({ query, loading }: { readonly query: string; readonly loading: boolean }): JSX.Element | null {
  if (query.trim() === '') return null;
  return (
    <div className="search-panel__empty">
      {loading ? (
        <>
          <span className="search-panel__spinner" aria-hidden="true" />
          <p className="search-panel__empty-hint">{PINYIN_LOADING_TEXT}</p>
        </>
      ) : (
        <>
          <p className="search-panel__empty-title">{noMatchTitle(query)}</p>
          <p className="search-panel__empty-hint">{NO_MATCH_HINT}</p>
        </>
      )}
    </div>
  );
}

/**
 * 搜索面板：原生 `<dialog>` 模态，输入即搜全部书签的标题与域名（含端口），键盘选择、回车打开。
 * 不可打开书签排在可打开书签之后、行内写出原因，键盘选中会跳过它们（没有可打开的结果时就没有选中项）。
 * 输入法保护：isComposing、keyCode === 229、compositionend 之后 35 ms 内的 Enter / Esc 一律忽略。
 */
export function SearchPanel({
  snapshot,
  index,
  highlightLayer,
  pinyinStatus,
  session,
  onClose,
  onOpenResult,
}: SearchPanelProps): JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const composingRef = useRef(false);
  const compositionEndedAtRef = useRef(-Infinity);

  const searchResult = useMemo<SearchResult>(() => {
    if (snapshot === null || index === null) return EMPTY_RESULT;
    return index.search(query);
  }, [snapshot, index, query]);

  const terms = useMemo<readonly string[]>(
    () => (index === null ? [] : index.terms(query)),
    [index, query],
  );

  const rows = useMemo<readonly SearchRowData[]>(() => {
    if (snapshot === null) return [];
    const next: SearchRowData[] = [];
    let openableCount = 0;
    for (const id of searchResult.ids) {
      const bookmark = snapshot.bookmark(id);
      if (bookmark === undefined) continue;
      const view = bookmarkViewOf(bookmark);
      const ranges = highlightRanges(
        { bookmarkId: bookmark.id, title: view.displayName, host: view.displayHost },
        terms,
        highlightLayer,
      );
      next.push({
        id: bookmark.id,
        ...view,
        folderPath: folderPath(snapshot, bookmark.parentId),
        titleParts: splitByRanges(view.displayName, ranges.title),
        hostParts: splitByRanges(view.displayHost, ranges.host),
        selectablePosition: view.openable ? openableCount++ : -1,
      });
    }
    return next;
  }, [snapshot, searchResult, terms, highlightLayer]);
  /** 可打开的结果数：键盘只在它们之间循环选中，不可打开书签永远不是选中项。 */
  const selectableCount = rows.reduce((count, row) => (row.selectablePosition === -1 ? count : count + 1), 0);
  const blockedCount = rows.length - selectableCount;
  const selectedPosition = selectableCount === 0 ? -1 : Math.min(selectedIndex, selectableCount - 1);
  const selectedId = selectedPosition === -1 ? null : (rows[selectedPosition]?.id ?? null);

  useEffect(() => {
    if (selectedId === null) return;
    const option = listRef.current?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
    option?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  const statusText = useMemo(() => {
    if (pinyinStatus === 'loading') return PINYIN_LOADING_TEXT;
    if (query.trim() === '') return '找到 0 条结果';
    if (rows.length === 0) return '没有找到';
    if (searchResult.truncated) return `仅显示前 ${SEARCH_RESULT_LIMIT} 条，请继续输入`;
    if (blockedCount === 0) return `找到 ${rows.length} 条结果`;
    if (selectableCount === 0) return `找到 ${rows.length} 条结果，都不可打开`;
    return `找到 ${rows.length} 条结果，其中 ${blockedCount} 条不可打开`;
  }, [pinyinStatus, query, rows.length, blockedCount, selectableCount, searchResult.truncated]);

  const handleOpen = useCallback(
    (bookmarkId: string, background: boolean) => {
      onOpenResult(bookmarkId, { background, session });
    },
    [onOpenResult, session],
  );

  const isImeProtected = (event?: KeyboardEvent<HTMLInputElement>): boolean =>
    composingRef.current ||
    performance.now() - compositionEndedAtRef.current < IME_GUARD_MS ||
    event?.nativeEvent.isComposing === true ||
    event?.nativeEvent.keyCode === 229;

  const handleQueryChange = (event: ChangeEvent<HTMLInputElement>): void => {
    setQuery(event.target.value);
    setSelectedIndex(0);
  };

  const handleCompositionStart = (): void => {
    composingRef.current = true;
  };

  const handleCompositionEnd = (): void => {
    composingRef.current = false;
    compositionEndedAtRef.current = performance.now();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    const { key } = event;
    if (key === 'Enter' || key === 'Escape') {
      if (isImeProtected(event)) {
        // 组合期间的 Esc 不能关掉对话框；Enter 留给输入法选字。
        if (key === 'Escape') event.preventDefault();
        return;
      }
    }
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      // 只在可打开的结果之间循环；没有可打开的结果时方向键什么都不做。
      if (selectableCount === 0) return;
      event.preventDefault();
      const step = key === 'ArrowDown' ? 1 : -1;
      setSelectedIndex((selectedPosition + step + selectableCount) % selectableCount);
      return;
    }
    if (key === 'Enter') {
      event.preventDefault();
      if (selectedId !== null) handleOpen(selectedId, event.ctrlKey || event.metaKey);
      return;
    }
    if (key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  };

  const showBody = rows.length > 0 || query.trim() !== '';

  return (
    <ModalDialog
      className="search-panel"
      labelledBy="search-panel-title"
      initialFocusRef={inputRef}
      onClose={onClose}
      canClose={() => !isImeProtected()}
    >
      <h2 id="search-panel-title" className="visually-hidden">
        搜索书签
      </h2>
      <div className="search-panel__input-row">
        <SearchIcon className="search-panel__input-icon" />
        <input
          ref={inputRef}
          className="search-panel__input"
          type="text"
          role="combobox"
          aria-label="搜索书签"
          aria-expanded="true"
          aria-controls="search-results"
          aria-autocomplete="list"
          aria-activedescendant={selectedId === null ? undefined : searchOptionId(selectedId)}
          placeholder={SEARCH_PLACEHOLDER}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={handleQueryChange}
          onKeyDown={handleKeyDown}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
        />
        {pinyinStatus === 'loading' ? <span className="search-panel__spinner" aria-hidden="true" /> : null}
      </div>
      {showBody ? (
        <div className="search-panel__body">
          {rows.length === 0 ? <SearchEmptyState query={query} loading={pinyinStatus === 'loading'} /> : null}
          <ul ref={listRef} id="search-results" className="search-results" role="listbox" aria-label="搜索结果">
            {rows.map((row) => (
              <SearchResultRow
                key={row.id}
                bookmarkId={row.id}
                displayName={row.displayName}
                url={row.url}
                displayHost={row.displayHost}
                hostname={row.hostname}
                openable={row.openable}
                reason={row.reason}
                folderPath={row.folderPath}
                titleParts={row.titleParts}
                hostParts={row.hostParts}
                selected={row.selectablePosition !== -1 && row.selectablePosition === selectedPosition}
                onOpen={handleOpen}
              />
            ))}
          </ul>
        </div>
      ) : null}
      <footer className="search-panel__status">
        <span className="search-panel__status-text" role="status" aria-live="polite">
          {statusText}
        </span>
        <span className="search-panel__hints">
          {SEARCH_SHORTCUT_HINTS.map((hint, index) => (
            <Fragment key={hint.text}>
              {index === 0 ? null : ' · '}
              {hint.keys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
              {' '}
              {hint.text}
            </Fragment>
          ))}
        </span>
      </footer>
    </ModalDialog>
  );
}
