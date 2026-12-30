import { memo, type JSX, type KeyboardEvent, type MouseEvent } from 'react';
import { ChevronIcon, FolderIcon } from './icons';

export interface SidebarRowProps {
  readonly folderId: string;
  readonly displayName: string;
  readonly depth: number;
  readonly hasChildren: boolean;
  readonly expanded: boolean;
  readonly current: boolean;
  /** 当前文件夹的严格祖先：强制展开，不能折叠（否则当前行会从侧栏消失）；当前文件夹自身可手动折叠。 */
  readonly lockedOpen: boolean;
  /** 该文件夹的后代书签总数（含子文件夹），与主视图分组计数口径一致。 */
  readonly bookmarkCount: number;
  /** 这一行是不是树里的 Tab 停靠点（roving tabindex：整棵树只有一个 Tab 停靠点）。 */
  readonly tabStop: boolean;
  readonly onSelect: (folderId: string) => void;
  readonly onToggle: (folderId: string) => void;
  /** 行本身的按键（Enter / Space / 方向键 / Home / End），由侧栏统一处理。 */
  readonly onRowKeyDown: (event: KeyboardEvent<HTMLDivElement>, folderId: string) => void;
  /** 这一行拿到焦点：把树的 Tab 停靠点移到它上面。 */
  readonly onRowFocus: (folderId: string) => void;
}

/**
 * 侧栏树的一行：文件夹图标 + 显示名 + 展开箭头（有子文件夹时）。
 * 用 memo 包裹且只收原始类型 props + 稳定回调：切换当前文件夹时，没变的行不重渲染。
 * 缩进由外层的 \`role="group"\` 容器负责（每深一层缩进 16px）。
 */
export const SidebarRow = memo(function SidebarRow({
  folderId,
  displayName,
  depth,
  hasChildren,
  expanded,
  current,
  lockedOpen,
  bookmarkCount,
  tabStop,
  onSelect,
  onToggle,
  onRowKeyDown,
  onRowFocus,
}: SidebarRowProps): JSX.Element {
  const canToggle = hasChildren && !lockedOpen;
  const handleToggle = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    onToggle(folderId);
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    // 只处理行本身的按键：展开按钮上的 Enter / Space 由按钮自己触发折叠。
    if (event.target !== event.currentTarget) return;
    onRowKeyDown(event, folderId);
  };
  return (
    <div
      role="treeitem"
      className={current ? 'tree-row tree-row--current' : 'tree-row'}
      data-folder-id={folderId}
      aria-level={depth}
      aria-expanded={hasChildren ? expanded : undefined}
      aria-current={current ? 'true' : undefined}
      tabIndex={tabStop ? 0 : -1}
      onClick={() => onSelect(folderId)}
      onKeyDown={handleKeyDown}
      onFocus={() => onRowFocus(folderId)}
    >
      {canToggle ? (
        <button
          type="button"
          className="tree-row__toggle"
          aria-label={expanded ? `收起${displayName}` : `展开${displayName}`}
          tabIndex={-1}
          onClick={handleToggle}
        >
          <ChevronIcon className={expanded ? 'chevron chevron--expanded' : 'chevron'} />
        </button>
      ) : (
        <span
          className={hasChildren ? 'tree-row__toggle tree-row__toggle--static' : 'tree-row__toggle tree-row__toggle--empty'}
          aria-hidden="true"
        >
          {hasChildren ? <ChevronIcon className={expanded ? 'chevron chevron--expanded' : 'chevron'} /> : null}
        </span>
      )}
      <FolderIcon className="tree-row__icon" />
      <span className="tree-row__name">{displayName}</span>
      <span className="tree-row__count">{bookmarkCount}</span>
    </div>
  );
});
