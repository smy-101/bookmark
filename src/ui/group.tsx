import { memo, type JSX } from 'react';
import type { BookmarkSnapshot } from '~/src/domain/snapshot';
import type { FolderChip } from '~/src/domain/navigation';
import { BookmarkList } from './bookmark-list';
import { ChevronIcon, FolderIcon } from './icons';

export interface FolderGroupSectionProps {
  readonly snapshot: BookmarkSnapshot;
  readonly folderId: string;
  readonly kind: 'direct' | 'folder';
  /** 分组体里的芯片：子文件夹组是更深一层子文件夹；直属组是空的子文件夹。 */
  readonly chips: readonly FolderChip[];
  readonly collapsed: boolean;
  /** 直属组没有分组头，用当前文件夹标题（H1）做无障碍名称。 */
  readonly labelledBy: string;
  readonly onToggle: (groupKey: string) => void;
  readonly onEnterFolder: (folderId: string) => void;
}

/**
 * 主视图的一个分组（spec「界面结构：主视图」）：
 * - 直属书签组（kind === 'direct'）没有分组头：标题就是页面 H1，书签直接跟在其后；
 *   空的子文件夹显示成可点的芯片。
 * - 子文件夹组（kind === 'folder'）的分组头整行可点进入该文件夹，最右侧的按钮单独负责折叠 / 展开。
 * 用 memo 包裹：折叠别的分组或切换当前文件夹时，内容没变的分组不重渲染（snapshot 引用稳定）。
 */
export const FolderGroupSection = memo(function FolderGroupSection({
  snapshot,
  folderId,
  kind,
  chips,
  collapsed,
  labelledBy,
  onToggle,
  onEnterFolder,
}: FolderGroupSectionProps): JSX.Element | null {
  const folder = snapshot.folder(folderId);
  if (folder === undefined) return null;
  const bookmarks = snapshot.directBookmarks(folderId);
  const isDirect = kind === 'direct';
  if (isDirect && bookmarks.length === 0 && chips.length === 0) return null;
  const groupKey = `${kind}:${folderId}`;
  const titleId = `group-title-${groupKey}`;
  const bodyId = `group-body-${groupKey}`;
  const collapsedNow = collapsed && !isDirect;
  return (
    <section
      className={collapsedNow ? 'group group--collapsed' : 'group'}
      data-folder-id={folderId}
      data-kind={kind}
      aria-labelledby={isDirect ? labelledBy : titleId}
    >
      {isDirect ? null : (
        <header className="group__header">
          <h2 className="group__title" id={titleId}>
            <button
              type="button"
              className="group__enter"
              aria-label={`进入文件夹 ${folder.displayName}，${bookmarks.length} 个直属书签`}
              onClick={() => onEnterFolder(folderId)}
            >
              <FolderIcon className="group__icon" />
              <span className="group__name">{folder.displayName}</span>
              <span className="group__count" aria-hidden="true">
                {bookmarks.length}
              </span>
            </button>
          </h2>
          <button
            type="button"
            className="group__toggle"
            aria-expanded={!collapsedNow}
            aria-controls={collapsedNow ? undefined : bodyId}
            aria-label={collapsedNow ? `展开${folder.displayName}` : `收起${folder.displayName}`}
            onClick={() => onToggle(groupKey)}
          >
            <ChevronIcon className={collapsedNow ? 'chevron' : 'chevron chevron--expanded'} />
          </button>
        </header>
      )}
      {collapsedNow ? null : (
        <div className="group__body" id={bodyId}>
          {bookmarks.length > 0 ? <BookmarkList bookmarks={bookmarks} /> : null}
          {chips.length > 0 ? (
            <div className="chips">
              {chips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  className="chip"
                  data-folder-id={chip.id}
                  aria-label={
                    chip.bookmarkCount === 0
                      ? `${chip.displayName}，空文件夹`
                      : `${chip.displayName}，共 ${chip.bookmarkCount} 个书签`
                  }
                  onClick={() => onEnterFolder(chip.id)}
                >
                  <FolderIcon className="chip__icon" />
                  <span className="chip__name">{chip.displayName}</span>
                  <span className="chip__count">{chip.bookmarkCount === 0 ? '空' : chip.bookmarkCount}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
});
