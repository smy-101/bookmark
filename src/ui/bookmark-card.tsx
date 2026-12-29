import { memo, useEffect, useState, type JSX } from 'react';
import type { UnopenableReason } from '~/src/domain/url';
import { faviconUrl } from '~/src/platform/chrome/favicon';
import { firstLetter, hueIndex } from './avatar';
import { hasCachedFavicon } from './favicon';

export interface BookmarkCardProps {
  readonly displayName: string;
  readonly url: string;
  readonly displayHost: string;
  /** 去掉 `www.` 和端口的主机名；只有可打开书签有。 */
  readonly hostname: string;
  readonly openable: boolean;
  /** 不可打开的原因；可打开书签为 null。 */
  readonly reason: UnopenableReason | null;
}

/** 首字母占位：底色由主机名哈希到一组柔和色，深浅主题都按 light-dark() 取色。 */
function Avatar({ displayName, hostname }: { readonly displayName: string; readonly hostname: string }): JSX.Element {
  return (
    <span className="card__avatar" data-hue={hueIndex(hostname)} aria-hidden="true">
      {firstLetter(displayName)}
    </span>
  );
}

/**
 * 网站图标：先显示首字母占位，确认本机缓存里真有这条书签的图标（不是 Chrome 的默认图标）才换成图标。
 * 这样图标缺失时只看到占位，不会先闪一下地球图标或破图；书签地址改了会重新检查。
 */
function Favicon({
  url,
  displayName,
  hostname,
}: {
  readonly url: string;
  readonly displayName: string;
  readonly hostname: string;
}): JSX.Element {
  const [loaded, setLoaded] = useState<{ readonly url: string; readonly src: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void hasCachedFavicon(url).then((cached) => {
      if (!cancelled && cached) setLoaded({ url, src: faviconUrl(url) });
    });
    return () => {
      cancelled = true;
    };
  }, [url]);

  if (loaded === null || loaded.url !== url) {
    return <Avatar displayName={displayName} hostname={hostname} />;
  }
  return (
    <img
      className="card__favicon"
      src={loaded.src}
      width={32}
      height={32}
      alt=""
      onError={() => setLoaded(null)}
    />
  );
}

/** 不可打开书签的通用图标：断链图形（lucide `unlink` 的 path，ISC 许可）。 */
function GenericIcon(): JSX.Element {
  return (
    <span className="card__generic" aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m18.84 12.25 1.72-1.71a5 5 0 0 0-7.07-7.07l-1.71 1.71" />
        <path d="m5.17 11.75-1.71 1.71a5 5 0 0 0 7.07 7.07l1.71-1.71" />
        <line x1="8" x2="8" y1="2" y2="5" />
        <line x1="2" x2="5" y1="8" y2="8" />
        <line x1="16" x2="16" y1="19" y2="22" />
        <line x1="19" x2="22" y1="16" y2="16" />
      </svg>
    </span>
  );
}

/**
 * 卡片：主视图里代表一条书签。
 * 可打开书签是原生链接：普通点击在新标签页打开，中键 / Ctrl / ⌘ 点击后台打开交给浏览器默认行为，不写自定义处理。
 * 不可打开书签是禁用的非链接卡片：不可点击、不可聚焦成链接，悬停显示原因，用通用图标。
 * 用 memo 包裹且只收原始类型 props：快照整体重建时，内容没变的卡片不重渲染。
 */
export const BookmarkCard = memo(function BookmarkCard({
  displayName,
  url,
  displayHost,
  hostname,
  openable,
  reason,
}: BookmarkCardProps): JSX.Element {
  const content = (
    <>
      {openable ? (
        <Favicon url={url} displayName={displayName} hostname={hostname} />
      ) : (
        <GenericIcon />
      )}
      <span className="card__text">
        <span className="card__title">{displayName}</span>
        <span className="card__host">{displayHost}</span>
      </span>
      {openable ? null : <span className="card__reason visually-hidden">{reason}</span>}
    </>
  );

  if (openable) {
    return (
      <li className="card">
        <a className="card__body" href={url} target="_blank" rel="noopener noreferrer">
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
