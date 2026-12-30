import { useEffect, useState, type JSX } from 'react';
import { hasCachedFavicon } from '~/src/platform/browser/favicon-cache';
import { FAVICON_SIZE, faviconUrl } from '~/src/platform/chrome/favicon';
import { firstLetter, hueIndex } from './avatar';
import type { BookmarkViewProps } from './bookmark-view';
import { BanIcon } from './icons';

export interface SiteIconClassNames {
  readonly favicon: string;
  readonly avatar: string;
  readonly generic: string;
  /** 网站图标的统一底板：真图标也放进和首字母占位同尺寸的圆角块里。 */
  readonly icon: string;
}

export interface SiteIconProps extends Pick<BookmarkViewProps, 'displayName' | 'url' | 'hostname' | 'openable'> {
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
    <span className={classNames.icon} aria-hidden="true">
      <img
        className={classNames.favicon}
        src={loaded.src}
        width={FAVICON_SIZE}
        height={FAVICON_SIZE}
        alt=""
        onError={() => setLoaded(null)}
      />
    </span>
  );
}

/** 不可打开书签的通用图标：禁止符号（放在和首字母占位同尺寸的图标块里）。 */
function GenericIcon({ className }: { readonly className: string }): JSX.Element {
  return (
    <span className={className} aria-hidden="true">
      <BanIcon />
    </span>
  );
}

/** 书签的图标：可打开书签用网站图标（缺失时首字母占位），不可打开书签用通用图标。卡片与搜索结果共用。 */
export function SiteIcon({ url, displayName, hostname, openable, classNames }: SiteIconProps): JSX.Element {
  if (!openable) return <GenericIcon className={classNames.generic} />;
  return <Favicon url={url} displayName={displayName} hostname={hostname} classNames={classNames} />;
}
