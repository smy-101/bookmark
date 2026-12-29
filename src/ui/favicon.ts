import { faviconUrl } from '~/src/platform/chrome/favicon';

/**
 * 判断一个书签地址在 Chrome 本机缓存里有没有网站图标。
 *
 * 扩展的 `_favicon` 端点（Chromium `extensions::favicon_util::GetFaviconForExtensionRequest`）
 * 在缓存缺失时不返回错误，而是拿 Chrome 的默认地球图标当 200 响应；`showFallbackMonogram`、
 * `forceEmptyDefaultFavicon` 这些 chrome://favicon2 的参数在扩展这条路径上不生效。
 * 所以用一次「必然缺失」的地址取当前主题下默认图标的像素指纹，再和拿到的图标比对：相同就当缺失。
 */
export const FAVICON_PROBE_PAGE_URL = 'https://bookmark-newtab.invalid/';

const ICON_SIZE = 32;

let defaultIconSignature: Promise<string | null> | null = null;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image(ICON_SIZE, ICON_SIZE);
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** 把图片规范化到 32×32 后取像素指纹；读不到像素时返回 null。 */
function signatureOf(image: HTMLImageElement): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = ICON_SIZE;
  canvas.height = ICON_SIZE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) return null;
  context.drawImage(image, 0, 0, ICON_SIZE, ICON_SIZE);
  try {
    const pixels = context.getImageData(0, 0, ICON_SIZE, ICON_SIZE).data;
    let hash = 0x811c9dc5;
    for (const byte of pixels) {
      hash ^= byte;
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16);
  } catch {
    // 跨源图片会污染画布（扩展自己地址的图标不会）；读不到就当作「看不出来」。
    return null;
  }
}

function defaultSignature(): Promise<string | null> {
  defaultIconSignature ??= loadImage(faviconUrl(FAVICON_PROBE_PAGE_URL)).then((image) =>
    image === null ? null : signatureOf(image),
  );
  return defaultIconSignature;
}

/** 本机缓存里有这条书签的网站图标（且不是 Chrome 的默认图标）时返回 true。 */
export async function hasCachedFavicon(url: string): Promise<boolean> {
  const [image, fallback] = await Promise.all([loadImage(faviconUrl(url)), defaultSignature()]);
  if (image === null) return false;
  const signature = signatureOf(image);
  // 拿不到指纹（画布不可用等）时按「有图标」处理：宁可显示图标，也不要用占位把真图标盖掉。
  if (signature === null || fallback === null) return true;
  return signature !== fallback;
}
