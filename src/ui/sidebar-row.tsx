import { memo, type JSX, type KeyboardEvent, type MouseEvent } from 'react';
import { ChevronIcon, FolderIcon } from './icons';

export interface SidebarRowProps {
  readonly folderId: string;
  readonly displayName: string;
  readonly depth: number;
  readonly hasChildren: boolean;
  readonly expanded: boolean;
  readonly current: boolean;
  readonly onSelect: (folderId: string) => void;
  readonly onToggle: (folderId: string) => void;
}

/**
 * 侧栏树的一行：文件夹图标 + 显示名 + 展开箭头（有子文件夹时）。
 * 用 memo 包裹且只收原始类型 props + 稳定回调：切换当前文件夹时，没变的行不重渲染。
 */
export const SidebarRow = memo(function SidebarRow({
  folderId,
  displayName,
  depth,
  hasChildren,
  expanded,
  current,
  onSelect,
  onToggle,
}: SidebarRowProps): JSX.Element {
  const handleToggle = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    onToggle(folderId);
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(folderId);
    } else if (event.key === 'ArrowRight' && hasChildren && !expanded) {
      event.preventDefault();
      onToggle(folderId);
    } else if (event.key === 'ArrowLeft' && hasChildren && expanded) {
      event.preventDefault();
      onToggle(folderId);
    }
  };
  return (
    <div
      role="treeitem"
      className={current ? 'tree-row tree-row--current' : 'tree-row'}
      data-folder-id={folderId}
      data-depth={depth}
      aria-level={depth}
      aria-expanded={hasChildren ? expanded : undefined}
      aria-current={current ? 'true' : undefined}
      tabIndex={0}
      onClick={() => onSelect(folderId)}
      onKeyDown={handleKeyDown}
    >
      {hasChildren ? (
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
        <span className="tree-row__toggle tree-row__toggle--empty" aria-hidden="true" />
      )}
      <FolderIcon className="tree-row__icon" />
      <span className="tree-row__name">{displayName}</span>
    </div>
  );
});
