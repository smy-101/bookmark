# 08: 快捷键帮助与收尾

Spec: `.scratch/newtab-core/spec.md`（全文收口：快捷键、帮助对话框、可访问性、状态与提示、Testing Decisions）。

**What to build:** 快捷键的发现入口与整体收尾。按 `?` 或点侧栏底部「快捷键与说明」打开静态帮助对话框，列出全部快捷键和规则；补齐可访问性；统一 toast；写 README；冒烟断言覆盖全部快捷键；给用户一份在 Chrome 里手动验收的清单。最后对照 spec 做一次 `/code-review`。

**Blocked by:** 06 拼音搜索与按需加载、07 主题、视图与偏好

**Status:** done

- [x] `?`（Shift+/）打开帮助对话框；侧栏底部「快捷键与说明」按钮也打开；静态列出：`/`、`↑` `↓`、Enter、Ctrl/⌘+Enter / 中键、`[`、Esc、`?`，以及规则（只读、不联网、不可打开书签、新标签页焦点先在地址栏需先 Tab 或点击）
- [x] 页面级快捷键在输入框、文本域、可编辑区域、对话框内不生效（对话框自己处理）；Esc 关闭当前打开的菜单或对话框
- [x] 可访问性补齐：所有图标按钮有 `aria-label`；焦点样式可见；树 / 列表 / 对话框角色完整；Tab 顺序合理；搜索面板关闭后焦点回到触发的元素
- [x] toast 统一组件（文件夹被删除、结果已更新等），几秒后自动消失，不打断焦点
- [x] README：项目介绍、开发命令、手动加载步骤（UNC 路径）、冒烟说明、只读与隐私声明、对参考项目的致谢（MIT）
- [x] 冒烟断言覆盖 `/`、`[`、`?`、Esc 和帮助对话框内容；`npm test`、`npm run typecheck`、`npm run lint`、`npm run smoke` 全绿
- [x] 手动验收清单：把 spec 的 63 条 user story 转成可在 Chrome 里逐条勾选的检查项，放到 `.scratch/newtab-core/acceptance.md`
- [x] 对照 spec 与 `AGENTS.md` 编码标准做一次 `/code-review`，问题修完为止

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

**2026-12-29 code-review 修复（`27c9a5d` 之后）。** 两轴审查（Standards + Spec，固定点 `e5bc198`）确认的问题已修：

- **Standards 1（重复的模态脚手架与焦点归还）**：新增 `src/hooks/use-modal-dialog.ts`（打开状态、opener 捕获、关闭后焦点归还、同步 `valueRef`）供 `use-help-dialog` 与 `use-search-panel` 共用；新增 `src/ui/modal-dialog.tsx`（`showModal` / 卸载 `close` / 初始聚焦 / `onCancel` / 遮罩点击 / 可选 `canClose` 与 `onKeyDown`）供 `HelpDialog` 与 `SearchPanel` 共用。搜索面板的两个 IME 判定合并为一个可选事件参数的 `isImeProtected(event?)`，`canClose={() => !isImeProtected()}`。
- **Standards 2（重复的书签视图字段）**：新增 `src/ui/bookmark-view.ts` 的 `BookmarkViewProps` 与 `bookmarkViewOf(bookmark)`；`BookmarkCard`、`SearchResultRow`（extends）、`SiteIcon`（Pick）与 `BookmarkList` / `SearchPanel` 的映射统一使用它，`SearchRowData` 不再重复字段。
- **Standards 3（冒烟 UI 期望值收敛）**：`scripts/smoke/fixture.ts` 新增 `EXPECTED_PAGE_TITLE`、`EXPECTED_HTML_LANG`、`EXPECTED_THEME_VALUES`、`EXPECTED_THEME_MENU_LABEL`、`EXPECTED_VIEW_VALUES`、`EXPECTED_SIDEBAR_TOGGLE_LABELS`、`EXPECTED_HELP_CLOSE_LABEL`，`EXPECTED_GRID_COLUMNS` 增加 `collapsedWide`；`run.ts` 的 UI 期望值全部改从 fixture 导入（主题 data-theme / data-theme-value、视图值、侧栏开关文案、帮助关闭文案、页面标题与语言）。Manifest/CSP 与 `prefers-color-scheme` 系统契约仍留在 `run.ts`。
- **Standards 4（favicon 适配器位置与尺寸常量）**：`src/ui/favicon.ts` 移到 `src/platform/browser/favicon-cache.ts`（与 `platform/browser/theme.ts` 同层）；`src/platform/chrome/favicon.ts` 导出唯一 `FAVICON_SIZE = 32`，端点 URL、探针 / 画布与 `<img width/height>` 共用。纯函数 `fnv1a` 一并从 `src/ui/hash.ts` 移到 `src/domain/hash.ts`，避免 `platform/browser` 反向依赖 `ui`（`src/ui/avatar.ts` 同步改 import）。
- **Standards 5（断链图标）**：`GenericIcon` 的内联 SVG 抽到 `src/ui/icons.tsx` 的 `UnlinkIcon`（lucide `unlink`，ISC），`SiteIcon` 只留包裹 `span`。
- **Standards 6（`dismissMissing`）**：经编排确认后**保持普通函数**，不包 `useCallback`：`Toast` 已把 `onDismiss` 放进 ref，且 React Compiler 的 `react-hooks/preserve-manual-memoization` 对该依赖报 `Compilation Skipped` / `dependency may be modified later`；保持普通函数与 lint 零警告一致。
- **Standards 7（triage 文档）**：`docs/agents/triage-labels.md` 补上 issue `Status:` 行的 `in_progress` / `done` 两个生命周期状态映射说明。
- **Spec 8（网格最多 4 列）**：`style.css` 把 `.folder-header` 与 `.groups` 上限设为 `1540px`（5 列至少需要 `5×300+4×12 = 1548px`），`.content` 仍为 `1760px`；1280 展开 3 列、1760 展开 4 列保持；新增冒烟断言「1760 视口侧栏收起时仍为 4 列且不横向溢出」。spec 与 acceptance 第 17 条同步写明上限与「侧栏收起 / 更宽视口也不超过 4 列」。
- **Spec 9（侧栏展开按钮键盘冒泡）**：`SidebarRow` 的行 `onKeyDown` 忽略 `event.target !== event.currentTarget` 的事件，按钮上的 Enter / Space 只触发按钮自身折叠；新增冒烟断言（`ENTER_ACTIVATION_KEY` 带 `text: '\r'` 才会触发按钮原生 click；在「工具」展开箭头上按 Enter 展开子行且主视图仍停留在书签栏）。
- **Spec 10（外观菜单留在模态框后面）**：外观菜单改为受控（`App` 持有 `appearanceMenuOpen`，`Toolbar` / `AppearanceMenu` 收 `open` + `onOpenChange`）；`App` 的 `handleOpenSearch` / `toggleSidebar` / `handleOpenHelp` 在动作前关闭菜单；菜单被外部收起且焦点掉到 `body` 时把焦点还给触发按钮。新增冒烟断言：菜单打开时按 `?` 打开帮助、按 `[` 切换侧栏，菜单都先收起。`SearchPanel` / `HelpDialog` 共用 `ModalDialog` 后原有 Esc、遮罩、焦点行为不变。
- **Spec 11（骨架语义）**：`Skeleton` 去掉 `aria-hidden="true"`，改为 `role="status" aria-busy="true"` + 视觉隐藏文本「正在读取书签」，占位行标 `aria-hidden="true"`。
- **Spec 12（spec 文案回写实现事实）**：spec「同步协调器」改为 `urgentSeq` + `latestRead` 令牌与防抖重置语义；「网站图标」写明 `_favicon` 默认地球图标由 32×32 像素指纹识别、探针地址与失败回退首字母占位；「侧栏」写明单个扁平 `role="tree"` 容器包含所有根与子文件夹行；「拼音层 / 按需加载」写明以显示名为准，无标题书签的显示名「无标题」含汉字会进入拼音层并触发加载。
- **Spec 13（只有子文件夹时的空直属分组）**：保持现状，不跳过空直属组；spec「主视图」明确「第一组是当前文件夹的直属书签」，没有要求文件夹只有子文件夹时省略该组。验收清单同步把「两棵文件夹树」改为两个根文件夹的树形列出。

验证：`typecheck` / `lint` / `test`（12 个文件 128 项通过）/ `smoke`（129 项通过，0 项失败；较票 08 完成时 125 项新增 4 项：1760 收起网格 4 列、侧栏展开箭头上按 Enter 不冒泡导航、外观菜单遇 `?` 收起、外观菜单遇 `[` 收起）。截图仍写入 `.scratch/smoke/`（含 `newtab-help.png`）。
