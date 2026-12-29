import type { SnapshotBookmark } from '~/src/domain/snapshot';
import type { UnopenableReason } from '~/src/domain/url';

/** 卡片、搜索结果行与网站图标共用的书签显示字段（原始类型，便于 memo 浅比较）。 */
export interface BookmarkViewProps {
  readonly displayName: string;
  readonly url: string;
  readonly displayHost: string;
  /** 去掉 `www.` 和端口的主机名；只有可打开书签有。 */
  readonly hostname: string;
  readonly openable: boolean;
  /** 不可打开的原因；可打开书签为 null。 */
  readonly reason: UnopenableReason | null;
}

/** 把快照里的书签与网址分类投影成界面展示用的原始类型字段。 */
export function bookmarkViewOf(bookmark: SnapshotBookmark): BookmarkViewProps {
  const { classification } = bookmark;
  return {
    displayName: bookmark.displayName,
    url: bookmark.url,
    displayHost: classification.displayHost,
    hostname: classification.openable ? classification.hostname : '',
    openable: classification.openable,
    reason: classification.openable ? null : classification.reason,
  };
}
