import { useEffect } from 'react';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function isInsideDialog(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('dialog') !== null;
}

/**
 * 页面级快捷键（spec「界面结构：快捷键」）：目前只有 `/` 打开搜索面板并阻止默认输入。
 * 忽略输入框、文本域、可编辑区域和对话框内的按键（对话框自己处理）。
 * 票 07 的 `[` 与票 08 的 `?` / Esc 也挂在这里。
 */
export function usePageShortcuts(onOpenSearch: () => void): void {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key !== '/') return;
      if (isEditableTarget(event.target) || isInsideDialog(event.target)) return;
      event.preventDefault();
      onOpenSearch();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onOpenSearch]);
}
