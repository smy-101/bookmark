import type { BookmarkSnapshot, SnapshotBookmark, SnapshotFolder } from './snapshot';

/** 侧栏树的一行（扁平列表：depth 表示层级，展开集合决定子文件夹行出不出现）。 */
export interface SidebarRow {
  readonly folderId: string;
  readonly displayName: string;
  readonly depth: number;
  readonly hasChildren: boolean;
  readonly expanded: boolean;
  readonly current: boolean;
}

/** 分组体里的芯片：更深一层子文件夹与它共含的书签数。 */
export interface FolderChip {
  readonly id: string;
  readonly displayName: string;
  readonly bookmarkCount: number;
}

/** 主视图的一个分组：第一组是当前文件夹的直属书签，之后每个子文件夹一组。 */
export interface FolderGroup {
  readonly folderId: string;
  readonly displayName: string;
  readonly kind: 'direct' | 'folder';
  readonly bookmarks: readonly SnapshotBookmark[];
  readonly chips: readonly FolderChip[];
}

/** 侧栏要显示的根文件夹：移动设备书签为空时不显示，其余根始终显示（Chrome 顺序）。 */
export function sidebarRootFolderIds(snapshot: BookmarkSnapshot): readonly string[] {
  return snapshot.rootFolderIds.filter((id) => {
    const folder = snapshot.folder(id);
    if (folder === undefined) return false;
    return folder.type !== 'synced' || snapshot.descendantBookmarkCount(id) > 0;
  });
}

/** 侧栏树的一个节点：一行文件夹，加上展开时显示的子节点（子节点渲染在 `role="group"` 里）。 */
export interface SidebarNode {
  readonly row: SidebarRow;
  readonly children: readonly SidebarNode[];
}

/**
 * 侧栏树：前序遍历，展开的文件夹才接上子文件夹节点；`expandedIds` 是最终生效的展开集合。
 * 返回嵌套结构，界面据此给子行包一层 `role="group"`（ARIA 树的要求）。
 */
export function sidebarTree(
  snapshot: BookmarkSnapshot,
  expandedIds: ReadonlySet<string>,
  currentFolderId: string | null,
): readonly SidebarNode[] {
  const visit = (folderId: string, depth: number): SidebarNode | null => {
    const folder = snapshot.folder(folderId);
    if (folder === undefined) return null;
    const hasChildren = folder.childFolderIds.length > 0;
    const expanded = hasChildren && expandedIds.has(folder.id);
    const row: SidebarRow = {
      folderId: folder.id,
      displayName: folder.displayName,
      depth,
      hasChildren,
      expanded,
      current: folder.id === currentFolderId,
    };
    const children = expanded
      ? folder.childFolderIds.flatMap((childId) => {
          const node = visit(childId, depth + 1);
          return node === null ? [] : [node];
        })
      : [];
    return { row, children };
  };
  return sidebarRootFolderIds(snapshot).flatMap((rootId) => {
    const node = visit(rootId, 1);
    return node === null ? [] : [node];
  });
}

/** 侧栏树的可见行（前序遍历的扁平列表）：键盘上下移动、无障碍层级用。 */
export function sidebarRows(
  snapshot: BookmarkSnapshot,
  expandedIds: ReadonlySet<string>,
  currentFolderId: string | null,
): readonly SidebarRow[] {
  const rows: SidebarRow[] = [];
  const flatten = (nodes: readonly SidebarNode[]): void => {
    for (const node of nodes) {
      rows.push(node.row);
      flatten(node.children);
    }
  };
  flatten(sidebarTree(snapshot, expandedIds, currentFolderId));
  return rows;
}

/** 一个文件夹更深一层子文件夹的芯片（不含直属书签组的芯片）。 */
export function folderChips(snapshot: BookmarkSnapshot, folderId: string): readonly FolderChip[] {
  const folder = snapshot.folder(folderId);
  if (folder === undefined) return [];
  return folder.childFolderIds.flatMap((chipId) => {
    const chip = snapshot.folder(chipId);
    return chip === undefined
      ? []
      : [{ id: chip.id, displayName: chip.displayName, bookmarkCount: snapshot.descendantBookmarkCount(chip.id) }];
  });
}

/**
 * 主视图的分组（spec「界面结构：主视图」）：
 * - 第一组是当前文件夹自己的直属书签（界面上没有分组头，标题就是页面 H1）；
 *   它的芯片是「空的子文件夹」——没书签也没子文件夹的文件夹，显示成可点的芯片而不是空分组。
 * - 之后每个非空子文件夹按 Chrome 顺序一组，分组体是它的直属书签 + 更深一层子文件夹芯片。
 */
export function folderGroups(snapshot: BookmarkSnapshot, folderId: string): readonly FolderGroup[] {
  const folder = snapshot.folder(folderId);
  if (folder === undefined) return [];
  const emptySubfolderChips: FolderChip[] = [];
  const groups: FolderGroup[] = [
    {
      folderId: folder.id,
      displayName: folder.displayName,
      kind: 'direct',
      bookmarks: snapshot.directBookmarks(folder.id),
      chips: emptySubfolderChips,
    },
  ];
  for (const childId of folder.childFolderIds) {
    const child = snapshot.folder(childId);
    if (child === undefined) continue;
    if (isEmptyFolder(child)) {
      emptySubfolderChips.push({ id: child.id, displayName: child.displayName, bookmarkCount: 0 });
      continue;
    }
    groups.push({
      folderId: child.id,
      displayName: child.displayName,
      kind: 'folder',
      bookmarks: snapshot.directBookmarks(child.id),
      chips: folderChips(snapshot, child.id),
    });
  }
  return groups;
}

/** 没有直属书签也没有子文件夹的文件夹是空文件夹（界面显示「这个文件夹是空的」）。 */
export function isEmptyFolder(folder: SnapshotFolder): boolean {
  return folder.bookmarkIds.length === 0 && folder.childFolderIds.length === 0;
}

/** 文件夹的完整路径（根到自身，用 ` / ` 连接显示名），用于搜索结果行上的所在文件夹路径标签。 */
export function folderPath(snapshot: BookmarkSnapshot, folderId: string): string {
  return snapshot
    .ancestors(folderId)
    .map((folder) => folder.displayName)
    .join(' / ');
}
