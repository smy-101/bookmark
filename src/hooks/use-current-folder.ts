import { useCallback, useState } from 'react';
import { readLastFolderId, writeLastFolderId } from '~/src/platform/browser/last-folder';
import { resolveCurrentFolder } from '~/src/domain/current-folder';
import type { BookmarkSnapshot, SnapshotFolder } from '~/src/domain/snapshot';

export interface CurrentFolderState {
  /** 要显示的当前文件夹；还没有快照或一个根文件夹都没有时为 null。 */
  readonly folder: SnapshotFolder | null;
  /** 上次浏览但快照里已经不存在的文件夹 id（界面据此弹 toast）；提示关掉后为 null。 */
  readonly missingFolderId: string | null;
  /** 用户主动切换当前文件夹：写 localStorage 作为上次浏览的文件夹。 */
  readonly selectFolder: (folderId: string) => void;
  readonly dismissMissing: () => void;
}

/**
 * 当前文件夹：新标签页打开时取上次浏览的文件夹；它不存在（被删除、首次）则回退到书签栏。
 * 每次快照提交都重新解析，所以当前文件夹被删除时自动回退并报告 missingFolderId。
 * 回退只发生在内存里：localStorage 只在用户主动切换文件夹时写。
 */
export function useCurrentFolder(snapshot: BookmarkSnapshot | null): CurrentFolderState {
  const [rememberedFolderId, setRememberedFolderId] = useState<string | null>(readLastFolderId);
  /** 已经确认（关掉提示）的那次文件夹丢失；同一次丢失不再重复提示。 */
  const [dismissedMissingId, setDismissedMissingId] = useState<string | null>(null);
  const resolution = snapshot === null ? null : resolveCurrentFolder(snapshot, rememberedFolderId);
  const resolvedFolderId = resolution?.folderId ?? null;
  const resolvedMissingId = resolution?.missingFolderId ?? null;
  const missingFolderId =
    resolvedMissingId !== null && resolvedMissingId !== dismissedMissingId ? resolvedMissingId : null;

  const selectFolder = useCallback((folderId: string) => {
    writeLastFolderId(folderId);
    setDismissedMissingId(null);
    setRememberedFolderId(folderId);
  }, []);

  function dismissMissing(): void {
    setDismissedMissingId(resolvedMissingId);
  }

  const folder =
    snapshot === null || resolvedFolderId === null ? null : (snapshot.folder(resolvedFolderId) ?? null);

  return { folder, missingFolderId, selectFolder, dismissMissing };
}
