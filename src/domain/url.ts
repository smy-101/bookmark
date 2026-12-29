/**
 * 书签显示用的域名：HTTP(S) 地址去掉前导 `www.` 的主机名，非默认端口时带 `:端口`。
 * 其他地址（内部页面、本地文件、坏地址）没有可显示的主机名，原样显示地址，不留空。
 * 网址能否打开的完整分类在票 03 补上。
 */
export function displayHost(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  // chrome://bookmarks/ 这类地址的 host 是 "bookmarks"，不是真的主机名。
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return url;
  return parsed.host.replace(/^www\./, '');
}
