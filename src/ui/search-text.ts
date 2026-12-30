/** 工具栏搜索入口与搜索面板输入框的占位文案（spec「界面结构：工具栏」）。 */
export const SEARCH_PLACEHOLDER = '搜索书签、拼音、域名…';

/** 搜索面板状态栏右侧的快捷键提示：每组是按键与说明。 */
export const SEARCH_SHORTCUT_HINTS: readonly { readonly keys: readonly string[]; readonly text: string }[] = [
  { keys: ['↑', '↓'], text: '选择' },
  { keys: ['Enter'], text: '打开' },
  { keys: ['Ctrl/⌘+Enter'], text: '后台打开' },
  { keys: ['Esc'], text: '关闭' },
];

/** 拼音索引加载期间状态栏的提示（spec「搜索面板」）。 */
export const PINYIN_LOADING_TEXT = '拼音索引加载中…';

/** 没有结果时面板正文里的标题：带上用户输入的词。 */
export function noMatchTitle(query: string): string {
  return `没有找到「${query.trim()}」`;
}

/** 没有结果时的一句建议。 */
export const NO_MATCH_HINT = '换个词试试：标题里的字、拼音全拼或首字母、域名都可以';
