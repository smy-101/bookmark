import { useCallback, useRef } from 'react';
import type { BookmarkSnapshot } from '~/src/domain/snapshot';
import { openInNewTab } from '~/src/platform/chrome/navigation';
import { resolveOpenTarget } from '~/src/search/open-target';
import { useModalDialog } from './use-modal-dialog';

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
  const { value: session, valueRef: openSessionRef, open: openDialog, close: closeDialog } = useModalDialog<number>();
  const nextSessionRef = useRef(0);

  const openPanel = useCallback(() => {
    if (openSessionRef.current !== null) return;
    nextSessionRef.current += 1;
    openDialog(nextSessionRef.current);
  }, [openDialog, openSessionRef]);

  const closePanel = useCallback(() => closeDialog(), [closeDialog]);

  const openResult = useCallback(
    (bookmarkId: string, options: OpenResultOptions) => {
      const target = resolveOpenTarget(snapshot, openSessionRef.current, {
        session: options.session,
        bookmarkId,
      });
      if (target === null) return;
      void openInNewTab(target.url, { active: !options.background }).catch(() => undefined);
      if (!options.background) closeDialog();
    },
    [snapshot, openSessionRef, closeDialog],
  );

  return { session, openPanel, closePanel, openResult };
}
