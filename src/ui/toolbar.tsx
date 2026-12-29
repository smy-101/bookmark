import { memo, type JSX } from 'react';
import { SearchIcon, SidebarIcon } from './icons';
import { SEARCH_PLACEHOLDER } from './search-text';

interface ToolbarProps {
  readonly sidebarCollapsed: boolean;
  readonly onToggleSidebar: () => void;
  readonly onOpenSearch: () => void;
  /** 搜索意图（悬停或聚焦搜索入口）：触发拼音库按需加载。 */
  readonly onSearchIntent: () => void;
}

/** 工具栏：侧栏开关、搜索入口（视图与外观在票 07）。 */
export const Toolbar = memo(function Toolbar({
  sidebarCollapsed,
  onToggleSidebar,
  onOpenSearch,
  onSearchIntent,
}: ToolbarProps): JSX.Element {
  const label = sidebarCollapsed ? '展开侧栏' : '收起侧栏';
  return (
    <header className="toolbar">
      <button
        type="button"
        className="toolbar__button toolbar__sidebar-toggle"
        aria-label={label}
        title={label}
        onClick={onToggleSidebar}
      >
        <SidebarIcon />
      </button>
      <button
        type="button"
        className="toolbar__search"
        aria-label="搜索书签"
        aria-haspopup="dialog"
        aria-keyshortcuts="/"
        onPointerEnter={onSearchIntent}
        onFocus={onSearchIntent}
        onClick={onOpenSearch}
      >
        <SearchIcon className="toolbar__search-icon" />
        <span className="toolbar__search-placeholder">{SEARCH_PLACEHOLDER}</span>
        <kbd className="toolbar__search-key">/</kbd>
      </button>
    </header>
  );
});
