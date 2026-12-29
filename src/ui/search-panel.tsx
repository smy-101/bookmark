import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type JSX,
  type KeyboardEvent,
  type MouseEvent,
  type SyntheticEvent,
} from 'react';
import { folderPath } from '~/src/domain/navigation';
import type { BookmarkSnapshot } from '~/src/domain/snapshot';
import type { UnopenableReason } from '~/src/domain/url';
import type { OpenResultOptions } from '~/src/hooks/use-search-panel';
import type { PinyinLoadState } from '~/src/search/pinyin-controller';
import { SEARCH_RESULT_LIMIT, type SearchIndex, type SearchResult } from '~/src/search/search-index';
import { SearchIcon } from './icons';
import { SearchResultRow, searchOptionId } from './search-result-row';
import { PINYIN_LOADING_TEXT, SEARCH_PLACEHOLDER, SEARCH_SHORTCUT_HINTS } from './search-text';

interface SearchPanelProps {
  readonly snapshot: BookmarkSnapshot | null;
  readonly index: SearchIndex | null;
  /** 拼音索引加载状态：loading 时状态栏提示加载中，就绪后索引变化会让查询自动重跑。 */
  readonly pinyinStatus: PinyinLoadState;
  /** 本次打开面板的会话号；打开结果时带给外层核对。 */
  readonly session: number;
  readonly onClose: () => void;
  readonly onOpenResult: (bookmarkId: string, options: OpenResultOptions) => void;
}

interface SearchRowData {
  readonly id: string;
  readonly displayName: string;
  readonly url: string;
  readonly displayHost: string;
  readonly hostname: string;
  readonly openable: boolean;
  readonly reason: UnopenableReason | null;
  readonly folderPath: string;
}

/** 输入法保护窗口：compositionend 之后 35 ms 内的 Enter / Esc 一律忽略（spec「搜索面板」）。 */
const IME_GUARD_MS = 35;

const EMPTY_RESULT: SearchResult = { ids: [], truncated: false };

/**
 * 搜索面板：原生 `<dialog>` 模态，输入即搜全部书签的标题与域名（含端口），键盘选择、回车打开。
 * 输入法保护：isComposing、keyCode === 229、compositionend 之后 35 ms 内的 Enter / Esc 一律忽略。
 */
export function SearchPanel({
  snapshot,
  index,
  pinyinStatus,
  session,
  onClose,
  onOpenResult,
}: SearchPanelProps): JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const composingRef = useRef(false);
  const compositionEndedAtRef = useRef(-Infinity);

  // 打开时用原生模态 showModal() 让它进入顶层并聚焦输入框；卸载时关闭。
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (!dialog.open) dialog.showModal();
    inputRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  const searchResult = useMemo<SearchResult>(() => {
    if (snapshot === null || index === null) return EMPTY_RESULT;
    return index.search(query);
  }, [snapshot, index, query]);

  const rows = useMemo<readonly SearchRowData[]>(() => {
    if (snapshot === null) return [];
    return searchResult.ids.flatMap((id) => {
      const bookmark = snapshot.bookmark(id);
      if (bookmark === undefined) return [];
      const { classification } = bookmark;
      return [
        {
          id: bookmark.id,
          displayName: bookmark.displayName,
          url: bookmark.url,
          displayHost: classification.displayHost,
          hostname: classification.openable ? classification.hostname : '',
          openable: classification.openable,
          reason: classification.openable ? null : classification.reason,
          folderPath: folderPath(snapshot, bookmark.parentId),
        },
      ];
    });
  }, [snapshot, searchResult]);

  const selectedPosition = rows.length === 0 ? -1 : Math.min(selectedIndex, rows.length - 1);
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
    return `找到 ${rows.length} 条结果`;
  }, [pinyinStatus, query, rows.length, searchResult.truncated]);

  const handleOpen = useCallback(
    (bookmarkId: string, background: boolean) => {
      onOpenResult(bookmarkId, { background, session });
    },
    [onOpenResult, session],
  );

  const isImeProtected = (event: KeyboardEvent<HTMLInputElement>): boolean =>
    event.nativeEvent.isComposing ||
    event.nativeEvent.keyCode === 229 ||
    composingRef.current ||
    performance.now() - compositionEndedAtRef.current < IME_GUARD_MS;

  const isImeProtectedNow = (): boolean =>
    composingRef.current || performance.now() - compositionEndedAtRef.current < IME_GUARD_MS;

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
    if (key === 'ArrowDown') {
      event.preventDefault();
      if (rows.length > 0) setSelectedIndex((selectedPosition + 1) % rows.length);
      return;
    }
    if (key === 'ArrowUp') {
      event.preventDefault();
      if (rows.length > 0) setSelectedIndex((selectedPosition - 1 + rows.length) % rows.length);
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

  // 原生 dialog 默认 Esc 关闭；这里接管，确保输入法组合期间不误关，并统一走 onClose。
  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>): void => {
    event.preventDefault();
    if (isImeProtectedNow()) return;
    onClose();
  };

  const handleDialogClick = (event: MouseEvent<HTMLDialogElement>): void => {
    if (event.target === event.currentTarget) onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="search-panel"
      aria-labelledby="search-panel-title"
      onCancel={handleCancel}
      onClick={handleDialogClick}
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
      </div>
      <div className="search-panel__body">
        <ul ref={listRef} id="search-results" className="search-results" role="listbox" aria-label="搜索结果">
          {rows.map((row, position) => (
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
              selected={position === selectedPosition}
              onOpen={handleOpen}
            />
          ))}
        </ul>
      </div>
      <footer className="search-panel__status">
        <span className="search-panel__status-text" role="status" aria-live="polite">
          {statusText}
        </span>
        <span className="search-panel__hints">{SEARCH_SHORTCUT_HINTS}</span>
      </footer>
    </dialog>
  );
}
