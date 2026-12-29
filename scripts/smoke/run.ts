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
import {
  BOOKMARK_FIXTURE,
  EXPECTED_BAR_CARDS,
  FAVICON_PROBE_PAGE_URL,
  SMOKE_CREATED_BOOKMARK,
  SMOKE_CREATED_CARD,
  buildBookmarksFile,
  directBookmarks,
  type ExpectedCard,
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
  await assertCardsAndFavicons(cdp, sessionId, checks, collector.events);
  await assertCardContrast(cdp, sessionId, checks);
  await assertLiveFollow(cdp, sessionId, checks);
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

const CARD_EXPRESSION = `Array.from(document.querySelectorAll('ul[role="list"] > li')).map((li) => {
  const link = li.querySelector('a.card__body');
  const img = li.querySelector('img.card__favicon');
  const avatar = li.querySelector('.card__avatar');
  return {
    title: li.querySelector('.card__title')?.textContent ?? '',
    host: li.querySelector('.card__host')?.textContent ?? '',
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
  const openableUrls = new Set(EXPECTED_BAR_CARDS.filter((card) => card.openable).map((card) => card.url));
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
