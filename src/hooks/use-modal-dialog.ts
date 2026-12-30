import { useCallback, useEffect, useRef, useState } from 'react';

export interface ModalDialogState<T> {
  /** 当前打开的值；null 表示对话框关着。 */
  readonly value: T | null;
  /** 当前打开的值（同步可读，事件处理里不用等重渲染）。 */
  readonly valueRef: { readonly current: T | null };
  /** 打开对话框并记住当前焦点元素；已经打开时忽略。 */
  readonly open: (value: T) => void;
  /** 关闭对话框；卸载后把焦点还给打开前的元素。 */
  readonly close: () => void;
}

/**
 * 模态对话框的打开状态与焦点归还（帮助对话框、搜索面板共用）。
 * 打开前记住当前焦点元素，关闭卸载后若它还在 DOM 里（且没有被 inert）就把焦点还回去。
 */
export function useModalDialog<T>(): ModalDialogState<T> {
  const [value, setValue] = useState<T | null>(null);
  const valueRef = useRef<T | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  const open = useCallback((next: T) => {
    if (valueRef.current !== null) return;
    valueRef.current = next;
    const active = document.activeElement;
    openerRef.current = active instanceof HTMLElement ? active : null;
    setValue(next);
  }, []);

  const close = useCallback(() => {
    valueRef.current = null;
    setValue(null);
  }, []);

  useEffect(() => {
    if (value !== null) {
      wasOpenRef.current = true;
      return;
    }
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    const opener = openerRef.current;
    openerRef.current = null;
    if (opener !== null && opener.isConnected && opener.closest('[inert]') === null) opener.focus();
  }, [value]);

  return { value, valueRef, open, close };
}
