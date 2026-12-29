/**
 * 网址策略（spec「网址策略」）：每条书签的地址在构建快照时分类一次。
 * 可打开 = HTTP(S) 且地址里不带账号密码；其余都是不可打开书签，各带一句原因。
 */

/** 不可打开书签的原因文案（界面与悬停提示用，原文来自 spec「网址策略」）。 */
export const UNOPENABLE_REASON = {
  invalid: '地址无效',
  credentials: '带账号密码的地址',
  internalPage: '内部页面暂不支持打开',
  localFile: '本地文件暂不支持打开',
  restricted: '出于安全限制不可打开',
} as const;

export type UnopenableReason = (typeof UNOPENABLE_REASON)[keyof typeof UNOPENABLE_REASON];

/**
 * 网址分类结果，存在快照的每条书签上。
 * - `displayHost` 是卡片副标题：HTTP(S) 去掉前导 `www.` 的主机名（非默认端口带 `:端口`），
 *   其他地址没有可显示的主机名，原样显示地址，不留空。
 * - `hostname`（仅可打开）是去掉前导 `www.`、不带端口的主机名，给占位底色这类按主机名算的东西用。
 * - 带账号密码的地址只显示主机名，账号密码不上屏。
 */
export type UrlClassification =
  | { readonly openable: true; readonly displayHost: string; readonly hostname: string }
  | { readonly openable: false; readonly displayHost: string; readonly reason: UnopenableReason };

/** 浏览器内部页面协议：只展示，不在这里打开（白名单内部页直开不在本 spec 范围）。 */
const INTERNAL_PAGE_PROTOCOLS: ReadonlySet<string> = new Set(['chrome:', 'edge:', 'about:']);

function unopenable(reason: UnopenableReason, displayHost: string): UrlClassification {
  return { openable: false, displayHost, reason };
}

/** 去掉前导 `www.` 的主机名（可带 `:端口`）；整串就是 `www.` 时原样保留，副标题不留空。 */
function stripWww(host: string): string {
  const stripped = host.replace(/^www\./, '');
  return stripped === '' ? host : stripped;
}

export function classifyUrl(url: string): UrlClassification {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return unopenable(UNOPENABLE_REASON.invalid, url);
  }
  // 账号密码在任何协议下都算「带账号密码的地址」：副标题只留主机名，不上屏凭据。
  if (parsed.username !== '' || parsed.password !== '') {
    return unopenable(UNOPENABLE_REASON.credentials, stripWww(parsed.host));
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    // 非 HTTP(S) 没有可显示的主机名（chrome://bookmarks/ 的 host 是 bookmarks，不是域名），原样显示地址。
    if (parsed.protocol === 'file:') return unopenable(UNOPENABLE_REASON.localFile, url);
    if (INTERNAL_PAGE_PROTOCOLS.has(parsed.protocol)) return unopenable(UNOPENABLE_REASON.internalPage, url);
    return unopenable(UNOPENABLE_REASON.restricted, url);
  }
  return { openable: true, displayHost: stripWww(parsed.host), hostname: stripWww(parsed.hostname) };
}
