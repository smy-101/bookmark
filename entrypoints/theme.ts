/**
 * 首帧主题脚本（spec「偏好与首帧」）：index.html 里最早的同步外部脚本，在首屏渲染前写好 data-theme 与 color-scheme。
 * CSP 禁止内联脚本，所以它作为扩展包内的独立脚本由 WXT 打包，输出为 /theme.js。
 */
import { applyDocumentTheme, prefersDarkScheme, resolveFirstFrameTheme } from '~/src/platform/browser/theme';
import { readThemeCache } from '~/src/platform/browser/theme-cache';

export default defineUnlistedScript(() => {
  applyDocumentTheme(resolveFirstFrameTheme(readThemeCache(), prefersDarkScheme()));
});
