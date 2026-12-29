import { memo, type JSX } from 'react';
import type { SnapshotBookmark } from '~/src/domain/snapshot';
import { BookmarkCard } from './bookmark-card';
import { bookmarkViewOf } from './bookmark-view';

/** 当前文件夹的直属书签，按 Chrome 顺序排成卡片网格。 */
export const BookmarkList = memo(function BookmarkList({
  bookmarks,
}: {
  readonly bookmarks: readonly SnapshotBookmark[];
}): JSX.Element {
  return (
    <ul className="cards" role="list">
      {bookmarks.map((bookmark) => (
        <BookmarkCard key={bookmark.id} {...bookmarkViewOf(bookmark)} />
      ))}
    </ul>
  );
});
