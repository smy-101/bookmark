import { memo, type JSX, type MouseEvent } from 'react';
import type { UnopenableReason } from '~/src/domain/url';
import { SiteIcon, type SiteIconClassNames } from './site-icon';

export interface SearchResultRowProps {
  readonly bookmarkId: string;
  readonly displayName: string;
  readonly url: string;
  readonly displayHost: string;
  /** 去掉 `www.` 和端口的主机名；只有可打开书签有。 */
  readonly hostname: string;
  readonly openable: boolean;
  /** 不可打开的原因；可打开书签为 null。 */
  readonly reason: UnopenableReason | null;
  /** 所在文件夹路径（根到父文件夹，用 ` / ` 连接显示名）。 */
  readonly folderPath: string;
  readonly selected: boolean;
  /** 打开这条结果：background 为 true 时后台打开、面板不关。 */
  readonly onOpen: (bookmarkId: string, background: boolean) => void;
}

const SEARCH_ICON_CLASSES: SiteIconClassNames = {
  favicon: 'search-result__favicon',
  avatar: 'search-result__avatar',
  generic: 'search-result__generic',
};

/** 输入框 `aria-activedescendant` 指向的结果行 id。 */
export function searchOptionId(bookmarkId: string): string {
  return `search-option-${bookmarkId}`;
}

/**
 * 搜索面板的一条结果：网站图标 + 标题 + 域名 + 所在文件夹路径标签。
 * 键盘由输入框的 aria-activedescendant 驱动；鼠标左键打开并关面板，中键后台打开且面板不关。
 * 用 memo 包裹且只收原始类型 props + 稳定回调：选中项变化时只有两行重渲染。
 */
export const SearchResultRow = memo(function SearchResultRow({
  bookmarkId,
  displayName,
  url,
  displayHost,
  hostname,
  openable,
  reason,
  folderPath,
  selected,
  onOpen,
}: SearchResultRowProps): JSX.Element {
  const handleMouseDown = (event: MouseEvent<HTMLLIElement>): void => {
    // 保持输入框焦点（面板继续处理键盘）；中键后台打开且不关面板。
    if (event.button === 0 || event.button === 1) event.preventDefault();
    if (event.button === 1) onOpen(bookmarkId, true);
  };
  const handleClick = (event: MouseEvent<HTMLLIElement>): void => {
    if (event.button !== 0) return;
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
        <span className="search-result__title">{displayName}</span>
        <span className="search-result__host">{displayHost}</span>
      </span>
      <span className="search-result__path">{folderPath}</span>
      {openable ? null : <span className="search-result__reason visually-hidden">{reason}</span>}
    </li>
  );
});
