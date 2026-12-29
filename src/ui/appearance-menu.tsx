import { useEffect, useRef, type JSX } from 'react';
import type { ThemePreference } from '~/src/domain/preferences';
import { AppearanceIcon, CheckIcon } from './icons';

export const THEME_OPTIONS: readonly { readonly value: ThemePreference; readonly label: string }[] = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

interface AppearanceMenuProps {
  readonly theme: ThemePreference;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSelectTheme: (theme: ThemePreference) => void;
}

/**
 * 外观按钮与小菜单（spec「偏好与首帧」「界面结构」）：主题三选一（单选，aria-checked），当前值高亮。
 * 打开状态由外层控制：页面快捷键打开对话框或切换侧栏时也能收起菜单。
 * 点击菜单外部、Esc 或选中主题后关闭；Esc 与选中主题把焦点还给按钮。
 */
export function AppearanceMenu({ theme, open, onOpenChange, onSelectTheme }: AppearanceMenuProps): JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      if (!wasOpenRef.current) return;
      wasOpenRef.current = false;
      // 菜单被快捷键或弹窗收起时，焦点若因菜单卸载掉到 body，就还给触发按钮。
      if (document.activeElement === document.body) buttonRef.current?.focus();
      return;
    }
    wasOpenRef.current = true;
    const closeOnOutside = (event: PointerEvent): void => {
      const wrap = wrapRef.current;
      if (wrap === null || !(event.target instanceof Node)) return;
      if (!wrap.contains(event.target)) onOpenChange(false);
    };
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onOpenChange(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open, onOpenChange]);

  const selectTheme = (value: ThemePreference): void => {
    onSelectTheme(value);
    onOpenChange(false);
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
        onClick={() => onOpenChange(!open)}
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
