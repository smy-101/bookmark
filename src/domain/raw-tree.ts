/**
 * Chrome 原始书签树里的一个节点，形状与 `chrome.bookmarks.getTree()` 返回的节点一致（只取用得到的字段）。
 * 书签看 `url`，文件夹看 `children`：Edge 实测两种节点都不写 `type`，所以不依赖它。
 */
export interface RawBookmarkNode {
  readonly id: string;
  readonly title: string;
  readonly url?: string;
  readonly children?: readonly RawBookmarkNode[];
}
