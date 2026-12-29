import type { RawBookmarkNode } from '~/src/domain/raw-tree';

/**
 * 只读适配器能收到的书签变更事件。只用来触发刷新，不带内容：快照每次整体重建，
 * 所以协调器不需要知道具体是哪条书签变了。
 */
export type BookmarkChangeEvent =
  | { readonly type: 'created' }
  | { readonly type: 'changed' }
  | { readonly type: 'removed' }
  | { readonly type: 'moved' }
  | { readonly type: 'reordered' }
  | { readonly type: 'import-began' }
  | { readonly type: 'import-ended' };

/**
 * 同步协调器的输入端口：读整棵书签树、订阅只读事件。
 * `src/platform/chrome/bookmarks.ts` 实现它；Seam 1 测试注入假实现。
 */
export interface BookmarkSource {
  readTree(): Promise<readonly RawBookmarkNode[]>;
  /** 返回取消订阅函数。 */
  subscribe(listener: (event: BookmarkChangeEvent) => void): () => void;
}
