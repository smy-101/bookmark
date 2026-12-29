import { memo, type JSX } from 'react';
import type { BookmarkSnapshot } from '~/src/domain/snapshot';
import type { FolderChip } from '~/src/domain/navigation';
import { BookmarkList } from './bookmark-list';
import { ChevronIcon, FolderIcon } from './icons';

export interface FolderGroupSectionProps {
  readonly snapshot: BookmarkSnapshot;
  readonly folderId: string;
  /** 第一组（当前文件夹的直属书签）没有芯片；子文件夹分组带更深一层子文件夹芯片。 */
  readonly isDirect: boolean;
  readonly collapsed: boolean;
  readonly onToggle: (folderId: string) => void;
  readonly onEnterFolder: (folderId: string) => void;
}

function chipsOf(snapshot: BookmarkSnapshot, folderId: string): readonly FolderChip[] {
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
 * 主视图的一个分组：分组头是文件夹图标、名称、直属书签数、折叠按钮；
 * 分组体是直属书签卡片 + 更深一层子文件夹芯片。折叠状态由外面存，默认展开。
 * 用 memo 包裹：折叠别的分组或切换当前文件夹时，内容没变的分组不重渲染（snapshot 引用稳定）。
 */
export const FolderGroupSection = memo(function FolderGroupSection({
  snapshot,
  folderId,
  isDirect,
  collapsed,
  onToggle,
  onEnterFolder,
}: FolderGroupSectionProps): JSX.Element | null {
  const folder = snapshot.folder(folderId);
  if (folder === undefined) return null;
  const bookmarks = snapshot.directBookmarks(folderId);
  const chips = isDirect ? [] : chipsOf(snapshot, folderId);
  const titleId = `group-title-${folderId}`;
  const bodyId = `group-body-${folderId}`;
  return (
    <section
      className={collapsed ? 'group group--collapsed' : 'group'}
      data-folder-id={folderId}
      data-kind={isDirect ? 'direct' : 'folder'}
      aria-labelledby={titleId}
    >
      <header className="group__header">
        <FolderIcon className="group__icon" />
        <h2 className="group__title" id={titleId}>
          {folder.displayName}
        </h2>
        <span className="group__count" aria-label={`${bookmarks.length} 个直属书签`}>
          {bookmarks.length}
        </span>
        <button
          type="button"
          className="group__toggle"
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          aria-label={collapsed ? `展开${folder.displayName}` : `收起${folder.displayName}`}
          onClick={() => onToggle(folderId)}
        >
          <ChevronIcon className={collapsed ? 'chevron' : 'chevron chevron--expanded'} />
        </button>
      </header>
      {collapsed ? null : (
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
                  aria-label={`${chip.displayName}，共 ${chip.bookmarkCount} 个书签`}
                  onClick={() => onEnterFolder(chip.id)}
                >
                  <FolderIcon className="chip__icon" />
                  <span className="chip__name">{chip.displayName}</span>
                  <span className="chip__count">{chip.bookmarkCount}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
});
