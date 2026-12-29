import { useEffect, useSyncExternalStore } from 'react';
import type { BookmarkSnapshot } from '~/src/domain/snapshot';
import type { PinyinController, PinyinIndexState } from '~/src/search/pinyin-controller';

/**
 * 订阅页面级拼音索引：快照提交时同步给它，返回对外状态（status / revision / layer）。
 * 控制器是页面级单例，加载与否由 `requestLoad()` 的搜索意图触发。
 */
export function usePinyinIndex(
  controller: PinyinController,
  snapshot: BookmarkSnapshot | null,
): PinyinIndexState {
  useEffect(() => {
    controller.setSnapshot(snapshot);
  }, [controller, snapshot]);
  return useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
}
