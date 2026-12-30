/**
 * Seam 2 冒烟：把构建产物加载进 Windows 侧的 Edge headless，通过 CDP 驱动真实新标签页，断言并截图。
 *
 * 用法：npm run smoke（脚本内部先 npm run build）
 * 环境：WSL2（镜像网络）+ Windows 侧 Edge；环境变量 EDGE_PATH 可覆盖 Edge 可执行文件
 *      （默认 C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe，Windows 路径或 WSL 路径都行）。
 * 退出码：0 全部通过；非 0 表示有断言失败或环境不满足。截图写到 .scratch/smoke/。
 *
 * 每张票在自己的位置追加断言；夹具见 ./fixture.ts。
 */
import { access, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { CdpClient } from './cdp.ts';
import {
  BOOKMARK_FIXTURE,
  EXPECTED_BAR_CARDS,
  EXPECTED_BAR_GROUPS,
  EXPECTED_BAR_SIDEBAR_ROWS,
  EXPECTED_BAR_VIEW_CARDS,
  EXPECTED_EMPTY_FOLDER_TEXT,
  EXPECTED_FOLDER_DELETED_TOAST,
  EXPECTED_FRONTEND_GROUPS,
  EXPECTED_FRONTEND_SIDEBAR_ROWS,
  EXPECTED_ALL_UNOPENABLE_QUERY,
  EXPECTED_ALL_UNOPENABLE_REASON,
  EXPECTED_BREAKPOINTS,
  EXPECTED_GRID_COLUMNS,
  EXPECTED_LIST_VIEW,
  EXPECTED_MIXED_QUERY,
  EXPECTED_MIXED_RESULTS,
  EXPECTED_HELP_CLOSE_LABEL,
  EXPECTED_HELP_RULE_KEYWORDS,
  EXPECTED_HELP_SHORTCUTS,
  EXPECTED_HELP_SIDEBAR_BUTTON,
  EXPECTED_HELP_TITLE,
  EXPECTED_HTML_LANG,
  EXPECTED_LAST_FOLDER_KEY,
  EXPECTED_OTHER_GROUPS,
  EXPECTED_PAGE_TITLE,
  EXPECTED_PINYIN_COUNT_STATUS,
  EXPECTED_PINYIN_LOADING_TEXT,
  EXPECTED_PINYIN_QUERIES,
  EXPECTED_PINYIN_RESULT,
  EXPECTED_PREFERENCES_KEY,
  EXPECTED_SEARCH_NO_MATCH_QUERY,
  EXPECTED_SEARCH_PLACEHOLDER,
  EXPECTED_SEARCH_QUERY,
  EXPECTED_SKELETON,
  EXPECTED_TYPE_SCALE,
  expectedNoMatchTitle,
  EXPECTED_SEARCH_RESULTS,
  EXPECTED_SEARCH_SHORTCUT_KEYS,
  EXPECTED_SEARCH_STATUS,
  EXPECTED_SIDEBAR_POLISH,
  EXPECTED_SIDEBAR_ROOTS,
  EXPECTED_SIDEBAR_ROW_COUNTS,
  EXPECTED_SIDEBAR_TOGGLE_LABELS,
  EXPECTED_THEME_CACHE_KEY,
  EXPECTED_THEME_MENU_LABEL,
  EXPECTED_THEME_OPTIONS,
  EXPECTED_THEME_VALUES,
  EXPECTED_TOOLS_GROUPS,
  EXPECTED_TOOLS_SIDEBAR_ROWS,
  EXPECTED_VIEW_VALUES,
  FAVICON_PROBE_PAGE_URL,
  FIXTURE_FOLDER_NAMES,
  SMOKE_CREATED_BOOKMARK,
  SMOKE_CREATED_CARD,
  buildBookmarksFile,
  directBookmarks,
  type ExpectedCard,
  type ExpectedGroup,
} from './fixture.ts';
import {
  DEFAULT_EDGE_PATH,
  killProcessesWith,
  launchEdge,
  requireWslDistroName,
  resolveEdgeExecutable,
  toUncPath,
  windowsTempDir,
  type WindowsTempDir,
} from './edge.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const EXT_DIR = path.join(REPO_ROOT, '.output/chrome-mv3');
const SHOTS_DIR = path.join(REPO_ROOT, '.scratch/smoke');

const EXPECTED_PERMISSIONS = ['bookmarks', 'favicon', 'storage'];
/** spec「技术栈与构建」约定的扩展页 CSP；按指令集合比较，不关心顺序。 */
const EXPECTED_CSP_DIRECTIVES = [
  "script-src 'self'",
  "object-src 'none'",
  "connect-src 'none'",
  "img-src 'self' data:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'",
].sort();
const EXPECTED_ICON_SIZES = [16, 32, 48, 128];
/** 这些键一个都不该出现在 manifest 里。 */
const FORBIDDEN_MANIFEST_KEYS = [
  'background',
  'content_scripts',
  'host_permissions',
  'web_accessible_resources',
  'minimum_chrome_version',
  'optional_permissions',
  'optional_host_permissions',
  'externally_connectable',
  'sandbox',
  'devtools_page',
];
/** 页面只允许从扩展包、data: 和 about: 取东西；chrome://newtab 是导航本身。 */
const ALLOWED_REQUEST_PREFIXES = ['chrome-extension://', 'data:', 'about:', 'chrome://newtab'];

const VIEWPORT = { width: 1280, height: 800 };
const NEWTAB_URL = 'chrome://newtab/';
const NAVIGATE_ATTEMPTS = 10;

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function sameSet(actual: readonly string[], expected: readonly string[]): boolean {
  return actual.length === expected.length && [...actual].sort().every((item, i) => item === [...expected].sort()[i]);
}

function cspDirectives(csp: string): string[] {
  return csp
    .split(';')
    .map((directive) => directive.trim())
    .filter((directive) => directive !== '');
}

function hasCjk(text: string): boolean {
  return /\p{Script=Han}/u.test(text);
}

class Checks {
  #passed = 0;
  #failed = 0;

  add(name: string, ok: boolean, detail?: string): void {
    if (ok) {
      this.#passed += 1;
      console.log(`  ✓ ${name}`);
    } else {
      this.#failed += 1;
      console.log(`  ✗ ${name}${detail === undefined ? '' : ` —— ${detail}`}`);
    }
  }

  summarize(): void {
    console.log(`\n冒烟${this.#failed === 0 ? '通过' : '失败'}：${this.#passed} 项通过，${this.#failed} 项失败`);
  }

  get exitCode(): number {
    return this.#failed === 0 ? 0 : 1;
  }
}

// ---------------------------------------------------------------------------
// manifest（构建产物）
// ---------------------------------------------------------------------------

interface ManifestSignature {
  manifestVersion: unknown;
  name: unknown;
  version: unknown;
  permissions: string[];
  csp: string[];
  urlOverrides: string[];
  forbiddenKeys: string[];
}

/** 抽出要和运行时核对的字段，文件和运行时各算一次再比较。 */
function manifestSignature(manifest: Record<string, unknown>): ManifestSignature {
  const csp = asRecord(manifest['content_security_policy']);
  return {
    manifestVersion: manifest['manifest_version'],
    name: manifest['name'],
    version: manifest['version'],
    permissions: [...asStringArray(manifest['permissions'])].sort(),
    csp: cspDirectives(asString(csp?.['extension_pages']) ?? '').sort(),
    urlOverrides: Object.keys(asRecord(manifest['chrome_url_overrides']) ?? {}).sort(),
    forbiddenKeys: FORBIDDEN_MANIFEST_KEYS.filter((key) => key in manifest),
  };
}

function sameSignature(a: ManifestSignature, b: ManifestSignature): boolean {
  return (
    a.manifestVersion === b.manifestVersion &&
    a.name === b.name &&
    a.version === b.version &&
    sameSet(a.permissions, b.permissions) &&
    sameSet(a.csp, b.csp) &&
    sameSet(a.urlOverrides, b.urlOverrides) &&
    sameSet(a.forbiddenKeys, b.forbiddenKeys)
  );
}

async function pngSize(file: string): Promise<{ width: number; height: number } | undefined> {
  const buffer = await readFile(file);
  if (buffer.length < 24 || buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return undefined;
  if (buffer.toString('ascii', 12, 16) !== 'IHDR') return undefined;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function assertManifestFile(checks: Checks): Promise<ManifestSignature> {
  console.log('\n[构建产物 manifest]');
  const manifestPath = path.join(EXT_DIR, 'manifest.json');
  const parsed: unknown = JSON.parse(await readFile(manifestPath, 'utf8'));
  const manifest = asRecord(parsed);
  if (manifest === undefined) {
    checks.add('manifest.json 是一个 JSON 对象', false);
    return manifestSignature({});
  }

  const description = asString(manifest['description']) ?? '';
  const permissions = asStringArray(manifest['permissions']);
  const cspObject = asRecord(manifest['content_security_policy']);
  const csp = cspDirectives(asString(cspObject?.['extension_pages']) ?? '');
  const overrides = asRecord(manifest['chrome_url_overrides']);
  const icons = asRecord(manifest['icons']);
  const presentForbidden = FORBIDDEN_MANIFEST_KEYS.filter((key) => key in manifest);
  const packageJson: unknown = JSON.parse(await readFile(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const expectedVersion = asString(asRecord(packageJson)?.['version']) ?? '';

  checks.add('manifest_version 为 3', manifest['manifest_version'] === 3, String(manifest['manifest_version']));
  checks.add(`名称为「${EXPECTED_PAGE_TITLE}」`, manifest['name'] === EXPECTED_PAGE_TITLE, String(manifest['name']));
  checks.add(
    `版本与 package.json 一致（${expectedVersion}）`,
    expectedVersion !== '' && manifest['version'] === expectedVersion,
    String(manifest['version']),
  );
  checks.add('描述是简体中文', hasCjk(description), description);
  checks.add(
    '权限恰好是 bookmarks / favicon / storage',
    sameSet(permissions, EXPECTED_PERMISSIONS),
    JSON.stringify(permissions),
  );
  checks.add(
    'chrome_url_overrides 只有 newtab → newtab.html',
    overrides !== undefined &&
      Object.keys(overrides).join() === 'newtab' &&
      overrides['newtab'] === 'newtab.html',
    JSON.stringify(overrides),
  );
  checks.add(
    '没有 background / content_scripts / host_permissions / web_accessible_resources 等多余键',
    presentForbidden.length === 0,
    `多出：${presentForbidden.join(', ')}`,
  );
  checks.add(
    "CSP 与 spec 一致（connect-src 'none' 等）且只有 extension_pages",
    cspObject !== undefined && Object.keys(cspObject).join() === 'extension_pages' && sameSet(csp, EXPECTED_CSP_DIRECTIVES),
    JSON.stringify(cspObject),
  );

  const iconSizes = Object.keys(icons ?? {})
    .map(Number)
    .sort((a, b) => a - b);
  checks.add(
    `图标尺寸恰好是 ${EXPECTED_ICON_SIZES.join(' / ')}`,
    iconSizes.join() === EXPECTED_ICON_SIZES.join(),
    JSON.stringify(iconSizes),
  );
  for (const size of EXPECTED_ICON_SIZES) {
    const iconPath = asString(icons?.[String(size)]);
    const file = iconPath === undefined ? undefined : path.join(EXT_DIR, iconPath.replace(/^\//, ''));
    const sizeOf = file === undefined ? undefined : await pngSize(file).catch(() => undefined);
    checks.add(
      `图标 ${size} 是 ${size}×${size} 的 PNG`,
      sizeOf !== undefined && sizeOf.width === size && sizeOf.height === size,
      iconPath ?? 'manifest 里没有这一档',
    );
  }

  return manifestSignature(manifest);
}

// ---------------------------------------------------------------------------
// 票 06：拼音库构建产物
// ---------------------------------------------------------------------------

/** pinyin-pro 打包后仍会保留的数据结构字段名：用来确认拼音 chunk 里有它、首屏入口里没有它。 */
const PINYIN_PRO_MARKERS = ['polyphonic', 'inZhRange', 'finalHead'];

async function pinyinChunkPaths(): Promise<readonly string[]> {
  const entries = await readdir(path.join(EXT_DIR, 'chunks')).catch(() => [] as string[]);
  return entries
    .filter((name) => name.startsWith('pinyin-') && name.endsWith('.js'))
    .map((name) => `/chunks/${name}`)
    .sort();
}

function parseHtmlJsAssets(html: string): readonly string[] {
  const assets = new Set<string>();
  for (const match of html.matchAll(/<script\b[^>]*\bsrc="([^"]+\.js)"/g)) {
    if (match[1] !== undefined) assets.add(match[1]);
  }
  for (const match of html.matchAll(/<link\b[^>]*\brel="modulepreload"[^>]*\bhref="([^"]+\.js)"/g)) {
    if (match[1] !== undefined) assets.add(match[1]);
  }
  for (const match of html.matchAll(/<link\b[^>]*\bhref="([^"]+\.js)"[^>]*\brel="modulepreload"/g)) {
    if (match[1] !== undefined) assets.add(match[1]);
  }
  return [...assets];
}

async function readExtFile(relativePath: string): Promise<string> {
  return readFile(path.join(EXT_DIR, relativePath.replace(/^\//, '')), 'utf8').catch(() => '');
}

async function assertPinyinChunkBuild(checks: Checks): Promise<readonly string[]> {
  console.log('\n[票 06 拼音库构建产物]');
  const pinyinChunks = await pinyinChunkPaths();
  checks.add(
    '构建产物里有且只有一个独立的拼音 chunk（chunks/pinyin-*.js）',
    pinyinChunks.length === 1,
    JSON.stringify(pinyinChunks),
  );
  const chunk = pinyinChunks[0];
  const html = await readExtFile('newtab.html');
  const firstScreenAssets = parseHtmlJsAssets(html);
  checks.add(
    '首屏 newtab.html 不直接引用拼音 chunk（没有 script / modulepreload）',
    firstScreenAssets.length > 0 && chunk !== undefined && !html.includes(chunk),
    JSON.stringify({ firstScreenAssets, chunk }),
  );
  const entryCode = (await Promise.all(firstScreenAssets.map(readExtFile))).join('\n');
  const chunkName = chunk === undefined ? '' : path.basename(chunk);
  checks.add(
    '首屏入口脚本不包含 pinyin-pro 代码，只通过动态 import 引用拼音 chunk',
    entryCode.includes(chunkName) && entryCode.includes('import(') && !PINYIN_PRO_MARKERS.some((marker) => entryCode.includes(marker)),
    `入口字节数=${entryCode.length}，拼音 chunk=${chunkName}`,
  );
  const chunkCode = chunk === undefined ? '' : await readExtFile(chunk);
  checks.add(
    '拼音 chunk 包含 pinyin-pro（体积 > 100 kB 且含其数据结构标记）',
    chunkCode.length > 100_000 && PINYIN_PRO_MARKERS.every((marker) => chunkCode.includes(marker)),
    `字节数=${chunkCode.length}，命中标记=${PINYIN_PRO_MARKERS.filter((marker) => chunkCode.includes(marker)).join(' / ')}`,
  );
  return pinyinChunks;
}

// ---------------------------------------------------------------------------
// 票 07：首帧主题脚本构建产物
// ---------------------------------------------------------------------------

/** 票 07：首帧主题脚本必须是扩展包内的外部同步脚本（CSP 禁止内联），并且排在入口模块脚本之前。 */
async function assertThemeScriptBuild(checks: Checks): Promise<void> {
  console.log('\n[票 07 首帧主题脚本构建产物]');
  const html = await readExtFile('newtab.html');
  const headEnd = html.indexOf('</head>');
  const themeTag = /<script\b[^>]*\bsrc="\/theme\.js"[^>]*><\/script>/.exec(html);
  const entryModule = /<script\b[^>]*\btype="module"[^>]*\bsrc="([^"]+)"/.exec(html);
  const inlineScripts = [...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].filter(
    (match) => (match[1] ?? '').trim() !== '',
  );
  const themeIsSync = themeTag !== null && !/\btype="module"/.test(themeTag[0]);
  checks.add(
    '首帧主题脚本是外部同步脚本 /theme.js（非 module、无内联脚本），位于 <head> 且排在入口模块脚本之前',
    themeTag !== null &&
      themeIsSync &&
      headEnd !== -1 &&
      themeTag.index < headEnd &&
      entryModule !== null &&
      entryModule.index > themeTag.index &&
      inlineScripts.length === 0,
    JSON.stringify({
      themeTag: themeTag?.[0] ?? null,
      entryModule: entryModule?.[0] ?? null,
      inlineScripts: inlineScripts.length,
    }),
  );
  const themeCode = await readExtFile('theme.js');
  checks.add(
    'theme.js 存在且包含首帧主题逻辑（主题缓存键 / prefers-color-scheme / data-theme 与 color-scheme）',
    themeCode.length > 0 &&
      themeCode.includes(EXPECTED_THEME_CACHE_KEY) &&
      themeCode.includes('prefers-color-scheme') &&
      themeCode.includes('dataset.theme') &&
      themeCode.includes('colorScheme'),
    `字节数=${themeCode.length}`,
  );
  checks.add(
    '首帧主题脚本只读缓存、不碰 chrome.storage.local，也不写 localStorage',
    !themeCode.includes('chrome.storage') && !themeCode.includes('setItem('),
  );
}

// ---------------------------------------------------------------------------
// 页面事件收集
// ---------------------------------------------------------------------------

interface LogErrorEntry {
  readonly source: string;
  readonly text: string;
  readonly url: string;
}

interface PageEvents {
  consoleErrors: string[];
  consoleWarnings: string[];
  exceptions: string[];
  logErrors: LogErrorEntry[];
  requests: string[];
}

function describeRemoteObject(value: unknown): string {
  const record = asRecord(value);
  if (record === undefined) return String(value);
  if ('value' in record) {
    const remoteValue = record['value'];
    return typeof remoteValue === 'string' ? remoteValue : JSON.stringify(remoteValue);
  }
  return asString(record['description']) ?? String(record['type']);
}

function collectPageEvents(cdp: CdpClient, sessionId: string): { events: PageEvents; reset: () => void } {
  const events: PageEvents = { consoleErrors: [], consoleWarnings: [], exceptions: [], logErrors: [], requests: [] };
  const handlers: Array<[method: string, handler: (params: unknown) => void]> = [
    [
      'Runtime.consoleAPICalled',
      (params) => {
        const record = asRecord(params);
        const type = asString(record?.['type']);
        const text = asArray(record?.['args']).map(describeRemoteObject).join(' ');
        if (type === 'error' || type === 'assert') events.consoleErrors.push(text);
        else if (type === 'warning') events.consoleWarnings.push(text);
      },
    ],
    [
      'Runtime.exceptionThrown',
      (params) => {
        const details = asRecord(asRecord(params)?.['exceptionDetails']);
        const exception = asRecord(details?.['exception']);
        const text = asString(exception?.['description']) ?? asString(details?.['text']) ?? '未知异常';
        events.exceptions.push(`${text} @ ${asString(details?.['url']) ?? ''}:${String(details?.['lineNumber'] ?? '')}`);
      },
    ],
    [
      'Log.entryAdded',
      (params) => {
        const entry = asRecord(asRecord(params)?.['entry']);
        const level = asString(entry?.['level']);
        if (level !== 'error') return;
        events.logErrors.push({
          source: asString(entry?.['source']) ?? '?',
          text: asString(entry?.['text']) ?? '',
          url: asString(entry?.['url']) ?? '',
        });
      },
    ],
    [
      'Network.requestWillBeSent',
      (params) => {
        const url = asString(asRecord(asRecord(params)?.['request'])?.['url']);
        if (url !== undefined) events.requests.push(url);
      },
    ],
  ];
  for (const [method, handler] of handlers) cdp.on(method, handler, sessionId);
  return {
    events,
    reset: () => {
      for (const list of Object.values(events)) list.length = 0;
    },
  };
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

// ---------------------------------------------------------------------------
// 页面探针
// ---------------------------------------------------------------------------

interface PageState {
  href: string;
  title: string;
  lang: string;
  h1: string | null;
  readyState: string;
}

const PAGE_PROBE = `({
  href: location.href,
  title: document.title,
  lang: document.documentElement.lang,
  h1: document.querySelector('h1')?.textContent ?? null,
  readyState: document.readyState,
})`;

async function evaluate<T>(cdp: CdpClient, sessionId: string, expression: string): Promise<T | undefined> {
  try {
    const { result, exceptionDetails } = await cdp.send<{ result: { value?: unknown }; exceptionDetails?: unknown }>(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true },
      sessionId,
    );
    if (exceptionDetails !== undefined) return undefined;
    return result.value as T;
  } catch {
    // 导航进行中执行上下文会被销毁，这类瞬时失败当作"还没好"。
    return undefined;
  }
}

async function probePage(cdp: CdpClient, sessionId: string): Promise<PageState | undefined> {
  const record = asRecord(await evaluate<unknown>(cdp, sessionId, PAGE_PROBE));
  if (record === undefined) return undefined;
  return {
    href: asString(record['href']) ?? '',
    title: asString(record['title']) ?? '',
    lang: asString(record['lang']) ?? '',
    h1: asString(record['h1']) ?? null,
    readyState: asString(record['readyState']) ?? '',
  };
}

async function waitForPage(
  cdp: CdpClient,
  sessionId: string,
  predicate: (state: PageState) => boolean,
  timeoutMs: number,
): Promise<PageState | undefined> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const state = await probePage(cdp, sessionId);
    if (state !== undefined && predicate(state)) return state;
    if (Date.now() >= deadline) return undefined;
    await sleep(100);
  }
}

/** 反复求值一个页面表达式，直到满足条件或超时；返回最后看到的值（超时时供诊断）。 */
async function waitForExpression<T>(
  cdp: CdpClient,
  sessionId: string,
  expression: string,
  predicate: (value: T) => boolean,
  timeoutMs: number,
): Promise<{ value: T | undefined; elapsedMs: number; ok: boolean }> {
  const startedAt = Date.now();
  let value: T | undefined;
  for (;;) {
    value = await evaluate<T>(cdp, sessionId, expression);
    const ok = value !== undefined && predicate(value);
    const elapsedMs = Date.now() - startedAt;
    if (ok || elapsedMs >= timeoutMs) return { value, elapsedMs, ok };
    await sleep(50);
  }
}

async function screenshot(cdp: CdpClient, sessionId: string, fileName: string): Promise<void> {
  await mkdir(SHOTS_DIR, { recursive: true });
  const { data } = await cdp.send<{ data: string }>('Page.captureScreenshot', { format: 'png' }, sessionId);
  const file = path.join(SHOTS_DIR, fileName);
  await writeFile(file, Buffer.from(data, 'base64'));
  console.log(`  📷 ${path.relative(REPO_ROOT, file)}`);
}

// ---------------------------------------------------------------------------
// 页面断言
// ---------------------------------------------------------------------------

async function assertRuntimeManifest(
  cdp: CdpClient,
  sessionId: string,
  checks: Checks,
  fileSignature: ManifestSignature,
): Promise<void> {
  const runtimeManifest = asRecord(await evaluate<unknown>(cdp, sessionId, 'chrome.runtime.getManifest()'));
  checks.add('页面运行在扩展上下文里（能拿到 chrome.runtime.getManifest()）', runtimeManifest !== undefined);
  if (runtimeManifest === undefined) return;
  const runtimeSignature = manifestSignature(runtimeManifest);
  checks.add(
    'Edge 实际加载的 manifest 与构建产物一致（名称 / 版本 / 权限 / CSP / 覆盖 / 无多余键）',
    sameSignature(runtimeSignature, fileSignature),
    `运行时：${JSON.stringify(runtimeSignature)}`,
  );
}

/** 在页面上下文里读 Chrome 书签的各根文件夹及其直属书签 [标题, 地址]。这是测试代码，不是扩展代码。
 *  注意：Edge 的 BookmarkTreeNode 不写 type 字段（网址、文件夹都不写），按有没有 url 区分。 */
const READ_FIXTURE_EXPRESSION = `(async () => {
  const [root] = await chrome.bookmarks.getTree();
  return (root?.children ?? []).map((folder) => ({
    title: folder.title,
    bookmarks: (folder.children ?? []).filter((child) => typeof child.url === 'string').map((child) => [child.title, child.url]),
  }));
})()`;

async function assertFixtureLoaded(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  const expected = [BOOKMARK_FIXTURE.bookmark_bar, BOOKMARK_FIXTURE.other, BOOKMARK_FIXTURE.synced].map((folder) =>
    directBookmarks(folder).map((bookmark) => [bookmark.title, bookmark.url]),
  );
  // 轮询是为了稳妥：书签模型若比页面晚就绪，这里最多等 10 秒。
  let actualRoots: unknown[] = [];
  const deadline = Date.now() + 10_000;
  let matches = false;
  do {
    actualRoots = asArray(await evaluate<unknown>(cdp, sessionId, READ_FIXTURE_EXPRESSION));
    const actual = actualRoots.map((root) => asArray(asRecord(root)?.['bookmarks']));
    matches =
      actual.length >= 2 &&
      actual.every((bookmarks, index) => JSON.stringify(bookmarks) === JSON.stringify(expected[index]));
    if (!matches) await sleep(200);
  } while (!matches && Date.now() < deadline);
  const rootTitles = actualRoots.map((root) => asString(asRecord(root)?.['title']) ?? '?').join(' / ');
  checks.add(
    '专用 profile 预置的书签夹具已被 Edge 读取（各根文件夹的直属书签与夹具一致）',
    matches,
    `根文件夹：${rootTitles}；实际：${JSON.stringify(actualRoots)}`,
  );
}

function assertQuietPage(events: PageEvents, checks: Checks): void {
  checks.add('无控制台错误', events.consoleErrors.length === 0, events.consoleErrors.join(' | '));
  checks.add('无未捕获异常', events.exceptions.length === 0, events.exceptions.join(' | '));
  checks.add(
    '无 CSP 违规或其他安全日志错误',
    events.logErrors.length === 0,
    events.logErrors.map((entry) => `[${entry.source}] ${entry.text} @ ${entry.url}`).join(' | ') || undefined,
  );
  const foreign = events.requests.filter(
    (url) => !ALLOWED_REQUEST_PREFIXES.some((prefix) => url.startsWith(prefix)),
  );
  checks.add(
    `无网络请求（页面共发起 ${events.requests.length} 个请求，全部来自扩展包 / data: / about:）`,
    foreign.length === 0,
    foreign.join(' | ') || undefined,
  );
  if (events.consoleWarnings.length > 0) {
    console.log(`  ℹ 控制台警告（不算失败）：${events.consoleWarnings.join(' | ')}`);
  }
}

async function driveNewtab(
  cdp: CdpClient,
  checks: Checks,
  fileSignature: ManifestSignature,
  pinyinChunks: readonly string[],
): Promise<void> {
  console.log('\n[新标签页]');
  const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
  const collector = collectPageEvents(cdp, sessionId);
  for (const domain of ['Page', 'Runtime', 'Log', 'Network']) {
    await cdp.send(`${domain}.enable`, {}, sessionId);
  }
  await cdp.send(
    'Emulation.setDeviceMetricsOverride',
    { width: VIEWPORT.width, height: VIEWPORT.height, deviceScaleFactor: 1, mobile: false },
    sessionId,
  );

  // 扩展可能比 DevTools 端口晚就绪：反复打开 chrome://newtab，直到落到扩展页。
  let page: PageState | undefined;
  for (let attempt = 1; attempt <= NAVIGATE_ATTEMPTS && page === undefined; attempt++) {
    collector.reset();
    await cdp.send('Page.navigate', { url: NEWTAB_URL }, sessionId).catch(() => undefined);
    page = await waitForPage(cdp, sessionId, (state) => state.href.startsWith('chrome-extension://'), 2_000);
  }
  if (page === undefined) {
    const last = await probePage(cdp, sessionId);
    checks.add('chrome://newtab 被扩展接管', false, `当前地址：${last?.href ?? '未知'}`);
    await screenshot(cdp, sessionId, 'newtab-unexpected.png');
    console.log('  ℹ 页面不是扩展页，后续页面断言全部跳过');
    return;
  }
  checks.add('chrome://newtab 被扩展接管', true, page.href);

  const loaded = await waitForPage(
    cdp,
    sessionId,
    (state) => state.readyState === 'complete' && state.h1 !== null,
    10_000,
  );
  checks.add(
    '页面加载完成并渲染出标题',
    loaded !== undefined,
    loaded === undefined ? '10 秒内没有完成' : undefined,
  );
  await sleep(300); // 让迟到的控制台与网络事件到齐

  const state = loaded ?? page;
  checks.add(`document.title 是「${EXPECTED_PAGE_TITLE}」`, state.title === EXPECTED_PAGE_TITLE, state.title || undefined);
  // Edge 把根文件夹叫「收藏夹栏」，界面应显示简体中文默认名「书签栏」。
  checks.add('主视图标题是当前文件夹「书签栏」', state.h1 === FIXTURE_FOLDER_NAMES.bar, state.h1 ?? '(没有 h1)');
  checks.add(`界面语言是 ${EXPECTED_HTML_LANG}`, state.lang === EXPECTED_HTML_LANG, state.lang);

  await assertPinyinIdle(cdp, sessionId, checks, pinyinChunks, collector.events);
  await assertRuntimeManifest(cdp, sessionId, checks, fileSignature);
  await assertFixtureLoaded(cdp, sessionId, checks);
  await assertDirectBookmarks(cdp, sessionId, checks);
  await assertCardsAndFavicons(cdp, sessionId, checks, collector.events);
  await assertTypography(cdp, sessionId, checks);
  await assertCardContrast(cdp, sessionId, checks);
  await assertSkeletonLayout(cdp, sessionId, checks);
  await assertLiveFollow(cdp, sessionId, checks);
  await assertSidebarNavigation(cdp, sessionId, checks);
  await assertHoverAndSidebarPolish(cdp, sessionId, checks);
  await assertPinyinSearch(cdp, sessionId, checks, pinyinChunks, collector.events);
  await assertSearchPanel(cdp, sessionId, targetId, checks);
  await assertSearchPolish(cdp, sessionId, checks);
  await assertThemeViewPreferences(cdp, sessionId, checks);
  await assertHelpAndShortcuts(cdp, sessionId, checks);
  await assertNavigationA11y(cdp, sessionId, checks);
  await assertResponsiveLayout(cdp, sessionId, checks);
  assertQuietPage(collector.events, checks);
}

// ---------------------------------------------------------------------------
// 票 02：直属书签卡片与实时跟随 / 票 03：网址策略、卡片与网站图标
// ---------------------------------------------------------------------------

interface CardProbe {
  readonly title: string;
  readonly host: string;
  /** 卡片正文的标签：可打开是 A，不可打开是 DIV。 */
  readonly bodyTag: string;
  readonly href: string | null;
  readonly target: string | null;
  readonly rel: string | null;
  readonly disabled: boolean;
  /** li 上的 title 属性（悬停提示）。 */
  readonly tooltip: string;
  /** 只给辅助技术读的原因文字。 */
  readonly reason: string;
  /** li 的鼠标光标：禁用卡片是 not-allowed。 */
  readonly cursor: string;
  readonly avatar: string | null;
  readonly hue: string | null;
  readonly hasGenericIcon: boolean;
  readonly imgSrc: string | null;
}

const CARD_EXPRESSION = `Array.from(document.querySelectorAll('.group[data-kind="direct"] ul[role="list"] > li')).map((li) => {
  const link = li.querySelector('a.card__body');
  const img = li.querySelector('img.card__favicon');
  const avatar = li.querySelector('.card__avatar');
  return {
    title: li.querySelector('.card__title')?.textContent ?? '',
    host: li.querySelector('.card__host-text')?.textContent ?? '',
    bodyTag: li.querySelector('.card__body')?.tagName ?? '',
    href: link?.getAttribute('href') ?? null,
    target: link?.getAttribute('target') ?? null,
    rel: link?.getAttribute('rel') ?? null,
    disabled: li.classList.contains('card--disabled'),
    tooltip: li.getAttribute('title') ?? '',
    reason: li.querySelector('.card__reason')?.textContent ?? '',
    cursor: getComputedStyle(li).cursor,
    avatar: avatar ? avatar.textContent : null,
    hue: avatar?.getAttribute('data-hue') ?? null,
    hasGenericIcon: li.querySelector('.card__generic') !== null,
    imgSrc: img?.getAttribute('src') ?? null,
  };
})`;

async function readCards(cdp: CdpClient, sessionId: string): Promise<CardProbe[]> {
  const rows = await evaluate<unknown>(cdp, sessionId, CARD_EXPRESSION);
  return asArray(rows).map((row) => {
    const record = asRecord(row);
    const text = (key: string): string => asString(record?.[key]) ?? '';
    const nullable = (key: string): string | null => asString(record?.[key]) ?? null;
    return {
      title: text('title'),
      host: text('host'),
      bodyTag: text('bodyTag'),
      href: nullable('href'),
      target: nullable('target'),
      rel: nullable('rel'),
      disabled: record?.['disabled'] === true,
      tooltip: text('tooltip'),
      reason: text('reason'),
      cursor: text('cursor'),
      avatar: nullable('avatar'),
      hue: nullable('hue'),
      hasGenericIcon: record?.['hasGenericIcon'] === true,
      imgSrc: nullable('imgSrc'),
    };
  });
}

/** 票 02 的断言口径：条数、顺序、标题与域名。 */
const sameRows = (actual: readonly CardProbe[], expected: readonly ExpectedCard[]): boolean =>
  actual.length === expected.length &&
  actual.every((card, i) => {
    const pair = expected[i];
    return pair !== undefined && card.title === pair.title && card.host === pair.host;
  });

async function assertDirectBookmarks(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  console.log('\n[票 02 直属书签卡片]');
  const cards = await readCards(cdp, sessionId);
  checks.add(
    `卡片数等于书签栏直属书签数（${EXPECTED_BAR_CARDS.length}），顺序与 Chrome 一致，标题与域名正确`,
    sameRows(cards, EXPECTED_BAR_CARDS),
    JSON.stringify(cards.map(({ title, host }) => [title, host])),
  );
}

/** 图标缺失的回退到位后返回 true：可打开卡片都是首字母占位、不可打开卡片都是通用图标且没请求图标。 */
const cardsSettled = (cards: readonly CardProbe[] | undefined, expected: readonly ExpectedCard[]): boolean =>
  cards !== undefined &&
  sameRows(cards, expected) &&
  cards.every((card, i) => {
    const want = expected[i];
    if (want === undefined) return false;
    if (!want.openable) return card.imgSrc === null && card.hasGenericIcon;
    return card.imgSrc === null && card.avatar === (want.placeholder ?? null);
  });

const relWords = (rel: string | null): string[] =>
  (rel ?? '')
    .split(/\s+/)
    .filter((word) => word !== '')
    .sort();

const EXPECTED_REL_WORDS = ['noopener', 'noreferrer'];

async function assertCardsAndFavicons(
  cdp: CdpClient,
  sessionId: string,
  checks: Checks,
  events: PageEvents,
): Promise<void> {
  console.log('\n[票 03 卡片与网站图标]');
  const settled = await waitForExpression<CardProbe[]>(
    cdp,
    sessionId,
    CARD_EXPRESSION,
    (cards) => cardsSettled(cards, EXPECTED_BAR_CARDS),
    3_000,
  );
  checks.add(
    '图标缓存缺失时可打开卡片换成首字母占位（无破图、无残留 img）',
    settled.ok,
    JSON.stringify(settled.value?.map((card) => [card.title, card.avatar, card.imgSrc])),
  );
  const cards = settled.value ?? (await readCards(cdp, sessionId));

  const openableProblems = EXPECTED_BAR_CARDS.flatMap((want, index) => {
    if (!want.openable) return [];
    const card = cards[index];
    if (card === undefined) return [`${want.title}：缺这张卡片`];
    const problems: string[] = [];
    if (card.bodyTag !== 'A') problems.push(`正文不是 <a>（${card.bodyTag || '无'}）`);
    if (card.href !== want.url) problems.push(`href=${JSON.stringify(card.href)}`);
    if (card.target !== '_blank') problems.push(`target=${JSON.stringify(card.target)}`);
    if (JSON.stringify(relWords(card.rel)) !== JSON.stringify(EXPECTED_REL_WORDS)) {
      problems.push(`rel=${JSON.stringify(card.rel)}`);
    }
    if (card.disabled || card.tooltip !== '' || card.reason !== '') problems.push('带上了禁用标记或原因');
    if (card.cursor === 'not-allowed') problems.push('带上了禁用光标');
    if (card.hasGenericIcon) problems.push('用了通用图标');
    return problems.map((problem) => `${want.title}：${problem}`);
  });
  checks.add(
    '可打开书签是原生链接 <a>：target="_blank"、rel="noopener noreferrer"、href 是书签地址，无禁用标记',
    openableProblems.length === 0,
    openableProblems.join(' | ') || undefined,
  );

  const placeholderProblems = EXPECTED_BAR_CARDS.flatMap((want, index) => {
    if (!want.openable) return [];
    const card = cards[index];
    if (card === undefined) return [`${want.title}：缺这张卡片`];
    const problems: string[] = [];
    if (card.avatar !== want.placeholder) problems.push(`占位文字=${JSON.stringify(card.avatar)}`);
    if (card.hue === null || !/^[0-7]$/.test(card.hue)) problems.push(`色相档=${JSON.stringify(card.hue)}`);
    return problems.map((problem) => `${want.title}：${problem}`);
  });
  checks.add(
    '首字母占位：首字母正确且色相档落在 0..7',
    placeholderProblems.length === 0,
    placeholderProblems.join(' | ') || undefined,
  );

  const disabledIndex = EXPECTED_BAR_CARDS.findIndex((card) => !card.openable);
  const disabledWant = EXPECTED_BAR_CARDS[disabledIndex];
  const disabledCard = cards[disabledIndex];
  const disabledProblems: string[] = [];
  if (disabledWant !== undefined && disabledCard !== undefined) {
    if (disabledCard.bodyTag !== 'DIV') disabledProblems.push(`正文标签=${disabledCard.bodyTag || '无'}`);
    if (!disabledCard.disabled) disabledProblems.push('缺 card--disabled 禁用样式');
    if (disabledCard.cursor !== 'not-allowed') disabledProblems.push(`光标=${JSON.stringify(disabledCard.cursor)}`);
    if (disabledCard.tooltip !== disabledWant.reason) disabledProblems.push(`悬停提示=${JSON.stringify(disabledCard.tooltip)}`);
    if (disabledCard.reason !== disabledWant.reason) disabledProblems.push(`辅助原因=${JSON.stringify(disabledCard.reason)}`);
    if (!disabledCard.hasGenericIcon) disabledProblems.push('缺通用图标');
    if (disabledCard.imgSrc !== null) disabledProblems.push(`请求了图标：${disabledCard.imgSrc}`);
    if (disabledCard.href !== null || disabledCard.target !== null) disabledProblems.push('带上了链接属性');
  } else {
    disabledProblems.push('没有找到不可打开书签卡片');
  }
  checks.add(
    `不可打开书签「${disabledWant?.title ?? '?'}」是禁用卡片：非链接、有禁用样式与禁用光标、悬停原因「${disabledWant?.reason ?? '?'}」、通用图标、无图标请求`,
    disabledProblems.length === 0,
    disabledProblems.join(' | ') || undefined,
  );

  const faviconRequests = events.requests.filter((url) => url.includes('/_favicon/'));
  const foreignFavicon = faviconRequests.filter((url) => !url.startsWith('chrome-extension://'));
  const requestedPages = faviconRequests.map((url) => new URL(url).searchParams.get('pageUrl'));
  const probeRequests = requestedPages.filter((pageUrl) => pageUrl === FAVICON_PROBE_PAGE_URL);
  const requestedBookmarks = new Set(
    requestedPages.filter((pageUrl): pageUrl is string => pageUrl !== null && pageUrl !== FAVICON_PROBE_PAGE_URL),
  );
  const openableUrls = new Set(EXPECTED_BAR_VIEW_CARDS.filter((card) => card.openable).map((card) => card.url));
  checks.add(
    `图标请求只针对可打开书签（${requestedBookmarks.size}/${openableUrls.size} 个可打开书签，外加 1 个默认图标探针，不请求不可打开书签）`,
    faviconRequests.length > 0 &&
      foreignFavicon.length === 0 &&
      requestedBookmarks.size === openableUrls.size &&
      [...requestedBookmarks].every((pageUrl) => openableUrls.has(pageUrl)) &&
      probeRequests.length === 1,
    JSON.stringify(requestedPages),
  );
}

/** 在页面里算卡片文字（标题 / 域名 / 首字母占位）的最小对比度：WCAG 相对亮度对比，半透明颜色先叠到实际背景上。 */
const CARD_CONTRAST_EXPRESSION = `(() => {
  const parse = (value) => {
    const parts = (value.match(/[0-9.]+/g) || []).map(Number);
    const rgb = value.startsWith('color(') ? parts.slice(0, 3).map((v) => v * 255) : parts.slice(0, 3);
    return [rgb[0], rgb[1], rgb[2], parts.length > 3 ? parts[3] : 1];
  };
  const over = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3]));
  const backgroundOf = (el) => {
    const layers = [];
    for (let node = el; node; node = node.parentElement) {
      const color = parse(getComputedStyle(node).backgroundColor);
      if (color[3] > 0) layers.push(color);
      if (color[3] >= 1) break;
    }
    let result = [255, 255, 255];
    for (const layer of layers.reverse()) result = over(layer, result);
    return result;
  };
  const luminance = (rgb) => {
    const linear = rgb.map((channel) => {
      const s = channel / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  };
  const contrast = (el) => {
    const bg = backgroundOf(el);
    const fg = over(parse(getComputedStyle(el).color), bg);
    const l1 = luminance(fg);
    const l2 = luminance(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const targets = Array.from(document.querySelectorAll('.card__avatar, .card__title, .card__host'));
  if (targets.length === 0) return null;
  const worst = targets.map(contrast).reduce((min, value) => Math.min(min, value), Infinity);
  return worst;
})()`;

const MIN_CARD_CONTRAST = 4.5;

function assertContrast(theme: string, value: number | undefined, checks: Checks): void {
  checks.add(
    `${theme}下卡片文字与首字母占位对比度 ≥ ${MIN_CARD_CONTRAST}（实测 ${value?.toFixed(2) ?? '?'}）`,
    typeof value === 'number' && value >= MIN_CARD_CONTRAST,
  );
}

/** 票 03：首字母占位与禁用卡片文字在浅色与深色主题下都可读（用 Emulation.setEmulatedMedia 切系统深浅色）。 */
async function assertCardContrast(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  console.log('\n[票 03 卡片文字深浅主题可读]');
  await cdp.send('Emulation.setEmulatedMedia', {}, sessionId);
  assertContrast('浅色主题', await evaluate<number>(cdp, sessionId, CARD_CONTRAST_EXPRESSION), checks);
  await cdp.send(
    'Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-color-scheme', value: 'dark' }] },
    sessionId,
  );
  assertContrast('深色主题', await evaluate<number>(cdp, sessionId, CARD_CONTRAST_EXPRESSION), checks);
  await screenshot(cdp, sessionId, 'newtab-dark.png');
  await cdp.send('Emulation.setEmulatedMedia', {}, sessionId);
  await screenshot(cdp, sessionId, 'newtab.png');
}

/** 在页面上下文里用 chrome.bookmarks 增删一条书签（测试代码，不是扩展代码），断言页面 1 秒内跟随。 */
async function assertLiveFollow(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  console.log('\n[票 02 实时跟随]');
  const CREATE_EXPRESSION = `(async () => {
    const [root] = await chrome.bookmarks.getTree();
    const bar = root.children[0];
    const node = await chrome.bookmarks.create({ parentId: bar.id, title: ${JSON.stringify(SMOKE_CREATED_BOOKMARK.title)}, url: ${JSON.stringify(SMOKE_CREATED_BOOKMARK.url)} });
    return node.id;
  })()`;
  const createdId = await evaluate<string>(cdp, sessionId, CREATE_EXPRESSION);
  checks.add('通过 CDP 在页面上下文新建了一条书签', typeof createdId === 'string' && createdId !== '', String(createdId));

  const withCreated: readonly ExpectedCard[] = [...EXPECTED_BAR_CARDS, SMOKE_CREATED_CARD];
  const afterCreate = await waitForExpression<CardProbe[]>(cdp, sessionId, CARD_EXPRESSION, (cards) => sameRows(cards, withCreated), 1_000);
  checks.add(
    `新建后页面在 1 秒内跟随（实测 ${afterCreate.elapsedMs} ms）`,
    afterCreate.ok,
    JSON.stringify(afterCreate.value?.map((card) => [card.title, card.host])),
  );
  await screenshot(cdp, sessionId, 'newtab-after-create.png');

  const removeExpression = `chrome.bookmarks.remove(${JSON.stringify(createdId ?? '')})`;
  await evaluate<unknown>(cdp, sessionId, removeExpression).catch(() => undefined);
  const afterRemove = await waitForExpression<CardProbe[]>(cdp, sessionId, CARD_EXPRESSION, (cards) => sameRows(cards, EXPECTED_BAR_CARDS), 1_000);
  checks.add(
    `删除后页面在 1 秒内跟随（实测 ${afterRemove.elapsedMs} ms）`,
    afterRemove.ok,
    JSON.stringify(afterRemove.value?.map((card) => [card.title, card.host])),
  );
}

// ---------------------------------------------------------------------------
// 票 09：基准字号与字体栈、读取中的骨架
// ---------------------------------------------------------------------------

const TYPE_SCALE_EXPRESSION = `(() => {
  const size = (selector) => {
    const el = document.querySelector(selector);
    return el ? parseFloat(getComputedStyle(el).fontSize) : null;
  };
  return {
    root: size('html'),
    body: size('body'),
    title: size('.card__title'),
    host: size('.card__host'),
    family: getComputedStyle(document.body).fontFamily,
  };
})()`;

/** 票 09：浏览器会往新标签页注入 `body { font-size: 75% }`；页面必须显式声明基准字号与字体栈，卡片标题要大于域名。 */
async function assertTypography(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  console.log('\n[票 09 基准字号与字体栈]');
  const probe = asRecord(await evaluate<unknown>(cdp, sessionId, TYPE_SCALE_EXPRESSION));
  const want = EXPECTED_TYPE_SCALE;
  const family = asString(probe?.['family']) ?? '';
  checks.add(
    `根元素与 body 的计算字号都是 ${want.baseFontSize}px（没有被浏览器注入的 body{font-size:75%} 压小）`,
    probe?.['root'] === want.baseFontSize && probe?.['body'] === want.baseFontSize,
    JSON.stringify(probe),
  );
  checks.add(
    `卡片标题 ${want.cardTitleFontSize}px 大于域名 ${want.cardHostFontSize}px（主文字不小过辅文字）`,
    probe?.['title'] === want.cardTitleFontSize && probe?.['host'] === want.cardHostFontSize,
    JSON.stringify(probe),
  );
  checks.add(
    `body 的字体栈以 ${want.bodyFontFamilyStart} 开头（页面自己声明的系统字体栈）`,
    family.startsWith(want.bodyFontFamilyStart),
    family,
  );
}

const SKELETON_EXPRESSION = `(() => {
  const skeleton = document.querySelector('.skeleton');
  if (!skeleton) return null;
  const cards = skeleton.querySelector('.cards');
  const rect = (el) => {
    if (!el) return null;
    const box = el.getBoundingClientRect();
    return { w: Math.round(box.width), h: Math.round(box.height) };
  };
  return {
    role: skeleton.getAttribute('role') ?? '',
    busy: skeleton.getAttribute('aria-busy') ?? '',
    cards: skeleton.querySelectorAll('.skeleton__card').length,
    columns: cards ? getComputedStyle(cards).gridTemplateColumns.split(' ').filter(Boolean).length : 0,
    card: rect(skeleton.querySelector('.skeleton__card')),
    sidebarRows: document.querySelectorAll('.sidebar__skeleton .skeleton__row').length,
    row: rect(document.querySelector('.sidebar__skeleton .skeleton__row')),
    rowCounts: document.querySelectorAll('.tree-row__count').length,
    summary: document.querySelector('.sidebar__summary') !== null,
    h1: document.querySelector('h1')?.textContent ?? null,
  };
})()`;

/** 真实布局里第一张卡片与第一行文件夹的尺寸，用来核对骨架与它同形。 */
const REAL_SHAPE_EXPRESSION = `(() => {
  const rect = (el) => {
    if (!el) return null;
    const box = el.getBoundingClientRect();
    return { w: Math.round(box.width), h: Math.round(box.height) };
  };
  return {
    card: rect(document.querySelector('.group[data-kind="direct"] .cards > li')),
    row: rect(document.querySelector('.sidebar [role="treeitem"]')),
  };
})()`;

/** 让首次读取永远不返回：页面停在读取中的骨架态。这是测试代码，在页面上下文里替换，不经过扩展代码。 */
const NEVER_RESOLVING_TREE_SOURCE = `(() => { try { chrome.bookmarks.getTree = () => new Promise(() => {}); } catch (error) {} })();`;

/** 票 09：读取中的骨架与真实布局同形（列数、列宽、行高），加载完成时不跳动。 */
async function assertSkeletonLayout(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  console.log('\n[票 09 读取中的骨架]');
  const { identifier } = await cdp.send<{ identifier: string }>(
    'Page.addScriptToEvaluateOnNewDocument',
    { source: NEVER_RESOLVING_TREE_SOURCE },
    sessionId,
  );
  await cdp.send('Page.reload', {}, sessionId);
  const shown = await waitForExpression<unknown>(
    cdp,
    sessionId,
    SKELETON_EXPRESSION,
    (value) => asRecord(value)?.['cards'] === EXPECTED_SKELETON.cards,
    10_000,
  );
  const probe = asRecord(shown.value);
  await screenshot(cdp, sessionId, 'newtab-skeleton.png');
  await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, sessionId);
  await cdp.send('Page.reload', {}, sessionId);
  await waitForPage(cdp, sessionId, (state) => state.readyState === 'complete' && state.h1 === FIXTURE_FOLDER_NAMES.bar, 10_000);
  const real = asRecord(await evaluate<unknown>(cdp, sessionId, REAL_SHAPE_EXPRESSION));
  const skeletonCard = asRecord(probe?.['card']);
  const realCard = asRecord(real?.['card']);
  const skeletonRow = asRecord(probe?.['row']);
  const realRow = asRecord(real?.['row']);
  checks.add(
    `读取中显示骨架（role=status、aria-busy）：主视图 ${EXPECTED_SKELETON.cards} 张占位卡片、${EXPECTED_GRID_COLUMNS.narrow} 列，侧栏 ${EXPECTED_SKELETON.sidebarRows} 行占位，此时没有主视图标题`,
    shown.ok &&
      probe?.['role'] === 'status' &&
      probe?.['busy'] === 'true' &&
      probe?.['cards'] === EXPECTED_SKELETON.cards &&
      probe?.['columns'] === EXPECTED_GRID_COLUMNS.narrow &&
      probe?.['sidebarRows'] === EXPECTED_SKELETON.sidebarRows &&
      probe?.['h1'] === null,
    JSON.stringify(probe),
  );
  const near = (a: unknown, b: unknown): boolean => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1;
  checks.add(
    '读取中侧栏不显示行计数与底部概览（快照为 null 时不闪 0）',
    probe?.['rowCounts'] === 0 && probe?.['summary'] === false,
    JSON.stringify({ rowCounts: probe?.['rowCounts'], summary: probe?.['summary'] }),
  );
  checks.add(
    '骨架与真实布局同形：占位卡片的宽度与高度、占位行的高度都与加载完成后一致',
    near(skeletonCard?.['w'], realCard?.['w']) &&
      near(skeletonCard?.['h'], realCard?.['h']) &&
      near(skeletonRow?.['h'], realRow?.['h']),
    JSON.stringify({ skeletonCard, realCard, skeletonRow, realRow }),
  );
}

// ---------------------------------------------------------------------------
// 票 04：侧栏文件夹树、导航与分组
// ---------------------------------------------------------------------------

interface SidebarRowProbe {
  readonly id: string;
  readonly name: string;
  readonly level: number;
  readonly current: boolean;
  readonly expanded: string | null;
  readonly hasToggle: boolean;
  readonly hasStaticToggle: boolean;
  readonly inTreeView: boolean;
}

interface SidebarProbe {
  readonly hasTree: boolean;
  readonly rows: readonly SidebarRowProbe[];
}

interface ChipProbe {
  readonly name: string;
  /** 界面上显示的数量文字：数字，空的子文件夹是「空」。 */
  readonly countText: string;
  readonly label: string;
}

interface GroupProbe {
  readonly name: string;
  readonly kind: string;
  readonly folderId: string;
  /** 分组头的直属书签数；直属书签组没有分组头，是 null。 */
  readonly count: number | null;
  /** 有没有分组头（直属书签组没有）。 */
  readonly hasHeader: boolean;
  /** 分组头里有没有「进入文件夹」的按钮。 */
  readonly canEnter: boolean;
  readonly chips: readonly ChipProbe[];
  readonly cardTitles: readonly string[];
}

interface BreadcrumbProbe {
  readonly items: readonly string[];
  readonly links: readonly string[];
  readonly current: string | null;
}

interface SidebarLayout {
  readonly inert: boolean;
  readonly display: string;
  readonly sidebarWidth: number;
  readonly mainWidth: number;
}

interface ToastProbe {
  readonly text: string;
  readonly role: string;
  readonly pointerEvents: string;
}

const SIDEBAR_EXPRESSION = `(() => {
  const tree = document.querySelector('[role="tree"]');
  const treeRect = tree ? tree.getBoundingClientRect() : null;
  const rows = Array.from(document.querySelectorAll('[role="treeitem"]'));
  return {
    hasTree: tree !== null,
    rows: rows.map((row) => {
      const rect = row.getBoundingClientRect();
      return {
        id: row.getAttribute('data-folder-id') ?? '',
        name: row.querySelector('.tree-row__name')?.textContent ?? '',
        level: Number(row.getAttribute('aria-level') ?? '0'),
        current: row.getAttribute('aria-current') === 'true',
        expanded: row.getAttribute('aria-expanded'),
        hasToggle: row.querySelector('button.tree-row__toggle') !== null,
        hasStaticToggle: row.querySelector('.tree-row__toggle--static') !== null,
        inTreeView: treeRect !== null && rect.top >= treeRect.top - 1 && rect.bottom <= treeRect.bottom + 1,
      };
    }),
  };
})()`;

const GROUPS_EXPRESSION = `Array.from(document.querySelectorAll('.groups > .group')).map((group) => {
  const countText = group.querySelector('.group__count')?.textContent ?? null;
  return {
    name: group.querySelector('.group__name')?.textContent ?? '',
    kind: group.getAttribute('data-kind') ?? '',
    folderId: group.getAttribute('data-folder-id') ?? '',
    count: countText === null ? null : Number(countText),
    hasHeader: group.querySelector('.group__header') !== null,
    canEnter: group.querySelector('.group__enter') !== null,
    chips: Array.from(group.querySelectorAll('.chip')).map((chip) => ({
      name: chip.querySelector('.chip__name')?.textContent ?? '',
      countText: chip.querySelector('.chip__count')?.textContent ?? '',
      label: chip.getAttribute('aria-label') ?? '',
    })),
    cardTitles: Array.from(group.querySelectorAll('ul[role="list"] > li')).map((li) => li.querySelector('.card__title')?.textContent ?? ''),
  };
})`;

const BREADCRUMBS_EXPRESSION = `({
  items: Array.from(document.querySelectorAll('.breadcrumbs__item')).map((item) => item.textContent?.trim() ?? ''),
  links: Array.from(document.querySelectorAll('.breadcrumbs__link')).map((item) => item.textContent?.trim() ?? ''),
  current: document.querySelector('.breadcrumbs__current')?.textContent ?? null,
})`;

const GRID_EXPRESSION = `(() => {
  const grid = document.querySelector('.group[data-kind="direct"] .cards');
  const content = document.querySelector('.content');
  if (!grid || !content) return null;
  const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').filter((track) => track !== '').length;
  return {
    columns,
    contentMaxWidth: getComputedStyle(content).maxWidth,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
})()`;

const SIDEBAR_LAYOUT_EXPRESSION = `(() => {
  const sidebar = document.querySelector('aside.sidebar');
  const main = document.querySelector('.main');
  if (!sidebar || !main) return { inert: false, display: '', sidebarWidth: -1, mainWidth: -1 };
  return {
    inert: sidebar.hasAttribute('inert'),
    display: getComputedStyle(sidebar).display,
    sidebarWidth: Math.round(sidebar.getBoundingClientRect().width),
    mainWidth: Math.round(main.getBoundingClientRect().width),
  };
})()`;

const TOAST_EXPRESSION = `(() => {
  const toast = document.querySelector('.toast');
  return toast
    ? { text: toast.textContent ?? '', role: toast.getAttribute('role') ?? '', pointerEvents: getComputedStyle(toast).pointerEvents }
    : null;
})()`;

function asSidebarProbe(value: unknown): SidebarProbe | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  return {
    hasTree: record['hasTree'] === true,
    rows: asArray(record['rows']).flatMap((row) => {
      const item = asRecord(row);
      if (item === undefined) return [];
      return [
        {
          id: asString(item['id']) ?? '',
          name: asString(item['name']) ?? '',
          level: typeof item['level'] === 'number' ? item['level'] : 0,
          current: item['current'] === true,
          expanded: asString(item['expanded']) ?? null,
          hasToggle: item['hasToggle'] === true,
          hasStaticToggle: item['hasStaticToggle'] === true,
          inTreeView: item['inTreeView'] === true,
        },
      ];
    }),
  };
}

function asGroupProbes(value: unknown): readonly GroupProbe[] {
  return asArray(value).flatMap((row) => {
    const group = asRecord(row);
    if (group === undefined) return [];
    return [
      {
        name: asString(group['name']) ?? '',
        kind: asString(group['kind']) ?? '',
        folderId: asString(group['folderId']) ?? '',
        count: typeof group['count'] === 'number' ? group['count'] : null,
        hasHeader: group['hasHeader'] === true,
        canEnter: group['canEnter'] === true,
        chips: asArray(group['chips']).flatMap((chipRow) => {
          const chip = asRecord(chipRow);
          if (chip === undefined) return [];
          return [
            {
              name: asString(chip['name']) ?? '',
              countText: asString(chip['countText']) ?? '',
              label: asString(chip['label']) ?? '',
            },
          ];
        }),
        cardTitles: asStringArray(group['cardTitles']),
      },
    ];
  });
}

function asBreadcrumbProbe(value: unknown): BreadcrumbProbe | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  return {
    items: asStringArray(record['items']),
    links: asStringArray(record['links']),
    current: asString(record['current']) ?? null,
  };
}

function asLayoutProbe(value: unknown): SidebarLayout | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  return {
    inert: record['inert'] === true,
    display: asString(record['display']) ?? '',
    sidebarWidth: typeof record['sidebarWidth'] === 'number' ? record['sidebarWidth'] : -1,
    mainWidth: typeof record['mainWidth'] === 'number' ? record['mainWidth'] : -1,
  };
}

function asToastProbe(value: unknown): ToastProbe | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  return {
    text: asString(record['text']) ?? '',
    role: asString(record['role']) ?? '',
    pointerEvents: asString(record['pointerEvents']) ?? '',
  };
}

function groupsMatch(actual: readonly GroupProbe[], expected: readonly ExpectedGroup[]): boolean {
  return (
    actual.length === expected.length &&
    actual.every((group, i) => {
      const want = expected[i];
      if (want === undefined) return false;
      return (
        group.name === want.name &&
        group.kind === want.kind &&
        group.count === want.count &&
        // 直属书签组没有分组头；子文件夹组的分组头里有「进入文件夹」的按钮。
        group.hasHeader === (want.kind === 'folder') &&
        group.canEnter === (want.kind === 'folder') &&
        group.chips.length === want.chips.length &&
        group.chips.every((chip, j) => {
          const wantChip = want.chips[j];
          return wantChip !== undefined && chip.name === wantChip.name && chip.countText === wantChip.countText;
        })
      );
    })
  );
}

async function waitForSidebar(
  cdp: CdpClient,
  sessionId: string,
  predicate: (probe: SidebarProbe) => boolean,
  timeoutMs: number,
): Promise<{ readonly probe: SidebarProbe | undefined; readonly ok: boolean }> {
  const deadline = Date.now() + timeoutMs;
  let last: SidebarProbe | undefined;
  for (;;) {
    last = asSidebarProbe(await evaluate<unknown>(cdp, sessionId, SIDEBAR_EXPRESSION));
    if (last !== undefined && predicate(last)) return { probe: last, ok: true };
    if (Date.now() >= deadline) return { probe: last, ok: false };
    await sleep(50);
  }
}

async function waitForGroups(
  cdp: CdpClient,
  sessionId: string,
  predicate: (groups: readonly GroupProbe[]) => boolean,
  timeoutMs: number,
): Promise<{ readonly value: readonly GroupProbe[] | undefined; readonly ok: boolean }> {
  const deadline = Date.now() + timeoutMs;
  let last: readonly GroupProbe[] | undefined;
  for (;;) {
    last = asGroupProbes(await evaluate<unknown>(cdp, sessionId, GROUPS_EXPRESSION));
    if (predicate(last)) return { value: last, ok: true };
    if (Date.now() >= deadline) return { value: last, ok: false };
    await sleep(50);
  }
}

async function readGroups(cdp: CdpClient, sessionId: string): Promise<readonly GroupProbe[]> {
  return asGroupProbes(await evaluate<unknown>(cdp, sessionId, GROUPS_EXPRESSION));
}

async function waitForH1(
  cdp: CdpClient,
  sessionId: string,
  expected: string,
  timeoutMs: number,
): Promise<{ readonly value: string | null; readonly ok: boolean }> {
  const result = await waitForExpression<string | null>(
    cdp,
    sessionId,
    `document.querySelector('h1')?.textContent ?? null`,
    (value) => value === expected,
    timeoutMs,
  );
  return { value: result.value ?? null, ok: result.ok };
}

async function waitForBreadcrumbs(
  cdp: CdpClient,
  sessionId: string,
  items: readonly string[],
  links: readonly string[],
  timeoutMs: number,
): Promise<{ readonly value: BreadcrumbProbe | undefined; readonly ok: boolean }> {
  const result = await waitForExpression<unknown>(
    cdp,
    sessionId,
    BREADCRUMBS_EXPRESSION,
    (value) => {
      const probe = asBreadcrumbProbe(value);
      return (
        probe !== undefined &&
        JSON.stringify(probe.items) === JSON.stringify(items) &&
        JSON.stringify(probe.links) === JSON.stringify(links)
      );
    },
    timeoutMs,
  );
  const probe = asBreadcrumbProbe(result.value);
  return { value: probe, ok: result.ok };
}

async function waitForLayout(
  cdp: CdpClient,
  sessionId: string,
  predicate: (layout: SidebarLayout) => boolean,
  timeoutMs: number,
): Promise<{ readonly value: SidebarLayout | undefined; readonly ok: boolean }> {
  const result = await waitForExpression<unknown>(
    cdp,
    sessionId,
    SIDEBAR_LAYOUT_EXPRESSION,
    (value) => {
      const layout = asLayoutProbe(value);
      return layout !== undefined && predicate(layout);
    },
    timeoutMs,
  );
  return { value: asLayoutProbe(result.value), ok: result.ok };
}

async function readBreadcrumbs(cdp: CdpClient, sessionId: string): Promise<BreadcrumbProbe | undefined> {
  return asBreadcrumbProbe(await evaluate<unknown>(cdp, sessionId, BREADCRUMBS_EXPRESSION));
}

async function readStoredFolder(cdp: CdpClient, sessionId: string): Promise<string | null | undefined> {
  return evaluate<string | null>(cdp, sessionId, `localStorage.getItem(${JSON.stringify(EXPECTED_LAST_FOLDER_KEY)})`);
}

/** 用真实的鼠标事件（CDP Input）点页面里的元素：先滚到可见再点它中心。 */
async function clickExpression(
  cdp: CdpClient,
  sessionId: string,
  elementExpression: string,
  button: 'left' | 'middle' = 'left',
): Promise<boolean> {
  const center = asRecord(
    await evaluate<unknown>(
      cdp,
      sessionId,
      `(() => {
        const el = ${elementExpression};
        if (!el) return null;
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const rect = el.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`,
    ),
  );
  const x = center?.['x'];
  const y = center?.['y'];
  if (typeof x !== 'number' || typeof y !== 'number') return false;
  const pressedButtons = button === 'left' ? 1 : 4;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, sessionId);
  await cdp.send(
    'Input.dispatchMouseEvent',
    { type: 'mousePressed', x, y, button, buttons: pressedButtons, clickCount: 1 },
    sessionId,
  );
  await cdp.send(
    'Input.dispatchMouseEvent',
    { type: 'mouseReleased', x, y, button, buttons: 0, clickCount: 1 },
    sessionId,
  );
  return true;
}

const sidebarRowExpression = (name: string): string =>
  `Array.from(document.querySelectorAll('[role="treeitem"]')).find((row) => row.querySelector('.tree-row__name')?.textContent === ${JSON.stringify(name)}) ?? null`;

const chipExpression = (name: string): string =>
  `Array.from(document.querySelectorAll('.groups .chip')).find((chip) => chip.querySelector('.chip__name')?.textContent === ${JSON.stringify(name)}) ?? null`;

const groupToggleExpression = (name: string): string =>
  `Array.from(document.querySelectorAll('.groups > .group')).find((group) => group.querySelector('.group__name')?.textContent === ${JSON.stringify(name)})?.querySelector('.group__toggle') ?? null`;

/** 分组头整行的「进入文件夹」按钮（票 09）。 */
const groupEnterExpression = (name: string): string =>
  `Array.from(document.querySelectorAll('.groups > .group')).find((group) => group.querySelector('.group__name')?.textContent === ${JSON.stringify(name)})?.querySelector('.group__enter') ?? null`;

const breadcrumbLinkExpression = (name: string): string =>
  `Array.from(document.querySelectorAll('.breadcrumbs__link')).find((link) => (link.textContent ?? '').trim() === ${JSON.stringify(name)}) ?? null`;

const sidebarRowToggleExpression = (name: string): string =>
  `(() => { const row = ${sidebarRowExpression(name)}; return row ? row.querySelector('button.tree-row__toggle') : null; })()`;

const sidebarNames = (probe: SidebarProbe | undefined): readonly string[] => (probe?.rows ?? []).map((row) => row.name);

/** 票 04：侧栏树、面包屑、分组与芯片、侧栏开关、切换文件夹（含持久化）与删除当前文件夹回退。 */
async function assertSidebarNavigation(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  console.log('\n[票 04 侧栏、导航与分组]');

  const initialSidebar = await waitForSidebar(
    cdp,
    sessionId,
    (probe) => probe.hasTree && probe.rows.some((row) => row.current),
    3_000,
  );
  const rootNames = (initialSidebar.probe?.rows ?? []).filter((row) => row.level === 1).map((row) => row.name);
  checks.add(
    `侧栏是 role="tree" 的文件夹树，显示 ${EXPECTED_SIDEBAR_ROOTS.length} 个根文件夹（${EXPECTED_SIDEBAR_ROOTS.join(' / ')}；空的移动设备书签不显示）`,
    initialSidebar.ok && JSON.stringify(rootNames) === JSON.stringify(EXPECTED_SIDEBAR_ROOTS),
    JSON.stringify({ hasTree: initialSidebar.probe?.hasTree, rootNames }),
  );
  const barRow = (initialSidebar.probe?.rows ?? []).find((row) => row.name === FIXTURE_FOLDER_NAMES.bar);
  const otherRow = (initialSidebar.probe?.rows ?? []).find((row) => row.name === FIXTURE_FOLDER_NAMES.other);
  checks.add(
    '当前文件夹「书签栏」在侧栏高亮（aria-current）、默认展开，箭头是可点的折叠按钮（可手动收起）并滚动到可见',
    barRow?.current === true && barRow.inTreeView && barRow.expanded === 'true' && barRow.hasToggle && !barRow.hasStaticToggle,
    JSON.stringify(barRow),
  );
  checks.add(
    '当前文件夹「书签栏」自身默认展开，直接子文件夹「工作」「工具」默认可见',
    JSON.stringify(sidebarNames(initialSidebar.probe)) === JSON.stringify(EXPECTED_BAR_SIDEBAR_ROWS),
    JSON.stringify(sidebarNames(initialSidebar.probe)),
  );
  checks.add(
    '没有子文件夹的「其他书签」行不显示展开箭头',
    otherRow !== undefined && !otherRow.hasToggle && !otherRow.hasStaticToggle,
    JSON.stringify(otherRow),
  );

  const collapseCurrentClick = await clickExpression(cdp, sessionId, sidebarRowToggleExpression(FIXTURE_FOLDER_NAMES.bar));
  const currentCollapsed = await waitForSidebar(
    cdp,
    sessionId,
    (probe) =>
      probe.rows.some((row) => row.name === FIXTURE_FOLDER_NAMES.bar && row.current && row.expanded === 'false') &&
      !probe.rows.some((row) => row.name === FIXTURE_FOLDER_NAMES.work || row.name === FIXTURE_FOLDER_NAMES.tools),
    1_500,
  );
  const reExpandCurrentClick = await clickExpression(cdp, sessionId, sidebarRowToggleExpression(FIXTURE_FOLDER_NAMES.bar));
  const currentReExpanded = await waitForSidebar(
    cdp,
    sessionId,
    (probe) =>
      JSON.stringify(sidebarNames(probe)) === JSON.stringify(EXPECTED_BAR_SIDEBAR_ROWS) &&
      probe.rows.find((row) => row.name === FIXTURE_FOLDER_NAMES.bar)?.expanded === 'true',
    1_500,
  );
  checks.add(
    '点当前文件夹「书签栏」的展开箭头可以收起它的子文件夹（当前行保留、高亮不变），再点一次重新展开',
    collapseCurrentClick && currentCollapsed.ok && reExpandCurrentClick && currentReExpanded.ok,
    JSON.stringify({
      collapseCurrentClick,
      collapsed: sidebarNames(currentCollapsed.probe),
      reExpandCurrentClick,
      reExpanded: sidebarNames(currentReExpanded.probe),
    }),
  );

  const groups = await waitForGroups(cdp, sessionId, (value) => groupsMatch(value, EXPECTED_BAR_GROUPS), 2_000);
  checks.add(
    `分组数 = 1 + 子文件夹数（${EXPECTED_BAR_GROUPS.length} 组：${EXPECTED_BAR_GROUPS.map((group) => `${group.name}(${group.count})`).join(' / ')}），第一组是书签栏直属书签`,
    groups.ok,
    JSON.stringify(groups.value?.map((group) => [group.name, group.kind, group.count])),
  );
  const chip = groups.value?.find((group) => group.name === FIXTURE_FOLDER_NAMES.tools)?.chips[0];
  checks.add(
    '「工具」分组里的芯片「前端」文案含共含书签数 2（可见数字与 aria-label 都有）',
    chip !== undefined &&
      chip.name === FIXTURE_FOLDER_NAMES.frontend &&
      chip.countText === '2' &&
      chip.label.includes(FIXTURE_FOLDER_NAMES.frontend) &&
      chip.label.includes('2'),
    JSON.stringify(chip),
  );

  const crumbs = await readBreadcrumbs(cdp, sessionId);
  checks.add(
    '主视图头部只有当前文件夹的标题 H1（路径尾项，也就是当前文件夹本身），根文件夹没有可点的祖先',
    crumbs !== undefined &&
      JSON.stringify(crumbs.items) === JSON.stringify([FIXTURE_FOLDER_NAMES.bar]) &&
      crumbs.links.length === 0 &&
      crumbs.current === FIXTURE_FOLDER_NAMES.bar,
    JSON.stringify(crumbs),
  );

  await assertGridLayout(cdp, sessionId, checks);

  const collapseClicked = await clickExpression(cdp, sessionId, groupToggleExpression(FIXTURE_FOLDER_NAMES.tools));
  const collapsed = await waitForGroups(
    cdp,
    sessionId,
    (value) => {
      const tools = value.find((group) => group.name === FIXTURE_FOLDER_NAMES.tools);
      const direct = value.find((group) => group.kind === 'direct');
      return tools !== undefined && tools.cardTitles.length === 0 && tools.chips.length === 0 && (direct?.cardTitles.length ?? 0) > 0;
    },
    1_500,
  );
  checks.add(
    '点分组头的折叠按钮收起该分组（分组体隐藏、其他分组不受影响）',
    collapseClicked && collapsed.ok,
    JSON.stringify(collapsed.value?.map((group) => [group.name, group.cardTitles.length])),
  );
  await clickExpression(cdp, sessionId, groupToggleExpression(FIXTURE_FOLDER_NAMES.tools));
  await waitForGroups(cdp, sessionId, (value) => groupsMatch(value, EXPECTED_BAR_GROUPS), 1_500);

  const layoutBefore = asLayoutProbe(await evaluate<unknown>(cdp, sessionId, SIDEBAR_LAYOUT_EXPRESSION));
  const toggleClicked = await clickExpression(cdp, sessionId, `document.querySelector('.toolbar__sidebar-toggle') ?? null`);
  const hidden = await waitForLayout(
    cdp,
    sessionId,
    (layout) => layout.inert && layout.display === 'none' && layout.mainWidth === VIEWPORT.width,
    1_500,
  );
  checks.add(
    '工具栏的侧栏开关可收起侧栏：侧栏 inert 且不占位，主视图占满窗口宽度',
    toggleClicked && hidden.ok && (layoutBefore?.sidebarWidth ?? 0) > 0,
    JSON.stringify({ before: layoutBefore, after: hidden.value }),
  );
  await clickExpression(cdp, sessionId, `document.querySelector('.toolbar__sidebar-toggle') ?? null`);
  const shown = await waitForLayout(
    cdp,
    sessionId,
    (layout) => !layout.inert && layout.display !== 'none' && layout.sidebarWidth > 0,
    1_500,
  );
  checks.add('再次点侧栏开关展开侧栏，侧栏恢复且不再 inert', shown.ok, JSON.stringify(shown.value));

  const chipClicked = await clickExpression(cdp, sessionId, chipExpression(FIXTURE_FOLDER_NAMES.frontend));
  const frontH1 = await waitForH1(cdp, sessionId, FIXTURE_FOLDER_NAMES.frontend, 1_500);
  const frontCrumbs = await waitForBreadcrumbs(
    cdp,
    sessionId,
    [FIXTURE_FOLDER_NAMES.bar, FIXTURE_FOLDER_NAMES.tools, FIXTURE_FOLDER_NAMES.frontend],
    [FIXTURE_FOLDER_NAMES.bar, FIXTURE_FOLDER_NAMES.tools],
    1_500,
  );
  checks.add(
    '点芯片「前端」进入该文件夹：主视图标题变为「前端」，面包屑显示祖先路径且祖先可点',
    chipClicked && frontH1.ok && frontCrumbs.ok,
    JSON.stringify({ h1: frontH1.value, crumbs: frontCrumbs.value }),
  );
  const frontGroups = await waitForGroups(cdp, sessionId, (value) => groupsMatch(value, EXPECTED_FRONTEND_GROUPS), 1_500);
  checks.add(
    '进入「前端」后分组数 = 1 + 0（只有当前文件夹直属书签组）',
    frontGroups.ok,
    JSON.stringify(frontGroups.value?.map((group) => [group.name, group.kind, group.count])),
  );
  const frontSidebar = await waitForSidebar(
    cdp,
    sessionId,
    (probe) =>
      JSON.stringify(sidebarNames(probe)) === JSON.stringify(EXPECTED_FRONTEND_SIDEBAR_ROWS) &&
      probe.rows.some((row) => row.name === FIXTURE_FOLDER_NAMES.frontend && row.current && row.inTreeView) &&
      probe.rows.some((row) => row.name === FIXTURE_FOLDER_NAMES.bar && row.expanded === 'true') &&
      probe.rows.some((row) => row.name === FIXTURE_FOLDER_NAMES.tools && row.expanded === 'true'),
    2_000,
  );
  checks.add(
    '当前文件夹的祖先在侧栏自动展开，当前行「前端」高亮并滚动到可见',
    frontSidebar.ok,
    JSON.stringify(frontSidebar.probe?.rows.map((row) => [row.name, row.level, row.current, row.expanded, row.inTreeView])),
  );
  const frontId = frontSidebar.probe?.rows.find((row) => row.name === FIXTURE_FOLDER_NAMES.frontend)?.id ?? '';
  const storedAfterChip = await readStoredFolder(cdp, sessionId);
  checks.add(
    '切换文件夹时把该文件夹写入 localStorage 作为上次浏览的文件夹',
    frontId !== '' && storedAfterChip === frontId,
    `localStorage=${JSON.stringify(storedAfterChip)}，前端 id=${frontId}`,
  );
  await screenshot(cdp, sessionId, 'newtab-folder.png');

  const crumbClicked = await clickExpression(cdp, sessionId, breadcrumbLinkExpression(FIXTURE_FOLDER_NAMES.tools));
  const toolsH1 = await waitForH1(cdp, sessionId, FIXTURE_FOLDER_NAMES.tools, 1_500);
  const toolsCrumbs = await waitForBreadcrumbs(
    cdp,
    sessionId,
    [FIXTURE_FOLDER_NAMES.bar, FIXTURE_FOLDER_NAMES.tools],
    [FIXTURE_FOLDER_NAMES.bar],
    1_500,
  );
  checks.add(
    '点面包屑里的祖先「工具」进入该文件夹',
    crumbClicked && toolsH1.ok && toolsCrumbs.ok,
    JSON.stringify({ h1: toolsH1.value, crumbs: toolsCrumbs.value }),
  );
  const toolsGroups = await waitForGroups(cdp, sessionId, (value) => groupsMatch(value, EXPECTED_TOOLS_GROUPS), 1_500);
  checks.add(
    '「工具」的分组数 = 1 + 1（直属书签组 + 子文件夹「前端」组）',
    toolsGroups.ok,
    JSON.stringify(toolsGroups.value?.map((group) => [group.name, group.kind, group.count])),
  );
  const toolsSidebar = await waitForSidebar(
    cdp,
    sessionId,
    (probe) => JSON.stringify(sidebarNames(probe)) === JSON.stringify(EXPECTED_TOOLS_SIDEBAR_ROWS),
    2_000,
  );
  checks.add(
    '进入「工具」后当前文件夹自身自动展开，显示其直接子文件夹行「前端」',
    toolsSidebar.ok,
    JSON.stringify(sidebarNames(toolsSidebar.probe)),
  );

  await clickExpression(cdp, sessionId, breadcrumbLinkExpression(FIXTURE_FOLDER_NAMES.bar));
  const backH1 = await waitForH1(cdp, sessionId, FIXTURE_FOLDER_NAMES.bar, 1_500);
  checks.add('点面包屑「书签栏」回到书签栏', backH1.ok, String(backH1.value));
  const backSidebar = await waitForSidebar(
    cdp,
    sessionId,
    (probe) => JSON.stringify(sidebarNames(probe)) === JSON.stringify(EXPECTED_BAR_SIDEBAR_ROWS),
    2_000,
  );
  checks.add(
    '离开「工具」后自动展开收回（侧栏不再显示「前端」行）',
    backSidebar.ok,
    JSON.stringify(sidebarNames(backSidebar.probe)),
  );
  await waitForGroups(cdp, sessionId, (value) => groupsMatch(value, EXPECTED_BAR_GROUPS), 2_000);

  const otherClicked = await clickExpression(cdp, sessionId, sidebarRowExpression(FIXTURE_FOLDER_NAMES.other));
  const otherH1 = await waitForH1(cdp, sessionId, FIXTURE_FOLDER_NAMES.other, 1_500);
  const otherGroups = await waitForGroups(cdp, sessionId, (value) => groupsMatch(value, EXPECTED_OTHER_GROUPS), 1_500);
  const otherCrumbs = await waitForBreadcrumbs(cdp, sessionId, [FIXTURE_FOLDER_NAMES.other], [], 1_500);
  checks.add(
    '通过 CDP 点侧栏行「其他书签」切换当前文件夹：主视图标题、分组、面包屑都跟着变',
    otherClicked && otherH1.ok && otherGroups.ok && otherCrumbs.ok,
    JSON.stringify({ h1: otherH1.value, crumbs: otherCrumbs.value }),
  );
  const otherId = otherRow?.id ?? '';
  const storedAfterRow = await readStoredFolder(cdp, sessionId);
  checks.add(
    '点侧栏行后 localStorage 记录的是「其他书签」的 id',
    otherId !== '' && storedAfterRow === otherId,
    `localStorage=${JSON.stringify(storedAfterRow)}，其他书签 id=${otherId}`,
  );
  await waitForSidebar(cdp, sessionId, (probe) => probe.rows.some((row) => row.name === FIXTURE_FOLDER_NAMES.other && row.current), 2_000);

  await evaluate(cdp, sessionId, 'window.__smokeReloadMarker = 1');
  await cdp.send('Page.reload', {}, sessionId);
  const reloaded = await waitForExpression<string | null>(
    cdp,
    sessionId,
    `document.readyState === 'complete' && window.__smokeReloadMarker === undefined ? (document.querySelector('h1')?.textContent ?? null) : null`,
    (value) => value === FIXTURE_FOLDER_NAMES.other,
    10_000,
  );
  checks.add(
    '重新加载页面（相当于打开新标签页）后回到上次浏览的文件夹「其他书签」',
    reloaded.ok,
    JSON.stringify(reloaded.value),
  );
  await waitForSidebar(cdp, sessionId, (probe) => probe.rows.some((row) => row.name === FIXTURE_FOLDER_NAMES.other && row.current), 2_000);

  await clickExpression(cdp, sessionId, sidebarRowExpression(FIXTURE_FOLDER_NAMES.bar));
  const barH1 = await waitForH1(cdp, sessionId, FIXTURE_FOLDER_NAMES.bar, 1_500);
  await waitForGroups(cdp, sessionId, (value) => groupsMatch(value, EXPECTED_BAR_GROUPS), 2_000);
  const expandedSidebar = await waitForSidebar(
    cdp,
    sessionId,
    (probe) => JSON.stringify(sidebarNames(probe)) === JSON.stringify(EXPECTED_BAR_SIDEBAR_ROWS),
    2_000,
  );
  checks.add(
    '点侧栏行「书签栏」成为当前文件夹后，它自身默认展开显示子文件夹行「工作」「工具」，箭头是可点的折叠按钮',
    barH1.ok &&
      expandedSidebar.ok &&
      expandedSidebar.probe?.rows.find((row) => row.name === FIXTURE_FOLDER_NAMES.bar)?.hasToggle === true &&
      expandedSidebar.probe?.rows.find((row) => row.name === FIXTURE_FOLDER_NAMES.bar)?.hasStaticToggle === false,
    JSON.stringify(sidebarNames(expandedSidebar.probe)),
  );
  const expandClicked = await clickExpression(cdp, sessionId, sidebarRowToggleExpression(FIXTURE_FOLDER_NAMES.tools));
  const toolsExpandedByClick = await waitForSidebar(
    cdp,
    sessionId,
    (probe) => probe.rows.some((row) => row.name === FIXTURE_FOLDER_NAMES.frontend),
    1_500,
  );
  checks.add(
    '点侧栏行「工具」的展开箭头展开它，显示子文件夹行「前端」',
    expandClicked && toolsExpandedByClick.ok,
    JSON.stringify(sidebarNames(toolsExpandedByClick.probe)),
  );
  await clickExpression(cdp, sessionId, sidebarRowToggleExpression(FIXTURE_FOLDER_NAMES.tools));
  await waitForSidebar(
    cdp,
    sessionId,
    (probe) => !probe.rows.some((row) => row.name === FIXTURE_FOLDER_NAMES.frontend),
    1_500,
  );
  const focusToolsToggle = await evaluate<boolean>(
    cdp,
    sessionId,
    `(() => {
      const row = ${sidebarRowExpression(FIXTURE_FOLDER_NAMES.tools)};
      const toggle = row ? row.querySelector('button.tree-row__toggle') : null;
      if (!(toggle instanceof HTMLButtonElement)) return false;
      toggle.focus();
      return document.activeElement === toggle;
    })()`,
  );
  await pressKey(cdp, sessionId, ENTER_ACTIVATION_KEY);
  const toolsExpandedByKey = await waitForSidebar(
    cdp,
    sessionId,
    (probe) => probe.rows.some((row) => row.name === FIXTURE_FOLDER_NAMES.frontend),
    1_500,
  );
  const barH1AfterToggleKey = await waitForH1(cdp, sessionId, FIXTURE_FOLDER_NAMES.bar, 1_000);
  checks.add(
    '展开箭头按钮聚焦时按 Enter 只切换展开状态，不会冒泡到行导航进入文件夹',
    focusToolsToggle === true && toolsExpandedByKey.ok && barH1AfterToggleKey.ok,
    JSON.stringify({
      focusToolsToggle,
      rows: sidebarNames(toolsExpandedByKey.probe),
      h1: barH1AfterToggleKey.value,
    }),
  );
  const workClicked = await clickExpression(cdp, sessionId, sidebarRowExpression(FIXTURE_FOLDER_NAMES.work));
  const workH1 = await waitForH1(cdp, sessionId, FIXTURE_FOLDER_NAMES.work, 1_500);
  const workCrumbs = await waitForBreadcrumbs(
    cdp,
    sessionId,
    [FIXTURE_FOLDER_NAMES.bar, FIXTURE_FOLDER_NAMES.work],
    [FIXTURE_FOLDER_NAMES.bar],
    1_500,
  );
  checks.add(
    '点子文件夹行「工作」进入它，面包屑显示两级路径',
    workClicked && workH1.ok && workCrumbs.ok,
    JSON.stringify({ h1: workH1.value, crumbs: workCrumbs.value }),
  );

  // 票 09：分组头整行（名字 + 数量）就是「进入文件夹」的按钮
  await clickExpression(cdp, sessionId, breadcrumbLinkExpression(FIXTURE_FOLDER_NAMES.bar));
  await waitForH1(cdp, sessionId, FIXTURE_FOLDER_NAMES.bar, 1_500);
  await waitForGroups(cdp, sessionId, (value) => groupsMatch(value, EXPECTED_BAR_GROUPS), 2_000);
  const enterClicked = await clickExpression(cdp, sessionId, groupEnterExpression(FIXTURE_FOLDER_NAMES.tools));
  const toolsByEnterH1 = await waitForH1(cdp, sessionId, FIXTURE_FOLDER_NAMES.tools, 1_500);
  const toolsByEnterCrumbs = await waitForBreadcrumbs(
    cdp,
    sessionId,
    [FIXTURE_FOLDER_NAMES.bar, FIXTURE_FOLDER_NAMES.tools],
    [FIXTURE_FOLDER_NAMES.bar],
    1_500,
  );
  const enterLabel = await evaluate<string>(
    cdp,
    sessionId,
    `document.querySelector('.group__enter')?.getAttribute('aria-label') ?? ''`,
  );
  checks.add(
    '点子文件夹分组头整行（分组名 + 直属书签数）进入该文件夹；按钮的 aria-label 写明「进入文件夹」与数量，面包屑跟着变',
    enterClicked &&
      toolsByEnterH1.ok &&
      toolsByEnterCrumbs.ok &&
      (enterLabel ?? '').includes('进入文件夹') &&
      (enterLabel ?? '').includes('2'),
    JSON.stringify({ h1: toolsByEnterH1.value, crumbs: toolsByEnterCrumbs.value, enterLabel }),
  );
  await clickExpression(cdp, sessionId, breadcrumbLinkExpression(FIXTURE_FOLDER_NAMES.bar));
  await waitForH1(cdp, sessionId, FIXTURE_FOLDER_NAMES.bar, 1_500);
  await waitForGroups(cdp, sessionId, (value) => groupsMatch(value, EXPECTED_BAR_GROUPS), 2_000);

  const barId = expandedSidebar.probe?.rows.find((row) => row.name === FIXTURE_FOLDER_NAMES.bar)?.id ?? '';
  const tempFolderId = await evaluate<string>(
    cdp,
    sessionId,
    `(async () => {
      const node = await chrome.bookmarks.create({ parentId: ${JSON.stringify(barId)}, title: ${JSON.stringify(FIXTURE_FOLDER_NAMES.temporaryEmpty)} });
      return node.id;
    })()`,
  );
  const tempRow = await waitForSidebar(
    cdp,
    sessionId,
    (probe) => probe.rows.some((row) => row.name === FIXTURE_FOLDER_NAMES.temporaryEmpty),
    2_000,
  );
  checks.add(
    '在 Chrome 里新建的空文件夹实时出现在侧栏',
    typeof tempFolderId === 'string' && tempFolderId !== '' && tempRow.ok,
    String(tempFolderId),
  );
  const tempChip = await waitForGroups(
    cdp,
    sessionId,
    (value) => {
      const direct = value.find((group) => group.kind === 'direct');
      return direct?.chips.some((chip) => chip.name === FIXTURE_FOLDER_NAMES.temporaryEmpty && chip.countText === '空') === true;
    },
    2_500,
  );
  const tempChipProbe = tempChip.value
    ?.find((group) => group.kind === 'direct')
    ?.chips.find((chip) => chip.name === FIXTURE_FOLDER_NAMES.temporaryEmpty);
  checks.add(
    '空的子文件夹不单独成组，而是直属书签组里的芯片「临时空文件夹 · 空」（aria-label 写明空文件夹）',
    tempChip.ok && tempChipProbe !== undefined && tempChipProbe.countText === '空' && tempChipProbe.label.includes('空文件夹'),
    JSON.stringify({
      groups: tempChip.value?.map((group) => [group.kind, group.name, group.chips.map((chip) => [chip.name, chip.countText])]),
      chip: tempChipProbe,
    }),
  );
  const tempClicked = await clickExpression(cdp, sessionId, chipExpression(FIXTURE_FOLDER_NAMES.temporaryEmpty));
  const tempH1 = await waitForH1(cdp, sessionId, FIXTURE_FOLDER_NAMES.temporaryEmpty, 1_500);
  const emptyText = await waitForExpression<string | null>(
    cdp,
    sessionId,
    `document.querySelector('.empty--folder .empty__title')?.textContent ?? null`,
    (value) => value === EXPECTED_EMPTY_FOLDER_TEXT,
    1_500,
  );
  const tempGroupCount = (await readGroups(cdp, sessionId)).length;
  checks.add(
    `点空文件夹芯片进入后显示「${EXPECTED_EMPTY_FOLDER_TEXT}」且没有分组`,
    tempClicked && tempH1.ok && emptyText.ok && tempGroupCount === 0,
    JSON.stringify({ h1: tempH1.value, empty: emptyText.value, groups: tempGroupCount }),
  );

  await evaluate(cdp, sessionId, `chrome.bookmarks.removeTree(${JSON.stringify(tempFolderId ?? '')})`);
  const fallbackH1 = await waitForH1(cdp, sessionId, FIXTURE_FOLDER_NAMES.bar, 2_000);
  const toast = await waitForExpression<unknown>(
    cdp,
    sessionId,
    TOAST_EXPRESSION,
    (value) => asToastProbe(value)?.text === EXPECTED_FOLDER_DELETED_TOAST,
    1_500,
  );
  const toastProbe = asToastProbe(toast.value);
  checks.add(
    `删除当前文件夹后自动回退到书签栏并弹出 toast「${EXPECTED_FOLDER_DELETED_TOAST}」`,
    fallbackH1.ok && toast.ok && toastProbe?.role === 'status',
    JSON.stringify({ h1: fallbackH1.value, toast: toastProbe }),
  );
  const toastDismissed = await waitForExpression<unknown>(
    cdp,
    sessionId,
    TOAST_EXPRESSION,
    (value) => value === null,
    6_000,
  );
  checks.add(
    'toast 不抢焦点（pointer-events: none）且几秒后自动消失',
    toastProbe?.pointerEvents === 'none' && toastDismissed.ok,
    JSON.stringify({ pointerEvents: toastProbe?.pointerEvents, dismissed: toastDismissed.ok, elapsedMs: toastDismissed.elapsedMs }),
  );
  const fallbackSidebar = await waitForSidebar(
    cdp,
    sessionId,
    (probe) =>
      probe.rows.some((row) => row.name === FIXTURE_FOLDER_NAMES.bar && row.current) &&
      !probe.rows.some((row) => row.name === FIXTURE_FOLDER_NAMES.temporaryEmpty),
    2_000,
  );
  checks.add(
    '回退后侧栏高亮「书签栏」，被删除的文件夹行消失',
    fallbackSidebar.ok,
    JSON.stringify(fallbackSidebar.probe?.rows.map((row) => [row.name, row.current])),
  );
  const storedAfterDelete = await readStoredFolder(cdp, sessionId);
  checks.add(
    '被删除文件夹的回退只改内存，不改写 localStorage（只在用户主动切换时写）',
    storedAfterDelete === tempFolderId,
    `localStorage=${JSON.stringify(storedAfterDelete)}，临时文件夹 id=${String(tempFolderId)}`,
  );
}

/** 票 04：内容区最大宽 1760px、网格 auto-fill 最小 300px 自适应列数；200% 缩放不横向溢出。 */
async function assertGridLayout(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  console.log('\n[票 04 网格与自适应]');
  const narrow = asRecord(await evaluate<unknown>(cdp, sessionId, GRID_EXPRESSION));
  const narrowColumns = typeof narrow?.['columns'] === 'number' ? narrow['columns'] : -1;
  checks.add(
    `内容区最大宽 1760px；1280 宽下卡片网格 ${EXPECTED_GRID_COLUMNS.narrow} 列且不横向溢出`,
    narrow?.['contentMaxWidth'] === '1760px' &&
      narrowColumns === EXPECTED_GRID_COLUMNS.narrow &&
      typeof narrow['overflow'] === 'number' &&
      narrow['overflow'] <= 0,
    JSON.stringify(narrow),
  );

  await cdp.send(
    'Emulation.setDeviceMetricsOverride',
    { width: 1760, height: 900, deviceScaleFactor: 1, mobile: false },
    sessionId,
  );
  const wide = asRecord(await evaluate<unknown>(cdp, sessionId, GRID_EXPRESSION));
  const wideColumns = typeof wide?.['columns'] === 'number' ? wide['columns'] : -1;
  checks.add(
    `窗口变宽到 1760 时列数自动增加到 ${EXPECTED_GRID_COLUMNS.wide} 列且不横向溢出`,
    wideColumns === EXPECTED_GRID_COLUMNS.wide &&
      wideColumns > narrowColumns &&
      typeof wide?.['overflow'] === 'number' &&
      wide['overflow'] <= 0,
    JSON.stringify({ narrowColumns, wide }),
  );

  // 侧栏收起时 1760 宽视口：分组区上限 1540px，网格仍恰好 4 列，不能出现 5 列。
  const collapseClicked = await clickExpression(cdp, sessionId, `document.querySelector('.toolbar__sidebar-toggle') ?? null`);
  const collapsedAtWide = await waitForLayout(
    cdp,
    sessionId,
    (layout) => layout.inert && layout.display === 'none',
    1_500,
  );
  const wideCollapsed = asRecord(await evaluate<unknown>(cdp, sessionId, GRID_EXPRESSION));
  const wideCollapsedColumns = typeof wideCollapsed?.['columns'] === 'number' ? wideCollapsed['columns'] : -1;
  await clickExpression(cdp, sessionId, `document.querySelector('.toolbar__sidebar-toggle') ?? null`);
  const expandedAtWide = await waitForLayout(
    cdp,
    sessionId,
    (layout) => !layout.inert && layout.display !== 'none' && layout.sidebarWidth > 0,
    1_500,
  );
  checks.add(
    `1760 宽视口下侧栏收起时网格仍为 ${EXPECTED_GRID_COLUMNS.collapsedWide} 列（最多 4 列）且不横向溢出`,
    collapseClicked &&
      collapsedAtWide.ok &&
      wideCollapsedColumns === EXPECTED_GRID_COLUMNS.collapsedWide &&
      typeof wideCollapsed?.['overflow'] === 'number' &&
      wideCollapsed['overflow'] <= 0 &&
      expandedAtWide.ok,
    JSON.stringify({ collapsed: collapsedAtWide.value, wideCollapsed, expanded: expandedAtWide.value }),
  );

  // 200% 缩放相当于 CSS 视口减半。
  await cdp.send(
    'Emulation.setDeviceMetricsOverride',
    { width: Math.round(VIEWPORT.width / 2), height: VIEWPORT.height, deviceScaleFactor: 1, mobile: false },
    sessionId,
  );
  const zoomed = asRecord(await evaluate<unknown>(cdp, sessionId, GRID_EXPRESSION));
  checks.add(
    '200% 缩放（CSS 视口 640px）下不横向溢出',
    typeof zoomed?.['overflow'] === 'number' && zoomed['overflow'] <= 0,
    JSON.stringify(zoomed),
  );
  await cdp.send(
    'Emulation.setDeviceMetricsOverride',
    { width: VIEWPORT.width, height: VIEWPORT.height, deviceScaleFactor: 1, mobile: false },
    sessionId,
  );
}

// ---------------------------------------------------------------------------
// 票 10：卡片悬停柔墨浅底 + 侧栏暖纸底 / 行计数 / 底部概览
// ---------------------------------------------------------------------------

const SIDEBAR_POLISH_EXPRESSION = `(() => {
  const sidebar = document.querySelector('aside.sidebar');
  const sidebarStyle = sidebar ? getComputedStyle(sidebar) : null;
  const rows = Array.from(document.querySelectorAll('[role="treeitem"]')).map((row) => {
    const count = row.querySelector('.tree-row__count');
    const countStyle = count ? getComputedStyle(count) : null;
    return {
      name: row.querySelector('.tree-row__name')?.textContent ?? '',
      current: row.getAttribute('aria-current') === 'true',
      count: count?.textContent ?? null,
      fontSize: countStyle?.fontSize ?? '',
      color: countStyle?.color ?? '',
      variant: countStyle?.fontVariantNumeric ?? '',
      flexShrink: countStyle?.flexShrink ?? '',
    };
  });
  const summary = document.querySelector('.sidebar__summary');
  const lines = Array.from(document.querySelectorAll('.sidebar__summary-line')).map((line) => line.textContent?.trim() ?? '');
  const summaryStyle = summary ? getComputedStyle(summary) : null;
  const hint = document.querySelector('.sidebar__hint');
  return {
    background: sidebarStyle?.backgroundColor ?? '',
    borderRightWidth: sidebarStyle?.borderRightWidth ?? '',
    rows,
    summaryText: lines[0] ?? '',
    hintText: lines[1] ?? '',
    hintKey: hint?.querySelector('.sidebar__kbd')?.textContent ?? '',
    summaryFontSize: summaryStyle?.fontSize ?? '',
    summaryColor: summaryStyle?.color ?? '',
    hasSummary: summary !== null,
  };
})()`;

interface SidebarCountProbe {
  readonly name: string;
  readonly current: boolean;
  readonly count: string | null;
  readonly fontSize: string;
  readonly color: string;
  readonly variant: string;
  readonly flexShrink: string;
}

interface SidebarPolishProbe {
  readonly background: string;
  readonly borderRightWidth: string;
  readonly rows: readonly SidebarCountProbe[];
  readonly summaryText: string;
  readonly hintText: string;
  readonly hintKey: string;
  readonly summaryFontSize: string;
  readonly summaryColor: string;
  readonly hasSummary: boolean;
}

function asSidebarPolish(value: unknown): SidebarPolishProbe | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  const rows = asArray(record['rows']).flatMap((row) => {
    const item = asRecord(row);
    if (item === undefined) return [];
    return [
      {
        name: asString(item['name']) ?? '',
        current: item['current'] === true,
        count: asString(item['count']) ?? null,
        fontSize: asString(item['fontSize']) ?? '',
        color: asString(item['color']) ?? '',
        variant: asString(item['variant']) ?? '',
        flexShrink: asString(item['flexShrink']) ?? '',
      },
    ];
  });
  return {
    background: asString(record['background']) ?? '',
    borderRightWidth: asString(record['borderRightWidth']) ?? '',
    rows,
    summaryText: asString(record['summaryText']) ?? '',
    hintText: asString(record['hintText']) ?? '',
    hintKey: asString(record['hintKey']) ?? '',
    summaryFontSize: asString(record['summaryFontSize']) ?? '',
    summaryColor: asString(record['summaryColor']) ?? '',
    hasSummary: record['hasSummary'] === true,
  };
}

const cardStyleExpression = (selector: string): string => `(() => {
  const body = document.querySelector(${JSON.stringify(selector)});
  if (!body) return null;
  const card = body.closest('li');
  const title = body.querySelector('.card__title');
  const icon = body.querySelector('.card__avatar, .card__icon, .card__generic');
  const bodyStyle = getComputedStyle(body);
  return {
    title: title?.textContent ?? '',
    background: bodyStyle.backgroundColor,
    boxShadow: bodyStyle.boxShadow,
    titleDecoration: title ? getComputedStyle(title).textDecorationLine : '',
    iconBackground: icon ? getComputedStyle(icon).backgroundColor : '',
    disabled: card?.classList.contains('card--disabled') === true,
  };
})()`;

/** 把真实鼠标移到元素中心（触发 :hover），等过渡结束。 */
async function hoverElement(cdp: CdpClient, sessionId: string, elementExpression: string): Promise<boolean> {
  const center = asRecord(
    await evaluate<unknown>(
      cdp,
      sessionId,
      `(() => {
        const el = ${elementExpression};
        if (!el) return null;
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const rect = el.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`,
    ),
  );
  const x = center?.['x'];
  const y = center?.['y'];
  if (typeof x !== 'number' || typeof y !== 'number') return false;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, sessionId);
  await sleep(220);
  return true;
}

async function moveMouseAway(cdp: CdpClient, sessionId: string): Promise<void> {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 }, sessionId);
  await sleep(200);
}

async function assertHoverAndSidebarPolish(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  console.log('\n[票 10 悬停柔墨浅底与侧栏暖纸底 / 计数 / 底部概览]');
  await moveMouseAway(cdp, sessionId);

  const polish = asSidebarPolish(await evaluate<unknown>(cdp, sessionId, SIDEBAR_POLISH_EXPRESSION));
  checks.add(
    `侧栏是暖纸底（${EXPECTED_SIDEBAR_POLISH.lightBg}，与主区白底有克制区分），保留 1px 右分界线`,
    polish?.background === EXPECTED_SIDEBAR_POLISH.lightBg && polish.borderRightWidth === '1px',
    JSON.stringify({ background: polish?.background, borderRightWidth: polish?.borderRightWidth }),
  );

  const expectedCounts = EXPECTED_SIDEBAR_ROW_COUNTS.map((row) => ({ name: row.name, count: String(row.count) }));
  const actualCounts = (polish?.rows ?? []).map((row) => ({ name: row.name, count: row.count ?? '' }));
  checks.add(
    '侧栏每行最右侧显示该文件夹的后代书签总数（含子文件夹，与主视图分组计数口径一致）',
    JSON.stringify(actualCounts) === JSON.stringify(expectedCounts),
    JSON.stringify(actualCounts),
  );
  checks.add(
    '侧栏行计数是 12px / 弱化墨 / tabular-nums / 不收缩；当前行计数用次墨且不加粗',
    (polish?.rows.length ?? 0) > 0 &&
      polish !== undefined &&
      polish.rows.every(
        (row) =>
          row.fontSize === EXPECTED_SIDEBAR_POLISH.countFontSize &&
          row.variant === 'tabular-nums' &&
          row.flexShrink === '0' &&
          row.color === (row.current ? EXPECTED_SIDEBAR_POLISH.currentCountColor : EXPECTED_SIDEBAR_POLISH.mutedColor),
      ),
    JSON.stringify(polish?.rows),
  );
  checks.add(
    `侧栏底部概览：统计行「${EXPECTED_SIDEBAR_POLISH.summaryText}」+ 小抄行「${EXPECTED_SIDEBAR_POLISH.hintKey} 搜索书签」，12px 弱化墨`,
    polish?.hasSummary === true &&
      polish.summaryText === EXPECTED_SIDEBAR_POLISH.summaryText &&
      polish.hintKey === EXPECTED_SIDEBAR_POLISH.hintKey &&
      polish.hintText.includes(EXPECTED_SIDEBAR_POLISH.hintText) &&
      polish.summaryFontSize === '12px' &&
      polish.summaryColor === EXPECTED_SIDEBAR_POLISH.mutedColor,
    JSON.stringify({
      summaryText: polish?.summaryText,
      hintText: polish?.hintText,
      hintKey: polish?.hintKey,
      fontSize: polish?.summaryFontSize,
      color: polish?.summaryColor,
    }),
  );

  // 网格视图：可打开卡片悬停 = 柔墨浅底，无描边 / 下划线，首字母色块不变。
  const gridBefore = asRecord(await evaluate<unknown>(cdp, sessionId, cardStyleExpression('.group[data-kind="direct"] a.card__body')));
  const gridHovered = await hoverElement(cdp, sessionId, `document.querySelector('.group[data-kind="direct"] a.card__body')`);
  const gridAfter = asRecord(await evaluate<unknown>(cdp, sessionId, cardStyleExpression('.group[data-kind="direct"] a.card__body')));
  if (gridHovered) await screenshot(cdp, sessionId, 'newtab-hover.png');
  checks.add(
    '网格视图卡片悬停是柔墨浅底（--bg-hover），没有 inset 蓝色 box-shadow，标题没有下划线；首字母色块颜色不变',
    gridHovered &&
      gridAfter !== undefined &&
      gridAfter['background'] === EXPECTED_SIDEBAR_POLISH.hoverBg &&
      gridAfter['boxShadow'] === 'none' &&
      gridAfter['titleDecoration'] === 'none' &&
      gridAfter['iconBackground'] === gridBefore?.['iconBackground'],
    JSON.stringify({ before: gridBefore, after: gridAfter }),
  );

  // 不可打开卡片：悬停没有任何效果（保持现有排除），通用图标也不变。
  await moveMouseAway(cdp, sessionId);
  const disabledBefore = asRecord(await evaluate<unknown>(cdp, sessionId, cardStyleExpression('.group[data-kind="direct"] li.card--disabled .card__body')));
  const disabledHovered = await hoverElement(cdp, sessionId, `document.querySelector('.group[data-kind="direct"] li.card--disabled .card__body')`);
  const disabledAfter = asRecord(await evaluate<unknown>(cdp, sessionId, cardStyleExpression('.group[data-kind="direct"] li.card--disabled .card__body')));
  checks.add(
    '不可打开卡片悬停没有底色、描边或标题下划线（保持现有排除）',
    disabledHovered &&
      disabledAfter !== undefined &&
      disabledAfter['background'] === 'rgba(0, 0, 0, 0)' &&
      disabledAfter['boxShadow'] === 'none' &&
      disabledAfter['titleDecoration'] === 'none' &&
      disabledAfter['iconBackground'] === disabledBefore?.['iconBackground'],
    JSON.stringify({ before: disabledBefore, after: disabledAfter }),
  );

  // 列表视图：同样柔墨浅底，无描边、无下划线。
  await moveMouseAway(cdp, sessionId);
  const listClicked = await clickExpression(
    cdp,
    sessionId,
    `document.querySelector('.toolbar__view-option[data-view="${EXPECTED_VIEW_VALUES.list}"]') ?? null`,
  );
  const listReady = await waitForExpression<boolean>(
    cdp,
    sessionId,
    `document.querySelector('.groups')?.classList.contains('groups--list') === true`,
    (value) => value === true,
    1_500,
  );
  await moveMouseAway(cdp, sessionId);
  const listBefore = asRecord(await evaluate<unknown>(cdp, sessionId, cardStyleExpression('.group[data-kind="direct"] a.card__body')));
  const listHovered = await hoverElement(cdp, sessionId, `document.querySelector('.group[data-kind="direct"] a.card__body')`);
  const listAfter = asRecord(await evaluate<unknown>(cdp, sessionId, cardStyleExpression('.group[data-kind="direct"] a.card__body')));
  if (listHovered) await screenshot(cdp, sessionId, 'newtab-hover-list.png');
  checks.add(
    '列表视图卡片悬停同样是柔墨浅底，无描边、标题无下划线（与网格一致）',
    listClicked &&
      listReady.ok &&
      listHovered &&
      listAfter !== undefined &&
      listAfter['background'] === EXPECTED_SIDEBAR_POLISH.hoverBg &&
      listAfter['boxShadow'] === 'none' &&
      listAfter['titleDecoration'] === 'none' &&
      listAfter['iconBackground'] === listBefore?.['iconBackground'],
    JSON.stringify({ before: listBefore, after: listAfter }),
  );

  // 还原网格视图与鼠标位置，不影响后续断言。
  await moveMouseAway(cdp, sessionId);
  await clickExpression(
    cdp,
    sessionId,
    `document.querySelector('.toolbar__view-option[data-view="${EXPECTED_VIEW_VALUES.grid}"]') ?? null`,
  );
  await waitForExpression<boolean>(
    cdp,
    sessionId,
    `document.querySelector('.groups')?.classList.contains('groups--grid') === true`,
    (value) => value === true,
    1_500,
  );
}

// ---------------------------------------------------------------------------
// 票 05：搜索面板（标题 + 域名）
// ---------------------------------------------------------------------------

interface SearchResultProbe {
  readonly bookmarkId: string;
  readonly optionId: string;
  readonly title: string;
  readonly host: string;
  readonly path: string;
  readonly selected: boolean;
  readonly role: string;
  readonly disabled: boolean;
  readonly hasIcon: boolean;
}

interface SearchPanelProbe {
  readonly open: boolean;
  readonly modal: boolean;
  readonly labelledBy: string;
  readonly labelText: string;
  readonly focusedInput: boolean;
  readonly inputValue: string;
  readonly activeDescendant: string | null;
  readonly listRole: string;
  readonly status: string;
  readonly hints: string;
  readonly results: readonly SearchResultProbe[];
}

const SEARCH_PANEL_EXPRESSION = `(() => {
  const dialog = document.querySelector('dialog.search-panel');
  if (!dialog) return null;
  const input = dialog.querySelector('input.search-panel__input');
  const list = dialog.querySelector('.search-results');
  const rows = Array.from(dialog.querySelectorAll('.search-result'));
  return {
    open: dialog.hasAttribute('open'),
    modal: dialog.matches(':modal'),
    labelledBy: dialog.getAttribute('aria-labelledby') ?? '',
    labelText: dialog.querySelector('#search-panel-title')?.textContent ?? '',
    focusedInput: document.activeElement === input,
    inputValue: input?.value ?? '',
    activeDescendant: input?.getAttribute('aria-activedescendant') ?? null,
    listRole: list?.getAttribute('role') ?? '',
    status: dialog.querySelector('.search-panel__status-text')?.textContent ?? '',
    hints: dialog.querySelector('.search-panel__hints')?.textContent ?? '',
    results: rows.map((row) => ({
      bookmarkId: row.getAttribute('data-bookmark-id') ?? '',
      optionId: row.id ?? '',
      title: row.querySelector('.search-result__title')?.textContent ?? '',
      host: row.querySelector('.search-result__host-text')?.textContent ?? '',
      path: row.querySelector('.search-result__path')?.textContent ?? '',
      selected: row.getAttribute('aria-selected') === 'true',
      role: row.getAttribute('role') ?? '',
      disabled: row.getAttribute('aria-disabled') === 'true' || row.classList.contains('search-result--disabled'),
      hasIcon: row.querySelector('.search-result__favicon, .search-result__avatar, .search-result__generic') !== null,
    })),
  };
})()`;

function asSearchResultProbe(value: unknown): SearchResultProbe | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  return {
    bookmarkId: asString(record['bookmarkId']) ?? '',
    optionId: asString(record['optionId']) ?? '',
    title: asString(record['title']) ?? '',
    host: asString(record['host']) ?? '',
    path: asString(record['path']) ?? '',
    selected: record['selected'] === true,
    role: asString(record['role']) ?? '',
    disabled: record['disabled'] === true,
    hasIcon: record['hasIcon'] === true,
  };
}

function asSearchPanelProbe(value: unknown): SearchPanelProbe | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  return {
    open: record['open'] === true,
    modal: record['modal'] === true,
    labelledBy: asString(record['labelledBy']) ?? '',
    labelText: asString(record['labelText']) ?? '',
    focusedInput: record['focusedInput'] === true,
    inputValue: asString(record['inputValue']) ?? '',
    activeDescendant: asString(record['activeDescendant']) ?? null,
    listRole: asString(record['listRole']) ?? '',
    status: asString(record['status']) ?? '',
    hints: asString(record['hints']) ?? '',
    results: asArray(record['results']).flatMap((row) => {
      const probe = asSearchResultProbe(row);
      return probe === undefined ? [] : [probe];
    }),
  };
}

async function readSearchPanel(cdp: CdpClient, sessionId: string): Promise<SearchPanelProbe | undefined> {
  return asSearchPanelProbe(await evaluate<unknown>(cdp, sessionId, SEARCH_PANEL_EXPRESSION));
}

async function waitForSearchPanel(
  cdp: CdpClient,
  sessionId: string,
  predicate: (probe: SearchPanelProbe) => boolean,
  timeoutMs: number,
): Promise<{ readonly probe: SearchPanelProbe | undefined; readonly ok: boolean; readonly elapsedMs: number }> {
  const startedAt = Date.now();
  let probe: SearchPanelProbe | undefined;
  for (;;) {
    probe = await readSearchPanel(cdp, sessionId);
    const elapsedMs = Date.now() - startedAt;
    if (probe !== undefined && predicate(probe)) return { probe, ok: true, elapsedMs };
    if (elapsedMs >= timeoutMs) return { probe, ok: false, elapsedMs };
    await sleep(50);
  }
}

async function waitForSearchPanelClosed(
  cdp: CdpClient,
  sessionId: string,
  timeoutMs: number,
): Promise<{ readonly closed: boolean; readonly elapsedMs: number }> {
  const result = await waitForExpression<unknown>(cdp, sessionId, SEARCH_PANEL_EXPRESSION, (value) => value === null, timeoutMs);
  return { closed: result.ok, elapsedMs: result.elapsedMs };
}

interface PageTargetInfo {
  readonly targetId: string;
  readonly url: string;
}

async function pageTargets(cdp: CdpClient): Promise<readonly PageTargetInfo[]> {
  const response = await cdp.send<{ targetInfos?: unknown }>('Target.getTargets');
  return asArray(response.targetInfos).flatMap((entry) => {
    const record = asRecord(entry);
    if (record === undefined || record['type'] !== 'page') return [];
    const targetId = asString(record['targetId']);
    if (targetId === undefined) return [];
    return [{ targetId, url: asString(record['url']) ?? '' }];
  });
}

async function pageTargetIds(cdp: CdpClient): Promise<ReadonlySet<string>> {
  return new Set((await pageTargets(cdp)).map((target) => target.targetId));
}

function sameTargetIds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

interface KeySpec {
  readonly key: string;
  readonly code: string;
  readonly windowsVirtualKeyCode: number;
  readonly modifiers?: number;
  readonly text?: string;
}

const SLASH_KEY: KeySpec = { key: '/', code: 'Slash', windowsVirtualKeyCode: 191 };
const ARROW_UP_KEY: KeySpec = { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 };
const ARROW_DOWN_KEY: KeySpec = { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 };
const ENTER_KEY: KeySpec = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
/** 触发按钮原生激活的 Enter：CDP 需要带 text 字符事件才会走默认 click。 */
const ENTER_ACTIVATION_KEY: KeySpec = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' };
const CTRL_ENTER_KEY: KeySpec = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 2 };
const ESCAPE_KEY: KeySpec = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 };

async function pressKey(cdp: CdpClient, sessionId: string, spec: KeySpec): Promise<void> {
  const params = {
    key: spec.key,
    code: spec.code,
    windowsVirtualKeyCode: spec.windowsVirtualKeyCode,
    nativeVirtualKeyCode: spec.windowsVirtualKeyCode,
    modifiers: spec.modifiers ?? 0,
    ...(spec.text === undefined ? {} : { text: spec.text }),
  };
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...params }, sessionId);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...params }, sessionId);
}

/** 票 05：搜索面板的打开入口（`/`、工具栏）、输入即搜、结果行与状态栏、键盘/鼠标操作、输入法保护、Esc 关闭与焦点归还。 */
async function assertSearchPanel(cdp: CdpClient, sessionId: string, targetId: string, checks: Checks): Promise<void> {
  console.log('\n[票 05 搜索面板（标题 + 域名）]');

  const toolbarSearch = asRecord(
    await evaluate<unknown>(
      cdp,
      sessionId,
      `(() => {
        const button = document.querySelector('.toolbar__search');
        if (!button) return null;
        return {
          text: button.querySelector('.toolbar__search-placeholder')?.textContent ?? '',
          kbd: button.querySelector('kbd')?.textContent ?? '',
          hasIcon: button.querySelector('.toolbar__search-icon') !== null,
          popup: button.getAttribute('aria-haspopup') ?? '',
        };
      })()`,
    ),
  );
  checks.add(
    `工具栏搜索入口有搜索图标、占位文案「${EXPECTED_SEARCH_PLACEHOLDER}」和 / 快捷键提示，点击会打开对话框`,
    toolbarSearch?.['text'] === EXPECTED_SEARCH_PLACEHOLDER &&
      toolbarSearch['kbd'] === '/' &&
      toolbarSearch['hasIcon'] === true &&
      toolbarSearch['popup'] === 'dialog',
    JSON.stringify(toolbarSearch),
  );

  // 页面级快捷键只在不处于输入框时生效：先把焦点移出任何控件（相当于点了页面空白处）。
  await evaluate(
    cdp,
    sessionId,
    `document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null`,
  );
  await pressKey(cdp, sessionId, SLASH_KEY);
  const opened = await waitForSearchPanel(cdp, sessionId, (probe) => probe.open && probe.modal && probe.focusedInput, 2_000);
  const openedProbe = opened.probe;
  checks.add(
    '按 / 打开原生 <dialog> 模态搜索面板，立即聚焦输入框，对话框有 aria-labelledby 指向标题',
    opened.ok && openedProbe?.focusedInput === true && openedProbe.labelledBy === 'search-panel-title' && openedProbe.labelText !== '',
    JSON.stringify(openedProbe),
  );

  await cdp.send('Input.insertText', { text: EXPECTED_SEARCH_QUERY }, sessionId);
  const resultsReady = await waitForSearchPanel(
    cdp,
    sessionId,
    (probe) =>
      probe.results.length === EXPECTED_SEARCH_RESULTS.length &&
      probe.status === EXPECTED_SEARCH_STATUS.count &&
      probe.activeDescendant !== null,
    2_000,
  );
  const probe = resultsReady.probe;
  const rowsData = probe?.results ?? [];
  const rowsMatch =
    rowsData.length === EXPECTED_SEARCH_RESULTS.length &&
    rowsData.every((row, index) => {
      const want = EXPECTED_SEARCH_RESULTS[index];
      return (
        want !== undefined &&
        row.title === want.title &&
        row.host === want.host &&
        row.path === want.path &&
        row.hasIcon &&
        row.role === 'option'
      );
    });
  checks.add(
    `输入「${EXPECTED_SEARCH_QUERY}」后结果数与夹具一致（${EXPECTED_SEARCH_RESULTS.length} 条），首条是「${EXPECTED_SEARCH_RESULTS[0]?.title ?? '?'}」，每行有图标 / 标题 / 域名 / 文件夹路径标签`,
    resultsReady.ok && rowsMatch,
    JSON.stringify(rowsData),
  );
  const firstRow = rowsData[0];
  checks.add(
    '默认选中第一条，输入框的 aria-activedescendant 指向选中结果行',
    firstRow !== undefined && probe?.activeDescendant === firstRow.optionId && firstRow.selected,
    JSON.stringify({ activeDescendant: probe?.activeDescendant, firstRow }),
  );
  checks.add(
    `状态栏显示「${EXPECTED_SEARCH_STATUS.count}」，右侧快捷键提示含 ${EXPECTED_SEARCH_SHORTCUT_KEYS.join(' / ')}`,
    probe?.status === EXPECTED_SEARCH_STATUS.count &&
      EXPECTED_SEARCH_SHORTCUT_KEYS.every((key) => (probe?.hints ?? '').includes(key)),
    JSON.stringify({ status: probe?.status, hints: probe?.hints }),
  );
  await screenshot(cdp, sessionId, 'newtab-search.png');

  // 键盘选择：↑ 从第一条循环到最后一条，↓ 循环回第一条，再 ↓ 到第二条。
  await pressKey(cdp, sessionId, ARROW_UP_KEY);
  const wrappedUp = await waitForSearchPanel(
    cdp,
    sessionId,
    (current) => current.results[1]?.selected === true && current.activeDescendant === current.results[1]?.optionId,
    1_000,
  );
  checks.add(
    '按 ↑ 从第一条循环到最后一条，aria-activedescendant 跟着变',
    wrappedUp.ok,
    JSON.stringify(wrappedUp.probe?.results.map((row) => [row.title, row.selected])),
  );
  await pressKey(cdp, sessionId, ARROW_DOWN_KEY);
  const wrappedDown = await waitForSearchPanel(
    cdp,
    sessionId,
    (current) => current.results[0]?.selected === true && current.activeDescendant === current.results[0]?.optionId,
    1_000,
  );
  checks.add(
    '按 ↓ 从最后一条循环回第一条',
    wrappedDown.ok,
    JSON.stringify(wrappedDown.probe?.results.map((row) => [row.title, row.selected])),
  );

  // 目标跟踪：确认新标签页真的出现（即使随后跳转或加载失败，也记下它创建的 URL）。
  const discoveredTargetUrls = new Map<string, Set<string>>();
  const rememberTarget = (params: unknown): void => {
    const info = asRecord(asRecord(params)?.['targetInfo']);
    if (info?.['type'] !== 'page') return;
    const id = asString(info['targetId']);
    const url = asString(info['url']);
    if (id === undefined || url === undefined || url === '') return;
    const urls = discoveredTargetUrls.get(id) ?? new Set<string>();
    urls.add(url);
    discoveredTargetUrls.set(id, urls);
  };
  cdp.on('Target.targetCreated', rememberTarget);
  cdp.on('Target.targetInfoChanged', rememberTarget);
  await cdp.send('Target.setDiscoverTargets', { discover: true });

  const waitForNewTarget = async (
    beforeIds: ReadonlySet<string>,
    urlPrefix: string,
    timeoutMs: number,
  ): Promise<{ readonly ok: boolean; readonly url: string | undefined; readonly elapsedMs: number }> => {
    const startedAt = Date.now();
    for (;;) {
      const current = await pageTargets(cdp);
      for (const target of current) {
        if (beforeIds.has(target.targetId)) continue;
        const seen = [target.url, ...(discoveredTargetUrls.get(target.targetId) ?? [])];
        if (seen.some((url) => url.startsWith(urlPrefix))) {
          return { ok: true, url: target.url, elapsedMs: Date.now() - startedAt };
        }
      }
      for (const [id, urls] of discoveredTargetUrls) {
        if (beforeIds.has(id)) continue;
        const matched = [...urls].find((url) => url.startsWith(urlPrefix));
        if (matched !== undefined) return { ok: true, url: matched, elapsedMs: Date.now() - startedAt };
      }
      if (Date.now() - startedAt >= timeoutMs) return { ok: false, url: undefined, elapsedMs: Date.now() - startedAt };
      await sleep(50);
    }
  };

  const beforeBackground = await pageTargetIds(cdp);
  await pressKey(cdp, sessionId, CTRL_ENTER_KEY);
  const backgroundTarget = await waitForNewTarget(beforeBackground, EXPECTED_SEARCH_RESULTS[0]?.url ?? '', 2_000);
  const stillOpen = await readSearchPanel(cdp, sessionId);
  checks.add(
    `Ctrl+Enter 后台打开选中项「${EXPECTED_SEARCH_RESULTS[0]?.title ?? '?'}」（出现新标签页目标）且面板不关`,
    backgroundTarget.ok && stillOpen?.open === true,
    JSON.stringify({ backgroundTarget, panelOpen: stillOpen?.open }),
  );

  await pressKey(cdp, sessionId, ARROW_DOWN_KEY);
  const secondSelected = await waitForSearchPanel(
    cdp,
    sessionId,
    (current) => current.results[1]?.selected === true,
    1_000,
  );
  const beforeActive = await pageTargetIds(cdp);
  await pressKey(cdp, sessionId, ENTER_KEY);
  const activeTarget = await waitForNewTarget(beforeActive, EXPECTED_SEARCH_RESULTS[1]?.url ?? '', 2_000);
  const closedAfterEnter = await waitForSearchPanelClosed(cdp, sessionId, 1_000);
  checks.add(
    `按 ↓ 选中第二条后按 Enter 在新标签页打开「${EXPECTED_SEARCH_RESULTS[1]?.title ?? '?'}」并关闭面板`,
    secondSelected.ok && activeTarget.ok && closedAfterEnter.closed,
    JSON.stringify({ secondSelected: secondSelected.ok, activeTarget, closedAfterEnter }),
  );
  // 新标签页在前台打开后，把原来的新标签页调回前台，后面的 CDP 输入继续落在它上面。
  await cdp.send('Target.activateTarget', { targetId });
  await cdp.send('Page.bringToFront', {}, sessionId);

  // 工具栏搜索框是鼠标入口；Esc 关闭后焦点回到打开它的按钮。
  const toolbarClicked = await clickExpression(cdp, sessionId, `document.querySelector('.toolbar__search') ?? null`);
  const openedByToolbar = await waitForSearchPanel(cdp, sessionId, (current) => current.open && current.focusedInput, 2_000);
  checks.add('点工具栏搜索框也能打开面板并聚焦输入框', toolbarClicked && openedByToolbar.ok, JSON.stringify(openedByToolbar.probe));
  await pressKey(cdp, sessionId, ESCAPE_KEY);
  const closedByEsc = await waitForSearchPanelClosed(cdp, sessionId, 1_000);
  const focusRestored = await evaluate<boolean>(
    cdp,
    sessionId,
    `document.activeElement?.classList?.contains('toolbar__search') === true`,
  );
  checks.add(
    '按 Esc 关闭面板，焦点还给打开面板前的元素（工具栏搜索框）',
    closedByEsc.closed && focusRestored === true,
    JSON.stringify({ closedByEsc, focusRestored }),
  );

  // 输入法保护：用 CDP 的 Input.imeSetComposition 模拟中文组合，组合期间的 Enter / Esc 一律忽略。
  await pressKey(cdp, sessionId, SLASH_KEY);
  const openedForIme = await waitForSearchPanel(cdp, sessionId, (current) => current.open && current.focusedInput, 2_000);
  await cdp.send(
    'Input.imeSetComposition',
    { text: EXPECTED_SEARCH_QUERY, selectionStart: EXPECTED_SEARCH_QUERY.length, selectionEnd: EXPECTED_SEARCH_QUERY.length },
    sessionId,
  );
  const composingResults = await waitForSearchPanel(
    cdp,
    sessionId,
    (current) => current.results.length === EXPECTED_SEARCH_RESULTS.length,
    2_000,
  );
  const beforeIme = await pageTargetIds(cdp);
  await pressKey(cdp, sessionId, ENTER_KEY);
  await sleep(300);
  const afterImeEnter = await pageTargetIds(cdp);
  const panelAfterImeEnter = await readSearchPanel(cdp, sessionId);
  await pressKey(cdp, sessionId, ESCAPE_KEY);
  await sleep(100);
  const panelAfterImeEsc = await readSearchPanel(cdp, sessionId);
  checks.add(
    `Input.imeSetComposition 组合期间（已出现 ${composingResults.probe?.results.length ?? 0} 条结果）按 Enter 不打开任何新标签页、按 Esc 不关面板`,
    openedForIme.ok &&
      composingResults.ok &&
      sameTargetIds(beforeIme, afterImeEnter) &&
      panelAfterImeEnter?.open === true &&
      panelAfterImeEsc?.open === true,
    JSON.stringify({
      composingResults: composingResults.probe?.results.length,
      targetIdsUnchanged: sameTargetIds(beforeIme, afterImeEnter),
      openAfterEnter: panelAfterImeEnter?.open,
      openAfterEsc: panelAfterImeEsc?.open,
    }),
  );
  // 取消组合，等 35 ms 保护窗口过去后 Esc 恢复正常关闭。
  await cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 }, sessionId);
  await sleep(60);
  await pressKey(cdp, sessionId, ESCAPE_KEY);
  const closedAfterIme = await waitForSearchPanelClosed(cdp, sessionId, 1_000);
  checks.add(
    '取消输入法组合并等过 35 ms 保护窗口后，按 Esc 能正常关闭面板',
    closedAfterIme.closed,
    JSON.stringify(closedAfterIme),
  );

  // 鼠标左键点击结果行也能打开（新标签页）并关闭面板；点遮罩也能关闭面板。
  await clickExpression(cdp, sessionId, `document.querySelector('.toolbar__search') ?? null`);
  await waitForSearchPanel(cdp, sessionId, (current) => current.open && current.focusedInput, 2_000);
  await cdp.send('Input.insertText', { text: EXPECTED_SEARCH_QUERY }, sessionId);
  const clickReady = await waitForSearchPanel(
    cdp,
    sessionId,
    (current) => current.results.length === EXPECTED_SEARCH_RESULTS.length,
    2_000,
  );
  const beforeClickOpen = await pageTargetIds(cdp);
  const middleClicked = await clickExpression(cdp, sessionId, `document.querySelector('.search-result') ?? null`, 'middle');
  const middleTarget = await waitForNewTarget(beforeClickOpen, EXPECTED_SEARCH_RESULTS[0]?.url ?? '', 2_000);
  const afterMiddle = await readSearchPanel(cdp, sessionId);
  checks.add(
    `中键点击第一条结果后台打开「${EXPECTED_SEARCH_RESULTS[0]?.title ?? '?'}」（出现新标签页目标）且面板不关`,
    clickReady.ok && middleClicked && middleTarget.ok && afterMiddle?.open === true,
    JSON.stringify({ middleClicked, middleTarget, panelOpen: afterMiddle?.open }),
  );

  const beforeRowClick = await pageTargetIds(cdp);
  const rowClicked = await clickExpression(cdp, sessionId, `document.querySelector('.search-result') ?? null`);
  const clickTarget = await waitForNewTarget(beforeRowClick, EXPECTED_SEARCH_RESULTS[0]?.url ?? '', 2_000);
  const closedAfterClick = await waitForSearchPanelClosed(cdp, sessionId, 1_000);
  checks.add(
    `鼠标点击第一条结果打开「${EXPECTED_SEARCH_RESULTS[0]?.title ?? '?'}」并关闭面板`,
    clickReady.ok && rowClicked && clickTarget.ok && closedAfterClick.closed,
    JSON.stringify({ rowClicked, clickTarget, closedAfterClick }),
  );
  await cdp.send('Target.activateTarget', { targetId });
  await cdp.send('Page.bringToFront', {}, sessionId);

  await clickExpression(cdp, sessionId, `document.querySelector('.toolbar__search') ?? null`);
  const openedForBackdrop = await waitForSearchPanel(cdp, sessionId, (current) => current.open, 2_000);
  await cdp.send('Input.insertText', { text: EXPECTED_SEARCH_NO_MATCH_QUERY }, sessionId);
  const noMatch = await waitForSearchPanel(
    cdp,
    sessionId,
    (current) => current.results.length === 0 && current.status === EXPECTED_SEARCH_STATUS.empty,
    2_000,
  );
  checks.add(
    `输入不存在的查询后没有结果，状态栏显示「${EXPECTED_SEARCH_STATUS.empty}」`,
    noMatch.ok && noMatch.probe?.activeDescendant === null,
    JSON.stringify({ status: noMatch.probe?.status, results: noMatch.probe?.results.length }),
  );
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 8, y: 8 }, sessionId);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 8, y: 8, button: 'left', buttons: 1, clickCount: 1 }, sessionId);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 8, y: 8, button: 'left', buttons: 0, clickCount: 1 }, sessionId);
  const closedByBackdrop = await waitForSearchPanelClosed(cdp, sessionId, 1_000);
  checks.add(
    '点击遮罩关闭搜索面板',
    openedForBackdrop.ok && closedByBackdrop.closed,
    JSON.stringify({ opened: openedForBackdrop.ok, closedByBackdrop }),
  );
}


// ---------------------------------------------------------------------------
// 票 09：搜索面板——不可打开书签排后并写出原因、命中高亮、无结果空态
// ---------------------------------------------------------------------------

const SEARCH_ROWS_DETAIL_EXPRESSION = `(() => {
  const rows = Array.from(document.querySelectorAll('.search-result'));
  return rows.map((row) => ({
    optionId: row.id,
    title: row.querySelector('.search-result__title')?.textContent ?? '',
    host: row.querySelector('.search-result__host-text')?.textContent ?? '',
    path: row.querySelector('.search-result__path')?.textContent ?? '',
    titleMarks: Array.from(row.querySelectorAll('.search-result__title mark')).map((mark) => mark.textContent ?? ''),
    hostMarks: Array.from(row.querySelectorAll('.search-result__host mark')).map((mark) => mark.textContent ?? ''),
    reason: row.querySelector('.search-result__reason')?.textContent ?? '',
    disabled: row.getAttribute('aria-disabled') === 'true',
    selected: row.getAttribute('aria-selected') === 'true',
  }));
})()`;

const SEARCH_EMPTY_EXPRESSION = `(() => {
  const empty = document.querySelector('.search-panel__empty');
  if (!empty) return null;
  return {
    title: empty.querySelector('.search-panel__empty-title')?.textContent ?? '',
    hint: empty.querySelector('.search-panel__empty-hint')?.textContent ?? '',
  };
})()`;

async function readSearchRows(cdp: CdpClient, sessionId: string): Promise<readonly Record<string, unknown>[]> {
  return asArray(await evaluate<unknown>(cdp, sessionId, SEARCH_ROWS_DETAIL_EXPRESSION)).flatMap((row) => {
    const record = asRecord(row);
    return record === undefined ? [] : [record];
  });
}

/** 把搜索面板输入框换成新的查询（先全选再插入文本，和真实输入一样触发 onChange）。 */
async function retypeSearchQuery(cdp: CdpClient, sessionId: string, query: string): Promise<void> {
  await evaluate(cdp, sessionId, `document.querySelector('input.search-panel__input')?.select() ?? null`);
  await cdp.send('Input.insertText', { text: query }, sessionId);
}

async function assertSearchPolish(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  console.log('\n[票 09 搜索面板：可打开在前、命中高亮、无结果空态]');
  await evaluate(cdp, sessionId, `document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null`);
  await pressKey(cdp, sessionId, SLASH_KEY);
  const opened = await waitForSearchPanel(cdp, sessionId, (probe) => probe.open && probe.focusedInput, 2_000);
  checks.add('按 / 打开搜索面板（票 09 复核）', opened.ok);

  // 命中高亮：git 在标题与域名里的出现位置都包在 <mark> 里
  await cdp.send('Input.insertText', { text: EXPECTED_SEARCH_QUERY }, sessionId);
  const markedReady = await waitForSearchPanel(cdp, sessionId, (probe) => probe.results.length === EXPECTED_SEARCH_RESULTS.length, 2_000);
  const marked = await readSearchRows(cdp, sessionId);
  const lower = (list: readonly string[]): string[] => list.map((item) => item.toLowerCase());
  checks.add(
    '输入 git 后标题与域名里的命中片段包在 <mark> 里（如 Git→<mark>Git</mark>、github.com→<mark>git</mark>hub.com）',
    markedReady.ok &&
      marked.length === EXPECTED_SEARCH_RESULTS.length &&
      marked.every((row) => lower(asStringArray(row['titleMarks'])).includes('git') && lower(asStringArray(row['hostMarks'])).includes('git')) &&
      asString(marked[0]?.['title']) === EXPECTED_SEARCH_RESULTS[0]?.title &&
      asString(marked[0]?.['host']) === EXPECTED_SEARCH_RESULTS[0]?.host,
    JSON.stringify(marked.map((row) => [row['title'], row['titleMarks'], row['hostMarks']])),
  );

  // 混合查询：可打开在前、不可打开排最后并写出原因；↑↓ 只循环可打开的结果
  await retypeSearchQuery(cdp, sessionId, EXPECTED_MIXED_QUERY);
  const mixed = await waitForSearchPanel(
    cdp,
    sessionId,
    (probe) =>
      probe.inputValue === EXPECTED_MIXED_QUERY &&
      probe.status === EXPECTED_SEARCH_STATUS.mixed &&
      probe.results.length === EXPECTED_MIXED_RESULTS.length,
    2_000,
  );
  const mixedRows = await readSearchRows(cdp, sessionId);
  const mixedOrderOk =
    mixedRows.length === EXPECTED_MIXED_RESULTS.length &&
    mixedRows.every((row, index) => {
      const want = EXPECTED_MIXED_RESULTS[index];
      return (
        want !== undefined &&
        asString(row['title']) === want.title &&
        asString(row['path']) === want.path &&
        (row['disabled'] === true) === !want.openable
      );
    });
  const blockedRow = mixedRows.at(-1);
  checks.add(
    `输入「${EXPECTED_MIXED_QUERY}」：可打开的两条在前、不可打开的「带密码的地址」排最后并直接写出原因，状态栏「${EXPECTED_SEARCH_STATUS.mixed}」`,
    mixed.ok && mixedOrderOk && blockedRow?.['reason'] === '带账号密码的地址' && blockedRow?.['disabled'] === true,
    JSON.stringify({ status: mixed.probe?.status, rows: mixedRows.map((row) => [row['title'], row['path'], row['disabled'], row['reason']]) }),
  );
  checks.add(
    '默认选中第一条可打开的结果（aria-activedescendant 指向它；不可打开的那条不被选中）',
    mixed.probe?.activeDescendant === asString(mixedRows[0]?.['optionId']) &&
      mixedRows[0]?.['selected'] === true &&
      blockedRow?.['selected'] === false,
    JSON.stringify({ activeDescendant: mixed.probe?.activeDescendant, first: mixedRows[0]?.['optionId'] }),
  );
  await pressKey(cdp, sessionId, ARROW_DOWN_KEY);
  const second = await waitForSearchPanel(
    cdp,
    sessionId,
    (probe) => probe.activeDescendant === asString(mixedRows[1]?.['optionId']) && probe.results[1]?.selected === true,
    1_000,
  );
  await pressKey(cdp, sessionId, ARROW_DOWN_KEY);
  const wrapped = await waitForSearchPanel(
    cdp,
    sessionId,
    (probe) => probe.activeDescendant === asString(mixedRows[0]?.['optionId']) && probe.results[0]?.selected === true,
    1_000,
  );
  const afterArrow = await readSearchRows(cdp, sessionId);
  checks.add(
    '按 ↓ 只在前两条可打开的结果之间循环，跳过末尾的不可打开书签',
    second.ok && wrapped.ok && afterArrow.every((row) => row['selected'] === false || row['disabled'] === false),
    JSON.stringify({ second: second.ok, wrapped: wrapped.ok, selected: afterArrow.filter((row) => row['selected'] === true).map((row) => row['title']) }),
  );

  // 只命中不可打开书签：没有选中项，Enter 什么都不做，原因显示在行内
  await retypeSearchQuery(cdp, sessionId, EXPECTED_ALL_UNOPENABLE_QUERY);
  const blockedOnly = await waitForSearchPanel(
    cdp,
    sessionId,
    (probe) =>
      probe.inputValue === EXPECTED_ALL_UNOPENABLE_QUERY &&
      probe.results.length === 1 &&
      probe.status === EXPECTED_SEARCH_STATUS.allUnopenable,
    2_000,
  );
  const blockedRows = await readSearchRows(cdp, sessionId);
  const reasonText = asString(blockedRows[0]?.['reason']) ?? '';
  const beforeBlockedEnter = await pageTargetIds(cdp);
  await pressKey(cdp, sessionId, ENTER_KEY);
  await sleep(200);
  const afterBlockedEnter = await pageTargetIds(cdp);
  const panelAfterBlockedEnter = await readSearchPanel(cdp, sessionId);
  checks.add(
    `只命中不可打开书签（「${EXPECTED_ALL_UNOPENABLE_QUERY}」）：状态栏「${EXPECTED_SEARCH_STATUS.allUnopenable}」，没有选中项，行内写着「${EXPECTED_ALL_UNOPENABLE_REASON}」，按 Enter 不打开任何东西`,
    blockedOnly.ok &&
      blockedOnly.probe?.activeDescendant === null &&
      asString(blockedRows[0]?.['title']) === '书签管理器' &&
      reasonText === EXPECTED_ALL_UNOPENABLE_REASON &&
      sameTargetIds(beforeBlockedEnter, afterBlockedEnter) &&
      panelAfterBlockedEnter?.open === true,
    JSON.stringify({
      status: blockedOnly.probe?.status,
      row: blockedRows[0],
      targetsUnchanged: sameTargetIds(beforeBlockedEnter, afterBlockedEnter),
    }),
  );

  // 无结果：面板正文显示空态（带用户输入的词 + 一句建议），不是只剩底部一行小字
  await retypeSearchQuery(cdp, sessionId, EXPECTED_SEARCH_NO_MATCH_QUERY);
  const noMatch = await waitForSearchPanel(
    cdp,
    sessionId,
    (probe) =>
      probe.inputValue === EXPECTED_SEARCH_NO_MATCH_QUERY &&
      probe.status === EXPECTED_SEARCH_STATUS.empty &&
      probe.results.length === 0,
    2_000,
  );
  const emptyState = asRecord(await evaluate<unknown>(cdp, sessionId, SEARCH_EMPTY_EXPRESSION));
  checks.add(
    `没有结果时面板正文显示空态「${expectedNoMatchTitle(EXPECTED_SEARCH_NO_MATCH_QUERY)}」和一句建议`,
    noMatch.ok &&
      emptyState?.['title'] === expectedNoMatchTitle(EXPECTED_SEARCH_NO_MATCH_QUERY) &&
      (asString(emptyState['hint']) ?? '').length > 0,
    JSON.stringify(emptyState),
  );
  await screenshot(cdp, sessionId, 'newtab-search-empty.png');

  await pressKey(cdp, sessionId, ESCAPE_KEY);
  const closed = await waitForSearchPanelClosed(cdp, sessionId, 1_000);
  checks.add('票 09 搜索复核结束：Esc 关闭面板', closed.closed, JSON.stringify(closed));
}

// ---------------------------------------------------------------------------
// 票 06：拼音搜索与按需加载
// ---------------------------------------------------------------------------

const RESOURCE_URLS_EXPRESSION = `performance.getEntriesByType('resource').map((entry) => entry.name)`;

const OBSERVE_STATUS_EXPRESSION = `(() => {
  window.__smokePinyinStatuses = [];
  const record = () => {
    const text = document.querySelector('.search-panel__status-text')?.textContent;
    if (typeof text === 'string' && window.__smokePinyinStatuses.at(-1) !== text) window.__smokePinyinStatuses.push(text);
  };
  const observer = new MutationObserver(record);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  window.__smokeStatusObserver = observer;
  return true;
})()`;

const STOP_OBSERVE_STATUS_EXPRESSION = `(() => {
  window.__smokeStatusObserver?.disconnect();
  return window.__smokePinyinStatuses ?? [];
})()`;

function isPinyinResource(url: string, pinyinChunks: readonly string[]): boolean {
  return (
    pinyinChunks.some((chunk) => url.endsWith(chunk)) ||
    /\/chunks\/pinyin-[^/]+\.js(?:[?#].*)?$/.test(url)
  );
}

async function readResourceUrls(cdp: CdpClient, sessionId: string): Promise<readonly string[]> {
  return asStringArray(await evaluate<unknown>(cdp, sessionId, RESOURCE_URLS_EXPRESSION));
}

/**
 * 票 06：页面空闲 5 秒不加载拼音 chunk（在第一次搜索意图之前）。
 * Edge 的扩展页不会把 chrome-extension:// 资源记进 `performance.getEntriesByType('resource')`（返回空数组），
 * 所以这里同时用它断言「没有拼音资源」，并用 CDP Network 的真实请求记录做交叉验证。
 */
async function assertPinyinIdle(
  cdp: CdpClient,
  sessionId: string,
  checks: Checks,
  pinyinChunks: readonly string[],
  events: PageEvents,
): Promise<void> {
  console.log('\n[票 06 拼音库按需加载：空闲 5 秒不加载]');
  const before = await readResourceUrls(cdp, sessionId);
  await sleep(5_000);
  const after = await readResourceUrls(cdp, sessionId);
  const pinyinResources = [...before, ...after].filter((url) => isPinyinResource(url, pinyinChunks));
  const pinyinRequests = events.requests.filter((url) => isPinyinResource(url, pinyinChunks));
  const entryRequest = events.requests.find((url) => url.endsWith('.js'));
  checks.add(
    "页面空闲 5 秒不加载拼音 chunk（performance.getEntriesByType('resource') 与 CDP Network 里都没有拼音资源）",
    entryRequest !== undefined && pinyinResources.length === 0 && pinyinRequests.length === 0,
    JSON.stringify({ performanceEntries: after.length, pinyinResources, pinyinRequests, entryRequest }),
  );
}

async function waitForNetworkUrl(
  events: PageEvents,
  predicate: (url: string) => boolean,
  timeoutMs: number,
): Promise<{ readonly ok: boolean; readonly url: string | undefined; readonly elapsedMs: number }> {
  const startedAt = Date.now();
  for (;;) {
    const url = events.requests.find(predicate);
    if (url !== undefined) return { ok: true, url, elapsedMs: Date.now() - startedAt };
    if (Date.now() - startedAt >= timeoutMs) return { ok: false, url: undefined, elapsedMs: Date.now() - startedAt };
    await sleep(50);
  }
}

/** 票 06：按 `/` 才加载拼音 chunk；加载中有提示、就绪后自动出结果；`xhs` / `xiaohs` 命中「小红书」；无选中项时 Enter 不做事。 */
async function assertPinyinSearch(
  cdp: CdpClient,
  sessionId: string,
  checks: Checks,
  pinyinChunks: readonly string[],
  events: PageEvents,
): Promise<void> {
  console.log('\n[票 06 拼音搜索与按需加载]');
  const before = await readResourceUrls(cdp, sessionId);
  checks.add(
    '按 `/` 之前（页面重新加载后）仍未加载拼音 chunk',
    !before.some((url) => isPinyinResource(url, pinyinChunks)) &&
      !events.requests.some((url) => isPinyinResource(url, pinyinChunks)),
    JSON.stringify({ performanceEntries: before.length, requests: events.requests.filter((url) => url.endsWith('.js')) }),
  );

  await evaluate(cdp, sessionId, OBSERVE_STATUS_EXPRESSION);
  await evaluate(
    cdp,
    sessionId,
    `document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null`,
  );
  await pressKey(cdp, sessionId, SLASH_KEY);
  const opened = await waitForSearchPanel(cdp, sessionId, (probe) => probe.open && probe.focusedInput, 2_000);
  const loaded = await waitForNetworkUrl(events, (url) => isPinyinResource(url, pinyinChunks), 5_000);
  const resourcesAfterLoad = await readResourceUrls(cdp, sessionId);
  const ready = await waitForSearchPanel(
    cdp,
    sessionId,
    (probe) => probe.open && probe.status === EXPECTED_SEARCH_STATUS.emptyQuery,
    5_000,
  );
  checks.add(
    '按 / 打开搜索面板后才请求拼音 chunk（CDP Network 记录到拼音 chunk），加载完成前面板已可用',
    opened.ok && loaded.ok && ready.ok,
    JSON.stringify({
      opened: opened.ok,
      loaded,
      ready: ready.probe?.status,
      performanceEntries: resourcesAfterLoad.length,
    }),
  );
  const statuses = asStringArray(await evaluate<unknown>(cdp, sessionId, STOP_OBSERVE_STATUS_EXPRESSION));
  checks.add(
    `拼音索引加载期间状态栏显示「${EXPECTED_PINYIN_LOADING_TEXT}」，就绪后恢复`,
    statuses.includes(EXPECTED_PINYIN_LOADING_TEXT) && statuses.at(-1) === EXPECTED_SEARCH_STATUS.emptyQuery,
    JSON.stringify(statuses),
  );

  await cdp.send('Input.insertText', { text: EXPECTED_PINYIN_QUERIES.initials }, sessionId);
  const initials = await waitForSearchPanel(
    cdp,
    sessionId,
    (probe) =>
      probe.inputValue === EXPECTED_PINYIN_QUERIES.initials &&
      probe.results.length === 1 &&
      probe.results[0]?.title === EXPECTED_PINYIN_RESULT.title &&
      probe.status === EXPECTED_PINYIN_COUNT_STATUS,
    2_000,
  );
  const initialRow = initials.probe?.results[0];
  checks.add(
    `输入「${EXPECTED_PINYIN_QUERIES.initials}」后出现「${EXPECTED_PINYIN_RESULT.title}」（域名、文件夹路径、图标与默认选中都对）`,
    initials.ok &&
      initialRow !== undefined &&
      initialRow.host === EXPECTED_PINYIN_RESULT.host &&
      initialRow.path === EXPECTED_PINYIN_RESULT.path &&
      initialRow.role === 'option' &&
      initialRow.hasIcon &&
      initialRow.selected &&
      initials.probe?.activeDescendant === initialRow.optionId,
    JSON.stringify(initials.probe),
  );
  await screenshot(cdp, sessionId, 'newtab-pinyin-search.png');

  await evaluate(cdp, sessionId, `document.querySelector('input.search-panel__input')?.select() ?? null`);
  await cdp.send('Input.insertText', { text: EXPECTED_PINYIN_QUERIES.mixed }, sessionId);
  const mixed = await waitForSearchPanel(
    cdp,
    sessionId,
    (probe) =>
      probe.inputValue === EXPECTED_PINYIN_QUERIES.mixed &&
      probe.results.length === 1 &&
      probe.results[0]?.title === EXPECTED_PINYIN_RESULT.title &&
      probe.status === EXPECTED_PINYIN_COUNT_STATUS,
    2_000,
  );
  const mixedRow = mixed.probe?.results[0];
  checks.add(
    `输入「${EXPECTED_PINYIN_QUERIES.mixed}」（全拼 + 首字母混输）同样出现「${EXPECTED_PINYIN_RESULT.title}」`,
    mixed.ok &&
      mixedRow !== undefined &&
      mixedRow.host === EXPECTED_PINYIN_RESULT.host &&
      mixedRow.path === EXPECTED_PINYIN_RESULT.path,
    JSON.stringify({ value: mixed.probe?.inputValue, results: mixed.probe?.results }),
  );

  await evaluate(cdp, sessionId, `document.querySelector('input.search-panel__input')?.select() ?? null`);
  await cdp.send('Input.insertText', { text: EXPECTED_SEARCH_NO_MATCH_QUERY }, sessionId);
  const noResults = await waitForSearchPanel(
    cdp,
    sessionId,
    (probe) =>
      probe.inputValue === EXPECTED_SEARCH_NO_MATCH_QUERY &&
      probe.results.length === 0 &&
      probe.status === EXPECTED_SEARCH_STATUS.empty &&
      probe.activeDescendant === null,
    2_000,
  );
  const beforeEnter = await pageTargetIds(cdp);
  await pressKey(cdp, sessionId, ENTER_KEY);
  await sleep(200);
  const afterEnter = await pageTargetIds(cdp);
  const panelAfterEnter = await readSearchPanel(cdp, sessionId);
  checks.add(
    '没有选中项时按 Enter 什么都不做（不打开新标签页、面板不关）',
    noResults.ok && sameTargetIds(beforeEnter, afterEnter) && panelAfterEnter?.open === true,
    JSON.stringify({
      noResults: noResults.ok,
      targetsUnchanged: sameTargetIds(beforeEnter, afterEnter),
      panelOpen: panelAfterEnter?.open,
    }),
  );

  await pressKey(cdp, sessionId, ESCAPE_KEY);
  const closed = await waitForSearchPanelClosed(cdp, sessionId, 1_000);
  checks.add('拼音搜索结束后按 Esc 关闭面板', closed.closed, JSON.stringify(closed));
}

// ---------------------------------------------------------------------------
// 票 07：主题、视图与偏好
// ---------------------------------------------------------------------------

const BRACKET_KEY: KeySpec = { key: '[', code: 'BracketLeft', windowsVirtualKeyCode: 219 };

const THEME_PROBE_EXPRESSION = `(() => {
  const root = document.documentElement;
  const rootStyle = getComputedStyle(root);
  const bodyStyle = getComputedStyle(document.body);
  return {
    dataTheme: root.getAttribute('data-theme') ?? '',
    inlineColorScheme: root.style.colorScheme ?? '',
    computedColorScheme: rootStyle.colorScheme ?? '',
    bodyBackground: bodyStyle.backgroundColor ?? '',
    bodyColor: bodyStyle.color ?? '',
    sidebarBackground: (() => {
      const sidebar = document.querySelector('aside.sidebar');
      return sidebar ? getComputedStyle(sidebar).backgroundColor : '';
    })(),
    bgVariable: rootStyle.getPropertyValue('--bg').trim(),
    fgVariable: rootStyle.getPropertyValue('--fg').trim(),
  };
})()`;

interface ThemeProbe {
  readonly dataTheme: string;
  readonly inlineColorScheme: string;
  readonly computedColorScheme: string;
  readonly bodyBackground: string;
  readonly bodyColor: string;
  readonly sidebarBackground: string;
  readonly bgVariable: string;
  readonly fgVariable: string;
}

function asThemeProbe(value: unknown): ThemeProbe | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  return {
    dataTheme: asString(record['dataTheme']) ?? '',
    inlineColorScheme: asString(record['inlineColorScheme']) ?? '',
    computedColorScheme: asString(record['computedColorScheme']) ?? '',
    bodyBackground: asString(record['bodyBackground']) ?? '',
    bodyColor: asString(record['bodyColor']) ?? '',
    sidebarBackground: asString(record['sidebarBackground']) ?? '',
    bgVariable: asString(record['bgVariable']) ?? '',
    fgVariable: asString(record['fgVariable']) ?? '',
  };
}

const APPEARANCE_MENU_EXPRESSION = `(() => {
  const trigger = document.querySelector('.toolbar__appearance');
  const menu = document.querySelector('.appearance-menu');
  return {
    hasTrigger: trigger !== null,
    triggerLabel: trigger?.getAttribute('aria-label') ?? '',
    triggerHaspopup: trigger?.getAttribute('aria-haspopup') ?? '',
    triggerExpanded: trigger?.getAttribute('aria-expanded') ?? '',
    open: menu !== null,
    menuRole: menu?.getAttribute('role') ?? '',
    options: Array.from(document.querySelectorAll('.appearance-menu [role="menuitemradio"]')).map((option) => ({
      value: option.getAttribute('data-theme-value') ?? '',
      label: option.querySelector('.appearance-menu__label')?.textContent ?? '',
      checked: option.getAttribute('aria-checked') === 'true',
      active: option.classList.contains('appearance-menu__option--active'),
    })),
  };
})()`;

interface MenuOptionProbe {
  readonly value: string;
  readonly label: string;
  readonly checked: boolean;
  readonly active: boolean;
}

interface MenuProbe {
  readonly hasTrigger: boolean;
  readonly triggerLabel: string;
  readonly triggerHaspopup: string;
  readonly triggerExpanded: string;
  readonly open: boolean;
  readonly menuRole: string;
  readonly options: readonly MenuOptionProbe[];
}

function asMenuProbe(value: unknown): MenuProbe | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  return {
    hasTrigger: record['hasTrigger'] === true,
    triggerLabel: asString(record['triggerLabel']) ?? '',
    triggerHaspopup: asString(record['triggerHaspopup']) ?? '',
    triggerExpanded: asString(record['triggerExpanded']) ?? '',
    open: record['open'] === true,
    menuRole: asString(record['menuRole']) ?? '',
    options: asArray(record['options']).flatMap((option) => {
      const item = asRecord(option);
      if (item === undefined) return [];
      return [
        {
          value: asString(item['value']) ?? '',
          label: asString(item['label']) ?? '',
          checked: item['checked'] === true,
          active: item['active'] === true,
        },
      ];
    }),
  };
}

const VIEW_PROBE_EXPRESSION = `(() => {
  const app = document.querySelector('.app');
  const groups = document.querySelector('.groups');
  const direct = document.querySelector('.group[data-kind="direct"]');
  const cardList = direct?.querySelector('ul[role="list"]') ?? null;
  const cards = Array.from(direct?.querySelectorAll('ul[role="list"] > li') ?? []);
  const firstCard = cards[0] ?? null;
  const firstBody = firstCard?.querySelector('.card__body') ?? null;
  return {
    appView: app?.getAttribute('data-view') ?? '',
    groupsView: groups?.getAttribute('data-view') ?? '',
    groupsClass: groups?.className ?? '',
    listDisplay: cardList ? getComputedStyle(cardList).display : '',
    listColumns: cardList ? getComputedStyle(cardList).gridTemplateColumns.split(' ').filter((track) => track !== '').length : 0,
    firstHeight: firstCard ? Math.round(firstCard.getBoundingClientRect().height) : 0,
    cardCount: cards.length,
    firstTitle: firstCard?.querySelector('.card__title')?.textContent ?? '',
    firstHost: firstCard?.querySelector('.card__host')?.textContent ?? '',
    firstPadding: firstBody ? getComputedStyle(firstBody).padding : '',
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    buttons: Array.from(document.querySelectorAll('.toolbar__view-option')).map((button) => ({
      view: button.getAttribute('data-view') ?? '',
      pressed: button.getAttribute('aria-pressed') === 'true',
      label: button.getAttribute('aria-label') ?? '',
    })),
  };
})()`;

interface ViewButtonProbe {
  readonly view: string;
  readonly pressed: boolean;
  readonly label: string;
}

interface ViewProbe {
  readonly appView: string;
  readonly groupsView: string;
  readonly groupsClass: string;
  readonly listDisplay: string;
  readonly listColumns: number;
  readonly firstHeight: number;
  readonly cardCount: number;
  readonly firstTitle: string;
  readonly firstHost: string;
  readonly firstPadding: string;
  readonly overflow: number;
  readonly buttons: readonly ViewButtonProbe[];
}

function asViewProbe(value: unknown): ViewProbe | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  return {
    appView: asString(record['appView']) ?? '',
    groupsView: asString(record['groupsView']) ?? '',
    groupsClass: asString(record['groupsClass']) ?? '',
    listDisplay: asString(record['listDisplay']) ?? '',
    listColumns: typeof record['listColumns'] === 'number' ? record['listColumns'] : 0,
    firstHeight: typeof record['firstHeight'] === 'number' ? record['firstHeight'] : 0,
    cardCount: typeof record['cardCount'] === 'number' ? record['cardCount'] : -1,
    firstTitle: asString(record['firstTitle']) ?? '',
    firstHost: asString(record['firstHost']) ?? '',
    firstPadding: asString(record['firstPadding']) ?? '',
    overflow: typeof record['overflow'] === 'number' ? record['overflow'] : Number.POSITIVE_INFINITY,
    buttons: asArray(record['buttons']).flatMap((button) => {
      const item = asRecord(button);
      if (item === undefined) return [];
      return [
        {
          view: asString(item['view']) ?? '',
          pressed: item['pressed'] === true,
          label: asString(item['label']) ?? '',
        },
      ];
    }),
  };
}

function viewButtonPressed(probe: ViewProbe | undefined, view: 'grid' | 'list'): boolean {
  return (probe?.buttons ?? []).find((button) => button.view === view)?.pressed === true;
}

const STORED_PREFERENCES_EXPRESSION = `(async () => {
  const key = ${JSON.stringify(EXPECTED_PREFERENCES_KEY)};
  const stored = await chrome.storage.local.get(key);
  return stored[key] ?? null;
})()`;

const SIDEBAR_TOGGLE_LABEL_EXPRESSION = `document.querySelector('.toolbar__sidebar-toggle')?.getAttribute('aria-label') ?? ''`;

const FIRST_FRAME_OBSERVER_SOURCE = `(() => {
  window.__smokeThemeLog = [];
  const record = (source) => {
    const root = document.documentElement;
    const entry = {
      source,
      theme: root?.dataset?.theme ?? null,
      colorScheme: root?.style?.colorScheme ?? '',
      rootChildren: document.getElementById('root')?.childElementCount ?? 0,
      readyState: document.readyState,
    };
    const entries = window.__smokeThemeLog;
    const last = entries[entries.length - 1];
    if (last && last.theme === entry.theme && last.colorScheme === entry.colorScheme && last.source === entry.source) return;
    entries.push(entry);
  };
  const observer = new MutationObserver(() => record('mutation'));
  observer.observe(document, { attributes: true, subtree: true, attributeFilter: ['data-theme', 'style'] });
  record('inject');
})();`;

async function waitForTheme(
  cdp: CdpClient,
  sessionId: string,
  expected: 'light' | 'dark',
): Promise<{ readonly probe: ThemeProbe | undefined; readonly ok: boolean }> {
  const result = await waitForExpression<unknown>(
    cdp,
    sessionId,
    THEME_PROBE_EXPRESSION,
    (value) => {
      const probe = asThemeProbe(value);
      return (
        probe !== undefined &&
        probe.dataTheme === expected &&
        probe.inlineColorScheme === expected &&
        probe.computedColorScheme === expected
      );
    },
    2_000,
  );
  return { probe: asThemeProbe(result.value), ok: result.ok };
}

async function waitForMenuOpen(cdp: CdpClient, sessionId: string): Promise<MenuProbe | undefined> {
  const result = await waitForExpression<unknown>(
    cdp,
    sessionId,
    APPEARANCE_MENU_EXPRESSION,
    (value) => {
      const probe = asMenuProbe(value);
      return probe !== undefined && probe.open && probe.triggerExpanded === 'true' && probe.options.length > 0;
    },
    1_500,
  );
  return asMenuProbe(result.value);
}

async function waitForMenuClosed(cdp: CdpClient, sessionId: string): Promise<MenuProbe | undefined> {
  const result = await waitForExpression<unknown>(
    cdp,
    sessionId,
    APPEARANCE_MENU_EXPRESSION,
    (value) => {
      const probe = asMenuProbe(value);
      return probe !== undefined && !probe.open && probe.triggerExpanded === 'false';
    },
    1_500,
  );
  return asMenuProbe(result.value);
}

async function waitForStoredPreferences(
  cdp: CdpClient,
  sessionId: string,
  predicate: (preferences: Record<string, unknown>) => boolean,
  timeoutMs = 1_500,
): Promise<{ readonly value: Record<string, unknown> | undefined; readonly ok: boolean }> {
  const result = await waitForExpression<unknown>(
    cdp,
    sessionId,
    STORED_PREFERENCES_EXPRESSION,
    (value) => {
      const record = asRecord(value);
      return record !== undefined && predicate(record);
    },
    timeoutMs,
  );
  return { value: asRecord(result.value), ok: result.ok };
}

async function readThemeCache(cdp: CdpClient, sessionId: string): Promise<string | null | undefined> {
  return evaluate<string | null>(cdp, sessionId, `localStorage.getItem(${JSON.stringify(EXPECTED_THEME_CACHE_KEY)})`);
}

/** 票 07：系统深浅跟随、外观菜单、视图切换、`[` 侧栏快捷键与持久化、深色首帧。 */
async function assertThemeViewPreferences(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  console.log('\n[票 07 主题、视图与偏好]');

  await cdp.send(
    'Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-color-scheme', value: 'dark' }] },
    sessionId,
  );
  const darkSystem = await waitForTheme(cdp, sessionId, EXPECTED_THEME_VALUES.dark);
  checks.add(
    'Emulation.setEmulatedMedia 深色下根元素 data-theme="dark"，color-scheme 同步为 dark',
    darkSystem.ok,
    JSON.stringify(darkSystem.probe),
  );
  await screenshot(cdp, sessionId, 'newtab-theme-dark.png');

  await cdp.send(
    'Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-color-scheme', value: 'light' }] },
    sessionId,
  );
  const lightSystem = await waitForTheme(cdp, sessionId, EXPECTED_THEME_VALUES.light);
  checks.add(
    'Emulation.setEmulatedMedia 浅色下根元素 data-theme="light"，color-scheme 同步为 light；深浅两套变量颜色不同；侧栏暖纸底深浅分别为 #fafaf7 / #14161b（与主区底色略区分）',
    lightSystem.ok &&
      darkSystem.probe !== undefined &&
      lightSystem.probe !== undefined &&
      darkSystem.probe.bodyBackground !== lightSystem.probe.bodyBackground &&
      darkSystem.probe.bodyColor !== lightSystem.probe.bodyColor &&
      darkSystem.probe.bgVariable !== lightSystem.probe.bgVariable &&
      darkSystem.probe.fgVariable !== lightSystem.probe.fgVariable &&
      lightSystem.probe.sidebarBackground === EXPECTED_SIDEBAR_POLISH.lightBg &&
      darkSystem.probe.sidebarBackground === EXPECTED_SIDEBAR_POLISH.darkBg &&
      lightSystem.probe.sidebarBackground !== lightSystem.probe.bodyBackground &&
      darkSystem.probe.sidebarBackground !== darkSystem.probe.bodyBackground,
    JSON.stringify({ dark: darkSystem.probe, light: lightSystem.probe }),
  );
  await screenshot(cdp, sessionId, 'newtab-theme-light.png');

  // 外观菜单：主题三选一（单选，aria-checked），当前值高亮；Esc 与点击外部关闭。
  const triggerClicked = await clickExpression(cdp, sessionId, `document.querySelector('.toolbar__appearance') ?? null`);
  const menuOpened = await waitForMenuOpen(cdp, sessionId);
  const optionLabels = (menuOpened?.options ?? []).map((option) => ({ value: option.value, label: option.label }));
  const expectedOptions = EXPECTED_THEME_OPTIONS.map((option) => ({ value: option.value, label: option.label }));
  const systemOption = menuOpened?.options.find((option) => option.value === EXPECTED_THEME_VALUES.system);
  checks.add(
    '外观按钮点开小菜单：主题三选一（跟随系统 / 浅色 / 深色，menuitemradio + aria-checked），当前「跟随系统」高亮',
    triggerClicked &&
      menuOpened !== undefined &&
      menuOpened.hasTrigger &&
      menuOpened.triggerLabel === EXPECTED_THEME_MENU_LABEL &&
      menuOpened.triggerHaspopup === 'menu' &&
      menuOpened.menuRole === 'menu' &&
      JSON.stringify(optionLabels) === JSON.stringify(expectedOptions) &&
      systemOption?.checked === true &&
      systemOption.active &&
      menuOpened.options.filter((option) => option.checked).length === 1,
    JSON.stringify(menuOpened),
  );

  await pressKey(cdp, sessionId, ESCAPE_KEY);
  const menuAfterEsc = await waitForMenuClosed(cdp, sessionId);
  const focusBackOnTrigger = await evaluate<boolean>(
    cdp,
    sessionId,
    `document.activeElement?.classList?.contains('toolbar__appearance') === true`,
  );
  checks.add(
    '按 Esc 关闭外观菜单，并把焦点还给外观按钮',
    menuAfterEsc !== undefined && focusBackOnTrigger === true,
    JSON.stringify({ open: menuAfterEsc?.open, focusBackOnTrigger }),
  );

  await clickExpression(cdp, sessionId, `document.querySelector('.toolbar__appearance') ?? null`);
  await waitForMenuOpen(cdp, sessionId);
  const outsideClicked = await clickExpression(cdp, sessionId, `document.querySelector('.folder-header') ?? null`);
  const menuAfterOutside = await waitForMenuClosed(cdp, sessionId);
  checks.add(
    '点击菜单外部关闭外观菜单',
    outsideClicked && menuAfterOutside !== undefined && !menuAfterOutside.open,
    JSON.stringify(menuAfterOutside),
  );

  // 显式深色：即使系统是浅色也变深色；存储与缓存都更新。
  await clickExpression(cdp, sessionId, `document.querySelector('.toolbar__appearance') ?? null`);
  await waitForMenuOpen(cdp, sessionId);
  const darkClicked = await clickExpression(
    cdp,
    sessionId,
    `document.querySelector('.appearance-menu [data-theme-value="${EXPECTED_THEME_VALUES.dark}"]') ?? null`,
  );
  const darkExplicit = await waitForTheme(cdp, sessionId, EXPECTED_THEME_VALUES.dark);
  const menuClosedAfterDark = await waitForMenuClosed(cdp, sessionId);
  const storedDark = await waitForStoredPreferences(cdp, sessionId, (preferences) => preferences['theme'] === EXPECTED_THEME_VALUES.dark);
  const cacheAfterDark = await readThemeCache(cdp, sessionId);
  checks.add(
    '选「深色」后 data-theme / color-scheme 变 dark（系统为浅色时也覆盖系统），菜单关闭，chrome.storage.local 与首帧缓存都写入 dark',
    darkClicked &&
      darkExplicit.ok &&
      menuClosedAfterDark !== undefined &&
      storedDark.ok &&
      cacheAfterDark === EXPECTED_THEME_VALUES.dark,
    JSON.stringify({ theme: darkExplicit.probe, stored: storedDark.value, cache: cacheAfterDark }),
  );

  // 当前值高亮跟着变；系统切到深色后选「浅色」覆盖系统。
  await cdp.send(
    'Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-color-scheme', value: 'dark' }] },
    sessionId,
  );
  await waitForTheme(cdp, sessionId, EXPECTED_THEME_VALUES.dark);
  await clickExpression(cdp, sessionId, `document.querySelector('.toolbar__appearance') ?? null`);
  const menuWithDark = await waitForMenuOpen(cdp, sessionId);
  const darkOptionCurrent = menuWithDark?.options.find((option) => option.value === EXPECTED_THEME_VALUES.dark);
  const lightClicked = await clickExpression(
    cdp,
    sessionId,
    `document.querySelector('.appearance-menu [data-theme-value="${EXPECTED_THEME_VALUES.light}"]') ?? null`,
  );
  const lightExplicit = await waitForTheme(cdp, sessionId, EXPECTED_THEME_VALUES.light);
  const storedLight = await waitForStoredPreferences(cdp, sessionId, (preferences) => preferences['theme'] === EXPECTED_THEME_VALUES.light);
  const cacheAfterLight = await readThemeCache(cdp, sessionId);
  checks.add(
    '菜单里当前「深色」高亮；选「浅色」后系统为深色时仍显示 light，存储与缓存更新为 light',
    darkOptionCurrent?.checked === true &&
      darkOptionCurrent.active &&
      lightClicked &&
      lightExplicit.ok &&
      storedLight.ok &&
      cacheAfterLight === EXPECTED_THEME_VALUES.light,
    JSON.stringify({ darkOptionCurrent, theme: lightExplicit.probe, stored: storedLight.value, cache: cacheAfterLight }),
  );

  // 选回「跟随系统」：系统深色下立刻 dark；再把系统切回浅色 → light。
  await clickExpression(cdp, sessionId, `document.querySelector('.toolbar__appearance') ?? null`);
  await waitForMenuOpen(cdp, sessionId);
  const systemClicked = await clickExpression(
    cdp,
    sessionId,
    `document.querySelector('.appearance-menu [data-theme-value="${EXPECTED_THEME_VALUES.system}"]') ?? null`,
  );
  const systemDark = await waitForTheme(cdp, sessionId, EXPECTED_THEME_VALUES.dark);
  const storedSystem = await waitForStoredPreferences(cdp, sessionId, (preferences) => preferences['theme'] === EXPECTED_THEME_VALUES.system);
  const cacheAfterSystem = await readThemeCache(cdp, sessionId);
  await cdp.send(
    'Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-color-scheme', value: 'light' }] },
    sessionId,
  );
  const systemLight = await waitForTheme(cdp, sessionId, EXPECTED_THEME_VALUES.light);
  checks.add(
    '选「跟随系统」后系统深色下 dark、系统浅色下 light；存储与缓存回到 system',
    systemClicked &&
      systemDark.ok &&
      systemLight.ok &&
      storedSystem.ok &&
      cacheAfterSystem === EXPECTED_THEME_VALUES.system,
    JSON.stringify({ systemDark: systemDark.probe, systemLight: systemLight.probe, stored: storedSystem.value, cache: cacheAfterSystem }),
  );

  // 视图切换：网格 / 列表，aria-pressed，列表样式类名生效且卡片信息不丢。
  const gridProbe = await waitForExpression<ViewProbe>(
    cdp,
    sessionId,
    VIEW_PROBE_EXPRESSION,
    (value) => {
      const probe = asViewProbe(value);
      return (
        probe !== undefined &&
        probe.groupsClass.includes('groups--grid') &&
        probe.listDisplay === EXPECTED_VIEW_VALUES.grid &&
        viewButtonPressed(probe, EXPECTED_VIEW_VALUES.grid) &&
        !viewButtonPressed(probe, EXPECTED_VIEW_VALUES.list) &&
        probe.cardCount === EXPECTED_BAR_CARDS.length
      );
    },
    1_500,
  );
  const gridView = asViewProbe(gridProbe.value);
  checks.add(
    '视图切换按钮有网格 / 列表两个 aria-pressed 按钮；初始为网格视图（.groups--grid + CSS grid，卡片数与夹具一致）',
    gridProbe.ok &&
      gridView !== undefined &&
      gridView.buttons.length === 2 &&
      gridView.buttons.every((button) => button.label !== ''),
    JSON.stringify(gridView),
  );

  const listClicked = await clickExpression(
    cdp,
    sessionId,
    `document.querySelector('.toolbar__view-option[data-view="${EXPECTED_VIEW_VALUES.list}"]') ?? null`,
  );
  const listProbeResult = await waitForExpression<ViewProbe>(
    cdp,
    sessionId,
    VIEW_PROBE_EXPRESSION,
    (value) => {
      const probe = asViewProbe(value);
      return (
        probe !== undefined &&
        probe.appView === EXPECTED_VIEW_VALUES.list &&
        probe.groupsView === EXPECTED_VIEW_VALUES.list &&
        probe.groupsClass.includes('groups--list') &&
        probe.listDisplay === EXPECTED_VIEW_VALUES.grid &&
        probe.listColumns >= EXPECTED_LIST_VIEW.minColumns &&
        probe.firstHeight > 0 &&
        probe.firstHeight <= EXPECTED_LIST_VIEW.maxRowHeight &&
        viewButtonPressed(probe, EXPECTED_VIEW_VALUES.list) &&
        !viewButtonPressed(probe, EXPECTED_VIEW_VALUES.grid)
      );
    },
    1_500,
  );
  const listView = asViewProbe(listProbeResult.value);
  const firstCardWant = EXPECTED_BAR_CARDS[0];
  const storedList = await waitForStoredPreferences(cdp, sessionId, (preferences) => preferences['view'] === EXPECTED_VIEW_VALUES.list);
  checks.add(
    `切换到列表视图：.groups--list 生效，订单行高 ≤ ${EXPECTED_LIST_VIEW.maxRowHeight}px、至少 ${EXPECTED_LIST_VIEW.minColumns} 列，列表按钮 aria-pressed 为 true，卡片标题 / 域名不丢，视图写入 chrome.storage.local`,
    listClicked &&
      listProbeResult.ok &&
      listView !== undefined &&
      listView.cardCount === EXPECTED_BAR_CARDS.length &&
      listView.firstTitle === firstCardWant?.title &&
      listView.firstHost === firstCardWant?.host &&
      listView.firstHeight <= EXPECTED_LIST_VIEW.maxRowHeight &&
      listView.listColumns >= EXPECTED_LIST_VIEW.minColumns &&
      listView.overflow <= 0 &&
      storedList.ok,
    JSON.stringify({ view: listView, stored: storedList.value }),
  );

  const gridClicked = await clickExpression(
    cdp,
    sessionId,
    `document.querySelector('.toolbar__view-option[data-view="${EXPECTED_VIEW_VALUES.grid}"]') ?? null`,
  );
  const gridAgain = await waitForExpression<ViewProbe>(
    cdp,
    sessionId,
    VIEW_PROBE_EXPRESSION,
    (value) => {
      const probe = asViewProbe(value);
      return (
        probe !== undefined &&
        probe.appView === EXPECTED_VIEW_VALUES.grid &&
        probe.groupsClass.includes('groups--grid') &&
        probe.listDisplay === EXPECTED_VIEW_VALUES.grid &&
        viewButtonPressed(probe, EXPECTED_VIEW_VALUES.grid) &&
        !viewButtonPressed(probe, EXPECTED_VIEW_VALUES.list)
      );
    },
    1_500,
  );
  const storedGrid = await waitForStoredPreferences(cdp, sessionId, (preferences) => preferences['view'] === EXPECTED_VIEW_VALUES.grid);
  checks.add(
    '切回网格视图：列表类名移除、恢复网格排列，aria-pressed 与存储同步',
    gridClicked && gridAgain.ok && storedGrid.ok,
    JSON.stringify({ view: asViewProbe(gridAgain.value), stored: storedGrid.value }),
  );

  // `[` 切换侧栏：inert + 持久化 + 工具栏按钮同步；重新加载页面后保持收起。
  const layoutExpanded = asLayoutProbe(await evaluate<unknown>(cdp, sessionId, SIDEBAR_LAYOUT_EXPRESSION));
  await evaluate(
    cdp,
    sessionId,
    `document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null`,
  );
  await pressKey(cdp, sessionId, BRACKET_KEY);
  const bracketCollapsed = await waitForLayout(
    cdp,
    sessionId,
    (layout) => layout.inert && layout.display === 'none' && layout.mainWidth === VIEWPORT.width,
    1_500,
  );
  const storedCollapsed = await waitForStoredPreferences(
    cdp,
    sessionId,
    (preferences) => preferences['sidebarCollapsed'] === true,
  );
  const labelAfterCollapse = await waitForExpression<string>(
    cdp,
    sessionId,
    SIDEBAR_TOGGLE_LABEL_EXPRESSION,
    (value) => value === EXPECTED_SIDEBAR_TOGGLE_LABELS.expand,
    1_500,
  );
  checks.add(
    '按 [ 收起侧栏：侧栏 inert 且不占位、主视图占满，工具栏按钮同步为「展开侧栏」，状态持久化到 chrome.storage.local',
    layoutExpanded !== undefined &&
      !layoutExpanded.inert &&
      bracketCollapsed.ok &&
      storedCollapsed.ok &&
      labelAfterCollapse.ok,
    JSON.stringify({
      before: layoutExpanded,
      after: bracketCollapsed.value,
      stored: storedCollapsed.value,
      label: labelAfterCollapse.value,
    }),
  );

  await evaluate(cdp, sessionId, 'window.__smokeReloadMarker = 1');
  await cdp.send('Page.reload', {}, sessionId);
  const reloadedForSidebar = await waitForExpression<string | null>(
    cdp,
    sessionId,
    `document.readyState === 'complete' && window.__smokeReloadMarker === undefined ? (document.querySelector('h1')?.textContent ?? null) : null`,
    (value) => value === FIXTURE_FOLDER_NAMES.bar,
    10_000,
  );
  const persistedSidebar = await waitForLayout(
    cdp,
    sessionId,
    (layout) => layout.inert && layout.display === 'none',
    2_000,
  );
  const persistedLabel = await evaluate<string>(cdp, sessionId, SIDEBAR_TOGGLE_LABEL_EXPRESSION);
  checks.add(
    '重新加载页面后侧栏仍保持收起（inert），工具栏按钮仍显示「展开侧栏」',
    reloadedForSidebar.ok && persistedSidebar.ok && persistedLabel === EXPECTED_SIDEBAR_TOGGLE_LABELS.expand,
    JSON.stringify({ h1: reloadedForSidebar.value, layout: persistedSidebar.value, label: persistedLabel }),
  );

  await evaluate(
    cdp,
    sessionId,
    `document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null`,
  );
  await pressKey(cdp, sessionId, BRACKET_KEY);
  const bracketExpanded = await waitForLayout(
    cdp,
    sessionId,
    (layout) => !layout.inert && layout.display !== 'none' && layout.sidebarWidth > 0,
    1_500,
  );
  const storedExpanded = await waitForStoredPreferences(
    cdp,
    sessionId,
    (preferences) => preferences['sidebarCollapsed'] === false,
  );
  const labelAfterExpand = await waitForExpression<string>(
    cdp,
    sessionId,
    SIDEBAR_TOGGLE_LABEL_EXPRESSION,
    (value) => value === EXPECTED_SIDEBAR_TOGGLE_LABELS.collapse,
    1_500,
  );
  checks.add(
    '再按 [ 展开侧栏：侧栏恢复且不再 inert，工具栏按钮回到「收起侧栏」，存储同步',
    bracketExpanded.ok && storedExpanded.ok && labelAfterExpand.ok,
    JSON.stringify({
      layout: bracketExpanded.value,
      stored: storedExpanded.value,
      label: labelAfterExpand.value,
    }),
  );

  // 深色首帧：预置深色权威偏好与深色缓存（系统此时为浅色），用 CDP 在新文档最早注入观察器记录 data-theme 的变化时机。
  // 先点一下当前文件夹「书签栏」把上次浏览的文件夹写回 localStorage，避免重新加载时弹出文件夹丢失提示。
  await clickExpression(cdp, sessionId, sidebarRowExpression(FIXTURE_FOLDER_NAMES.bar));
  await evaluate(
    cdp,
    sessionId,
    `(async () => {
      const key = ${JSON.stringify(EXPECTED_PREFERENCES_KEY)};
      await chrome.storage.local.set({ [key]: { theme: ${JSON.stringify(EXPECTED_THEME_VALUES.dark)}, view: ${JSON.stringify(EXPECTED_VIEW_VALUES.grid)}, sidebarCollapsed: false } });
      localStorage.setItem(${JSON.stringify(EXPECTED_THEME_CACHE_KEY)}, ${JSON.stringify(EXPECTED_THEME_VALUES.dark)});
      return true;
    })()`,
  );
  await waitForTheme(cdp, sessionId, EXPECTED_THEME_VALUES.dark);
  const { identifier } = await cdp.send<{ identifier: string }>(
    'Page.addScriptToEvaluateOnNewDocument',
    { source: FIRST_FRAME_OBSERVER_SOURCE },
    sessionId,
  );
  await evaluate(cdp, sessionId, 'window.__smokeReloadMarker = 1');
  await cdp.send('Page.reload', {}, sessionId);
  const firstFrame = await waitForExpression<unknown>(
    cdp,
    sessionId,
    `(() => {
      if (window.__smokeReloadMarker !== undefined) return null;
      if (!Array.isArray(window.__smokeThemeLog)) return null;
      const root = document.documentElement;
      return {
        entries: window.__smokeThemeLog,
        readyState: document.readyState,
        h1: document.querySelector('h1')?.textContent ?? null,
        dataTheme: root.getAttribute('data-theme') ?? '',
        inlineColorScheme: root.style.colorScheme ?? '',
        computedColorScheme: getComputedStyle(root).colorScheme ?? '',
        bodyBackground: getComputedStyle(document.body).backgroundColor ?? '',
      };
    })()`,
    (value) => {
      const record = asRecord(value);
      return (
        record !== undefined &&
        record['readyState'] === 'complete' &&
        record['h1'] === FIXTURE_FOLDER_NAMES.bar
      );
    },
    10_000,
  );
  await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, sessionId).catch(() => undefined);
  const firstFrameRecord = asRecord(firstFrame.value);
  const themeEntries = asArray(firstFrameRecord?.['entries']).flatMap((entry) => {
    const item = asRecord(entry);
    if (item === undefined) return [];
    const theme = asString(item['theme']);
    if (theme === undefined) return [];
    return [
      {
        source: asString(item['source']) ?? '',
        theme,
        colorScheme: asString(item['colorScheme']) ?? '',
        rootChildren: typeof item['rootChildren'] === 'number' ? item['rootChildren'] : -1,
        readyState: asString(item['readyState']) ?? '',
      },
    ];
  });
  const firstThemeEntry = themeEntries[0];
  const storedAfterFirstFrame = await waitForStoredPreferences(cdp, sessionId, (preferences) => preferences['theme'] === EXPECTED_THEME_VALUES.dark);
  const cacheAfterFirstFrame = await readThemeCache(cdp, sessionId);
  checks.add(
    '预置深色缓存重新加载：首帧 DOM 在 React 挂载前就是 data-theme="dark" / color-scheme dark（无闪白），加载完成后仍是 dark',
    firstFrame.ok &&
      firstThemeEntry !== undefined &&
      firstThemeEntry.theme === EXPECTED_THEME_VALUES.dark &&
      firstThemeEntry.colorScheme === EXPECTED_THEME_VALUES.dark &&
      firstThemeEntry.rootChildren === 0 &&
      firstFrameRecord?.['dataTheme'] === EXPECTED_THEME_VALUES.dark &&
      firstFrameRecord['inlineColorScheme'] === EXPECTED_THEME_VALUES.dark &&
      firstFrameRecord['computedColorScheme'] === EXPECTED_THEME_VALUES.dark &&
      firstFrameRecord['bodyBackground'] === darkSystem.probe?.bodyBackground &&
      storedAfterFirstFrame.ok &&
      cacheAfterFirstFrame === EXPECTED_THEME_VALUES.dark,
    JSON.stringify({ firstThemeEntry, entries: themeEntries, firstFrameRecord, stored: storedAfterFirstFrame.value }),
  );
  await screenshot(cdp, sessionId, 'newtab-first-frame-dark.png');

  // 还原系统媒体模拟，避免影响后续断言。
  await cdp.send('Emulation.setEmulatedMedia', {}, sessionId);
}

// ---------------------------------------------------------------------------
// 票 08：快捷键帮助与收尾
// ---------------------------------------------------------------------------

const QUESTION_KEY: KeySpec = { key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8 };

interface HelpShortcutProbe {
  readonly keys: readonly string[];
  readonly description: string;
}

interface HelpDialogProbe {
  readonly dialogPresent: boolean;
  readonly open: boolean;
  readonly modal: boolean;
  readonly tagName: string;
  readonly labelledBy: string;
  readonly title: string;
  readonly text: string;
  readonly focusedInside: boolean;
  readonly closeLabel: string;
  readonly shortcuts: readonly HelpShortcutProbe[];
  readonly rules: readonly string[];
  readonly sidebarButtonLabel: string;
  readonly sidebarButtonHaspopup: string;
  readonly sidebarButtonInFooter: boolean;
  readonly sidebarButtonAtBottom: boolean;
}

const HELP_PROBE_EXPRESSION = `(() => {
  const dialog = document.querySelector('dialog.help-dialog');
  const button = document.querySelector('.sidebar__help');
  const tree = document.querySelector('.sidebar__tree');
  const sidebar = document.querySelector('aside.sidebar');
  const buttonRect = button ? button.getBoundingClientRect() : null;
  const treeRect = tree ? tree.getBoundingClientRect() : null;
  const sidebarRect = sidebar ? sidebar.getBoundingClientRect() : null;
  return {
    dialogPresent: dialog !== null,
    open: dialog?.hasAttribute('open') === true,
    modal: dialog?.matches(':modal') === true,
    tagName: dialog?.tagName ?? '',
    labelledBy: dialog?.getAttribute('aria-labelledby') ?? '',
    title: dialog?.querySelector('#help-dialog-title')?.textContent ?? '',
    text: dialog?.textContent ?? '',
    focusedInside: dialog !== null && dialog.contains(document.activeElement),
    closeLabel: dialog?.querySelector('.help-dialog__close')?.getAttribute('aria-label') ?? '',
    shortcuts: Array.from(dialog?.querySelectorAll('.help-dialog__shortcut') ?? []).map((item) => ({
      keys: Array.from(item.querySelectorAll('kbd')).map((kbd) => kbd.textContent ?? ''),
      description: item.querySelector('.help-dialog__desc')?.textContent ?? '',
    })),
    rules: Array.from(dialog?.querySelectorAll('.help-dialog__rule') ?? []).map((item) => item.textContent ?? ''),
    sidebarButtonLabel: button?.textContent?.trim() ?? '',
    sidebarButtonHaspopup: button?.getAttribute('aria-haspopup') ?? '',
    sidebarButtonInFooter: button?.parentElement?.classList.contains('sidebar__footer') === true,
    sidebarButtonAtBottom:
      buttonRect !== null &&
      treeRect !== null &&
      sidebarRect !== null &&
      buttonRect.top >= treeRect.bottom - 1 &&
      buttonRect.bottom <= sidebarRect.bottom + 1,
  };
})()`;

function asHelpShortcutProbe(value: unknown): HelpShortcutProbe | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  return { keys: asStringArray(record['keys']), description: asString(record['description']) ?? '' };
}

function asHelpDialogProbe(value: unknown): HelpDialogProbe | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  return {
    dialogPresent: record['dialogPresent'] === true,
    open: record['open'] === true,
    modal: record['modal'] === true,
    tagName: asString(record['tagName']) ?? '',
    labelledBy: asString(record['labelledBy']) ?? '',
    title: asString(record['title']) ?? '',
    text: asString(record['text']) ?? '',
    focusedInside: record['focusedInside'] === true,
    closeLabel: asString(record['closeLabel']) ?? '',
    shortcuts: asArray(record['shortcuts']).flatMap((item) => {
      const parsed = asHelpShortcutProbe(item);
      return parsed === undefined ? [] : [parsed];
    }),
    rules: asStringArray(record['rules']),
    sidebarButtonLabel: asString(record['sidebarButtonLabel']) ?? '',
    sidebarButtonHaspopup: asString(record['sidebarButtonHaspopup']) ?? '',
    sidebarButtonInFooter: record['sidebarButtonInFooter'] === true,
    sidebarButtonAtBottom: record['sidebarButtonAtBottom'] === true,
  };
}

async function readHelpDialog(cdp: CdpClient, sessionId: string): Promise<HelpDialogProbe | undefined> {
  return asHelpDialogProbe(await evaluate<unknown>(cdp, sessionId, HELP_PROBE_EXPRESSION));
}

async function waitForHelpDialog(
  cdp: CdpClient,
  sessionId: string,
  predicate: (probe: HelpDialogProbe) => boolean,
  timeoutMs: number,
): Promise<{ readonly probe: HelpDialogProbe | undefined; readonly ok: boolean }> {
  const result = await waitForExpression<unknown>(
    cdp,
    sessionId,
    HELP_PROBE_EXPRESSION,
    (value) => {
      const probe = asHelpDialogProbe(value);
      return probe !== undefined && predicate(probe);
    },
    timeoutMs,
  );
  return { probe: asHelpDialogProbe(result.value), ok: result.ok };
}

/** 票 08：`?` 与侧栏底部入口打开帮助对话框、内容、可访问性、页面快捷键忽略规则、`/` / `[` / Esc 覆盖。 */
async function assertHelpAndShortcuts(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  console.log('\n[票 08 快捷键帮助与收尾]');

  // 先切回浅色主题，让帮助对话框截图展示浅色样式（票 07 结束时存的是深色）。
  await clickExpression(cdp, sessionId, `document.querySelector('.toolbar__appearance') ?? null`);
  await waitForMenuOpen(cdp, sessionId);
  await clickExpression(cdp, sessionId, `document.querySelector('.appearance-menu [data-theme-value="${EXPECTED_THEME_VALUES.light}"]') ?? null`);
  await waitForTheme(cdp, sessionId, EXPECTED_THEME_VALUES.light);

  const initialHelpProbe = await readHelpDialog(cdp, sessionId);
  checks.add(
    `侧栏底部有「${EXPECTED_HELP_SIDEBAR_BUTTON}」按钮（aria-haspopup="dialog"，位于文件夹树下方）`,
    initialHelpProbe !== undefined &&
      initialHelpProbe.sidebarButtonLabel === EXPECTED_HELP_SIDEBAR_BUTTON &&
      initialHelpProbe.sidebarButtonHaspopup === 'dialog' &&
      initialHelpProbe.sidebarButtonInFooter &&
      initialHelpProbe.sidebarButtonAtBottom,
    JSON.stringify(initialHelpProbe),
  );

  // `?`（Shift+/）打开帮助对话框。
  await evaluate(cdp, sessionId, `document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null`);
  await pressKey(cdp, sessionId, QUESTION_KEY);
  const openedByQuestion = await waitForHelpDialog(
    cdp,
    sessionId,
    (probe) => probe.open && probe.modal && probe.focusedInside,
    2_000,
  );
  const helpProbe = openedByQuestion.probe;
  checks.add(
    `按 ?（Shift+/）打开原生 <dialog> 模态帮助对话框，焦点移入对话框，aria-labelledby 指向标题「${EXPECTED_HELP_TITLE}」`,
    openedByQuestion.ok &&
      helpProbe !== undefined &&
      helpProbe.tagName === 'DIALOG' &&
      helpProbe.labelledBy === 'help-dialog-title' &&
      helpProbe.title === EXPECTED_HELP_TITLE &&
      helpProbe.closeLabel === EXPECTED_HELP_CLOSE_LABEL,
    JSON.stringify(helpProbe),
  );

  const shortcutData = helpProbe?.shortcuts ?? [];
  const shortcutsMatch =
    shortcutData.length === EXPECTED_HELP_SHORTCUTS.length &&
    EXPECTED_HELP_SHORTCUTS.every((want, index) => {
      const actual = shortcutData[index];
      return (
        actual !== undefined &&
        JSON.stringify(actual.keys) === JSON.stringify(want.keys) &&
        actual.description.includes(want.description)
      );
    });
  checks.add(
    `帮助对话框静态列出全部快捷键（${EXPECTED_HELP_SHORTCUTS.map((shortcut) => shortcut.keys.join('/')).join('、')}）`,
    shortcutsMatch,
    JSON.stringify(shortcutData),
  );
  const rulesText = (helpProbe?.rules ?? []).join('\n');
  checks.add(
    '帮助对话框列出四条规则（只读、不联网、不可打开书签、新标签页焦点在地址栏需先 Tab 或点击页面）',
    (helpProbe?.rules.length ?? 0) === 4 && EXPECTED_HELP_RULE_KEYWORDS.every((keyword) => rulesText.includes(keyword)),
    JSON.stringify(helpProbe?.rules),
  );
  await screenshot(cdp, sessionId, 'newtab-help.png');

  // 对话框内的 `?` / `/` / `[` 不触发页面级快捷键。
  const layoutBeforeDialogKeys = asLayoutProbe(await evaluate<unknown>(cdp, sessionId, SIDEBAR_LAYOUT_EXPRESSION));
  await pressKey(cdp, sessionId, QUESTION_KEY);
  await pressKey(cdp, sessionId, SLASH_KEY);
  await pressKey(cdp, sessionId, BRACKET_KEY);
  await sleep(150);
  const helpAfterDialogKeys = await readHelpDialog(cdp, sessionId);
  const searchAfterDialogKeys = await readSearchPanel(cdp, sessionId);
  const layoutAfterDialogKeys = asLayoutProbe(await evaluate<unknown>(cdp, sessionId, SIDEBAR_LAYOUT_EXPRESSION));
  checks.add(
    '帮助对话框内的 ? / / / [ 不触发页面级快捷键（对话框自己处理按键，面板不叠加）',
    helpAfterDialogKeys?.open === true &&
      helpAfterDialogKeys.focusedInside &&
      helpAfterDialogKeys.shortcuts.length === EXPECTED_HELP_SHORTCUTS.length &&
      searchAfterDialogKeys?.open !== true &&
      layoutBeforeDialogKeys !== undefined &&
      layoutAfterDialogKeys !== undefined &&
      layoutAfterDialogKeys.inert === layoutBeforeDialogKeys.inert &&
      layoutAfterDialogKeys.display === layoutBeforeDialogKeys.display,
    JSON.stringify({
      help: helpAfterDialogKeys,
      searchOpen: searchAfterDialogKeys?.open === true,
      before: layoutBeforeDialogKeys,
      after: layoutAfterDialogKeys,
    }),
  );

  await pressKey(cdp, sessionId, ESCAPE_KEY);
  const closedByEsc = await waitForExpression<unknown>(
    cdp,
    sessionId,
    HELP_PROBE_EXPRESSION,
    (value) => asHelpDialogProbe(value)?.open === false,
    1_500,
  );
  checks.add('按 Esc 关闭帮助对话框', closedByEsc.ok, JSON.stringify({ closed: closedByEsc.ok, elapsedMs: closedByEsc.elapsedMs }));

  // 侧栏底部按钮打开；点关闭按钮关闭并把焦点还给按钮。
  const helpButtonClicked = await clickExpression(cdp, sessionId, `document.querySelector('.sidebar__help') ?? null`);
  const openedByButton = await waitForHelpDialog(cdp, sessionId, (probe) => probe.open && probe.focusedInside, 2_000);
  const closeClicked = await clickExpression(cdp, sessionId, `document.querySelector('.help-dialog__close') ?? null`);
  const closedByButton = await waitForExpression<unknown>(
    cdp,
    sessionId,
    HELP_PROBE_EXPRESSION,
    (value) => asHelpDialogProbe(value)?.open === false,
    1_500,
  );
  const focusReturned = await waitForExpression<boolean>(
    cdp,
    sessionId,
    `document.activeElement?.classList?.contains('sidebar__help') === true`,
    (value) => value === true,
    1_500,
  );
  checks.add(
    '点侧栏底部「快捷键与说明」按钮也打开帮助对话框；点关闭按钮关闭后焦点还给该按钮',
    helpButtonClicked && openedByButton.ok && closeClicked && closedByButton.ok && focusReturned.ok,
    JSON.stringify({
      helpButtonClicked,
      opened: openedByButton.probe,
      closeClicked,
      closed: closedByButton.ok,
      focusReturned: focusReturned.ok,
    }),
  );

  // 外观菜单打开时触发页面快捷键：菜单要收起，不能留在模态对话框后面。
  const appearanceClickedForHelp = await clickExpression(cdp, sessionId, `document.querySelector('.toolbar__appearance') ?? null`);
  const menuBeforeHelpShortcut = await waitForMenuOpen(cdp, sessionId);
  await pressKey(cdp, sessionId, QUESTION_KEY);
  const helpWhileMenu = await waitForHelpDialog(cdp, sessionId, (probe) => probe.open && probe.focusedInside, 2_000);
  const menuAfterHelpShortcut = await waitForMenuClosed(cdp, sessionId);
  checks.add(
    '外观菜单打开时按 ? 打开帮助对话框：外观菜单收起，不留在模态对话框后面',
    appearanceClickedForHelp &&
      menuBeforeHelpShortcut !== undefined &&
      helpWhileMenu.ok &&
      menuAfterHelpShortcut !== undefined &&
      !menuAfterHelpShortcut.open,
    JSON.stringify({
      opened: menuBeforeHelpShortcut,
      help: helpWhileMenu.probe,
      menuAfter: menuAfterHelpShortcut,
    }),
  );
  await pressKey(cdp, sessionId, ESCAPE_KEY);
  await waitForExpression<unknown>(
    cdp,
    sessionId,
    HELP_PROBE_EXPRESSION,
    (value) => asHelpDialogProbe(value)?.open === false,
    1_500,
  );

  const appearanceClickedForBracket = await clickExpression(
    cdp,
    sessionId,
    `document.querySelector('.toolbar__appearance') ?? null`,
  );
  await waitForMenuOpen(cdp, sessionId);
  const layoutBeforeMenuBracket = asLayoutProbe(await evaluate<unknown>(cdp, sessionId, SIDEBAR_LAYOUT_EXPRESSION));
  await pressKey(cdp, sessionId, BRACKET_KEY);
  const layoutCollapsedWithMenu = await waitForLayout(
    cdp,
    sessionId,
    (layout) => layout.inert && layout.display === 'none',
    1_500,
  );
  const menuAfterBracketShortcut = await waitForMenuClosed(cdp, sessionId);
  await pressKey(cdp, sessionId, BRACKET_KEY);
  const layoutExpandedAfterMenuBracket = await waitForLayout(
    cdp,
    sessionId,
    (layout) => !layout.inert && layout.display !== 'none',
    1_500,
  );
  checks.add(
    '外观菜单打开时按 [ 切换侧栏：外观菜单收起，侧栏状态仍正常切换',
    appearanceClickedForBracket &&
      layoutBeforeMenuBracket !== undefined &&
      !layoutBeforeMenuBracket.inert &&
      layoutCollapsedWithMenu.ok &&
      menuAfterBracketShortcut !== undefined &&
      !menuAfterBracketShortcut.open &&
      layoutExpandedAfterMenuBracket.ok,
    JSON.stringify({
      before: layoutBeforeMenuBracket,
      collapsed: layoutCollapsedWithMenu.value,
      menuAfter: menuAfterBracketShortcut,
      expanded: layoutExpandedAfterMenuBracket.value,
    }),
  );

  // `/` 打开搜索面板（焦点在输入框内）：`?` 与 `[` 不触发页面级快捷键。
  await pressKey(cdp, sessionId, SLASH_KEY);
  const searchOpened = await waitForSearchPanel(cdp, sessionId, (probe) => probe.open && probe.focusedInput, 2_000);
  const layoutBeforeInputKeys = asLayoutProbe(await evaluate<unknown>(cdp, sessionId, SIDEBAR_LAYOUT_EXPRESSION));
  await pressKey(cdp, sessionId, QUESTION_KEY);
  await pressKey(cdp, sessionId, BRACKET_KEY);
  await sleep(150);
  const helpWhileInput = await readHelpDialog(cdp, sessionId);
  const searchWhileInput = await readSearchPanel(cdp, sessionId);
  const layoutAfterInputKeys = asLayoutProbe(await evaluate<unknown>(cdp, sessionId, SIDEBAR_LAYOUT_EXPRESSION));
  checks.add(
    '搜索面板输入框聚焦时按 ? 和 [ 不触发页面级快捷键（不打开帮助、不切换侧栏）',
    searchOpened.ok &&
      searchWhileInput?.open === true &&
      helpWhileInput?.open === false &&
      layoutBeforeInputKeys !== undefined &&
      layoutAfterInputKeys !== undefined &&
      layoutAfterInputKeys.inert === layoutBeforeInputKeys.inert &&
      layoutAfterInputKeys.display === layoutBeforeInputKeys.display,
    JSON.stringify({
      searchValue: searchWhileInput?.inputValue,
      helpOpen: helpWhileInput?.open,
      before: layoutBeforeInputKeys,
      after: layoutAfterInputKeys,
    }),
  );
  await pressKey(cdp, sessionId, ESCAPE_KEY);
  const searchClosed = await waitForSearchPanelClosed(cdp, sessionId, 1_000);
  checks.add('按 Esc 关闭搜索面板', searchClosed.closed, JSON.stringify(searchClosed));

  // 文本域与可编辑区域同样忽略页面级快捷键。
  await evaluate(
    cdp,
    sessionId,
    `(() => {
      document.querySelector('#smoke-shortcut-textarea')?.remove();
      document.querySelector('#smoke-shortcut-editable')?.remove();
      const textarea = document.createElement('textarea');
      textarea.id = 'smoke-shortcut-textarea';
      const editable = document.createElement('div');
      editable.id = 'smoke-shortcut-editable';
      editable.contentEditable = 'true';
      document.body.append(textarea, editable);
      return true;
    })()`,
  );
  const layoutBeforeEditable = asLayoutProbe(await evaluate<unknown>(cdp, sessionId, SIDEBAR_LAYOUT_EXPRESSION));
  const textareaFocused = await evaluate<boolean>(
    cdp,
    sessionId,
    `(() => {
      const textarea = document.getElementById('smoke-shortcut-textarea');
      if (!(textarea instanceof HTMLTextAreaElement)) return false;
      textarea.focus();
      return document.activeElement === textarea;
    })()`,
  );
  await pressKey(cdp, sessionId, QUESTION_KEY);
  await pressKey(cdp, sessionId, SLASH_KEY);
  await pressKey(cdp, sessionId, BRACKET_KEY);
  await sleep(100);
  const helpWhileTextarea = await readHelpDialog(cdp, sessionId);
  const searchWhileTextarea = await readSearchPanel(cdp, sessionId);
  const editableFocused = await evaluate<boolean>(
    cdp,
    sessionId,
    `(() => {
      const editable = document.getElementById('smoke-shortcut-editable');
      if (!(editable instanceof HTMLElement)) return false;
      editable.focus();
      return editable.isContentEditable && document.activeElement === editable;
    })()`,
  );
  await pressKey(cdp, sessionId, QUESTION_KEY);
  await pressKey(cdp, sessionId, SLASH_KEY);
  await pressKey(cdp, sessionId, BRACKET_KEY);
  await sleep(100);
  const helpWhileEditable = await readHelpDialog(cdp, sessionId);
  const searchWhileEditable = await readSearchPanel(cdp, sessionId);
  const layoutAfterEditable = asLayoutProbe(await evaluate<unknown>(cdp, sessionId, SIDEBAR_LAYOUT_EXPRESSION));
  await evaluate(
    cdp,
    sessionId,
    `(() => {
      document.querySelector('#smoke-shortcut-textarea')?.remove();
      document.querySelector('#smoke-shortcut-editable')?.remove();
      return true;
    })()`,
  );
  checks.add(
    '文本域与可编辑区域聚焦时按 ? / / [ 不触发页面级快捷键',
    textareaFocused === true &&
      editableFocused === true &&
      helpWhileTextarea?.open === false &&
      searchWhileTextarea?.open !== true &&
      helpWhileEditable?.open === false &&
      searchWhileEditable?.open !== true &&
      layoutBeforeEditable !== undefined &&
      layoutAfterEditable !== undefined &&
      layoutAfterEditable.inert === layoutBeforeEditable.inert &&
      layoutAfterEditable.display === layoutBeforeEditable.display,
    JSON.stringify({
      textareaFocused,
      editableFocused,
      textarea: { help: helpWhileTextarea?.open, search: searchWhileTextarea?.open === true },
      editable: { help: helpWhileEditable?.open, search: searchWhileEditable?.open === true },
      before: layoutBeforeEditable,
      after: layoutAfterEditable,
    }),
  );

  // `[` 在页面级仍可收起 / 展开侧栏（焦点不在输入框）。
  await evaluate(
    cdp,
    sessionId,
    `document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null`,
  );
  await pressKey(cdp, sessionId, BRACKET_KEY);
  const bracketCollapsed = await waitForLayout(cdp, sessionId, (layout) => layout.inert && layout.display === 'none', 1_500);
  await pressKey(cdp, sessionId, BRACKET_KEY);
  const bracketExpanded = await waitForLayout(
    cdp,
    sessionId,
    (layout) => !layout.inert && layout.display !== 'none' && layout.sidebarWidth > 0,
    1_500,
  );
  checks.add(
    '页面级 [ 收起并重新展开侧栏（焦点不在输入框时）',
    bracketCollapsed.ok && bracketExpanded.ok,
    JSON.stringify({ collapsed: bracketCollapsed.value, expanded: bracketExpanded.value }),
  );
}


// ---------------------------------------------------------------------------
// 票 09：信息架构简化后的可达性——跳转链接与 main、树键盘、对话框焦点与滚动、命中区
// ---------------------------------------------------------------------------

const A11Y_TREE_EXPRESSION = `(() => {
  const tree = document.querySelector('[role="tree"]');
  const rows = Array.from(document.querySelectorAll('[role="treeitem"]'));
  const active = document.activeElement;
  return {
    names: rows.map((row) => row.querySelector('.tree-row__name')?.textContent ?? ''),
    tabStops: rows.filter((row) => row.tabIndex === 0).map((row) => row.querySelector('.tree-row__name')?.textContent ?? ''),
    positiveTabIndex: rows.filter((row) => row.tabIndex > 0).length,
    groups: tree ? tree.querySelectorAll('[role="group"]').length : 0,
    groupChildRoles: tree
      ? Array.from(tree.querySelectorAll('[role="group"]')).map((group) =>
          Array.from(group.children).map((child) => child.getAttribute('role') ?? child.tagName.toLowerCase()).join(','),
        )
      : [],
    activeName: active?.getAttribute('role') === 'treeitem' ? active.querySelector('.tree-row__name')?.textContent ?? '' : '',
    activeClass: String(active?.className?.baseVal ?? active?.className ?? active?.tagName ?? ''),
    current: rows.filter((row) => row.getAttribute('aria-current') === 'true').map((row) => row.querySelector('.tree-row__name')?.textContent ?? ''),
  };
})()`;

async function readA11yTree(cdp: CdpClient, sessionId: string): Promise<Record<string, unknown>> {
  return asRecord(await evaluate<unknown>(cdp, sessionId, A11Y_TREE_EXPRESSION)) ?? {};
}

async function focusTreeRow(cdp: CdpClient, sessionId: string, name: string): Promise<boolean> {
  const focused = await evaluate<boolean>(
    cdp,
    sessionId,
    `(() => {
      const row = ${sidebarRowExpression(name)};
      if (!row) return false;
      row.focus();
      return document.activeElement === row;
    })()`,
  );
  return focused === true;
}

async function assertNavigationA11y(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  console.log('\n[票 09 可达性：跳转链接与 main、树的键盘、对话框焦点、命中区]');

  // 1) 跳转链接 + <main>
  const skip = asRecord(
    await evaluate<unknown>(
      cdp,
      sessionId,
      `(() => {
        const link = document.querySelector('.skip-link');
        const main = document.querySelector('main#main-content');
        const focusables = Array.from(document.querySelectorAll('a[href], button, input, [tabindex]')).filter(
          (el) => !el.disabled && el.tabIndex >= 0 && !el.closest('[inert]'),
        );
        return {
          hasLink: link !== null,
          href: link?.getAttribute('href') ?? '',
          text: link?.textContent?.trim() ?? '',
          hasMain: main !== null && main.tagName === 'MAIN',
          firstFocusable: String(focusables[0]?.className ?? focusables[0]?.tagName ?? ''),
        };
      })()`,
    ),
  );
  await evaluate(cdp, sessionId, `document.querySelector('.skip-link')?.focus(); null`);
  await pressKey(cdp, sessionId, ENTER_ACTIVATION_KEY);
  await sleep(200);
  const focusedAfterSkip = await evaluate<string>(cdp, sessionId, `document.activeElement?.id ?? ''`);
  await evaluate(cdp, sessionId, `history.replaceState(null, '', location.pathname + location.search); null`);
  checks.add(
    '页面第一个可聚焦元素是「跳到主内容」链接，回车后焦点落到 <main id="main-content">',
    skip?.['hasLink'] === true &&
      skip['href'] === '#main-content' &&
      skip['text'] === '跳到主内容' &&
      skip['hasMain'] === true &&
      String(skip['firstFocusable']).includes('skip-link') &&
      focusedAfterSkip === 'main-content',
    JSON.stringify({ skip, focusedAfterSkip }),
  );

  // 2) 侧栏树：roving tabindex、role=group、方向键与 Home/End
  await evaluate(cdp, sessionId, `const m = document.querySelector('main#main-content'); m?.blur(); null`);
  const initialTree = await readA11yTree(cdp, sessionId);
  checks.add(
    '侧栏树整棵树只有一个 Tab 停靠点（roving tabindex，没有正 tabindex），默认停在当前文件夹行；当前文件夹自身展开，子行都在 role="group" 里',
    JSON.stringify(initialTree['tabStops']) === JSON.stringify([FIXTURE_FOLDER_NAMES.bar]) &&
      initialTree['positiveTabIndex'] === 0 &&
      JSON.stringify(initialTree['current']) === JSON.stringify([FIXTURE_FOLDER_NAMES.bar]) &&
      JSON.stringify(initialTree['names']) === JSON.stringify(EXPECTED_BAR_SIDEBAR_ROWS) &&
      typeof initialTree['groups'] === 'number' &&
      (initialTree['groups'] as number) >= 1 &&
      asStringArray(initialTree['groupChildRoles']).every((roles) => roles.split(',').every((role) => role === 'treeitem')),
    JSON.stringify(initialTree),
  );
  await focusTreeRow(cdp, sessionId, FIXTURE_FOLDER_NAMES.bar);
  await pressKey(cdp, sessionId, { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  const intoChild = await readA11yTree(cdp, sessionId);
  checks.add(
    '已展开的当前文件夹行按 → 把焦点移到第一个子行（工作），不会切换当前文件夹',
    intoChild['activeName'] === FIXTURE_FOLDER_NAMES.work &&
      JSON.stringify(intoChild['current']) === JSON.stringify([FIXTURE_FOLDER_NAMES.bar]),
    JSON.stringify({ active: intoChild['activeName'], current: intoChild['current'] }),
  );
  await pressKey(cdp, sessionId, { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
  const atTools = await readA11yTree(cdp, sessionId);
  await pressKey(cdp, sessionId, { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  const toolsExpanded = await waitForExpression<unknown>(
    cdp,
    sessionId,
    A11Y_TREE_EXPRESSION,
    (value) => asStringArray(asRecord(value)?.['names']).includes(FIXTURE_FOLDER_NAMES.frontend),
    1_500,
  );
  const expandedProbe = asRecord(toolsExpanded.value);
  checks.add(
    '在收起的文件夹行（工具）按 → 展开它：子行渲染在 role="group" 里（子元素只有 treeitem 或嵌套 group），整棵树 Tab 停靠点仍只有一个（跟着焦点到工具）',
    toolsExpanded.ok &&
      typeof expandedProbe?.['groups'] === 'number' &&
      (expandedProbe['groups'] as number) >= 1 &&
      asStringArray(expandedProbe['groupChildRoles']).every((roles) =>
        roles.split(',').every((role) => role === 'treeitem' || role === 'group'),
      ) &&
      JSON.stringify(expandedProbe['tabStops']) === JSON.stringify([FIXTURE_FOLDER_NAMES.tools]),
    JSON.stringify(expandedProbe),
  );
  await pressKey(cdp, sessionId, { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  const atFrontend = await readA11yTree(cdp, sessionId);
  await pressKey(cdp, sessionId, { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
  const atOtherFromFrontend = await readA11yTree(cdp, sessionId);
  await pressKey(cdp, sessionId, { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 });
  const backAtFrontend = await readA11yTree(cdp, sessionId);
  await pressKey(cdp, sessionId, { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 });
  const backAtTools = await readA11yTree(cdp, sessionId);
  await pressKey(cdp, sessionId, { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  const toolsCollapsed = await waitForExpression<unknown>(
    cdp,
    sessionId,
    A11Y_TREE_EXPRESSION,
    (value) => asStringArray(asRecord(value)?.['names']).includes(FIXTURE_FOLDER_NAMES.frontend) === false,
    1_500,
  );
  await pressKey(cdp, sessionId, { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  const backAtBar = await readA11yTree(cdp, sessionId);
  checks.add(
    '↑↓ 在可见行之间移动焦点；→ 展开折叠的分组（工具）并进入子行（前端），← 收起已展开的分组，再按 ← 回到父行（书签栏）；全程不改当前文件夹',
    atTools['activeName'] === FIXTURE_FOLDER_NAMES.tools &&
      toolsExpanded.ok &&
      atFrontend['activeName'] === FIXTURE_FOLDER_NAMES.frontend &&
      atOtherFromFrontend['activeName'] === FIXTURE_FOLDER_NAMES.other &&
      backAtFrontend['activeName'] === FIXTURE_FOLDER_NAMES.frontend &&
      backAtTools['activeName'] === FIXTURE_FOLDER_NAMES.tools &&
      toolsCollapsed.ok &&
      backAtBar['activeName'] === FIXTURE_FOLDER_NAMES.bar &&
      JSON.stringify(backAtBar['current']) === JSON.stringify([FIXTURE_FOLDER_NAMES.bar]),
    JSON.stringify({
      atTools: atTools['activeName'],
      toolsExpanded: toolsExpanded.ok,
      atFrontend: atFrontend['activeName'],
      atOther: atOtherFromFrontend['activeName'],
      backAtFrontend: backAtFrontend['activeName'],
      backAtTools: backAtTools['activeName'],
      toolsCollapsed: toolsCollapsed.ok,
      backAtBar: backAtBar['activeName'],
    }),
  );
  await pressKey(cdp, sessionId, { key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
  const atEnd = await readA11yTree(cdp, sessionId);
  await pressKey(cdp, sessionId, { key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 });
  const atHome = await readA11yTree(cdp, sessionId);
  checks.add('End 跳到最后一个可见行（其他书签），Home 回到第一个（书签栏）', atEnd['activeName'] === FIXTURE_FOLDER_NAMES.other && atHome['activeName'] === FIXTURE_FOLDER_NAMES.bar, JSON.stringify({ end: atEnd['activeName'], home: atHome['activeName'] }));

  // 回车进入文件夹；Tab 离开后 Shift+Tab 回来仍停在同一行（roving tabindex 跟着焦点走）
  await pressKey(cdp, sessionId, { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
  await pressKey(cdp, sessionId, ENTER_ACTIVATION_KEY);
  const workByEnter = await waitForH1(cdp, sessionId, FIXTURE_FOLDER_NAMES.work, 1_500);
  const afterEnter = await readA11yTree(cdp, sessionId);
  await pressKey(cdp, sessionId, { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await pressKey(cdp, sessionId, { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
  const afterTabRoundTrip = await readA11yTree(cdp, sessionId);
  checks.add(
    '焦点在文件夹行上按 Enter 进入它；Tab 离开树再 Shift+Tab 回来，焦点仍落在刚才那一行（工作）',
    workByEnter.ok &&
      JSON.stringify(afterEnter['current']) === JSON.stringify([FIXTURE_FOLDER_NAMES.work]) &&
      afterTabRoundTrip['activeName'] === FIXTURE_FOLDER_NAMES.work,
    JSON.stringify({ h1: workByEnter.value, current: afterEnter['current'], afterTab: afterTabRoundTrip['activeName'], activeClass: afterTabRoundTrip['activeClass'] }),
  );
  await clickExpression(cdp, sessionId, breadcrumbLinkExpression(FIXTURE_FOLDER_NAMES.bar));
  await waitForH1(cdp, sessionId, FIXTURE_FOLDER_NAMES.bar, 1_500);
  // 已经回到当前文件夹「书签栏」：它自身自动展开，工具已折叠，树回到初始形态。

  // 3) 帮助对话框：初始焦点在正文（可滚动）、Tab 循环、矮窗口 PageDown 能滚
  await setSmokeViewport(cdp, sessionId, VIEWPORT.width, 460);
  await evaluate(cdp, sessionId, `document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null`);
  await pressKey(cdp, sessionId, QUESTION_KEY);
  await waitForHelpDialog(cdp, sessionId, (probe) => probe.open && probe.focusedInside, 2_000);
  const helpFocus = await evaluate<unknown>(
    cdp,
    sessionId,
    `(() => {
      const body = document.querySelector('.help-dialog__body');
      return {
        activeClass: String(document.activeElement?.className ?? ''),
        scrollable: body ? body.scrollHeight > body.clientHeight : false,
        scrollTop: body?.scrollTop ?? -1,
      };
    })()`,
  );
  await pressKey(cdp, sessionId, { key: 'PageDown', code: 'PageDown', windowsVirtualKeyCode: 34 });
  await sleep(250);
  const scrollAfterPageDown = await evaluate<number>(cdp, sessionId, `document.querySelector('.help-dialog__body')?.scrollTop ?? -1`);
  const pageDownProbe = asRecord(helpFocus);
  checks.add(
    '帮助对话框打开时焦点落在正文上（不是关闭按钮）；窗口矮到需要滚动时 PageDown 能把正文滚下去',
    String(pageDownProbe?.['activeClass']).includes('help-dialog__body') && pageDownProbe?.['scrollable'] === true && (scrollAfterPageDown ?? -1) > 0,
    JSON.stringify({ helpFocus, scrollAfterPageDown }),
  );
  await pressKey(cdp, sessionId, { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  const tab1 = await evaluate<string>(cdp, sessionId, `String(document.activeElement?.className ?? '')`);
  await pressKey(cdp, sessionId, { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  const tab2 = await evaluate<string>(cdp, sessionId, `String(document.activeElement?.className ?? '')`);
  checks.add(
    '帮助对话框里 Tab 在正文和关闭按钮之间循环（不出对话框、不落到浏览器界面）',
    (tab1 ?? '').includes('help-dialog__close') && (tab2 ?? '').includes('help-dialog__body'),
    JSON.stringify({ tab1, tab2 }),
  );
  await pressKey(cdp, sessionId, ESCAPE_KEY);
  await waitForExpression<unknown>(cdp, sessionId, HELP_PROBE_EXPRESSION, (value) => asHelpDialogProbe(value)?.open === false, 1_500);
  await setSmokeViewport(cdp, sessionId, VIEWPORT.width, VIEWPORT.height);
  await sleep(150);

  // 4) 搜索面板：Tab 停在输入框上（面板只有一个可聚焦控件，焦点不会跑出页面）
  await evaluate(cdp, sessionId, `document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null`);
  await pressKey(cdp, sessionId, SLASH_KEY);
  await waitForSearchPanel(cdp, sessionId, (probe) => probe.open && probe.focusedInput, 2_000);
  await pressKey(cdp, sessionId, { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  const searchAfterTab = await waitForSearchPanel(cdp, sessionId, (probe) => probe.open && probe.focusedInput, 1_000);
  checks.add('搜索面板里按 Tab 焦点仍留在输入框上（不跑到页面其它控件上）', searchAfterTab.ok, JSON.stringify({ focusedInput: searchAfterTab.probe?.focusedInput }));
  await pressKey(cdp, sessionId, ESCAPE_KEY);
  await waitForSearchPanelClosed(cdp, sessionId, 1_000);

  // 5) 命中区：芯片 ≥ 32px、视图按钮 ≥ 32px、树与分组折叠按钮 ≥ 24px
  const sizes = asRecord(
    await evaluate<unknown>(
      cdp,
      sessionId,
      `(() => {
        const rect = (selector) => {
          const el = document.querySelector(selector);
          if (!el) return null;
          const box = el.getBoundingClientRect();
          return { w: Math.round(box.width), h: Math.round(box.height) };
        };
        return {
          chip: rect('.chip'),
          viewOption: rect('.toolbar__view-option'),
          treeToggle: rect('.tree-row__toggle'),
          groupToggle: rect('.group__toggle'),
        };
      })()`,
    ),
  );
  const h = (key: string): number => {
    const box = asRecord(sizes?.[key]);
    return typeof box?.['h'] === 'number' ? box['h'] : 0;
  };
  checks.add(
    '命中区：芯片高 ≥ 32px、视图按钮 32×32、树展开箭头与分组折叠按钮 ≥ 24px',
    h('chip') >= 32 && h('viewOption') >= 32 && h('treeToggle') >= 24 && h('groupToggle') >= 24,
    JSON.stringify(sizes),
  );
}

// ---------------------------------------------------------------------------
// 票 09：窄屏抽屉与零横向滚动
// ---------------------------------------------------------------------------

const RESPONSIVE_PROBE_EXPRESSION = `(() => {
  const sidebar = document.querySelector('aside.sidebar');
  const toggle = document.querySelector('.toolbar__sidebar-toggle');
  const rect = sidebar ? sidebar.getBoundingClientRect() : null;
  const main = document.querySelector('.main');
  const active = document.activeElement;
  return {
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    drawer: sidebar?.classList.contains('sidebar--drawer') === true,
    open: sidebar?.classList.contains('sidebar--drawer-open') === true,
    inert: sidebar?.hasAttribute('inert') === true,
    role: sidebar?.getAttribute('role') ?? '',
    sidebarWidth: rect ? Math.round(rect.width) : 0,
    sidebarLeft: rect ? Math.round(rect.left) : 0,
    background: sidebar ? getComputedStyle(sidebar).backgroundColor : '',
    mainInert: main?.hasAttribute('inert') === true,
    scrim: document.querySelector('.drawer-scrim') !== null,
    label: toggle?.getAttribute('aria-label') ?? '',
    expanded: toggle?.getAttribute('aria-expanded') ?? '',
    controls: toggle?.getAttribute('aria-controls') ?? '',
    active: !active || active === document.body ? 'body' : String(active.className?.baseVal ?? active.className ?? active.tagName).split(' ')[0] ?? '',
  };
})()`;

async function readResponsive(cdp: CdpClient, sessionId: string): Promise<Record<string, unknown>> {
  return asRecord(await evaluate<unknown>(cdp, sessionId, RESPONSIVE_PROBE_EXPRESSION)) ?? {};
}

async function setSmokeViewport(cdp: CdpClient, sessionId: string, width: number, height: number): Promise<void> {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
  await sleep(280);
}

async function assertResponsiveLayout(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  console.log('\n[票 09 响应式：窄屏抽屉、零横向滚动]');
  const storedBefore = await waitForStoredPreferences(cdp, sessionId, (preferences) => preferences['sidebarCollapsed'] === false, 1_500);

  // 901px：宽屏模式，侧栏固定展开（偏好是展开）。
  await setSmokeViewport(cdp, sessionId, EXPECTED_BREAKPOINTS.wide, 800);
  const wide = await readResponsive(cdp, sessionId);
  checks.add(
    `视口 ${EXPECTED_BREAKPOINTS.wide}px 仍是宽屏模式：侧栏固定展开（宽 220px）、开关写「收起侧栏」、aria-controls=sidebar、没有抽屉遮罩`,
    wide['drawer'] === false &&
      wide['inert'] === false &&
      wide['label'] === EXPECTED_SIDEBAR_TOGGLE_LABELS.collapse &&
      wide['expanded'] === 'true' &&
      wide['controls'] === 'sidebar' &&
      wide['scrim'] === false &&
      wide['overflow'] === 0 &&
      wide['sidebarWidth'] === 220 &&
      wide['background'] === EXPECTED_SIDEBAR_POLISH.lightBg,
    JSON.stringify(wide),
  );

  // 900px：侧栏收成抽屉，默认关着。
  await setSmokeViewport(cdp, sessionId, EXPECTED_BREAKPOINTS.drawer, 800);
  const closed = await readResponsive(cdp, sessionId);
  checks.add(
    `视口 ${EXPECTED_BREAKPOINTS.drawer}px 起侧栏收成抽屉：默认关着（inert、没有遮罩、主视图不 inert），开关写「打开侧栏」且 aria-expanded=false，无横向滚动`,
    closed['drawer'] === true &&
      closed['open'] === false &&
      closed['inert'] === true &&
      closed['label'] === '打开侧栏' &&
      closed['expanded'] === 'false' &&
      closed['scrim'] === false &&
      closed['mainInert'] === false &&
      closed['overflow'] === 0,
    JSON.stringify(closed),
  );

  // 工具栏按钮打开抽屉：焦点进抽屉、遮罩出现、主视图 inert、侧栏是模态对话框。
  const toggleOpened = await clickExpression(cdp, sessionId, `document.querySelector('.toolbar__sidebar-toggle') ?? null`);
  const opened = await waitForExpression<unknown>(
    cdp,
    sessionId,
    RESPONSIVE_PROBE_EXPRESSION,
    (value) => {
      const probe = asRecord(value);
      return (
        probe?.['open'] === true &&
        probe['inert'] === false &&
        probe['scrim'] === true &&
        probe['mainInert'] === true &&
        probe['role'] === 'dialog' &&
        probe['sidebarLeft'] === 0 &&
        String(probe['active']).startsWith('tree-row')
      );
    },
    1_500,
  );
  const openedProbe = asRecord(opened.value);
  const openedWidth = typeof openedProbe?.['sidebarWidth'] === 'number' ? openedProbe['sidebarWidth'] : -1;
  checks.add(
    '点工具栏开关打开抽屉：遮罩出现、主视图 inert、抽屉是模态 dialog、焦点落在当前文件夹行、开关写「关闭侧栏」',
    toggleOpened &&
      opened.ok &&
      openedProbe?.['label'] === '关闭侧栏' &&
      openedProbe?.['expanded'] === 'true' &&
      openedWidth > 0 &&
      openedWidth <= 320 &&
      openedProbe?.['sidebarLeft'] === 0 &&
      openedProbe?.['overflow'] === 0 &&
      openedProbe?.['background'] === EXPECTED_SIDEBAR_POLISH.drawerBg,
    JSON.stringify(openedProbe),
  );

  // Esc 关抽屉，焦点回到工具栏开关。
  await pressKey(cdp, sessionId, ESCAPE_KEY);
  const closedByEsc = await waitForExpression<unknown>(
    cdp,
    sessionId,
    RESPONSIVE_PROBE_EXPRESSION,
    (value) => {
      const probe = asRecord(value);
      return (
        probe?.['open'] === false &&
        probe['inert'] === true &&
        probe['scrim'] === false &&
        probe['mainInert'] === false &&
        probe['active'] === 'toolbar__button'
      );
    },
    1_500,
  );
  checks.add(
    '按 Esc 关闭抽屉：焦点回到工具栏侧栏开关，遮罩与主视图 inert 都撤掉',
    closedByEsc.ok,
    JSON.stringify(closedByEsc.value),
  );

  // `[` 键在窄屏打开抽屉，再按一次关闭并把焦点还给开关。
  await evaluate(cdp, sessionId, `document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null`);
  await pressKey(cdp, sessionId, BRACKET_KEY);
  const byKeyOpen = await waitForExpression<unknown>(
    cdp,
    sessionId,
    RESPONSIVE_PROBE_EXPRESSION,
    (value) => asRecord(value)?.['open'] === true,
    1_500,
  );
  await pressKey(cdp, sessionId, BRACKET_KEY);
  const byKeyClosed = await waitForExpression<unknown>(
    cdp,
    sessionId,
    RESPONSIVE_PROBE_EXPRESSION,
    (value) => {
      const probe = asRecord(value);
      return probe?.['open'] === false && probe['inert'] === true && probe['active'] === 'toolbar__button';
    },
    1_500,
  );
  checks.add(
    '按 [ 键在窄屏同样能打开、再按一次关闭抽屉（焦点回到工具栏开关）',
    byKeyOpen.ok && byKeyClosed.ok,
    JSON.stringify({ open: byKeyOpen.value, closed: byKeyClosed.value }),
  );

  // 在抽屉里选文件夹：切过去并关抽屉，焦点回到开关；偏好不被改写（仍是展开）。
  await pressKey(cdp, sessionId, BRACKET_KEY);
  await waitForExpression<unknown>(cdp, sessionId, RESPONSIVE_PROBE_EXPRESSION, (value) => asRecord(value)?.['open'] === true, 1_500);
  const rowClicked = await clickExpression(cdp, sessionId, sidebarRowExpression(FIXTURE_FOLDER_NAMES.other));
  const afterSelect = await waitForExpression<unknown>(
    cdp,
    sessionId,
    `(() => {
      const sidebar = document.querySelector('aside.sidebar');
      const active = document.activeElement;
      return {
        h1: document.querySelector('h1')?.textContent ?? null,
        open: sidebar?.classList.contains('sidebar--drawer-open') === true,
        inert: sidebar?.hasAttribute('inert') === true,
        active: !active || active === document.body ? 'body' : String(active.className?.baseVal ?? active.className ?? active.tagName).split(' ')[0] ?? '',
      };
    })()`,
    (value) => {
      const probe = asRecord(value);
      return (
        probe?.['h1'] === FIXTURE_FOLDER_NAMES.other &&
        probe['open'] === false &&
        probe['inert'] === true &&
        probe['active'] === 'toolbar__button'
      );
    },
    2_000,
  );
  const storedAfterDrawer = await waitForStoredPreferences(cdp, sessionId, (preferences) => preferences['sidebarCollapsed'] === false, 1_500);
  checks.add(
    '抽屉里点文件夹行：切到该文件夹并关抽屉，焦点回到工具栏开关；抽屉开关不写侧栏偏好（仍是展开）',
    storedBefore.ok && rowClicked && afterSelect.ok && storedAfterDrawer.ok,
    JSON.stringify({ afterSelect: afterSelect.value, stored: storedAfterDrawer.value }),
  );

  // 窄屏各宽度零横向滚动；320 宽也撑得住。
  const widths: readonly (readonly [number, number])[] = [
    [900, 800],
    [768, 800],
    [640, 800],
    [480, 800],
    [360, 640],
    [320, 640],
  ];
  const overflowReport: Record<string, number> = {};
  for (const [width, height] of widths) {
    await setSmokeViewport(cdp, sessionId, width, height);
    const probe = await readResponsive(cdp, sessionId);
    overflowReport[`${width}x${height}`] = typeof probe['overflow'] === 'number' ? probe['overflow'] : Number.NaN;
    if (width === 320) await screenshot(cdp, sessionId, 'newtab-narrow-320.png');
    if (width === 640) await screenshot(cdp, sessionId, 'newtab-narrow-640.png');
  }
  checks.add(
    '900 / 768 / 640 / 480 / 360 / 320 宽下都没有横向滚动（scrollWidth ≤ clientWidth）',
    Object.values(overflowReport).every((value) => value <= 0),
    JSON.stringify(overflowReport),
  );

  // 回到宽屏：侧栏恢复固定展开，回到书签栏供后面的断言使用。
  await setSmokeViewport(cdp, sessionId, VIEWPORT.width, VIEWPORT.height);
  const restored = await readResponsive(cdp, sessionId);
  await clickExpression(cdp, sessionId, sidebarRowExpression(FIXTURE_FOLDER_NAMES.bar));
  await waitForH1(cdp, sessionId, FIXTURE_FOLDER_NAMES.bar, 1_500);
  checks.add(
    '视口回到 1280 宽后侧栏恢复固定展开（不再是抽屉），点侧栏行能回到书签栏',
    restored['drawer'] === false && restored['inert'] === false && restored['label'] === EXPECTED_SIDEBAR_TOGGLE_LABELS.collapse && restored['overflow'] === 0,
    JSON.stringify(restored),
  );
}

// ---------------------------------------------------------------------------
// Edge 进程与临时 profile
// ---------------------------------------------------------------------------

interface SmokeProfile {
  win: string;
  wsl: string;
}

async function createProfile(temp: WindowsTempDir, bookmarksFile: ReturnType<typeof buildBookmarksFile>): Promise<SmokeProfile> {
  const name = `bookmark-newtab-smoke-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const win = `${temp.win}\\${name}`;
  const wsl = path.join(temp.wsl, name);
  await mkdir(path.join(wsl, 'Default'), { recursive: true });
  await writeFile(path.join(wsl, 'Default', 'Bookmarks'), JSON.stringify(bookmarksFile, null, 3));
  return { win, wsl };
}

function edgeArgs(profileWin: string, extensionUnc: string): string[] {
  return [
    '--headless=new',
    `--user-data-dir=${profileWin}`,
    `--load-extension=${extensionUnc}`,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--disable-component-update',
    '--disable-background-networking',
    `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
    '--force-device-scale-factor=1',
    'about:blank',
  ];
}

async function waitForDevToolsPort(profileWsl: string): Promise<{ port: string; path: string }> {
  const file = path.join(profileWsl, 'DevToolsActivePort');
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const content = await readFile(file, 'utf8').catch(() => undefined);
    const [port = '', wsPath = ''] = content?.split('\n').map((line) => line.trim()) ?? [];
    if (port !== '' && wsPath !== '') return { port, path: wsPath };
    await sleep(200);
  }
  throw new Error(`等待 Edge 写出 DevToolsActivePort 超时（${file}）。Edge 可能没有正常启动，或 --load-extension 的 UNC 路径不可用。`);
}

async function closeBrowser(cdp: CdpClient): Promise<void> {
  // Browser.close 往往来不及回复，所以只管发，不等结果。
  await cdp.send('Browser.close', {}, undefined, 3_000).catch(() => undefined);
  const closed = await cdp.waitForClose(10_000);
  if (!closed) console.log('  ℹ Browser.close 后连接仍未断开，交给进程扫尾');
}

async function removeProfile(profileWsl: string): Promise<void> {
  // Edge 退出后 Windows 的文件锁会晚一点释放，重试几次。
  for (let attempt = 1; ; attempt++) {
    try {
      await rm(profileWsl, { recursive: true, force: true });
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (attempt >= 10) throw new Error(`清理临时 profile 失败：${profileWsl}（${message}）`);
      await sleep(500);
    }
  }
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

let cleanupPromise: Promise<void> | undefined;
let runCleanup: () => Promise<void> = () => Promise.resolve();

async function main(): Promise<number> {
  console.log('冒烟：Edge headless 加载构建产物');
  const distroName = requireWslDistroName();
  const extensionUnc = toUncPath(EXT_DIR, distroName);
  const edgeConfigured = process.env['EDGE_PATH'] ?? DEFAULT_EDGE_PATH;
  const edgeExe = await resolveEdgeExecutable(edgeConfigured);
  console.log(`  扩展：${extensionUnc}`);
  console.log(`  Edge：${edgeConfigured}`);
  await access(edgeExe).catch(() => {
    throw new Error(`找不到 Edge 可执行文件：${edgeExe}。可用环境变量 EDGE_PATH 覆盖。`);
  });
  await access(path.join(EXT_DIR, 'manifest.json')).catch(() => {
    throw new Error(`找不到构建产物 ${path.join(EXT_DIR, 'manifest.json')}，先 npm run build。`);
  });

  const checks = new Checks();
  const fileSignature = await assertManifestFile(checks);
  const pinyinChunks = await assertPinyinChunkBuild(checks);
  await assertThemeScriptBuild(checks);

  const temp = await windowsTempDir();
  const profile = await createProfile(temp, buildBookmarksFile());
  console.log(`  profile：${profile.win}`);
  runCleanup = (): Promise<void> => {
    cleanupPromise ??= (async () => {
      // 先按专用 user-data-dir 扫尾（只匹配得上的进程），再删 profile。
      const killed = await killProcessesWith(edgeExe, profile.win).catch(() => [] as number[]);
      if (killed.length > 0) console.log(`  清理：结束了 ${killed.length} 个残留 Edge 进程`);
      await removeProfile(profile.wsl);
    })();
    return cleanupPromise;
  };

  try {
    await launchEdge(edgeExe, edgeArgs(profile.win, extensionUnc));
    const devtools = await waitForDevToolsPort(profile.wsl);
    const cdp = await CdpClient.connect(`ws://127.0.0.1:${devtools.port}${devtools.path}`, 10_000);
    try {
      await driveNewtab(cdp, checks, fileSignature, pinyinChunks);
      await closeBrowser(cdp);
    } finally {
      cdp.close();
    }
  } finally {
    await runCleanup();
  }

  checks.summarize();
  return checks.exitCode;
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    console.log(`\n收到 ${signal}，先清理临时 profile 再退出…`);
    runCleanup().then(
      () => process.exit(130),
      () => process.exit(130),
    );
  });
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(`\n冒烟中断：${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  },
);
