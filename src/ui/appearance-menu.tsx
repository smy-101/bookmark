import { useEffect, useRef, useState, type JSX } from 'react';
import type { ThemePreference } from '~/src/domain/preferences';
import { AppearanceIcon, CheckIcon } from './icons';

export const THEME_OPTIONS: readonly { readonly value: ThemePreference; readonly label: string }[] = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

interface AppearanceMenuProps {
  readonly theme: ThemePreference;
  readonly onSelectTheme: (theme: ThemePreference) => void;
}

/**
 * 外观按钮与小菜单（spec「偏好与首帧」「界面结构」）：主题三选一（单选，aria-checked），当前值高亮。
 * 点击菜单外部或 Esc 关闭并把焦点还给按钮。
 */
export function AppearanceMenu({ theme, onSelectTheme }: AppearanceMenuProps): JSX.Element {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: PointerEvent): void => {
      const wrap = wrapRef.current;
      if (wrap === null || !(event.target instanceof Node)) return;
      if (!wrap.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const selectTheme = (value: ThemePreference): void => {
    onSelectTheme(value);
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <div className="appearance" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className="toolbar__button toolbar__appearance"
        aria-label="外观"
        title="外观"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <AppearanceIcon />
      </button>
      {open ? (
        <div className="appearance-menu" role="menu" aria-label="主题">
          {THEME_OPTIONS.map((option) => {
            const active = theme === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                data-theme-value={option.value}
                className={active ? 'appearance-menu__option appearance-menu__option--active' : 'appearance-menu__option'}
                onClick={() => selectTheme(option.value)}
              >
                <span className="appearance-menu__check" aria-hidden="true">
                  {active ? <CheckIcon /> : null}
                </span>
                <span className="appearance-menu__label">{option.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
