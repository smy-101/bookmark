import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

/**
 * 只读边界（ADR-0001）：书签只读适配器是全仓库唯一允许引用 `chrome.bookmarks` 的模块，
 * 适配器内也只许读（getTree）和订阅只读事件，禁止一切写方法。
 */
const BOOKMARKS_ADAPTER = 'src/platform/chrome/bookmarks.ts';
const BOOKMARK_WRITE_METHODS = ['create', 'update', 'move', 'remove', 'removeTree', 'import'];

/**
 * 导航边界（spec「只读边界」）：导航适配器是全仓库唯一允许引用 `chrome.tabs` 的模块，
 * 且只调用 `tabs.create`（不需要 `tabs` 权限）；其余 tabs 方法与事件一律禁止。
 */
const NAVIGATION_ADAPTER = 'src/platform/chrome/navigation.ts';
const TAB_FORBIDDEN_PROPERTIES = [
  'captureVisibleTab',
  'connect',
  'detectLanguage',
  'discard',
  'duplicate',
  'executeScript',
  'get',
  'getAllInWindow',
  'getCurrent',
  'getSelected',
  'goBack',
  'goForward',
  'group',
  'highlight',
  'insertCSS',
  'move',
  'query',
  'reload',
  'remove',
  'removeCSS',
  'replace',
  'sendMessage',
  'setZoom',
  'setZoomSettings',
  'ungroup',
  'update',
  'updateZoom',
  'onActivated',
  'onActiveChanged',
  'onAttached',
  'onCreated',
  'onDetached',
  'onHighlighted',
  'onMoved',
  'onRemoved',
  'onReplaced',
  'onSelectionChanged',
  'onUpdated',
  'onZoomChange',
  'TAB_ID_NONE',
  'MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND',
];

const READ_ONLY_MESSAGE =
  '书签只读（ADR-0001）：chrome.bookmarks 只能在 src/platform/chrome/bookmarks.ts 里访问，其他模块请从那里导入。';
const TABS_MESSAGE =
  '导航边界（spec「只读边界」）：chrome.tabs 只能在 src/platform/chrome/navigation.ts 里访问，且只调用 tabs.create。';

export default defineConfig(
  globalIgnores(['.output/**', '.wxt/**', '.scratch/**']),
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'chrome', property: 'bookmarks', message: READ_ONLY_MESSAGE },
        { object: 'chrome', property: 'tabs', message: TABS_MESSAGE },
      ],
      'no-restricted-syntax': [
        'error',
        {
          // no-restricted-properties 只匹配一层 `标识符.属性`，这里补上 globalThis.chrome.bookmarks 这类别名访问。
          selector:
            'MemberExpression[object.type="MemberExpression"][object.property.name="chrome"][property.name="bookmarks"]',
          message: READ_ONLY_MESSAGE,
        },
        {
          selector:
            'MemberExpression[object.type="MemberExpression"][object.property.name="chrome"][property.name="tabs"]',
          message: TABS_MESSAGE,
        },
        {
          // 类型层面的引用同样视为引用：chrome.bookmarks.BookmarkTreeNode 之类。
          selector: 'TSQualifiedName[left.name="chrome"][right.name="bookmarks"]',
          message: READ_ONLY_MESSAGE,
        },
        {
          selector: 'TSQualifiedName[left.name="chrome"][right.name="tabs"]',
          message: TABS_MESSAGE,
        },
      ],
    },
  },
  {
    // 适配器内放开 chrome.bookmarks，改为禁止写方法。这里用「只给属性名」的形式，
    // 这样 chrome.bookmarks.create（对象是成员表达式）和解构后的 bookmarks.create 都能命中。
    files: [BOOKMARKS_ADAPTER],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'chrome', property: 'tabs', message: TABS_MESSAGE },
        ...BOOKMARK_WRITE_METHODS.map((method) => ({
          property: method,
          message: `书签只读（ADR-0001）：适配器内禁止 bookmarks.${method}。`,
        })),
      ],
    },
  },
  {
    // 导航适配器内放开 chrome.tabs，但只允许 tabs.create；其他模块仍由上面的全局规则挡住。
    files: [NAVIGATION_ADAPTER],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'chrome', property: 'bookmarks', message: READ_ONLY_MESSAGE },
        ...TAB_FORBIDDEN_PROPERTIES.map((property) => ({
          property,
          message: `导航边界（spec「只读边界」）：导航适配器内只允许 tabs.create，禁止 tabs.${property}。`,
        })),
      ],
    },
  },
  reactHooks.configs.flat['recommended-latest'],
  {
    // exhaustive-deps 默认是 warn，这里当错误处理。
    rules: { 'react-hooks/exhaustive-deps': 'error' },
  },
);
