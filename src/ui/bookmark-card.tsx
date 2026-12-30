import { memo, type JSX } from 'react';
import type { BookmarkViewProps } from './bookmark-view';
import { SiteIcon, type SiteIconClassNames } from './site-icon';

/** 卡片的图标类名契约（票 03 冒烟按这些类名断言，搜索面板用自己的 BEM 类名）。 */
const CARD_ICON_CLASSES: SiteIconClassNames = {
  favicon: 'card__favicon',
  avatar: 'card__avatar',
  generic: 'card__generic',
  icon: 'card__icon',
};

/**
 * 卡片：主视图里代表一条书签。
 * 可打开书签是原生链接：普通点击在新标签页打开，中键 / Ctrl / ⌘ 点击后台打开交给浏览器默认行为，不写自定义处理。
 * 不可打开书签是禁用的非链接卡片：不可点击、不可聚焦成链接，行内写出原因（悬停提示也是它），用通用图标。
 * 用 memo 包裹且只收原始类型 props：快照整体重建时，内容没变的卡片不重渲染。
 */
export const BookmarkCard = memo(function BookmarkCard({
  displayName,
  url,
  displayHost,
  hostname,
  openable,
  reason,
}: BookmarkViewProps): JSX.Element {
  const content = (
    <>
      <SiteIcon
        url={url}
        displayName={displayName}
        hostname={hostname}
        openable={openable}
        classNames={CARD_ICON_CLASSES}
      />
      <span className="card__text">
        <span className="card__title">{displayName}</span>
        <span className="card__host">
          <span className="card__host-text">{displayHost}</span>
          {openable ? null : <span className="card__reason">{reason}</span>}
        </span>
      </span>
    </>
  );

  if (openable) {
    // title 提示给出完整标题（卡片里最多两行省略）；不可打开书签的 title 是它的原因，两者不冲突。
    return (
      <li className="card">
        <a className="card__body" href={url} target="_blank" rel="noopener noreferrer" title={displayName}>
          {content}
        </a>
      </li>
    );
  }
  return (
    <li className="card card--disabled" title={reason ?? undefined}>
      <div className="card__body">{content}</div>
    </li>
  );
});
