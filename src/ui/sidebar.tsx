import { useCallback, useLayoutEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent } from 'react';
import type { BookmarkSnapshot } from '~/src/domain/snapshot';
import { sidebarRows } from '~/src/domain/navigation';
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
 * 展开集合只在内存：生效的展开集合 = 用户手动展开的集合 + 当前文件夹的祖先（自动展开、离开后自然收回）。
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
  const [manualExpanded, setManualExpanded] = useState<ReadonlySet<string>>(() => new Set());
  // 当前文件夹的祖先（不含当前文件夹自己）：自动展开，离开后自然收回。
  const autoAncestors = useMemo(() => {
    if (snapshot === null || currentFolderId === null) return [];
    return snapshot
      .ancestors(currentFolderId)
      .slice(0, -1)
      .map((folder) => folder.id);
  }, [snapshot, currentFolderId]);

  const expandedIds = useMemo(() => {
    if (autoAncestors.length === 0) return manualExpanded;
    const next = new Set(manualExpanded);
    for (const id of autoAncestors) next.add(id);
    return next;
  }, [manualExpanded, autoAncestors]);

  const rows = useMemo(
    () => (snapshot === null ? [] : sidebarRows(snapshot, expandedIds, currentFolderId)),
    [snapshot, expandedIds, currentFolderId],
  );

  const treeRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  /** 宽屏收起时整块不占位；抽屉关着时也不可交互。 */
  const hidden = drawer ? !drawerOpen : collapsed;

  // 当前文件夹行滚动到可见：行是按展开集合同步渲染的，切换文件夹当帧就能滚到位。
  useLayoutEffect(() => {
    if (hidden || currentFolderId === null) return;
    const row = treeRef.current?.querySelector(`[data-folder-id="${CSS.escape(currentFolderId)}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [hidden, currentFolderId]);

  // 抽屉打开时把焦点移到当前文件夹行（没有就移到关闭按钮），键盘可以立刻操作。
  useLayoutEffect(() => {
    if (!drawer || !drawerOpen) return;
    const tree = treeRef.current;
    const row =
      currentFolderId === null
        ? null
        : tree?.querySelector<HTMLElement>(`[data-folder-id="${CSS.escape(currentFolderId)}"]`);
    (row ?? closeRef.current)?.focus();
  }, [drawer, drawerOpen, currentFolderId]);

  const handleToggle = useCallback((folderId: string) => {
    setManualExpanded((current) => {
      const next = new Set(current);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (!drawerOpen || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onCloseDrawer();
  };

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
        <div className="sidebar__brand">书签新标签页</div>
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
          {rows.map((row) => (
            <SidebarRow
              key={row.folderId}
              folderId={row.folderId}
              displayName={row.displayName}
              depth={row.depth}
              hasChildren={row.hasChildren}
              expanded={row.expanded}
              current={row.current}
              lockedOpen={autoAncestors.includes(row.folderId)}
              onSelect={onSelectFolder}
              onToggle={handleToggle}
            />
          ))}
        </div>
      )}
      <div className="sidebar__footer">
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
