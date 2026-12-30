import { useCallback, useState } from 'react';

export interface SidebarDrawer {
  /** 抽屉是否打开：只在窄屏有意义，视口变宽后自动算作关闭。 */
  readonly open: boolean;
  readonly toggle: () => void;
  readonly close: () => void;
}

/**
 * 侧栏抽屉的打开状态（窄屏时侧栏是覆盖在主视图上的抽屉，不写入偏好）。
 * 状态里记着打开时的宽窄：视口跨过断点后旧状态自然失效，回到窄屏时不会自己弹出来。
 */
export function useSidebarDrawer(narrow: boolean): SidebarDrawer {
  const [state, setState] = useState<{ readonly narrow: boolean; readonly open: boolean }>({
    narrow: false,
    open: false,
  });
  const open = state.narrow === narrow && state.open;
  const toggle = useCallback(() => {
    setState({ narrow, open: !open });
  }, [narrow, open]);
  const close = useCallback(() => {
    setState({ narrow, open: false });
  }, [narrow]);
  return { open, toggle, close };
}
