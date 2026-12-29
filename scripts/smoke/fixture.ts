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
      {
        type: 'folder',
        title: '工作',
        children: [
          { type: 'url', title: '内网 GitLab', url: 'http://gitlab.internal:8080/' },
          { type: 'url', title: 'Jenkins', url: 'http://192.168.1.10:8080/job/build' },
          // 不可打开：内部页面、本地文件
          { type: 'url', title: '书签管理器', url: 'chrome://bookmarks/' },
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
 * 票 02 冒烟的期望值：书签栏的直属书签在列表里的 [标题, 显示域名]，顺序即 Chrome 顺序。
 * 域名是独立写死的字面量，不从被测代码算出来。
 */
export const EXPECTED_BAR_ROWS: ReadonlyArray<readonly [string, string]> = [
  ['小红书', 'xiaohongshu.com'],
  ['哔哩哔哩', 'bilibili.com'],
  ['腾讯云 API 文档', 'cloud.tencent.com'],
];

/** 票 02 冒烟的实时跟随用例：在页面上下文用 chrome.bookmarks.create 新建这条书签、再 remove。 */
export const SMOKE_CREATED_BOOKMARK = {
  title: '冒烟新增',
  url: 'https://smoke.example/',
  host: 'smoke.example',
} as const;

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
