import { memo, type JSX } from 'react';
import type { ThemePreference, ViewPreference } from '~/src/domain/preferences';
import type { RefObject } from 'react';
import { AppearanceMenu } from './appearance-menu';
import { GridIcon, ListIcon, SearchIcon, SidebarIcon } from './icons';
import { SEARCH_PLACEHOLDER } from './search-text';

interface ToolbarProps {
  readonly sidebarCollapsed: boolean;
  /** 窄屏时侧栏是抽屉：开关按钮控制抽屉的开关（不写偏好）。 */
  readonly narrow: boolean;
  readonly drawerOpen: boolean;
  readonly toggleRef: RefObject<HTMLButtonElement | null>;
  readonly view: ViewPreference;
  readonly theme: ThemePreference;
  readonly appearanceMenuOpen: boolean;
  readonly onToggleSidebar: () => void;
  readonly onOpenSearch: () => void;
  /** 搜索意图（悬停或聚焦搜索入口）：触发拼音库按需加载。 */
  readonly onSearchIntent: () => void;
  readonly onSelectView: (view: ViewPreference) => void;
  readonly onSelectTheme: (theme: ThemePreference) => void;
  readonly onAppearanceMenuOpenChange: (open: boolean) => void;
}

/** 工具栏：侧栏开关、搜索入口、视图切换（网格 / 列表，aria-pressed）、外观菜单。 */
export const Toolbar = memo(function Toolbar({
  sidebarCollapsed,
  narrow,
  drawerOpen,
  toggleRef,
  view,
  theme,
  appearanceMenuOpen,
  onToggleSidebar,
  onOpenSearch,
  onSearchIntent,
  onSelectView,
  onSelectTheme,
  onAppearanceMenuOpenChange,
}: ToolbarProps): JSX.Element {
  const sidebarExpanded = narrow ? drawerOpen : !sidebarCollapsed;
  const sidebarLabel = narrow
    ? drawerOpen
      ? '关闭侧栏'
      : '打开侧栏'
    : sidebarCollapsed
      ? '展开侧栏'
      : '收起侧栏';
  return (
    <header className="toolbar">
      <button
        ref={toggleRef}
        type="button"
        className="toolbar__button toolbar__sidebar-toggle"
        aria-label={sidebarLabel}
        title={sidebarLabel}
        aria-controls="sidebar"
        aria-expanded={sidebarExpanded}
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
      <div className="toolbar__actions">
        <div className="toolbar__views" role="group" aria-label="视图">
          <button
            type="button"
            className={
              view === 'grid'
                ? 'toolbar__button toolbar__view-option toolbar__view-option--active'
                : 'toolbar__button toolbar__view-option'
            }
            data-view="grid"
            aria-label="网格视图"
            title="网格视图"
            aria-pressed={view === 'grid'}
            onClick={() => onSelectView('grid')}
          >
            <GridIcon />
          </button>
          <button
            type="button"
            className={
              view === 'list'
                ? 'toolbar__button toolbar__view-option toolbar__view-option--active'
                : 'toolbar__button toolbar__view-option'
            }
            data-view="list"
            aria-label="列表视图"
            title="列表视图"
            aria-pressed={view === 'list'}
            onClick={() => onSelectView('list')}
          >
            <ListIcon />
          </button>
        </div>
        <AppearanceMenu
          theme={theme}
          open={appearanceMenuOpen}
          onOpenChange={onAppearanceMenuOpenChange}
          onSelectTheme={onSelectTheme}
        />
      </div>
    </header>
  );
});
