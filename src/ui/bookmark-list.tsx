import { memo, type JSX } from 'react';
import type { SnapshotBookmark } from '~/src/domain/snapshot';
import { BookmarkCard, type BookmarkCardProps } from './bookmark-card';

/** 把一条书签拆成卡片的原始类型 props：memo 的浅比较才对得上，内容没变的卡片不重渲染。 */
function cardPropsOf(bookmark: SnapshotBookmark): BookmarkCardProps {
  const { classification } = bookmark;
  return {
    displayName: bookmark.displayName,
    url: bookmark.url,
    displayHost: classification.displayHost,
    hostname: classification.openable ? classification.hostname : '',
    openable: classification.openable,
    reason: classification.openable ? null : classification.reason,
  };
}

/** 当前文件夹的直属书签，按 Chrome 顺序排成卡片网格。 */
export const BookmarkList = memo(function BookmarkList({
  bookmarks,
}: {
  readonly bookmarks: readonly SnapshotBookmark[];
}): JSX.Element {
  return (
    <ul className="cards" role="list">
      {bookmarks.map((bookmark) => (
        <BookmarkCard key={bookmark.id} {...cardPropsOf(bookmark)} />
      ))}
    </ul>
  );
});
