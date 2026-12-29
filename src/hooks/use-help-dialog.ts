import { useCallback } from 'react';
import { useModalDialog } from './use-modal-dialog';

export interface HelpDialogController {
  /** 帮助对话框是否打开。 */
  readonly open: boolean;
  readonly openHelp: () => void;
  readonly closeHelp: () => void;
}

/**
 * 快捷键与说明对话框的打开 / 关闭（`?` 或侧栏底部按钮）。
 * 关闭后把焦点还给打开前的元素（侧栏按钮或键盘操作前的焦点）。
 */
export function useHelpDialog(): HelpDialogController {
  const { value, open: openDialog, close: closeDialog } = useModalDialog<true>();
  const openHelp = useCallback(() => openDialog(true), [openDialog]);
  const closeHelp = useCallback(() => closeDialog(), [closeDialog]);
  return { open: value === true, openHelp, closeHelp };
}
