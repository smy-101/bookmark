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
  /** `?`（Shift+/）：打开快捷键与说明。 */
  readonly onOpenHelp: () => void;
}

/**
 * 页面级快捷键（spec「界面结构：快捷键」）：`/` 打开搜索面板并阻止默认输入，`[` 切换侧栏，`?` 打开帮助。
 * 忽略输入框、文本域、可编辑区域和对话框内的按键（对话框自己处理）。
 * Esc 关闭当前打开的菜单或对话框：外观菜单、搜索面板、帮助对话框各自处理。
 */
export function usePageShortcuts(actions: PageShortcutActions): void {
  const { onOpenSearch, onToggleSidebar, onOpenHelp } = actions;
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.repeat || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key !== '/' && event.key !== '[' && event.key !== '?') return;
      if (isEditableTarget(event.target) || isInsideDialog(event.target)) return;
      event.preventDefault();
      if (event.key === '/') onOpenSearch();
      else if (event.key === '[') onToggleSidebar();
      else onOpenHelp();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onOpenSearch, onToggleSidebar, onOpenHelp]);
}
