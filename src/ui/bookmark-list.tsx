import { memo } from 'react';
import { displayHost } from '~/src/domain/url';
import type { SnapshotBookmark } from '~/src/domain/snapshot';

/** 一条书签的朴素行：标题 + 域名。卡片样式和可打开链接在票 03。 */
export const BookmarkRow = memo(function BookmarkRow({ bookmark }: { readonly bookmark: SnapshotBookmark }) {
  return (
    <li className="row">
      <span className="row__title">{bookmark.displayName}</span>
      <span className="row__host">{displayHost(bookmark.url)}</span>
    </li>
  );
});

export const BookmarkList = memo(function BookmarkList({
  bookmarks,
}: {
  readonly bookmarks: readonly SnapshotBookmark[];
}) {
  return (
    <ul className="list" role="list">
      {bookmarks.map((bookmark) => (
        <BookmarkRow key={bookmark.id} bookmark={bookmark} />
      ))}
    </ul>
  );
});
