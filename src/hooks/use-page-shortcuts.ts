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

export interface PageShortcutActions {
  /** `/`：打开搜索面板。 */
  readonly onOpenSearch: () => void;
  /** `[`：收起或展开侧栏。 */
  readonly onToggleSidebar: () => void;
}

/**
 * 页面级快捷键（spec「界面结构：快捷键」）：`/` 打开搜索面板并阻止默认输入，`[` 切换侧栏。
 * 忽略输入框、文本域、可编辑区域和对话框内的按键（对话框自己处理）。
 * 票 08 的 `?` / Esc 也挂在这里。
 */
export function usePageShortcuts(actions: PageShortcutActions): void {
  const { onOpenSearch, onToggleSidebar } = actions;
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.repeat || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key !== '/' && event.key !== '[') return;
      if (isEditableTarget(event.target) || isInsideDialog(event.target)) return;
      event.preventDefault();
      if (event.key === '/') onOpenSearch();
      else onToggleSidebar();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onOpenSearch, onToggleSidebar]);
}
