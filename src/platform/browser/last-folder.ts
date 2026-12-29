/**
 * 上次浏览的文件夹：记在 localStorage（spec「偏好与首帧」），只在用户主动切换文件夹时写。
 * 没有记录、或存储不可用（被策略禁用、损坏）都当作首次打开，返回 null——读不到不该让整页挂掉。
 */
const LAST_FOLDER_KEY = 'bookmark-newtab.last-folder';

export function readLastFolderId(): string | null {
  try {
    return localStorage.getItem(LAST_FOLDER_KEY);
  } catch {
    return null;
  }
}
