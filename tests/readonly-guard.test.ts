import { ESLint } from 'eslint';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * 证明只读守卫（ADR-0001）真的生效：对临时违规源码跑真实的 ESLint 配置。
 * 源码不落盘，用 lintText 按假想路径套用配置。
 */
const ADAPTER = path.resolve('src/platform/chrome/bookmarks.ts');
const NAVIGATION_ADAPTER = path.resolve('src/platform/chrome/navigation.ts');
const ELSEWHERE = path.resolve('src/ui/somewhere.tsx');

const eslint = new ESLint({ cwd: process.cwd() });

async function ruleIdsFor(code: string, filePath: string): Promise<Array<string | null>> {
  const [result] = await eslint.lintText(code, { filePath });
  if (result === undefined) throw new Error('ESLint 没有返回结果');
  return result.messages.map((message) => message.ruleId);
}

describe('只读守卫：适配器以外禁止 chrome.bookmarks', () => {
  it('直接引用 chrome.bookmarks 报 no-restricted-properties', async () => {
    const rules = await ruleIdsFor('export const tree = await chrome.bookmarks.getTree();', ELSEWHERE);
    expect(rules).toContain('no-restricted-properties');
  });

  it('解构出 bookmarks 同样报错', async () => {
    const rules = await ruleIdsFor(
      'const { bookmarks } = chrome;\nexport const tree = await bookmarks.getTree();',
      ELSEWHERE,
    );
    expect(rules).toContain('no-restricted-properties');
  });

  it('字符串下标 chrome["bookmarks"] 同样报错', async () => {
    const rules = await ruleIdsFor(
      'export const tree = await chrome["bookmarks"].getTree();',
      ELSEWHERE,
    );
    expect(rules).toContain('no-restricted-properties');
  });

  it('globalThis.chrome.bookmarks 报 no-restricted-syntax', async () => {
    const rules = await ruleIdsFor(
      'export const tree = await globalThis.chrome.bookmarks.getTree();',
      ELSEWHERE,
    );
    expect(rules).toContain('no-restricted-syntax');
  });

  it('类型层面的 chrome.bookmarks.BookmarkTreeNode 也报错', async () => {
    const rules = await ruleIdsFor(
      'export type RawNode = chrome.bookmarks.BookmarkTreeNode;',
      ELSEWHERE,
    );
    expect(rules).toContain('no-restricted-syntax');
  });

  it('不碰 chrome.bookmarks 的文件干干净净', async () => {
    const rules = await ruleIdsFor(
      'export const title = "书签新标签页";\nexport const other = chrome.runtime.id;',
      ELSEWHERE,
    );
    expect(rules).toEqual([]);
  });
});

describe('只读守卫：适配器内只许读', () => {
  it('getTree 与只读事件不报错', async () => {
    const rules = await ruleIdsFor(
      [
        'export async function readTree() {',
        '  return chrome.bookmarks.getTree();',
        '}',
        'export function onCreated(callback: (id: string) => void) {',
        '  return chrome.bookmarks.onCreated.addListener(callback);',
        '}',
      ].join('\n'),
      ADAPTER,
    );
    expect(rules).toEqual([]);
  });

  it.each(['create', 'update', 'move', 'remove', 'removeTree', 'import'])(
    'chrome.bookmarks.%s 报 no-restricted-properties',
    async (method) => {
      const rules = await ruleIdsFor(`export const write = chrome.bookmarks.${method};`, ADAPTER);
      expect(rules).toContain('no-restricted-properties');
    },
  );

  it('解构后的 bookmarks.create 同样报错', async () => {
    const rules = await ruleIdsFor(
      'const { bookmarks } = chrome;\nexport const write = bookmarks.create;',
      ADAPTER,
    );
    expect(rules).toContain('no-restricted-properties');
  });

  it('字符串下标 chrome.bookmarks["remove"] 同样报错', async () => {
    const rules = await ruleIdsFor('export const write = chrome.bookmarks["remove"];', ADAPTER);
    expect(rules).toContain('no-restricted-properties');
  });
});

describe('导航守卫：只有导航适配器可以引用 chrome.tabs', () => {
  it('其他文件直接引用 chrome.tabs 报 no-restricted-properties', async () => {
    const rules = await ruleIdsFor('export const tab = await chrome.tabs.create({ url: "https://example.com/" });', ELSEWHERE);
    expect(rules).toContain('no-restricted-properties');
  });

  it('解构出 tabs 同样报错', async () => {
    const rules = await ruleIdsFor(
      'const { tabs } = chrome;\nexport const tab = await tabs.create({ url: "https://example.com/" });',
      ELSEWHERE,
    );
    expect(rules).toContain('no-restricted-properties');
  });

  it('globalThis.chrome.tabs 报 no-restricted-syntax', async () => {
    const rules = await ruleIdsFor(
      'export const tab = await globalThis.chrome.tabs.create({ url: "https://example.com/" });',
      ELSEWHERE,
    );
    expect(rules).toContain('no-restricted-syntax');
  });

  it('类型层面的 chrome.tabs.Tab 也报错', async () => {
    const rules = await ruleIdsFor('export type TabType = chrome.tabs.Tab;', ELSEWHERE);
    expect(rules).toContain('no-restricted-syntax');
  });

  it('书签只读适配器里也不能引用 chrome.tabs', async () => {
    const rules = await ruleIdsFor('export const tab = chrome.tabs.create;', ADAPTER);
    expect(rules).toContain('no-restricted-properties');
  });

  it('不碰 chrome.tabs 的文件干干净净', async () => {
    const rules = await ruleIdsFor('export const title = "书签新标签页";\nexport const other = chrome.runtime.id;', ELSEWHERE);
    expect(rules).toEqual([]);
  });
});

describe('导航守卫：导航适配器内只许 tabs.create', () => {
  it('chrome.tabs.create 不报错', async () => {
    const rules = await ruleIdsFor(
      'export async function open(url: string) {\n  await chrome.tabs.create({ url });\n}',
      NAVIGATION_ADAPTER,
    );
    expect(rules).toEqual([]);
  });

  it.each(['query', 'update', 'remove', 'get', 'duplicate', 'reload', 'onUpdated'])('chrome.tabs.%s 报 no-restricted-properties', async (method) => {
    const rules = await ruleIdsFor(`export const call = chrome.tabs.${method};`, NAVIGATION_ADAPTER);
    expect(rules).toContain('no-restricted-properties');
  });

  it('解构后的 tabs.update 同样报错', async () => {
    const rules = await ruleIdsFor('const { tabs } = chrome;\nexport const call = tabs.update;', NAVIGATION_ADAPTER);
    expect(rules).toContain('no-restricted-properties');
  });

  it('导航适配器里也不能引用 chrome.bookmarks', async () => {
    const rules = await ruleIdsFor('export const tree = chrome.bookmarks.getTree;', NAVIGATION_ADAPTER);
    expect(rules).toContain('no-restricted-properties');
  });
});
