import { defineConfig } from 'wxt';

/**
 * 扩展页 CSP（spec「技术栈与构建」）。拼音库等一律打包进扩展，不从网络加载。
 * 首帧主题脚本必须是扩展包内的外部脚本，因为这里禁止内联脚本。
 */
export const EXTENSION_PAGES_CSP = [
  "script-src 'self'",
  "object-src 'none'",
  "connect-src 'none'",
  "img-src 'self' data:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'",
].join('; ');

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: '书签新标签页',
    description:
      '打开新标签页就是自己的 Chrome 书签：按文件夹分组展示，支持不用切输入法的拼音搜索。只读、不联网。',
    // 权限恰好三项，不得新增（ADR-0002）。
    permissions: ['bookmarks', 'favicon', 'storage'],
    icons: {
      16: '/icon/16.png',
      32: '/icon/32.png',
      48: '/icon/48.png',
      128: '/icon/128.png',
    },
    content_security_policy: {
      extension_pages: EXTENSION_PAGES_CSP,
    },
    // chrome_url_overrides.newtab 由 WXT 根据 entrypoints/newtab 自动生成，这里不手写。
    // 没有 background、content_scripts、host_permissions、web_accessible_resources。
  },
});
