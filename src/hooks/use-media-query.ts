import { useCallback, useSyncExternalStore } from 'react';
import { matchesMediaQuery, subscribeMediaQuery } from '~/src/platform/browser/media-query';

/** 订阅一条媒体查询的满足状态；视口跨过断点时同步重渲染。 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => subscribeMediaQuery(query, () => listener()),
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => matchesMediaQuery(query),
    () => false,
  );
}
