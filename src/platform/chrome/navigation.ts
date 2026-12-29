/**
 * 导航适配器：全仓库唯一允许引用 `chrome.tabs` 的模块（ESLint 守卫只对本文件放行），且只调用 `tabs.create`。
 * 不需要 `tabs` 权限：`tabs.create` 只是在新标签页打开地址，不读取标签页信息（spec「只读边界」）。
 */

export interface OpenTabOptions {
  /** true（默认）切到新标签页；false 后台打开，不离开当前标签页。 */
  readonly active?: boolean;
}

/** 在新标签页打开地址。调用方（搜索结果）负责在打开前核对书签仍存在且可打开。 */
export async function openInNewTab(url: string, options: OpenTabOptions = {}): Promise<void> {
  await chrome.tabs.create({ url, active: options.active ?? true });
}
