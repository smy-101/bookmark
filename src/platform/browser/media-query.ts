/**
 * 媒体查询适配器：界面断点（侧栏何时收成抽屉）靠 matchMedia 订阅视口宽度。
 * 签名是普通函数，测试可注入假实现；不引用 chrome。
 */
function mediaQueryList(query: string): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  return window.matchMedia(query);
}

/** 此刻视口是否满足这条媒体查询。 */
export function matchesMediaQuery(query: string): boolean {
  return mediaQueryList(query)?.matches ?? false;
}

/** 监听媒体查询的满足状态变化；返回取消订阅函数。 */
export function subscribeMediaQuery(query: string, listener: (matches: boolean) => void): () => void {
  const media = mediaQueryList(query);
  if (media === null) return () => undefined;
  const handleChange = (event: MediaQueryListEvent): void => listener(event.matches);
  media.addEventListener('change', handleChange);
  return () => {
    media.removeEventListener('change', handleChange);
  };
}
