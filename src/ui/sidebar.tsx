import { useCallback, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { BookmarkSnapshot } from '~/src/domain/snapshot';
import { sidebarRows } from '~/src/domain/navigation';
import { SidebarRow } from './sidebar-row';

interface SidebarProps {
  readonly snapshot: BookmarkSnapshot | null;
  readonly currentFolderId: string | null;
  readonly onSelectFolder: (folderId: string) => void;
  /** 收起时整块 inert（本票只做内存态，持久化与 `[` 键在票 07）。 */
  readonly collapsed: boolean;
}

const AUTO_KEY_SEPARATOR = '\u0000';

/**
 * 侧栏：每个根文件夹一棵树，点一行切换当前文件夹。
 * 展开集合只在内存：生效的展开集合 = 用户手动展开的集合 + 当前文件夹的祖先（自动展开、离开后自然收回）。
 */
export function Sidebar({ snapshot, currentFolderId, onSelectFolder, collapsed }: SidebarProps): JSX.Element {
  const [manualExpanded, setManualExpanded] = useState<ReadonlySet<string>>(() => new Set());
  // 祖先的 id 拼成键：切换文件夹时键才变，当前文件夹的祖先自动展开、离开后自动收回。
  const autoAncestorsKey = useMemo(() => {
    if (snapshot === null || currentFolderId === null) return '';
    return snapshot
      .ancestors(currentFolderId)
      .slice(0, -1)
      .map((folder) => folder.id)
      .join(AUTO_KEY_SEPARATOR);
  }, [snapshot, currentFolderId]);

  const expandedIds = useMemo(() => {
    if (autoAncestorsKey === '') return manualExpanded;
    const next = new Set(manualExpanded);
    for (const id of autoAncestorsKey.split(AUTO_KEY_SEPARATOR)) next.add(id);
    return next;
  }, [manualExpanded, autoAncestorsKey]);

  const rows = useMemo(
    () => (snapshot === null ? [] : sidebarRows(snapshot, expandedIds, currentFolderId)),
    [snapshot, expandedIds, currentFolderId],
  );

  const treeRef = useRef<HTMLDivElement>(null);
  // 当前文件夹行滚动到可见：要等祖先的子行按展开集合渲染出来之后再滚。
  useLayoutEffect(() => {
    if (collapsed || currentFolderId === null) return;
    const row = treeRef.current?.querySelector(`[data-folder-id="${CSS.escape(currentFolderId)}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [collapsed, currentFolderId, expandedIds, snapshot]);

  const handleToggle = useCallback((folderId: string) => {
    setManualExpanded((current) => {
      const next = new Set(current);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  }, []);

  return (
    <aside className={collapsed ? 'sidebar sidebar--collapsed' : 'sidebar'} inert={collapsed} aria-label="侧栏">
      <div className="sidebar__brand">书签新标签页</div>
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
            onSelect={onSelectFolder}
            onToggle={handleToggle}
          />
        ))}
      </div>
    </aside>
  );
}
