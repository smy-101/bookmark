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
 * `displayHost` 是卡片副标题：HTTP(S) 去掉前导 `www.` 的主机名（非默认端口带 `:端口`），
 * 其他地址没有可显示的主机名，原样显示地址，不留空。
 */
export type UrlClassification =
  | { readonly openable: true; readonly displayHost: string }
  | { readonly openable: false; readonly displayHost: string; readonly reason: UnopenableReason };

/** 浏览器内部页面协议：只展示，不在这里打开（白名单内部页直开不在本 spec 范围）。 */
const INTERNAL_PAGE_PROTOCOLS: ReadonlySet<string> = new Set(['chrome:', 'edge:', 'about:']);

function unopenable(reason: UnopenableReason, displayHost: string): UrlClassification {
  return { openable: false, displayHost, reason };
}

/** 去掉前导 `www.` 的主机名；URL 解析器已把小写化和默认端口去掉。 */
function displayHostOf(parsed: URL): string {
  return parsed.host.replace(/^www\./, '');
}

export function classifyUrl(url: string): UrlClassification {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return unopenable(UNOPENABLE_REASON.invalid, url);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    // 非 HTTP(S) 没有可显示的主机名（chrome://bookmarks/ 的 host 是 bookmarks，不是域名），原样显示地址。
    if (parsed.protocol === 'file:') return unopenable(UNOPENABLE_REASON.localFile, url);
    if (INTERNAL_PAGE_PROTOCOLS.has(parsed.protocol)) return unopenable(UNOPENABLE_REASON.internalPage, url);
    return unopenable(UNOPENABLE_REASON.restricted, url);
  }
  const displayHost = displayHostOf(parsed);
  // 副标题只有主机名，账号密码不上屏。
  if (parsed.username !== '' || parsed.password !== '') {
    return unopenable(UNOPENABLE_REASON.credentials, displayHost);
  }
  return { openable: true, displayHost };
}
