/**
 * 书签只读适配器（ADR-0001）：全仓库唯一允许引用 `chrome.bookmarks` 的模块（ESLint 守卫只对本文件放行，
 * 适配器内禁止 create / update / move / remove / removeTree / import）。
 * 只暴露两件事：读整棵树、订阅只读事件。签名是普通函数，`bookmarkSource` 直接喂给同步协调器。
 */
import type { RawBookmarkNode } from '~/src/domain/raw-tree';
import type { BookmarkChangeEvent, BookmarkSource } from '~/src/sync/bookmark-source';

/** 读整棵书签树。Chrome 节点的形状兼容 RawBookmarkNode；Edge 不写 type，按 url / children 区分。 */
export function readBookmarkTree(): Promise<readonly RawBookmarkNode[]> {
  return chrome.bookmarks.getTree();
}

/** 只用到 chrome.events.Event 的加 / 减监听，不写类型查询，免得在适配器里碰 chrome.bookmarks.* 类型。 */
interface SubscribableEvent {
  addListener(callback: () => void): void;
  removeListener(callback: () => void): void;
}

function listen(event: SubscribableEvent, handler: () => void): () => void {
  event.addListener(handler);
  return () => {
    event.removeListener(handler);
  };
}

/**
 * 订阅书签的只读事件：创建、修改、删除、移动、子项重排、导入开始、导入结束。
 * 事件内容一律不带出去，协调器每次都重读整棵树。返回取消订阅函数（一次退掉全部监听）。
 */
export function subscribeToBookmarkChanges(listener: (event: BookmarkChangeEvent) => void): () => void {
  const subscriptions = [
    listen(chrome.bookmarks.onCreated, () => listener({ type: 'created' })),
    listen(chrome.bookmarks.onChanged, () => listener({ type: 'changed' })),
    listen(chrome.bookmarks.onRemoved, () => listener({ type: 'removed' })),
    listen(chrome.bookmarks.onMoved, () => listener({ type: 'moved' })),
    listen(chrome.bookmarks.onChildrenReordered, () => listener({ type: 'reordered' })),
    listen(chrome.bookmarks.onImportBegan, () => listener({ type: 'import-began' })),
    listen(chrome.bookmarks.onImportEnded, () => listener({ type: 'import-ended' })),
  ];
  return () => {
    for (const unsubscribe of subscriptions) unsubscribe();
  };
}

/** 给同步协调器用的书签来源。 */
export const bookmarkSource: BookmarkSource = {
  readTree: readBookmarkTree,
  subscribe: subscribeToBookmarkChanges,
};
