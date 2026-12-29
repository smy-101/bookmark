import type { BookmarkSnapshot } from './snapshot';

export interface CurrentFolderResolution {
  /** 要显示的文件夹；一个根文件夹都没有时为 null（界面显示「暂无书签」）。 */
  readonly folderId: string | null;
  /**
   * 上次浏览、但快照里已经不存在的文件夹 id（被删除了）；首次打开或一切正常时为 null。
   * 界面据此提示「该文件夹已被删除」。
   */
  readonly missingFolderId: string | null;
}

/**
 * 解析当前文件夹：上次浏览的文件夹存在就用它；不存在（首次、被删除）回退到书签栏，
 * 再回退到第一个根。书签栏按定义就是第一个根，所以两者是同一个。
 */
export function resolveCurrentFolder(
  snapshot: BookmarkSnapshot,
  rememberedFolderId: string | null,
): CurrentFolderResolution {
  const firstRootId = snapshot.rootFolderIds[0] ?? null;
  if (rememberedFolderId === null) return { folderId: firstRootId, missingFolderId: null };
  if (snapshot.folder(rememberedFolderId) !== undefined) {
    return { folderId: rememberedFolderId, missingFolderId: null };
  }
  return { folderId: firstRootId, missingFolderId: rememberedFolderId };
}
