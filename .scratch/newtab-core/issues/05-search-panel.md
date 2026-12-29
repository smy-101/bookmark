# 05: 搜索面板（标题 + 域名）

Spec: `.scratch/newtab-core/spec.md`（搜索引擎：索引、查询处理、排序、100 条上限；搜索面板：键盘、输入法保护、会话隔离；界面结构：工具栏）。

**What to build:** 按 `/` 或点工具栏搜索框打开浮动**搜索面板**，输入即搜全部**书签**的标题和域名（含端口），按相关性排序；`↑` `↓` 选择，Enter 在新标签页打开，Ctrl/⌘+Enter 或中键**后台打开**且面板不关，Esc 关闭。中文输入法选字时的回车不会误打开。拼音搜索在下一张票。

**Blocked by:** 03 网址策略、卡片与网站图标

**Status:** done

- [x] Seam 1 搜索引擎测试（基础层）：标题前缀 > 标题包含 > 域名前缀 > 域名包含；同等级按快照顺序；大小写不敏感；端口可搜（`8080`）；多个词（空格分隔）必须都命中、排序取最弱一词；结果最多 100 条并带截断标记；索引随快照重建；结果只携带书签 id
- [x] `/` 在页面级生效（焦点不在输入框时）并阻止默认行为；点击工具栏搜索框也打开面板；面板是原生 `<dialog>` 模态，打开即聚焦输入框，默认选中第一条，输入框用 `aria-activedescendant` 指向选中项
- [x] 输入即搜（每键同步计算，不做或只做极短防抖）；结果行 = 网站图标 + 标题 + 域名 + 所在文件夹路径标签；鼠标点击也能打开
- [x] `↑` `↓` 循环移动；Enter 通过导航适配器在新标签页打开并关闭面板；Ctrl/⌘+Enter 与中键后台打开、面板不关；Esc 或点击遮罩关闭并把焦点还给之前的元素
- [x] 状态栏：「找到 N 条结果」/「没有找到」/「仅显示前 100 条，请继续输入」，右侧显示快捷键提示
- [x] 输入法保护：`isComposing`、`keyCode === 229`、`compositionend` 之后 35 ms 内的 Enter / Esc 一律忽略
- [x] 会话隔离：每次打开面板递增会话号；打开前核对会话号与书签 id 仍存在于当前快照，过期请求不打开任何东西
- [x] 导航适配器只调用 `chrome.tabs.create`（不需要 `tabs` 权限）；lint 守卫扩展到 `chrome.tabs`（只允许导航适配器引用）
- [x] 冒烟：按 `/` 打开面板；`Input.insertText` 输入后结果数与夹具一致、首条为期望书签；Enter 后出现新标签页目标；`Input.imeSetComposition` 模拟中文组合期间按 Enter 不打开任何目标；Esc 关闭；截图
- [x] `npm test`、`npm run typecheck`、`npm run lint`、`npm run smoke` 全绿

## Comments

**2026-12-29 实现完成。** 模块：`src/search/search-index.ts`（基础层索引与查询、附加层接缝）、`src/search/open-target.ts`（打开前核对）、`src/platform/chrome/navigation.ts`（导航适配器）、`src/hooks/use-search-panel.ts`（打开/关闭、会话号、焦点归还、结果打开）、`src/hooks/use-page-shortcuts.ts`（页面级 `/`）、`src/ui/search-panel.tsx`（原生 `<dialog>` 模态）、`src/ui/search-result-row.tsx`、`src/ui/search-text.ts`、`src/ui/site-icon.tsx`（从卡片抽出，卡片与搜索结果共用图标逻辑）；改 `src/ui/toolbar.tsx`（搜索入口）、`src/ui/bookmark-card.tsx`、`src/ui/icons.tsx`、`src/domain/navigation.ts`（加 `folderPath`）、`entrypoints/newtab/App.tsx`、`entrypoints/newtab/style.css`、`eslint.config.mjs`；测试 `tests/search-index.test.ts`、`tests/open-target.test.ts`，扩 `tests/readonly-guard.test.ts`、`tests/navigation.test.ts`；冒烟改 `scripts/smoke/fixture.ts`、`scripts/smoke/run.ts`。

验证：`typecheck` / `lint` / `test`（101 项：快照 14、当前文件夹 5、导航 13、last-folder 3、协调器 8、网址 10、搜索引擎 11、打开前核对 6、只读与导航守卫 31）/ `smoke`（83 项，含票 01–05）全绿；冒烟截图 `.scratch/smoke/newtab-search.png`。

给后续票的事实：

- **搜索引擎接缝（票 06 用）**：`buildSearchIndex(snapshot, layers = [])` 返回 `{ revision, search(query) }`；`search` 返回 `{ ids, truncated }`（只携带书签 id 与截断标记，界面按 id 再查快照）。`SearchLayer = { match(bookmarkId, term): number | null }` 是票 06 拼音层的挂载点：`term` 已 trim + 小写，命中返回等级数字（越大越弱），`SEARCH_RANK` 为 `titlePrefix: 0 / titleContains: 1 / hostPrefix: 2 / hostContains: 3 / pinyin: 4`；每词在基础层与所有 layer 间取最小等级，整体取最弱词的等级，同等级按快照前序，上限 `SEARCH_RESULT_LIMIT = 100`。基础层字段：`title` 是 `displayName.toLowerCase()`（无标题书签是「无标题」），`host` 是 `classification.displayHost.toLowerCase()`（含非默认端口；不可打开书签是显示地址，带密码地址不会上屏）。App 里 `useMemo(() => buildSearchIndex(snapshot), [snapshot])` 随快照提交重建；06 可在同一 `snapshot` 上用带 layer 的 `buildSearchIndex` 追加拼音层，按 revision + layer 缓存即可满足「同一 revision 只构建一次」。
- **不可打开书签在搜索里**：整份索引包含全部书签（按标题/显示地址可搜到，行是禁用样式 + `title=原因` + `.search-result__reason`），但 `resolveOpenTarget(snapshot, currentSession, { session, bookmarkId })` 会在打开前拒绝（会话号不是当前会话、面板已关、书签 id 不存在、不可打开书签，任一都返回 null）。`useSearchPanel.openResult` 是唯一调用导航适配器的地方；票 06 的 Enter 保持走它，没有选中项就不调用。
- **搜索面板 DOM 契约**：对话框 `dialog.search-panel[open]`（`showModal()` 模态，`aria-labelledby="search-panel-title"`，隐藏 `h2#search-panel-title` 文本「搜索书签」）；输入框 `input.search-panel__input`（`role="combobox"`、`aria-controls="search-results"`、`aria-activedescendant` 指向选中项行 id `search-option-<bookmarkId>`，无选中项或无结果时不设）；结果列表 `ul#search-results[role="listbox"]`，行 `li.search-result[role="option"][data-bookmark-id][aria-selected]`（选中加 `.search-result--selected`，禁用加 `.search-result--disabled` + `aria-disabled` + `title`），行内 `.search-result__favicon` / `.search-result__avatar[data-hue=0..7]` / `.search-result__generic`、`.search-result__text > .search-result__title + .search-result__host`、`.search-result__path`（根到父文件夹用 ` / ` 连接）；状态栏 `footer.search-panel__status > .search-panel__status-text[role=status]` + `.search-panel__hints`。工具栏入口 `button.toolbar__search`（`aria-haspopup="dialog"`、`aria-keyshortcuts="/"`，内含 `.toolbar__search-icon`、`.toolbar__search-placeholder` 精确文案「搜索书签、拼音、域名…」、`kbd` 是 `/`）。
- **面板行为**：输入即搜（`useMemo` 同步算，无防抖）；`↑` `↓` 循环移动并滚动选中行到可见；Enter 前台打开并关面板；Ctrl/⌘+Enter 和中键后台打开、面板不关；鼠标左键点击结果前台打开并关面板；Esc / `onCancel` / 点遮罩关闭；关闭后 `useSearchPanel` 的 effect 把焦点还给打开前的元素（冒烟验证回到 `.toolbar__search`）。输入法保护在 `handleKeyDown` 与 `onCancel` 都拦（`nativeEvent.isComposing`、`keyCode === 229`、`compositionend` 后 35 ms 内，外加从 `compositionstart` 起的 ref 状态兜底）；组合期间 Esc 会 `preventDefault` 且不关 dialog。空查询状态栏是「找到 0 条结果」，非空无结果是「没有找到」，截断是「仅显示前 100 条，请继续输入」。票 06 在状态栏最前面加「拼音索引加载中…」优先级即可。
- **输入法 CDP 经验**：`Input.imeSetComposition({ text: 'git', selectionStart: 3, selectionEnd: 3 })` 会触发 React 的 `onCompositionStart`/`onChange`，输入框值变成 `git`、基础层结果照常出现（所以能真正验证组合期间 Enter 不会打开）；卸载组合用 `Input.imeSetComposition({ text: '', selectionStart: 0, selectionEnd: 0 })`，之后等 ≥ 35 ms 再按 Esc 才会关闭面板。
- **导航适配器与守卫**：`src/platform/chrome/navigation.ts` 的 `openInNewTab(url, { active })` 只调用 `chrome.tabs.create`（不请求 `tabs` 权限，权限仍是三项）。`eslint.config.mjs` 全局禁止 `chrome.tabs`（含 `globalThis.chrome.tabs` 与 `chrome.tabs.Tab` 类型），仅对导航适配器放行并用 `TAB_FORBIDDEN_PROPERTIES` 禁止除 `create` 以外的 tabs 方法与事件；书签适配器也一并禁止 `chrome.tabs`，导航适配器仍禁止 `chrome.bookmarks`；`tests/readonly-guard.test.ts` 用真实 ESLint 配置证明。
- **冒烟新增辅助与断言**：`fixture.ts` 加 `EXPECTED_SEARCH_PLACEHOLDER`、`EXPECTED_SEARCH_QUERY = 'git'`、`EXPECTED_SEARCH_NO_MATCH_QUERY`、`EXPECTED_SEARCH_RESULTS`（GitHub 路径「书签栏 / 工具」在前，内网 GitLab 路径「书签栏 / 工作」在后，顺序验证标题前缀 > 标题包含）、`EXPECTED_SEARCH_STATUS`、`EXPECTED_SEARCH_SHORTCUT_KEYS`。`run.ts` 加 `SEARCH_PANEL_EXPRESSION`（探测对话框/输入框/结果行/状态栏/aria-activedescendant/`:modal`）、`pressKey`、`pageTargets`、`Target.setDiscoverTargets` 事件记录目标 URL 的 `waitForNewTarget`（即使新标签页随后加载失败也能确认打开目标）、`waitForSearchPanel` / `waitForSearchPanelClosed`；`clickExpression` 增加可选 `button`（中键验证用）。冒烟覆盖：工具栏入口文案与 `/` 打开、模态 + 聚焦 + aria-labelledby、`Input.insertText` 结果与行字段、默认选择与 `aria-activedescendant`、状态栏与快捷键提示、↑↓ 循环、Ctrl+Enter 后台打开且面板不关、Enter 打开第二条并关面板、工具栏点击打开、Esc 关闭并归还焦点、IME 组合期间 Enter/Esc 被忽略与 35 ms 后 Esc 恢复、中键后台打开、鼠标点击打开、无结果状态「没有找到」、点遮罩关闭；截图 `newtab-search.png`。
- **额外小改动**：卡片图标逻辑抽到 `src/ui/site-icon.tsx`，卡片 DOM 类名契约未变（`.card__favicon` / `.card__avatar` / `.card__generic`）；`src/domain/navigation.ts` 加 `folderPath(snapshot, folderId)`（搜索结果路径标签用，有 Seam 1 测试）。
