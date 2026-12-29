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

/**
 * 原生 `<dialog>` 模态对话框的公共脚手架（帮助对话框、搜索面板共用）：
 * 挂载时 `showModal()` 并聚焦初始元素，卸载时关闭；Esc 走 `onCancel`，点击遮罩关闭。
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

  return (
    <dialog
      ref={dialogRef}
      className={className}
      aria-labelledby={labelledBy}
      onCancel={handleCancel}
      onClick={handleClick}
      onKeyDown={onKeyDown}
    >
      {children}
    </dialog>
  );
}
