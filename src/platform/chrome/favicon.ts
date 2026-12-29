/** 网站图标的显示尺寸（px），也是向 `_favicon` 端点要的尺寸；缓存探针与 `<img>` 共用。 */
export const FAVICON_SIZE = 32;

/**
 * 网站图标适配器：扩展自己的 `_favicon` 端点（manifest 的 `favicon` 权限），从 Chrome 本机图标缓存取，不联网。
 * 端点只认 `pageUrl` 和 `size`；缓存里没有图标时它不报错，而是返回 Chrome 默认的地球图标（200）——
 * 「有没有图标」由 `src/platform/browser/favicon-cache.ts` 比对默认图标判断（chrome://favicon2 的
 * forceEmptyDefaultFavicon / showFallbackMonogram 参数在扩展这条路径上不生效）。
 */
export function faviconUrl(pageUrl: string): string {
  const query = new URLSearchParams({ pageUrl, size: String(FAVICON_SIZE) });
  return `${chrome.runtime.getURL('/_favicon/')}?${query.toString()}`;
}
