import { ESLint } from 'eslint';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * 证明只读守卫（ADR-0001）真的生效：对临时违规源码跑真实的 ESLint 配置。
 * 源码不落盘，用 lintText 按假想路径套用配置。
 */
const ADAPTER = path.resolve('src/platform/chrome/bookmarks.ts');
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
