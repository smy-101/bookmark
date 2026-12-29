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

/** 侧栏树的可见行：前序遍历，展开的文件夹才接上子文件夹行；`expandedIds` 是最终生效的展开集合。 */
export function sidebarRows(
  snapshot: BookmarkSnapshot,
  expandedIds: ReadonlySet<string>,
  currentFolderId: string | null,
): readonly SidebarRow[] {
  const rows: SidebarRow[] = [];
  const visit = (folderId: string, depth: number): void => {
    const folder = snapshot.folder(folderId);
    if (folder === undefined) return;
    const hasChildren = folder.childFolderIds.length > 0;
    const expanded = hasChildren && expandedIds.has(folder.id);
    rows.push({
      folderId: folder.id,
      displayName: folder.displayName,
      depth,
      hasChildren,
      expanded,
      current: folder.id === currentFolderId,
    });
    if (expanded) {
      for (const childId of folder.childFolderIds) visit(childId, depth + 1);
    }
  };
  for (const rootId of sidebarRootFolderIds(snapshot)) visit(rootId, 1);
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
 * 主视图的分组：第一组是当前文件夹自己的直属书签（没有芯片），
 * 之后每个子文件夹按 Chrome 顺序一组，分组体是它的直属书签 + 更深一层子文件夹芯片。
 */
export function folderGroups(snapshot: BookmarkSnapshot, folderId: string): readonly FolderGroup[] {
  const folder = snapshot.folder(folderId);
  if (folder === undefined) return [];
  const groups: FolderGroup[] = [
    {
      folderId: folder.id,
      displayName: folder.displayName,
      kind: 'direct',
      bookmarks: snapshot.directBookmarks(folder.id),
      chips: [],
    },
  ];
  for (const childId of folder.childFolderIds) {
    const child = snapshot.folder(childId);
    if (child === undefined) continue;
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
