import { useEffect, useRef, type JSX, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject, type SyntheticEvent } from 'react';

interface ModalDialogProps {
  readonly className: string;
  readonly labelledBy: string;
  /** 打开后要聚焦的元素。 */
  readonly initialFocusRef: RefObject<HTMLElement | null>;
  readonly onClose: () => void;
  /** 返回 false 时这次 Esc / cancel 不关闭（如输入法组合期间）。 */
  readonly canClose?: () => boolean;
  readonly onKeyDown?: (event: KeyboardEvent<HTMLDialogElement>) => void;
  readonly children: ReactNode;
}

/** 对话框里按 Tab 能到的元素（可见、没禁用）。 */
function focusablesIn(dialog: HTMLDialogElement): HTMLElement[] {
  const selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(dialog.querySelectorAll<HTMLElement>(selector)).filter((element) => element.getClientRects().length > 0);
}

/**
 * 原生 `<dialog>` 模态对话框的公共脚手架（帮助对话框、搜索面板共用）：
 * 挂载时 `showModal()` 并聚焦初始元素，卸载时关闭；Esc 走 `onCancel`，点击遮罩关闭；
 * Tab / Shift+Tab 在对话框里的可聚焦元素之间循环，不把焦点带到浏览器界面上。
 */
export function ModalDialog({
  className,
  labelledBy,
  initialFocusRef,
  onClose,
  canClose,
  onKeyDown,
  children,
}: ModalDialogProps): JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (!dialog.open) dialog.showModal();
    initialFocusRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [initialFocusRef]);

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>): void => {
    event.preventDefault();
    if (canClose !== undefined && !canClose()) return;
    onClose();
  };

  const handleClick = (event: MouseEvent<HTMLDialogElement>): void => {
    if (event.target === event.currentTarget) onClose();
  };

  const handleTab = (event: KeyboardEvent<HTMLDialogElement>): boolean => {
    if (event.key !== 'Tab') return false;
    const dialog = dialogRef.current;
    if (dialog === null) return false;
    const focusables = focusablesIn(dialog);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    event.preventDefault();
    if (first === undefined || last === undefined) return true;
    const index = focusables.findIndex((element) => element === document.activeElement);
    if (event.shiftKey) {
      (index <= 0 ? last : focusables[index - 1] ?? last).focus();
    } else {
      (index === -1 ? first : focusables[(index + 1) % focusables.length] ?? first).focus();
    }
    return true;
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDialogElement>): void => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    handleTab(event);
  };

  return (
    <dialog
      ref={dialogRef}
      className={className}
      aria-labelledby={labelledBy}
      onCancel={handleCancel}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      {children}
    </dialog>
  );
}
