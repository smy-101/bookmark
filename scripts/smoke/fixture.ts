/**
 * 冒烟夹具：一份固定的 Chrome 书签，预置进专用 profile 的 `Default/Bookmarks`。
 * 覆盖 spec 要求的四类：中文标题、多级文件夹、带端口地址、不可打开书签。
 * 后续每张票的冒烟断言都以这份夹具为准；要改就改这里，断言跟着改。
 */
export interface FixtureBookmark {
  type: 'url';
  title: string;
  url: string;
}

export interface FixtureFolder {
  type: 'folder';
  title: string;
  children: readonly FixtureNode[];
}

export type FixtureNode = FixtureBookmark | FixtureFolder;

export interface FixtureRoots {
  bookmark_bar: FixtureFolder;
  other: FixtureFolder;
  synced: FixtureFolder;
}

export const BOOKMARK_FIXTURE: FixtureRoots = {
  bookmark_bar: {
    type: 'folder',
    title: '书签栏',
    children: [
      { type: 'url', title: '小红书', url: 'https://www.xiaohongshu.com/' },
      { type: 'url', title: '哔哩哔哩', url: 'https://www.bilibili.com/' },
      { type: 'url', title: '腾讯云 API 文档', url: 'https://cloud.tencent.com/document/product' },
      // 无标题书签：卡片标题显示「无标题」，副标题显示域名
      { type: 'url', title: '', url: 'https://example.com/' },
      // 不可打开：内部页面（另一类不可打开书签在子文件夹里）
      { type: 'url', title: '书签管理器', url: 'chrome://bookmarks/' },
      {
        type: 'folder',
        title: '工作',
        children: [
          { type: 'url', title: '内网 GitLab', url: 'http://gitlab.internal:8080/' },
          { type: 'url', title: 'Jenkins', url: 'http://192.168.1.10:8080/job/build' },
          // 不可打开：本地文件
          { type: 'url', title: '本地说明', url: 'file:///D:/notes/readme.html' },
        ],
      },
      {
        type: 'folder',
        title: '工具',
        children: [
          { type: 'url', title: 'GitHub', url: 'https://github.com/' },
          {
            type: 'folder',
            title: '前端',
            children: [
              { type: 'url', title: 'Vite', url: 'https://vite.dev/' },
              // 不可打开：带账号密码的地址
              { type: 'url', title: '带密码的地址', url: 'https://user:{{PASSWORD_8qv3hgxw}}@example.com/' },
            ],
          },
        ],
      },
    ],
  },
  other: {
    type: 'folder',
    title: '其他书签',
    children: [
      { type: 'url', title: 'MDN', url: 'https://developer.mozilla.org/zh-CN/' },
      // 无标题书签
      { type: 'url', title: '', url: 'https://example.com/' },
    ],
  },
  synced: { type: 'folder', title: '移动设备书签', children: [] },
};

/** 某个文件夹的直属书签（保持夹具顺序，即 Chrome 顺序）。 */
export function directBookmarks(folder: FixtureFolder): ReadonlyArray<{ title: string; url: string }> {
  return folder.children
    .filter((node): node is FixtureBookmark => node.type === 'url')
    .map(({ title, url }) => ({ title, url }));
}

/**
 * 票 02 / 03 冒烟的期望值：书签栏的直属书签卡片，顺序即 Chrome 顺序。
 * 标题、域名、原因、首字母占位都是独立写死的字面量，不从被测代码算出来。
 */
export interface ExpectedCard {
  readonly title: string;
  readonly host: string;
  readonly openable: boolean;
  /** 书签原始地址：可打开时是 `<a href>`，不可打开时只是原始地址。 */
  readonly url: string;
  /** 不可打开的原因（仅不可打开书签有）。 */
  readonly reason?: string;
  /** 图标缺失时的首字母占位（仅可打开书签有）。 */
  readonly placeholder?: string;
}

export const EXPECTED_BAR_CARDS: readonly ExpectedCard[] = [
  {
    title: '小红书',
    host: 'xiaohongshu.com',
    openable: true,
    url: 'https://www.xiaohongshu.com/',
    placeholder: '小',
  },
  {
    title: '哔哩哔哩',
    host: 'bilibili.com',
    openable: true,
    url: 'https://www.bilibili.com/',
    placeholder: '哔',
  },
  {
    title: '腾讯云 API 文档',
    host: 'cloud.tencent.com',
    openable: true,
    url: 'https://cloud.tencent.com/document/product',
    placeholder: '腾',
  },
  {
    title: '无标题',
    host: 'example.com',
    openable: true,
    url: 'https://example.com/',
    placeholder: '无',
  },
  {
    title: '书签管理器',
    host: 'chrome://bookmarks/',
    openable: false,
    url: 'chrome://bookmarks/',
    reason: '内部页面暂不支持打开',
  },
];

/**
 * 票 03 / 04 冒烟用：书签栏视图里会渲染出来的全部卡片（直属书签 + 「工作」「工具」两个子文件夹分组里的直属书签），
 * 顺序为分组顺序。用来核对图标请求集合（芯片里的「前端」还没展开成卡片，不在此列）。
 */
export const EXPECTED_BAR_VIEW_CARDS: readonly ExpectedCard[] = [
  ...EXPECTED_BAR_CARDS,
  {
    title: '内网 GitLab',
    host: 'gitlab.internal:8080',
    openable: true,
    url: 'http://gitlab.internal:8080/',
    placeholder: '内',
  },
  {
    title: 'Jenkins',
    host: '192.168.1.10:8080',
    openable: true,
    url: 'http://192.168.1.10:8080/job/build',
    placeholder: 'J',
  },
  {
    title: '本地说明',
    host: 'file:///D:/notes/readme.html',
    openable: false,
    url: 'file:///D:/notes/readme.html',
    reason: '本地文件暂不支持打开',
  },
  {
    title: 'GitHub',
    host: 'github.com',
    openable: true,
    url: 'https://github.com/',
    placeholder: 'G',
  },
];

/** 票 04 冒烟：夹具里的文件夹名（run.ts 点击 / 断言时引用，改名只改这里）。 */
export const FIXTURE_FOLDER_NAMES = {
  bar: '书签栏',
  other: '其他书签',
  work: '工作',
  tools: '工具',
  frontend: '前端',
  temporaryEmpty: '临时空文件夹',
} as const;

/** 票 04 冒烟的期望值：侧栏显示的根文件夹（夹具里「移动设备书签」为空，不显示）。 */
export const EXPECTED_SIDEBAR_ROOTS: readonly string[] = [FIXTURE_FOLDER_NAMES.bar, FIXTURE_FOLDER_NAMES.other];

/** 分组体里的芯片（更深一层子文件夹或空的子文件夹）：`countText` 是界面上显示的数量文字，空的子文件夹显示「空」。 */
export interface ExpectedChip {
  readonly name: string;
  readonly countText: string;
}

/**
 * 票 04 / 09 冒烟：一个分组。
 * 直属书签组（direct）界面上没有分组头：`name` 是空串、`count` 是 null，它的芯片是空的子文件夹；
 * 子文件夹组（folder）的分组头整行可点进入文件夹，显示名称与直属书签数，芯片是更深一层子文件夹。
 */
export interface ExpectedGroup {
  readonly name: string;
  readonly kind: 'direct' | 'folder';
  readonly count: number | null;
  readonly chips: readonly ExpectedChip[];
}

/** 票 04 冒烟：书签栏视图的分组（第一组是书签栏直属书签、没有分组头，之后「工作」「工具」各一组）。 */
export const EXPECTED_BAR_GROUPS: readonly ExpectedGroup[] = [
  { name: '', kind: 'direct', count: null, chips: [] },
  { name: FIXTURE_FOLDER_NAMES.work, kind: 'folder', count: 3, chips: [] },
  {
    name: FIXTURE_FOLDER_NAMES.tools,
    kind: 'folder',
    count: 1,
    chips: [{ name: FIXTURE_FOLDER_NAMES.frontend, countText: '2' }],
  },
];

/** 票 04 冒烟：进入芯片「前端」后的分组（只有当前文件夹一组直属书签）。 */
export const EXPECTED_FRONTEND_GROUPS: readonly ExpectedGroup[] = [{ name: '', kind: 'direct', count: null, chips: [] }];

/** 票 04 冒烟：进入「工具」后的分组。 */
export const EXPECTED_TOOLS_GROUPS: readonly ExpectedGroup[] = [
  { name: '', kind: 'direct', count: null, chips: [] },
  { name: FIXTURE_FOLDER_NAMES.frontend, kind: 'folder', count: 2, chips: [] },
];

/** 票 04 / 10 冒烟：初始（当前文件夹「书签栏」）侧栏应显示的行：当前文件夹自身默认展开，直接子文件夹默认可见。 */
export const EXPECTED_BAR_SIDEBAR_ROWS: readonly string[] = [
  FIXTURE_FOLDER_NAMES.bar,
  FIXTURE_FOLDER_NAMES.work,
  FIXTURE_FOLDER_NAMES.tools,
  FIXTURE_FOLDER_NAMES.other,
];

/** 票 04 / 10 冒烟：进入芯片「前端」后侧栏应显示的行（当前文件夹及其祖先自动展开）。 */
export const EXPECTED_FRONTEND_SIDEBAR_ROWS: readonly string[] = [
  FIXTURE_FOLDER_NAMES.bar,
  FIXTURE_FOLDER_NAMES.work,
  FIXTURE_FOLDER_NAMES.tools,
  FIXTURE_FOLDER_NAMES.frontend,
  FIXTURE_FOLDER_NAMES.other,
];

/** 票 04 / 10 冒烟：进入「工具」后侧栏应显示的行（当前文件夹自身也自动展开，显示其子文件夹「前端」）。 */
export const EXPECTED_TOOLS_SIDEBAR_ROWS: readonly string[] = [
  FIXTURE_FOLDER_NAMES.bar,
  FIXTURE_FOLDER_NAMES.work,
  FIXTURE_FOLDER_NAMES.tools,
  FIXTURE_FOLDER_NAMES.frontend,
  FIXTURE_FOLDER_NAMES.other,
];

/** 票 04 冒烟：进入「其他书签」后的分组。 */
export const EXPECTED_OTHER_GROUPS: readonly ExpectedGroup[] = [{ name: '', kind: 'direct', count: null, chips: [] }];

/** 票 04 冒烟：当前文件夹被删除后的回退提示。 */
export const EXPECTED_FOLDER_DELETED_TOAST = '该文件夹已被删除';

/** 票 04 冒烟：空文件夹的占位文案。 */
export const EXPECTED_EMPTY_FOLDER_TEXT = '这个文件夹是空的';

/** 票 01 冒烟：页面标题与界面语言（UI 期望值，只改这里）。 */
export const EXPECTED_PAGE_TITLE = '书签新标签页';
export const EXPECTED_HTML_LANG = 'zh-CN';

/** 票 04 冒烟：卡片网格列数：1280 视口 3 列、1760 视口 4 列；1760 视口下侧栏收起也不能超过 4 列。 */
export const EXPECTED_GRID_COLUMNS = { narrow: 3, wide: 4, collapsedWide: 4 } as const;

/** 票 09 冒烟：基准字号与卡片文字层级（px）。浏览器会往新标签页注入 `body { font-size: 75% }`，页面必须自己把基准字号写回来。 */
export const EXPECTED_TYPE_SCALE = {
  /** 根元素与 body 的计算字号：body 不能被注入的 75% 压小。 */
  baseFontSize: 16,
  /** 卡片标题（主文字）的计算字号，必须大于域名。 */
  cardTitleFontSize: 15,
  /** 卡片域名（辅文字）的计算字号。 */
  cardHostFontSize: 13,
  /** body 的字体栈以它开头：页面自己声明的系统字体栈，而不是浏览器注入的那份。 */
  bodyFontFamilyStart: 'system-ui',
} as const;

/** 票 09 冒烟：读取中的骨架与真实布局同形。 */
export const EXPECTED_SKELETON = {
  /** 主视图骨架卡片数（3 列 × 3 行）。 */
  cards: 9,
  /** 侧栏骨架行数。 */
  sidebarRows: 4,
} as const;

/** 票 10 冒烟：侧栏行计数（夹具按后代书签总数）与底部概览。 */
export const EXPECTED_SIDEBAR_ROW_COUNTS: readonly { readonly name: string; readonly count: number }[] = [
  { name: FIXTURE_FOLDER_NAMES.bar, count: 11 },
  { name: FIXTURE_FOLDER_NAMES.work, count: 3 },
  { name: FIXTURE_FOLDER_NAMES.tools, count: 3 },
  { name: FIXTURE_FOLDER_NAMES.frontend, count: 2 },
  { name: FIXTURE_FOLDER_NAMES.other, count: 2 },
];

export const EXPECTED_SIDEBAR_POLISH = {
  lightBg: 'rgb(250, 250, 247)',
  darkBg: 'rgb(20, 22, 27)',
  drawerBg: 'rgb(255, 255, 255)',
  summaryText: '共 13 条书签 · 5 个文件夹',
  hintKey: '/',
  hintText: '搜索书签',
  countFontSize: '12px',
  mutedColor: 'rgb(95, 102, 114)',
  currentCountColor: 'rgb(87, 96, 106)',
  hoverBg: 'rgb(244, 244, 241)',
} as const;

/** 票 04 冒烟：「上次浏览的文件夹」在 localStorage 的键名（spec「偏好与首帧」）。 */
export const EXPECTED_LAST_FOLDER_KEY = 'bookmark-newtab.last-folder';

/** 票 02 冒烟的实时跟随用例：在页面上下文用 chrome.bookmarks.create 新建这条书签、再 remove。 */
export const SMOKE_CREATED_BOOKMARK = {
  title: '冒烟新增',
  url: 'https://smoke.example/',
  host: 'smoke.example',
} as const;

export const SMOKE_CREATED_CARD: ExpectedCard = {
  title: SMOKE_CREATED_BOOKMARK.title,
  host: SMOKE_CREATED_BOOKMARK.host,
  openable: true,
  url: SMOKE_CREATED_BOOKMARK.url,
  placeholder: '冒',
};

/**
 * 扩展判断「本机图标缓存里没有这条书签的图标」时，会请求这个必然没有图标的地址、取 Chrome 默认图标的
 * 像素指纹来比对；冒烟用这个字面量识别那一次探测请求（同时要求它只出现一次）。
 */
export const FAVICON_PROBE_PAGE_URL = 'https://bookmark-newtab.invalid/';

/** 票 05 冒烟：工具栏搜索入口的占位文案（spec「界面结构：工具栏」）。 */
export const EXPECTED_SEARCH_PLACEHOLDER = '搜索书签、拼音、域名…';

/** 票 05 冒烟：搜索查询（同时命中标题前缀与标题包含，用来验证相关性排序）。 */
export const EXPECTED_SEARCH_QUERY = 'git';

/** 票 05 冒烟：一个在夹具里不可能命中的查询，用来验证「没有找到」状态。 */
export const EXPECTED_SEARCH_NO_MATCH_QUERY = 'zzzz-no-match';

export interface ExpectedSearchResult {
  readonly title: string;
  readonly host: string;
  /** 搜索结果行上的所在文件夹路径标签（根到父文件夹，用 ` / ` 连接）。 */
  readonly path: string;
  readonly url: string;
}

/** 票 05 冒烟：查询「git」在整份夹具里的全部命中结果，顺序即相关性排序（GitHub 标题前缀在前，内网 GitLab 标题包含在后）。 */
export const EXPECTED_SEARCH_RESULTS: readonly ExpectedSearchResult[] = [
  { title: 'GitHub', host: 'github.com', path: '书签栏 / 工具', url: 'https://github.com/' },
  { title: '内网 GitLab', host: 'gitlab.internal:8080', path: '书签栏 / 工作', url: 'http://gitlab.internal:8080/' },
];

/** 票 05 冒烟：搜索面板状态栏文案。 */
export const EXPECTED_SEARCH_STATUS = {
  emptyQuery: '找到 0 条结果',
  count: `找到 ${EXPECTED_SEARCH_RESULTS.length} 条结果`,
  empty: '没有找到',
  truncated: '仅显示前 100 条，请继续输入',
  /** 票 09：可打开与不可打开混在一起时，状态栏说明有几条不可打开。 */
  mixed: '找到 3 条结果，其中 1 条不可打开',
  /** 票 09：命中的全是不可打开书签。 */
  allUnopenable: '找到 1 条结果，都不可打开',
} as const;

/** 票 09 冒烟：同时命中可打开与不可打开书签的查询（example.com 三条：两条「无标题」、一条带账号密码的地址）。 */
export const EXPECTED_MIXED_QUERY = 'example';
/** 票 09 冒烟：混合查询的结果顺序——可打开书签在前（按快照顺序），不可打开书签排在最后。 */
export const EXPECTED_MIXED_RESULTS: readonly { readonly title: string; readonly path: string; readonly openable: boolean }[] = [
  { title: '无标题', path: '书签栏', openable: true },
  { title: '无标题', path: '其他书签', openable: true },
  { title: '带密码的地址', path: '书签栏 / 工具 / 前端', openable: false },
];

/** 票 09 冒烟：只命中不可打开书签的查询（书签管理器的地址里含 bookmarks）。 */
export const EXPECTED_ALL_UNOPENABLE_QUERY = 'bookmarks';
export const EXPECTED_ALL_UNOPENABLE_REASON = '内部页面暂不支持打开';

/** 票 09 冒烟：没有结果时面板正文里的空态标题。 */
export function expectedNoMatchTitle(query: string): string {
  return `没有找到「${query}」`;
}

/** 票 09 冒烟：列表视图是紧凑多列的网格，一行一条、不是单列大卡片。 */
export const EXPECTED_LIST_VIEW = { minColumns: 2, maxRowHeight: 44 } as const;

/** 票 09 冒烟：窄屏断点（与 src/ui/layout.ts 的 SIDEBAR_DRAWER_QUERY、style.css 的 @media 一致）。 */
export const EXPECTED_BREAKPOINTS = { drawer: 900, wide: 901 } as const;

/** 票 05 冒烟：状态栏右侧固定快捷键提示必须包含的按键。 */
export const EXPECTED_SEARCH_SHORTCUT_KEYS: readonly string[] = ['↑', '↓', 'Enter', 'Ctrl/⌘+Enter', 'Esc'];

/** 票 06 冒烟：拼音索引加载期间状态栏文案。 */
export const EXPECTED_PINYIN_LOADING_TEXT = '拼音索引加载中…';

/** 票 06 冒烟：拼音搜索查询（首字母、混输）与唯一命中结果（夹具里「小红书」直接挂在书签栏下）。 */
export const EXPECTED_PINYIN_QUERIES = {
  initials: 'xhs',
  mixed: 'xiaohs',
} as const;

export const EXPECTED_PINYIN_RESULT: ExpectedSearchResult = {
  title: '小红书',
  host: 'xiaohongshu.com',
  path: '书签栏',
  url: 'https://www.xiaohongshu.com/',
};

export const EXPECTED_PINYIN_COUNT_STATUS = '找到 1 条结果';

/** 票 07 冒烟：偏好存储在 chrome.storage.local 的键（主题 / 视图 / 侧栏状态）。 */
export const EXPECTED_PREFERENCES_KEY = 'bookmark-newtab.preferences';

/** 票 07 冒烟：首帧主题缓存在 localStorage 的键。 */
export const EXPECTED_THEME_CACHE_KEY = 'bookmark-newtab.theme-cache';

/** 票 07 冒烟：主题偏好值与生效后的 data-theme 值（跟随系统解析为 light / dark）。 */
export const EXPECTED_THEME_VALUES = {
  system: 'system',
  light: 'light',
  dark: 'dark',
} as const;

/** 票 07 冒烟：外观菜单的主题三选项（值与可见文案，顺序即菜单顺序）。 */
export const EXPECTED_THEME_OPTIONS = [
  { value: EXPECTED_THEME_VALUES.system, label: '跟随系统' },
  { value: EXPECTED_THEME_VALUES.light, label: '浅色' },
  { value: EXPECTED_THEME_VALUES.dark, label: '深色' },
] as const;

/** 票 07 冒烟：外观按钮的 aria-label。 */
export const EXPECTED_THEME_MENU_LABEL = '外观';

/** 票 07 冒烟：视图偏好值（data-view、aria-pressed 按钮与存储同步共用）。 */
export const EXPECTED_VIEW_VALUES = { grid: 'grid', list: 'list' } as const;

/** 票 07 冒烟：侧栏开关按钮随状态变化的 aria-label。 */
export const EXPECTED_SIDEBAR_TOGGLE_LABELS = { collapse: '收起侧栏', expand: '展开侧栏' } as const;

/** 票 08 冒烟：帮助对话框标题与侧栏底部入口文案（spec「界面结构：帮助对话框」）。 */
export const EXPECTED_HELP_TITLE = '快捷键与说明';
export const EXPECTED_HELP_SIDEBAR_BUTTON = '快捷键与说明';

/** 票 08 冒烟：帮助对话框的快捷键列表（按显示顺序），每行按键与说明都要出现。 */
export const EXPECTED_HELP_SHORTCUTS = [
  { keys: ['/'], description: '打开搜索面板' },
  { keys: ['↑', '↓'], description: '在搜索结果中移动' },
  { keys: ['Enter'], description: '在新标签页打开选中的结果' },
  { keys: ['Ctrl/⌘+Enter', '中键'], description: '后台打开选中的结果' },
  { keys: ['['], description: '收起或展开侧栏' },
  { keys: ['Esc'], description: '关闭当前打开的菜单或对话框' },
  { keys: ['?'], description: '打开快捷键与说明' },
] as const;

/** 票 08 冒烟：帮助对话框关闭按钮的 aria-label 与四条规则里必须出现的关键词。 */
export const EXPECTED_HELP_CLOSE_LABEL = '关闭';
export const EXPECTED_HELP_RULE_KEYWORDS = ['只读', '不联网', '不可打开书签', '地址栏', 'Tab'] as const;

// ---------------------------------------------------------------------------
// 转成 Chrome `Bookmarks` 文件格式（components/bookmarks/browser/bookmark_codec.cc）。
// ---------------------------------------------------------------------------

/** Chrome 根文件夹的固定 GUID。 */
const ROOT_META = {
  bookmark_bar: { id: '1', guid: '0bc5d13f-2cba-5d74-951f-3f233fe6c908' },
  other: { id: '2', guid: '82b081ec-3dd3-529c-8475-ab6c34c92b78' },
  synced: { id: '3', guid: '4cf2e351-0e85-532b-bb37-df0fc5ac7ac' },
} as const;

/** WebKit 时间戳（微秒，自 1601 年起）。夹具用定值即可。 */
const DATE_ADDED = '13390000000000000';

interface ChromeUrlNode {
  date_added: string;
  guid: string;
  id: string;
  name: string;
  type: 'url';
  url: string;
}

interface ChromeFolderNode {
  children: ChromeNode[];
  date_added: string;
  date_last_used: string;
  date_modified: string;
  guid: string;
  id: string;
  name: string;
  type: 'folder';
}

type ChromeNode = ChromeUrlNode | ChromeFolderNode;

export interface ChromeBookmarksFile {
  checksum: string;
  roots: Record<'bookmark_bar' | 'other' | 'synced', ChromeFolderNode>;
  version: 1;
}

/** GUID 由 id 派生；根文件夹用 Chrome 的固定 GUID。 */
function deriveGuid(id: string): string {
  return `${id.padStart(8, '0')}-0000-4000-8000-000000000000`;
}

function toChromeUrl(bookmark: FixtureBookmark, id: string): ChromeUrlNode {
  return { date_added: DATE_ADDED, guid: deriveGuid(id), id, name: bookmark.title, type: 'url', url: bookmark.url };
}

/** id 在整份文件里按前序遍历从 5 起分配（1–3 是根文件夹），所以整份文件完全确定。 */
function toChromeFolder(folder: FixtureFolder, id: string, allocId: () => string, guid = deriveGuid(id)): ChromeFolderNode {
  return {
    children: folder.children.map((child) => toChromeNode(child, allocId(), allocId)),
    date_added: DATE_ADDED,
    date_last_used: '0',
    date_modified: DATE_ADDED,
    guid,
    id,
    name: folder.title,
    type: 'folder',
  };
}

function toChromeNode(node: FixtureNode, id: string, allocId: () => string): ChromeNode {
  return node.type === 'url' ? toChromeUrl(node, id) : toChromeFolder(node, id, allocId);
}

export function buildBookmarksFile(): ChromeBookmarksFile {
  let nextId = 5;
  const allocId = (): string => String(nextId++);
  return {
    checksum: '',
    // 对象字面量按书写顺序求值，所以编号顺序就是 Chrome 的前序遍历顺序。
    roots: {
      bookmark_bar: toChromeFolder(
        BOOKMARK_FIXTURE.bookmark_bar,
        ROOT_META.bookmark_bar.id,
        allocId,
        ROOT_META.bookmark_bar.guid,
      ),
      other: toChromeFolder(BOOKMARK_FIXTURE.other, ROOT_META.other.id, allocId, ROOT_META.other.guid),
      synced: toChromeFolder(BOOKMARK_FIXTURE.synced, ROOT_META.synced.id, allocId, ROOT_META.synced.guid),
    },
    version: 1,
  };
}
