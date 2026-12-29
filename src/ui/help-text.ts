/** 帮助对话框的静态文案（spec「界面结构：帮助对话框」「快捷键」）。 */
export interface HelpShortcut {
  readonly keys: readonly string[];
  readonly description: string;
}

export const HELP_TITLE = '快捷键与说明';

export const HELP_SHORTCUTS: readonly HelpShortcut[] = [
  { keys: ['/'], description: '打开搜索面板' },
  { keys: ['↑', '↓'], description: '在搜索结果中移动' },
  { keys: ['Enter'], description: '在新标签页打开选中的结果' },
  {
    keys: ['Ctrl/⌘+Enter', '中键'],
    description: '后台打开选中的结果，搜索面板不关；中键或 Ctrl/⌘ 点击卡片同样后台打开',
  },
  { keys: ['['], description: '收起或展开侧栏' },
  { keys: ['Esc'], description: '关闭当前打开的菜单或对话框' },
  { keys: ['?'], description: '打开快捷键与说明' },
];

export const HELP_RULES: readonly string[] = [
  '只读：扩展只读取 Chrome 书签，永不修改书签。',
  '纯本地、不联网：不加载任何远程资源，网站图标只从 Chrome 本机缓存读取。',
  '不可打开书签：地址不是 HTTP(S) 的书签（如 chrome:// 内部页面、本地文件、javascript: 链接）只能查看，不能打开。',
  '新标签页打开时焦点在地址栏：先按一次 Tab 或点击页面，快捷键才会生效。',
];
