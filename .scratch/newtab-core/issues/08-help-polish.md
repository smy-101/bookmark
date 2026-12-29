# 08: 快捷键帮助与收尾

Spec: `.scratch/newtab-core/spec.md`（全文收口：快捷键、帮助对话框、可访问性、状态与提示、Testing Decisions）。

**What to build:** 快捷键的发现入口与整体收尾。按 `?` 或点侧栏底部「快捷键与说明」打开静态帮助对话框，列出全部快捷键和规则；补齐可访问性；统一 toast；写 README；冒烟断言覆盖全部快捷键；给用户一份在 Chrome 里手动验收的清单。最后对照 spec 做一次 `/code-review`。

**Blocked by:** 06 拼音搜索与按需加载、07 主题、视图与偏好

**Status:** in_progress

- [x] `?`（Shift+/）打开帮助对话框；侧栏底部「快捷键与说明」按钮也打开；静态列出：`/`、`↑` `↓`、Enter、Ctrl/⌘+Enter / 中键、`[`、Esc、`?`，以及规则（只读、不联网、不可打开书签、新标签页焦点先在地址栏需先 Tab 或点击）
- [x] 页面级快捷键在输入框、文本域、可编辑区域、对话框内不生效（对话框自己处理）；Esc 关闭当前打开的菜单或对话框
- [x] 可访问性补齐：所有图标按钮有 `aria-label`；焦点样式可见；树 / 列表 / 对话框角色完整；Tab 顺序合理；搜索面板关闭后焦点回到触发的元素
- [x] toast 统一组件（文件夹被删除、结果已更新等），几秒后自动消失，不打断焦点
- [x] README：项目介绍、开发命令、手动加载步骤（UNC 路径）、冒烟说明、只读与隐私声明、对参考项目的致谢（MIT）
- [x] 冒烟断言覆盖 `/`、`[`、`?`、Esc 和帮助对话框内容；`npm test`、`npm run typecheck`、`npm run lint`、`npm run smoke` 全绿
- [x] 手动验收清单：把 spec 的 63 条 user story 转成可在 Chrome 里逐条勾选的检查项，放到 `.scratch/newtab-core/acceptance.md`
- [ ] 对照 spec 与 `AGENTS.md` 编码标准做一次 `/code-review`，问题修完为止

## Comments

**2026-12-29 实现完成（最终 `/code-review` 待做）。** 模块：`src/ui/help-text.ts`（`HELP_TITLE`、7 条 `HELP_SHORTCUTS`、4 条 `HELP_RULES`）、`src/ui/help-dialog.tsx`（原生 `<dialog>` 模态帮助对话框）、`src/hooks/use-help-dialog.ts`（打开 / 关闭、关闭后焦点还给触发元素）、`src/hooks/use-page-shortcuts.ts`（加 `?`，仍忽略输入框 / 文本域 / 可编辑区域 / 对话框内按键与修饰键，`/` `[` `?` 都 `preventDefault`）、`src/ui/sidebar.tsx`（底栏入口）、`src/ui/icons.tsx`（`HelpIcon` / `CloseIcon`，lucide ISC）、`src/ui/toast.tsx`（统一 toast：`TOAST_DURATION_MS = 4000`、`aria-atomic`）、`entrypoints/newtab/App.tsx`（接入帮助对话框，不调用 `pinyinController.requestLoad()`）、`entrypoints/newtab/style.css`（侧栏底栏、帮助对话框、`:focus-visible`、toast `pointer-events: none`）；新增 `README.md`、`.scratch/newtab-core/acceptance.md`（63 条 user story 转成 5 组可勾选项）；冒烟改 `scripts/smoke/fixture.ts`、`scripts/smoke/run.ts`。

验证：`typecheck` / `lint` / `test`（12 个文件 128 项通过；票 08 为界面与静态文案，未新增 Seam 1 测试）/ `smoke`（125 项通过，含票 01–08；本次新增 12 项：票 08 段 11 项 + 票 04 后补 1 项 toast 自动消失）；冒烟截图 `.scratch/smoke/newtab-help.png`。

给后续 code-review / 修复的事实：

- **帮助对话框 DOM 契约**：`dialog.help-dialog[open]`（`showModal()` 模态，`aria-labelledby="help-dialog-title"` 指向 `h2#help-dialog-title`「快捷键与说明」）；`button.help-dialog__close[aria-label="关闭"]` 打开时初始聚焦；快捷键 `ul.help-dialog__shortcuts > li.help-dialog__shortcut > .help-dialog__keys > kbd` + `.help-dialog__desc`（7 行：`/`、`↑` `↓`、`Enter`、`Ctrl/⌘+Enter` / `中键`、`[`、`Esc`、`?`）；规则 `li.help-dialog__rule`（4 条：只读、不联网、不可打开书签、新标签页焦点在地址栏需先 Tab 或点击页面）；底栏「按 Esc 关闭」。Esc（`onKeyDown` + 原生 `onCancel`）、关闭按钮、点击遮罩都关闭；`useHelpDialog` 在卸载后把焦点还给打开前的元素（侧栏按钮或快捷键前的焦点）。帮助入口是 `aside.sidebar > .sidebar__footer > button.sidebar__help`（文案「快捷键与说明」，`aria-haspopup="dialog"`、`aria-keyshortcuts="?"`），在文件夹树下方。
- **页面级快捷键与 Esc**：`usePageShortcuts` 现在接收 `{ onOpenSearch, onToggleSidebar, onOpenHelp }`；`?` 由 `event.key === '?'` 识别（Shift+/ 自然命中，未排除 Shift）。`/`、`[`、`?` 在 `INPUT`/`TEXTAREA`/`SELECT`、`isContentEditable`、`closest('dialog')` 内一律忽略。Esc 不集中在页面级：外观菜单的 document `keydown`、搜索面板的输入框 / `onCancel`、帮助对话框的 `onKeyDown` / `onCancel` 各自处理，互不重复拦截。
- **可访问性**：现有图标按钮都有 `aria-label`（侧栏开关、视图、外观、树行箭头、分组折叠、芯片、新帮助关闭按钮）；补了 `.tree-row__toggle` / `.sidebar__help` / `.help-dialog__close` 的 `:focus-visible`；树 `role="tree"` / `treeitem`、卡片 `role="list"`、搜索 `listbox` / `option` 与对话框 `aria-labelledby` 保持原样；搜索面板关闭后焦点归还仍由 `useSearchPanel` 负责（已有冒烟验证），帮助对话框用同样的 opener 记录方式。`Toast` 统一组件沿用 `.toast[role="status"][aria-live="polite"]`，加 `aria-atomic="true"` 与 `pointer-events: none`，4 秒自动消失，不抢焦点。
- **没有给拼音索引就绪加 toast**：spec 只在搜索面板状态栏要求「拼音索引加载中…」并在就绪后自动刷新，票 06 已完成；帮助对话框也不触发 `requestLoad()`，避免不必要的动态 chunk 请求。当前 toast 仍只用于「该文件夹已被删除」；组件本身可复用给其它瞬时提示。
- **冒烟新增辅助**：`fixture.ts` 新增 `EXPECTED_HELP_TITLE`、`EXPECTED_HELP_SIDEBAR_BUTTON`、`EXPECTED_HELP_SHORTCUTS`（7 行按键 + 说明关键词）、`EXPECTED_HELP_RULE_KEYWORDS`（`只读` / `不联网` / `不可打开书签` / `地址栏` / `Tab`）。`run.ts` 新增 `QUESTION_KEY = { key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8 }`（CDP 实测可触发页面 `keydown` 的 `?`）、`HELP_PROBE_EXPRESSION` / `asHelpDialogProbe` / `readHelpDialog` / `waitForHelpDialog`、`assertHelpAndShortcuts`（在 `assertThemeViewPreferences` 之后、`assertQuietPage` 之前运行）。票 04 的 `TOAST_EXPRESSION` 增加 `pointerEvents` 并等待 toast 4 秒后消失（`TOAST_DURATION_MS`）。`assertHelpAndShortcuts` 先通过外观菜单切回浅色再截 `newtab-help.png`。
- **冒烟覆盖票 08 内容**：侧栏底栏入口；`?` 打开 + 模态 + `aria-labelledby` + 焦点入内；7 条快捷键与 4 条规则文案；帮助对话框内 `?` `/` `[` 不触发页面级快捷键且不叠加面板；Esc 关闭；点侧栏按钮打开、点关闭按钮关闭且焦点回到按钮；`/` 打开搜索面板后输入框聚焦时 `?` `[` 被忽略且 Esc 关闭面板；临时注入 `textarea` 和 `contenteditable` 验证 `?` `/` `[` 被忽略；页面级 `[` 收起并重新展开侧栏。注意 `readSearchPanel` 无面板时返回 `undefined`（不是 `null`），断言用 `?.open !== true`。
