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
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { CdpClient } from './cdp.ts';
import { BOOKMARK_FIXTURE, buildBookmarksFile, directBookmarks } from './fixture.ts';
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

const PAGE_TITLE = '书签新标签页';
const EXPECTED_VERSION = '0.1.0';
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

  checks.add('manifest_version 为 3', manifest['manifest_version'] === 3, String(manifest['manifest_version']));
  checks.add('名称为「书签新标签页」', manifest['name'] === PAGE_TITLE, String(manifest['name']));
  checks.add(`版本为 ${EXPECTED_VERSION}`, manifest['version'] === EXPECTED_VERSION, String(manifest['version']));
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
// 页面事件收集
// ---------------------------------------------------------------------------

interface PageEvents {
  consoleErrors: string[];
  consoleWarnings: string[];
  exceptions: string[];
  logErrors: string[];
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
        const text = `[${asString(entry?.['source']) ?? '?'}] ${asString(entry?.['text']) ?? ''}`;
        events.logErrors.push(`${text} @ ${asString(entry?.['url']) ?? ''}`);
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

function assertQuietPage(events: PageEvents, checks: Checks): void {  checks.add('无控制台错误', events.consoleErrors.length === 0, events.consoleErrors.join(' | '));
  checks.add('无未捕获异常', events.exceptions.length === 0, events.exceptions.join(' | '));
  checks.add('无 CSP 违规或其他安全日志错误', events.logErrors.length === 0, events.logErrors.join(' | '));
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

async function driveNewtab(cdp: CdpClient, checks: Checks, fileSignature: ManifestSignature): Promise<void> {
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
  checks.add(`document.title 是「${PAGE_TITLE}」`, state.title === PAGE_TITLE, state.title || undefined);
  // Edge 把根文件夹叫「收藏夹栏」，界面应显示简体中文默认名「书签栏」。
  checks.add('主视图标题是当前文件夹「书签栏」', state.h1 === '书签栏', state.h1 ?? '(没有 h1)');
  checks.add('界面语言是 zh-CN', state.lang === 'zh-CN', state.lang);

  await assertRuntimeManifest(cdp, sessionId, checks, fileSignature);
  await assertFixtureLoaded(cdp, sessionId, checks);
  await assertDirectBookmarks(cdp, sessionId, checks);
  await assertLiveFollow(cdp, sessionId, checks);
  await screenshot(cdp, sessionId, 'newtab.png');
  assertQuietPage(collector.events, checks);
}

// ---------------------------------------------------------------------------
// 票 02：直属书签列表与实时跟随
// ---------------------------------------------------------------------------

interface RowProbe {
  title: string;
  host: string;
}

const ROWS_EXPRESSION = `Array.from(document.querySelectorAll('ul[role="list"] > li')).map((li) => ({
  title: li.querySelector('.row__title')?.textContent ?? '',
  host: li.querySelector('.row__host')?.textContent ?? '',
}))`;

const sameRows = (actual: RowProbe[] | undefined, expected: ReadonlyArray<readonly [string, string]>): boolean =>
  actual !== undefined &&
  actual.length === expected.length &&
  actual.every((row, i) => {
    const pair = expected[i];
    return pair !== undefined && row.title === pair[0] && row.host === pair[1];
  });

/** 夹具书签栏的直属书签：标题（Chrome 顺序）与显示域名。域名独立写死，不从被测代码算。 */
const BAR_ROWS: ReadonlyArray<readonly [string, string]> = [
  ['小红书', 'xiaohongshu.com'],
  ['哔哩哔哩', 'bilibili.com'],
  ['腾讯云 API 文档', 'cloud.tencent.com'],
];
const CREATED_ROW: readonly [string, string] = ['冒烟新增', 'smoke.example'];

async function assertDirectBookmarks(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  console.log('\n[票 02 直属书签列表]');
  const rows = asArray(await evaluate<unknown>(cdp, sessionId, ROWS_EXPRESSION)).map((row) => {
    const record = asRecord(row);
    return { title: asString(record?.['title']) ?? '', host: asString(record?.['host']) ?? '' };
  });
  checks.add(
    `列表条数等于书签栏直属书签数（${BAR_ROWS.length}），顺序与 Chrome 一致，域名正确`,
    sameRows(rows, BAR_ROWS),
    JSON.stringify(rows),
  );
}

/** 在页面上下文里用 chrome.bookmarks 增删一条书签（测试代码，不是扩展代码），断言页面 1 秒内跟随。 */
async function assertLiveFollow(cdp: CdpClient, sessionId: string, checks: Checks): Promise<void> {
  console.log('\n[票 02 实时跟随]');
  const CREATE_EXPRESSION = `(async () => {
    const [root] = await chrome.bookmarks.getTree();
    const bar = root.children[0];
    const node = await chrome.bookmarks.create({ parentId: bar.id, title: '冒烟新增', url: 'https://smoke.example/' });
    return node.id;
  })()`;
  const createdId = await evaluate<string>(cdp, sessionId, CREATE_EXPRESSION);
  checks.add('通过 CDP 在页面上下文新建了一条书签', typeof createdId === 'string' && createdId !== '', String(createdId));

  const withCreated: ReadonlyArray<readonly [string, string]> = [...BAR_ROWS, CREATED_ROW];
  const afterCreate = await waitForExpression<RowProbe[]>(cdp, sessionId, ROWS_EXPRESSION, (rows) => sameRows(rows, withCreated), 1_000);
  checks.add(
    `新建后页面在 1 秒内跟随（实测 ${afterCreate.elapsedMs} ms）`,
    afterCreate.ok,
    JSON.stringify(afterCreate.value),
  );
  await screenshot(cdp, sessionId, 'newtab-after-create.png');

  const removeExpression = `chrome.bookmarks.remove(${JSON.stringify(createdId ?? '')})`;
  await evaluate<unknown>(cdp, sessionId, removeExpression).catch(() => undefined);
  const afterRemove = await waitForExpression<RowProbe[]>(cdp, sessionId, ROWS_EXPRESSION, (rows) => sameRows(rows, BAR_ROWS), 1_000);
  checks.add(
    `删除后页面在 1 秒内跟随（实测 ${afterRemove.elapsedMs} ms）`,
    afterRemove.ok,
    JSON.stringify(afterRemove.value),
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
      await driveNewtab(cdp, checks, fileSignature);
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
