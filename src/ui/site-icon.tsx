import { useEffect, useState, type JSX } from 'react';
import { faviconUrl } from '~/src/platform/chrome/favicon';
import { firstLetter, hueIndex } from './avatar';
import { hasCachedFavicon } from './favicon';

export interface SiteIconClassNames {
  readonly favicon: string;
  readonly avatar: string;
  readonly generic: string;
}

export interface SiteIconProps {
  readonly url: string;
  readonly displayName: string;
  /** 去掉 `www.` 和端口的主机名；只有可打开书签有。 */
  readonly hostname: string;
  readonly openable: boolean;
  readonly classNames: SiteIconClassNames;
}

/** 首字母占位：底色由主机名哈希到一组柔和色，深浅主题都按 light-dark() 取色。 */
function Avatar({
  displayName,
  hostname,
  className,
}: {
  readonly displayName: string;
  readonly hostname: string;
  readonly className: string;
}): JSX.Element {
  return (
    <span className={className} data-hue={hueIndex(hostname)} aria-hidden="true">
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
  classNames,
}: {
  readonly url: string;
  readonly displayName: string;
  readonly hostname: string;
  readonly classNames: SiteIconClassNames;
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
    return <Avatar displayName={displayName} hostname={hostname} className={classNames.avatar} />;
  }
  return (
    <img
      className={classNames.favicon}
      src={loaded.src}
      width={32}
      height={32}
      alt=""
      onError={() => setLoaded(null)}
    />
  );
}

/** 不可打开书签的通用图标：断链图形（lucide `unlink` 的 path，ISC 许可）。 */
function GenericIcon({ className }: { readonly className: string }): JSX.Element {
  return (
    <span className={className} aria-hidden="true">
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
        <path d="m5.17 11.75-1.71 1.71a5 5 0 0 0 7.07 7.07l-1.71-1.71" />
        <line x1="8" x2="8" y1="2" y2="5" />
        <line x1="2" x2="5" y1="8" y2="8" />
        <line x1="16" x2="16" y1="19" y2="22" />
        <line x1="19" x2="22" y1="16" y2="16" />
      </svg>
    </span>
  );
}

/** 书签的图标：可打开书签用网站图标（缺失时首字母占位），不可打开书签用通用图标。卡片与搜索结果共用。 */
export function SiteIcon({ url, displayName, hostname, openable, classNames }: SiteIconProps): JSX.Element {
  if (!openable) return <GenericIcon className={classNames.generic} />;
  return <Favicon url={url} displayName={displayName} hostname={hostname} classNames={classNames} />;
}
