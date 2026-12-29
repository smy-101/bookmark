import { useCallback, useEffect, useRef, useState } from 'react';
import type { BookmarkSnapshot } from '~/src/domain/snapshot';
import { openInNewTab } from '~/src/platform/chrome/navigation';
import { resolveOpenTarget } from '~/src/search/open-target';

export interface OpenResultOptions {
  /** true 后台打开、面板不关；false 前台打开（切到新标签页）并关闭面板。 */
  readonly background: boolean;
  /** 发起这次打开的搜索面板会话号。 */
  readonly session: number;
}

export interface SearchPanelController {
  /** 当前打开的搜索面板会话号；null 表示面板关着。每次打开递增。 */
  readonly session: number | null;
  readonly openPanel: () => void;
  readonly closePanel: () => void;
  /** 打开一条搜索结果：先核对会话号与书签仍有效，再交给导航适配器；过期请求不打开任何东西。 */
  readonly openResult: (bookmarkId: string, options: OpenResultOptions) => void;
}

/**
 * 搜索面板的打开 / 关闭与结果打开（spec「搜索面板」会话隔离）。
 * 每次打开面板递增会话号；打开结果前核对会话号与书签 id 仍存在于当前快照且可打开。
 * 关闭面板后把焦点还给打开前的元素。
 */
export function useSearchPanel(snapshot: BookmarkSnapshot | null): SearchPanelController {
  const [session, setSession] = useState<number | null>(null);
  const nextSessionRef = useRef(0);
  /** 当前打开的会话号；面板关闭时为 null，旧会话的延迟请求因此失效。 */
  const openSessionRef = useRef<number | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  const openPanel = useCallback(() => {
    if (openSessionRef.current !== null) return;
    nextSessionRef.current += 1;
    openSessionRef.current = nextSessionRef.current;
    const active = document.activeElement;
    openerRef.current = active instanceof HTMLElement ? active : null;
    setSession(nextSessionRef.current);
  }, []);

  const closePanel = useCallback(() => {
    openSessionRef.current = null;
    setSession(null);
  }, []);

  // 对话框卸载（原生 dialog 关闭）后，把焦点还给打开面板之前的元素。
  useEffect(() => {
    if (session !== null) {
      wasOpenRef.current = true;
      return;
    }
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    const opener = openerRef.current;
    openerRef.current = null;
    if (opener !== null && opener.isConnected) opener.focus();
  }, [session]);

  const openResult = useCallback(
    (bookmarkId: string, options: OpenResultOptions) => {
      const target = resolveOpenTarget(snapshot, openSessionRef.current, {
        session: options.session,
        bookmarkId,
      });
      if (target === null) return;
      void openInNewTab(target.url, { active: !options.background }).catch(() => undefined);
      if (!options.background) {
        openSessionRef.current = null;
        setSession(null);
      }
    },
    [snapshot],
  );

  return { session, openPanel, closePanel, openResult };
}
