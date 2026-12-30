import { Fragment, useCallback, useLayoutEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent } from 'react';
import type { BookmarkSnapshot } from '~/src/domain/snapshot';
import { sidebarRows, sidebarTree, type SidebarNode, type SidebarRow as SidebarRowData } from '~/src/domain/navigation';
import { HELP_TITLE } from './help-text';
import { CloseIcon, HelpIcon } from './icons';
import { SidebarRow } from './sidebar-row';

/** 读取中的骨架行数。 */
const SKELETON_ROWS = 4;

interface SidebarProps {
  readonly snapshot: BookmarkSnapshot | null;
  readonly currentFolderId: string | null;
  readonly onSelectFolder: (folderId: string) => void;
  /** 窄屏（≤ 900px）时侧栏是覆盖在主视图上的抽屉，不再占位。 */
  readonly drawer: boolean;
  /** 抽屉是否打开；只在 `drawer` 为真时有意义。 */
  readonly drawerOpen: boolean;
  /** 关闭抽屉（Esc、关闭按钮、点遮罩）。 */
  readonly onCloseDrawer: () => void;
  /** 收起态（只对宽屏的固定侧栏生效）：整块 inert 且不占位。 */
  readonly collapsed: boolean;
  /** 侧栏底部「快捷键与说明」按钮：打开帮助对话框。 */
  readonly onOpenHelp: () => void;
}

/**
 * 侧栏：每个根文件夹一棵树，点一行切换当前文件夹。
 * 展开集合只在内存：生效的展开集合 = 用户手动展开 / 收起的覆盖 + 当前文件夹的祖先（强制展开）+ 默认展开的当前文件夹
 * （当前文件夹可以手动收起，只有严格祖先锁住不能折叠，否则当前行会从树里消失）。
 * 键盘按 ARIA 树的做法：整棵树一个 Tab 停靠点（roving tabindex），↑↓ Home End 移动焦点，→ 展开 / 进子行，
 * ← 收起 / 回父行，Enter 或 Space 进入文件夹。
 * 宽屏时是左侧固定栏（可收起）；窄屏时是抽屉，打开后焦点落在当前文件夹行，Esc 关闭。
 */
export function Sidebar({
  snapshot,
  currentFolderId,
  onSelectFolder,
  drawer,
  drawerOpen,
  onCloseDrawer,
  collapsed,
  onOpenHelp,
}: SidebarProps): JSX.Element {
  // 用户对某个文件夹展开 / 收起的手动覆盖：true = 手动展开，false = 手动收起；没有条目时按默认。
  const [expandedOverrides, setExpandedOverrides] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  // 当前文件夹的严格祖先：强制展开、不能折叠（否则当前行会从侧栏消失）。
  const lockedExpandedIds = useMemo(() => {
    if (snapshot === null || currentFolderId === null) return [];
    return snapshot
      .ancestors(currentFolderId)
      .slice(0, -1)
      .map((folder) => folder.id);
  }, [snapshot, currentFolderId]);

  const expandedIds = useMemo(() => {
    const next = new Set<string>();
    for (const [folderId, expanded] of expandedOverrides) {
      if (expanded) next.add(folderId);
    }
    for (const id of lockedExpandedIds) next.add(id);
    // 当前文件夹默认展开，露出它的直接子文件夹；但用户手动收起后不再强制加回来。
    if (currentFolderId !== null && expandedOverrides.get(currentFolderId) !== false) next.add(currentFolderId);
    return next;
  }, [currentFolderId, expandedOverrides, lockedExpandedIds]);

  const tree = useMemo<readonly SidebarNode[]>(
    () => (snapshot === null ? [] : sidebarTree(snapshot, expandedIds, currentFolderId)),
    [snapshot, expandedIds, currentFolderId],
  );
  const rows = useMemo<readonly SidebarRowData[]>(
    () => (snapshot === null ? [] : sidebarRows(snapshot, expandedIds, currentFolderId)),
    [snapshot, expandedIds, currentFolderId],
  );
  const rowById = useMemo(() => new Map(rows.map((row) => [row.folderId, row])), [rows]);

  // 键盘焦点与 Tab 停靠点：记住「在当前文件夹下」最后一次聚焦的行；切换文件夹后失效，回到当前文件夹行。
  const [focusState, setFocusState] = useState<{ readonly currentId: string | null; readonly focusId: string | null }>({
    currentId: currentFolderId,
    focusId: null,
  });
  const focusedId = focusState.currentId === currentFolderId ? focusState.focusId : null;
  const tabStopId =
    (focusedId !== null && rowById.has(focusedId) ? focusedId : null) ?? currentFolderId ?? rows[0]?.folderId ?? null;

  const treeRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  /** 宽屏收起时整块不占位；抽屉关着时也不可交互。 */
  const hidden = drawer ? !drawerOpen : collapsed;

  // 当前文件夹行滚动到可见：行是按展开集合同步渲染的，切换文件夹当帧就能滚到位。
  useLayoutEffect(() => {
    if (hidden || currentFolderId === null) return;
    const row = treeRef.current?.querySelector(`[data-folder-id="${CSS.escape(currentFolderId)}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [hidden, currentFolderId, rows]);

  // 抽屉打开时把焦点移到当前文件夹行（没有就移到关闭按钮），键盘可以立刻操作。
  useLayoutEffect(() => {
    if (!drawer || !drawerOpen) return;
    const currentTree = treeRef.current;
    const row =
      currentFolderId === null
        ? null
        : currentTree?.querySelector<HTMLElement>(`[data-folder-id="${CSS.escape(currentFolderId)}"]`);
    (row ?? closeRef.current)?.focus();
  }, [drawer, drawerOpen, currentFolderId]);

  const handleToggle = useCallback(
    (folderId: string) => {
      if (lockedExpandedIds.includes(folderId)) return;
      setExpandedOverrides((current) => {
        const explicit = current.get(folderId);
        const isExpanded = explicit ?? (folderId === currentFolderId);
        const next = new Map(current);
        next.set(folderId, !isExpanded);
        return next;
      });
    },
    [currentFolderId, lockedExpandedIds],
  );

  const focusRowInDom = useCallback((folderId: string | null | undefined): void => {
    if (typeof folderId !== 'string') return;
    const row = treeRef.current?.querySelector<HTMLElement>(`[data-folder-id="${CSS.escape(folderId)}"]`);
    row?.focus();
    row?.scrollIntoView({ block: 'nearest' });
  }, []);

  const handleRowFocus = useCallback(
    (folderId: string) => {
      setFocusState({ currentId: currentFolderId, focusId: folderId });
    },
    [currentFolderId],
  );

  const handleRowKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>, folderId: string) => {
      const row = rowById.get(folderId);
      if (row === undefined) return;
      const index = rows.findIndex((candidate) => candidate.folderId === folderId);
      const locked = lockedExpandedIds.includes(folderId);
      switch (event.key) {
        case 'Enter':
        case ' ':
          event.preventDefault();
          onSelectFolder(folderId);
          break;
        case 'ArrowDown':
          event.preventDefault();
          focusRowInDom(rows[index + 1]?.folderId);
          break;
        case 'ArrowUp':
          event.preventDefault();
          focusRowInDom(index > 0 ? rows[index - 1]?.folderId : undefined);
          break;
        case 'Home':
          event.preventDefault();
          focusRowInDom(rows[0]?.folderId);
          break;
        case 'End':
          event.preventDefault();
          focusRowInDom(rows[rows.length - 1]?.folderId);
          break;
        case 'ArrowRight': {
          if (!row.hasChildren) break;
          event.preventDefault();
          if (row.expanded) {
            const next = rows[index + 1];
            if (next !== undefined && next.depth > row.depth) focusRowInDom(next.folderId);
          } else if (!locked) {
            handleToggle(folderId);
          }
          break;
        }
        case 'ArrowLeft': {
          event.preventDefault();
          if (row.hasChildren && row.expanded && !locked) {
            handleToggle(folderId);
          } else if (row.depth > 1) {
            focusRowInDom(snapshot?.folder(folderId)?.parentId);
          }
          break;
        }
        default:
          break;
      }
    },
    [focusRowInDom, handleToggle, lockedExpandedIds, onSelectFolder, rowById, rows, snapshot],
  );

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (!drawerOpen || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onCloseDrawer();
  };

  const renderNodes = (nodes: readonly SidebarNode[]): JSX.Element[] =>
    nodes.map((node) => {
      const { row } = node;
      return (
        <Fragment key={row.folderId}>
          <SidebarRow
            folderId={row.folderId}
            displayName={row.displayName}
            depth={row.depth}
            hasChildren={row.hasChildren}
            expanded={row.expanded}
            current={row.current}
            lockedOpen={lockedExpandedIds.includes(row.folderId)}
            bookmarkCount={snapshot === null ? 0 : snapshot.descendantBookmarkCount(row.folderId)}
            tabStop={row.folderId === tabStopId}
            onSelect={onSelectFolder}
            onToggle={handleToggle}
            onRowKeyDown={handleRowKeyDown}
            onRowFocus={handleRowFocus}
          />
          {node.children.length > 0 ? (
            <div role="group" className="tree-group">
              {renderNodes(node.children)}
            </div>
          ) : null}
        </Fragment>
      );
    });

  const className = ['sidebar', drawer ? 'sidebar--drawer' : '', drawer && drawerOpen ? 'sidebar--drawer-open' : '', collapsed ? 'sidebar--collapsed' : '']
    .filter((name) => name !== '')
    .join(' ');

  return (
    <aside
      id="sidebar"
      className={className}
      inert={hidden}
      role={drawerOpen ? 'dialog' : undefined}
      aria-modal={drawerOpen ? true : undefined}
      aria-label="侧栏"
      onKeyDown={handleKeyDown}
    >
      <div className="sidebar__top">
        <span className="sidebar__title">文件夹</span>
        {drawer ? (
          <button
            ref={closeRef}
            type="button"
            className="sidebar__close"
            aria-label="关闭侧栏"
            title="关闭侧栏"
            onClick={onCloseDrawer}
          >
            <CloseIcon />
          </button>
        ) : null}
      </div>
      {snapshot === null ? (
        // 读取中：几行占位，高度与真实文件夹行一致，加载完成时不跳动。
        <div className="sidebar__tree sidebar__skeleton" aria-hidden="true">
          {Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <div key={i} className="skeleton__row" />
          ))}
        </div>
      ) : (
        <div className="sidebar__tree" role="tree" aria-label="文件夹" ref={treeRef}>
          {renderNodes(tree)}
        </div>
      )}
      <div className="sidebar__footer">
        {snapshot === null ? null : (
          <div className="sidebar__summary">
            <p className="sidebar__summary-line">
              共 {snapshot.allBookmarks().length} 条书签 · {snapshot.folders.size} 个文件夹
            </p>
            <p className="sidebar__summary-line sidebar__hint">
              <kbd className="sidebar__kbd">/</kbd> 搜索书签
            </p>
          </div>
        )}
        <button
          type="button"
          className="sidebar__help"
          aria-haspopup="dialog"
          aria-keyshortcuts="?"
          onClick={onOpenHelp}
        >
          <HelpIcon className="sidebar__help-icon" />
          <span>{HELP_TITLE}</span>
        </button>
      </div>
    </aside>
  );
}
