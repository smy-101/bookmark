import { useEffect, useSyncExternalStore } from 'react';
import type { SyncCoordinator, SyncState } from '~/src/sync/coordinator';

/**
 * 订阅同步协调器。协调器是页面级的单例，挂载时 start()（幂等），永不停止——新标签页关掉时随页面一起结束。
 */
export function useBookmarkSync(coordinator: SyncCoordinator): SyncState {
  const state = useSyncExternalStore(coordinator.subscribe, coordinator.getState, coordinator.getState);
  useEffect(() => {
    coordinator.start();
  }, [coordinator]);
  return state;
}
