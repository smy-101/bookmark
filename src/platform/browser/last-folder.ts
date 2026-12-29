/**
 * 上次浏览的文件夹：记在 localStorage（spec「偏好与首帧」），只在用户主动切换文件夹时写。
 * 读取失败或没有记录都当作首次打开，返回 null。
 */
const LAST_FOLDER_KEY = 'bookmark-newtab.last-folder';

export function readLastFolderId(): string | null {
  return localStorage.getItem(LAST_FOLDER_KEY);
}
