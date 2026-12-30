import { useRef, type JSX, type KeyboardEvent } from 'react';
import { HELP_RULES, HELP_SHORTCUTS, HELP_TITLE } from './help-text';
import { CloseIcon } from './icons';
import { ModalDialog } from './modal-dialog';

interface HelpDialogProps {
  readonly onClose: () => void;
}

/**
 * 快捷键与说明对话框：原生 <dialog> 模态，静态列出全部快捷键和规则。
 * 打开时聚焦正文（正文可聚焦，窗口矮的时候 PageDown / 方向键能把内容滚到底）；
 * Esc、关闭按钮或点击遮罩关闭，焦点由外层 useHelpDialog 还给触发元素。
 */
export function HelpDialog({ onClose }: HelpDialogProps): JSX.Element {
  const bodyRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = (event: KeyboardEvent<HTMLDialogElement>): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  return (
    <ModalDialog
      className="help-dialog"
      labelledBy="help-dialog-title"
      initialFocusRef={bodyRef}
      onClose={onClose}
      onKeyDown={handleKeyDown}
    >
      <header className="help-dialog__header">
        <h2 id="help-dialog-title" className="help-dialog__title">
          {HELP_TITLE}
        </h2>
        <button
          type="button"
          className="help-dialog__close"
          aria-label="关闭"
          title="关闭"
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </header>
      <div className="help-dialog__body" ref={bodyRef} tabIndex={0}>
        <section className="help-dialog__section" aria-labelledby="help-shortcuts-title">
          <h3 id="help-shortcuts-title" className="help-dialog__section-title">
            快捷键
          </h3>
          <ul className="help-dialog__shortcuts">
            {HELP_SHORTCUTS.map((shortcut) => (
              <li key={shortcut.description} className="help-dialog__shortcut">
                <span className="help-dialog__keys">
                  {shortcut.keys.map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                </span>
                <span className="help-dialog__desc">{shortcut.description}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="help-dialog__section" aria-labelledby="help-rules-title">
          <h3 id="help-rules-title" className="help-dialog__section-title">
            使用规则
          </h3>
          <ul className="help-dialog__rules">
            {HELP_RULES.map((rule) => (
              <li key={rule} className="help-dialog__rule">
                {rule}
              </li>
            ))}
          </ul>
        </section>
      </div>
      <footer className="help-dialog__footer">
        按 <kbd>Esc</kbd> 关闭
      </footer>
    </ModalDialog>
  );
}
