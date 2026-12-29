import { useCallback, useEffect, useRef, useState } from 'react';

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
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  const openHelp = useCallback(() => {
    if (openRef.current) return;
    openRef.current = true;
    const active = document.activeElement;
    openerRef.current = active instanceof HTMLElement ? active : null;
    setOpen(true);
  }, []);

  const closeHelp = useCallback(() => {
    openRef.current = false;
    setOpen(false);
  }, []);

  // 对话框卸载后，把焦点还给打开对话框之前的元素。
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      return;
    }
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    const opener = openerRef.current;
    openerRef.current = null;
    if (opener !== null && opener.isConnected) opener.focus();
  }, [open]);

  return { open, openHelp, closeHelp };
}
