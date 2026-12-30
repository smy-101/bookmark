import { Fragment, memo, type JSX, type MouseEvent } from 'react';
import type { HighlightPart } from '~/src/search/highlight';
import type { BookmarkViewProps } from './bookmark-view';
import { SiteIcon, type SiteIconClassNames } from './site-icon';

export interface SearchResultRowProps extends BookmarkViewProps {
  readonly bookmarkId: string;
  /** 所在文件夹路径（根到父文件夹，用 ` / ` 连接显示名）。 */
  readonly folderPath: string;
  /** 标题按命中切开的结果，拼起来是原标题。 */
  readonly titleParts: readonly HighlightPart[];
  /** 域名按命中切开的结果，拼起来是原域名。 */
  readonly hostParts: readonly HighlightPart[];
  readonly selected: boolean;
  /** 打开这条结果：background 为 true 时后台打开、面板不关。 */
  readonly onOpen: (bookmarkId: string, background: boolean) => void;
}

const SEARCH_ICON_CLASSES: SiteIconClassNames = {
  favicon: 'search-result__favicon',
  avatar: 'search-result__avatar',
  generic: 'search-result__generic',
  icon: 'search-result__icon',
};

/** 输入框 `aria-activedescendant` 指向的结果行 id。 */
export function searchOptionId(bookmarkId: string): string {
  return `search-option-${bookmarkId}`;
}

/** 按命中片段切开的文字：命中的片段包进 `<mark>`。 */
function HighlightedText({ parts }: { readonly parts: readonly HighlightPart[] }): JSX.Element {
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>{part.hit ? <mark className="search-result__mark">{part.text}</mark> : part.text}</Fragment>
      ))}
    </>
  );
}

/**
 * 搜索面板的一条结果：网站图标 + 标题 + 域名（不可打开书签在这里直接写出原因）+ 所在文件夹路径标签。
 * 键盘由输入框的 aria-activedescendant 驱动；鼠标左键打开并关面板，中键后台打开且面板不关。
 * 用 memo 包裹且只收原始类型 props + 稳定回调：选中项变化时只有两行重渲染。
 */
export const SearchResultRow = memo(function SearchResultRow({
  bookmarkId,
  displayName,
  url,
  hostname,
  openable,
  reason,
  folderPath,
  titleParts,
  hostParts,
  selected,
  onOpen,
}: SearchResultRowProps): JSX.Element {
  const handleMouseDown = (event: MouseEvent<HTMLLIElement>): void => {
    // 保持输入框焦点（面板继续处理键盘）；中键后台打开且不关面板。
    if (event.button === 0 || event.button === 1) event.preventDefault();
    if (event.button === 1 && openable) onOpen(bookmarkId, true);
  };
  const handleClick = (event: MouseEvent<HTMLLIElement>): void => {
    if (event.button !== 0 || !openable) return;
    onOpen(bookmarkId, false);
  };
  const className = [
    'search-result',
    selected ? 'search-result--selected' : '',
    openable ? '' : 'search-result--disabled',
  ]
    .filter((name) => name !== '')
    .join(' ');

  return (
    <li
      id={searchOptionId(bookmarkId)}
      className={className}
      role="option"
      aria-selected={selected}
      aria-disabled={openable ? undefined : true}
      data-bookmark-id={bookmarkId}
      title={reason ?? undefined}
      onMouseDown={handleMouseDown}
      onClick={handleClick}
    >
      <SiteIcon
        url={url}
        displayName={displayName}
        hostname={hostname}
        openable={openable}
        classNames={SEARCH_ICON_CLASSES}
      />
      <span className="search-result__text">
        <span className="search-result__title">
          <HighlightedText parts={titleParts} />
        </span>
        <span className="search-result__host">
          <span className="search-result__host-text">
            <HighlightedText parts={hostParts} />
          </span>
          {openable ? null : <span className="search-result__reason">{reason}</span>}
        </span>
      </span>
      <span className="search-result__path">{folderPath}</span>
    </li>
  );
});
