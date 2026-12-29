import { memo, type JSX } from 'react';
import { SidebarIcon } from './icons';

interface ToolbarProps {
  readonly sidebarCollapsed: boolean;
  readonly onToggleSidebar: () => void;
}

/** 工具栏：目前只有侧栏开关（搜索入口在票 05，视图与外观在票 07）。 */
export const Toolbar = memo(function Toolbar({ sidebarCollapsed, onToggleSidebar }: ToolbarProps): JSX.Element {
  const label = sidebarCollapsed ? '展开侧栏' : '收起侧栏';
  return (
    <header className="toolbar">
      <button
        type="button"
        className="toolbar__button toolbar__sidebar-toggle"
        aria-label={label}
        title={label}
        aria-pressed={sidebarCollapsed}
        onClick={onToggleSidebar}
      >
        <SidebarIcon />
      </button>
    </header>
  );
});
