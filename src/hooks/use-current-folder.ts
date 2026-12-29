import { useState } from 'react';
import { readLastFolderId } from '~/src/platform/browser/last-folder';
import { resolveCurrentFolder } from '~/src/domain/current-folder';
import type { BookmarkSnapshot, SnapshotFolder } from '~/src/domain/snapshot';

/**
 * 当前文件夹：新标签页打开时取上次浏览的文件夹；它不存在（被删除、首次）则回退到书签栏。
 * 每次快照提交都重新解析，所以当前文件夹被删除时自动回退（提示在票 04）。
 */
export function useCurrentFolder(snapshot: BookmarkSnapshot | null): SnapshotFolder | null {
  const [rememberedFolderId] = useState(readLastFolderId);
  if (snapshot === null) return null;
  const { folderId } = resolveCurrentFolder(snapshot, rememberedFolderId);
  return folderId === null ? null : (snapshot.folder(folderId) ?? null);
}
