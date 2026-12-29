import { useEffect, useRef, type JSX } from 'react';

/** 瞬时提示统一停留多久（毫秒）。 */
export const TOAST_DURATION_MS = 4_000;

interface ToastProps {
  readonly message: string;
  readonly onDismiss: () => void;
}

/**
 * 统一的瞬时提示组件（当前文件夹被删除、结果已更新等）：
 * role="status" 播报，不抢焦点（不可聚焦、不拦截指针），几秒后自己消失。
 */
export function Toast({ message, onDismiss }: ToastProps): JSX.Element {
  // 计时只跟 message 走：父组件重渲染换掉回调不该把 4 秒计时重新开始。
  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);
  useEffect(() => {
    const timer = setTimeout(() => onDismissRef.current(), TOAST_DURATION_MS);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    <div className="toast" role="status" aria-live="polite" aria-atomic="true">
      {message}
    </div>
  );
}
