import { useEffect, useRef, type JSX } from 'react';

/** 瞬时提示停留多久（毫秒）。 */
const TOAST_MS = 4_000;

interface ToastProps {
  readonly message: string;
  readonly onDismiss: () => void;
}

/** 瞬时提示（比如当前文件夹被删除）：role="status" 播报，几秒后自己消失。 */
export function Toast({ message, onDismiss }: ToastProps): JSX.Element {
  // 计时只跟 message 走：父组件重渲染换掉回调不该把 4 秒计时重新开始。
  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);
  useEffect(() => {
    const timer = setTimeout(() => onDismissRef.current(), TOAST_MS);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    <div className="toast" role="status" aria-live="polite">
      {message}
    </div>
  );
}
