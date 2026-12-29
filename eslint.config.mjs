import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

/**
 * 只读边界（ADR-0001）：书签只读适配器是全仓库唯一允许引用 `chrome.bookmarks` 的模块，
 * 适配器内也只许读（getTree）和订阅只读事件，禁止一切写方法。
 */
const BOOKMARKS_ADAPTER = 'src/platform/chrome/bookmarks.ts';
const BOOKMARK_WRITE_METHODS = ['create', 'update', 'move', 'remove', 'removeTree', 'import'];

const READ_ONLY_MESSAGE =
  '书签只读（ADR-0001）：chrome.bookmarks 只能在 src/platform/chrome/bookmarks.ts 里访问，其他模块请从那里导入。';

export default defineConfig(
  globalIgnores(['.output/**', '.wxt/**', '.scratch/**']),
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'chrome', property: 'bookmarks', message: READ_ONLY_MESSAGE },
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
          // 类型层面的引用同样视为引用：chrome.bookmarks.BookmarkTreeNode 之类。
          selector: 'TSQualifiedName[left.name="chrome"][right.name="bookmarks"]',
          message: READ_ONLY_MESSAGE,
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
        ...BOOKMARK_WRITE_METHODS.map((method) => ({
          property: method,
          message: `书签只读（ADR-0001）：适配器内禁止 bookmarks.${method}。`,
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
