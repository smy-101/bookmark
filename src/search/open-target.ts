import type { BookmarkSnapshot, SnapshotBookmark } from '~/src/domain/snapshot';

/** 一条打开搜索结果的请求：会话号是打开面板时分配的，bookmarkId 是搜索结果携带的书签 id。 */
export interface OpenResultRequest {
  readonly session: number;
  readonly bookmarkId: string;
}

/**
 * 打开搜索结果前的核对（spec「搜索面板」会话隔离）：
 * - 会话号必须仍是当前会话（面板关闭或重新打开后，旧会话的请求过期）；
 * - 书签 id 必须仍存在于当前快照里；
 * - 必须是可打开书签（不可打开书签只能展示、不能打开，ADR-0001 / AGENTS.md）。
 * 任一不满足就返回 null：过期请求不打开任何东西。
 */
export function resolveOpenTarget(
  snapshot: BookmarkSnapshot | null,
  currentSession: number | null,
  request: OpenResultRequest,
): SnapshotBookmark | null {
  if (snapshot === null || currentSession === null || request.session !== currentSession) return null;
  const bookmark = snapshot.bookmark(request.bookmarkId);
  if (bookmark === undefined || !bookmark.classification.openable) return null;
  return bookmark;
}
