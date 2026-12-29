# 06: 拼音搜索与按需加载

Spec: `.scratch/newtab-core/spec.md`（搜索引擎：拼音层、拼音匹配规则、按需加载）。

**What to build:** 在搜索面板里不用切输入法就能用**拼音搜索**中文标题：全拼 `xiaohongshu`、首字母 `xhs`、混输 `xiaohs` 都能找到「小红书」。拼音库 `pinyin-pro` 只在出现搜索意图时按需加载，书签标题没有汉字就完全不加载；加载中面板有提示，就绪后结果自动刷新。

**Blocked by:** 05 搜索面板（标题 + 域名）

**Status:** done

- [x] Seam 1 拼音序列测试：汉字 → 默认读音的无声调音节；英文字母保留自身；数字、空格、标点、符号丢弃；用真 `pinyin-pro`
- [x] Seam 1 拼音匹配测试：`xiaohongshu` / `xhs` / `xiaohs` → 「小红书」；`txyapi` → 「腾讯云 API 文档」；`bz` → 「B站」；非纯字母查询不走拼音层；纯英文标题不进拼音层；匹配只从标题开头起算；拼音等级排在域名包含之后，同等级按快照顺序
- [x] 拼音层在拼音库就绪后追加到索引；同一 revision 只构建一次（Seam 1 断言）
- [x] 按需加载：悬停或聚焦工具栏搜索框、按 `/`、打开面板时触发；全部标题没有汉字时状态为 not-needed 且不加载；状态对外是 idle / loading / ready / failed；加载失败不影响基础层搜索
- [x] 构建产物里 `pinyin-pro` 是独立 chunk，首屏脚本不包含它
- [x] 状态栏在加载中显示「拼音索引加载中…」，就绪后自动重跑当前查询并更新结果；Enter 的行为始终是"打开当前选中项"，没有选中项就什么都不做
- [x] 冒烟：页面空闲 5 秒不加载拼音 chunk（用 `performance.getEntriesByType('resource')` 断言）；按 `/` 后加载；输入 `xhs` 后出现「小红书」；输入 `xiaohs` 同样；截图
- [x] `npm test`、`npm run typecheck`、`npm run lint`、`npm run smoke` 全绿

## Comments

**2026-12-29 实现完成。** 模块：`src/search/han.ts`（`containsHan`，`\p{Script=Han}`，拼音层与加载判断共用）、`src/search/pinyin.ts`（`toPinyinUnits` 拼音序列、`createPinyinLayer` 拼音匹配层；全仓库唯一静态引用 `pinyin-pro` 的地方，且只被动态 import）、`src/search/pinyin-controller.ts`（`createPinyinController`：`idle / loading / ready / failed / not-needed` 状态机、同一 revision 只构建一次拼音层、默认 loader 动态 `import('./pinyin')`）、`src/hooks/use-pinyin-search.ts`（`usePinyinIndex` 订阅控制器）；改 `entrypoints/newtab/App.tsx`（模块级 `pinyinController`、拼音层仅在 `pinyin.revision === snapshot.revision` 时传给 `buildSearchIndex`、`handleOpenSearch` 打开面板前调 `requestLoad()`、工具栏传 `onSearchIntent`）、`src/ui/toolbar.tsx`（`onPointerEnter` / `onFocus` 触发搜索意图）、`src/ui/search-panel.tsx`（`pinyinStatus` prop，状态栏 `loading` 优先显示「拼音索引加载中…」）、`src/ui/search-text.ts`（`PINYIN_LOADING_TEXT`）；测试 `tests/pinyin.test.ts`、`tests/pinyin-controller.test.ts`；冒烟改 `scripts/smoke/fixture.ts`、`scripts/smoke/run.ts`。ESLint / 约束未改（没有新增 `chrome.*` 或权限）。

验证：`typecheck` / `lint` / `test`（11 个文件 120 项通过，新增 19 项：`pinyin.test.ts` 13 项、`pinyin-controller.test.ts` 6 项）/ `smoke`（95 项通过，含票 01–06；本次新增 12 项：拼音 chunk 构建产物 4、空闲 5 秒 1、拼音搜索与按需加载 7）全绿；冒烟截图 `.scratch/smoke/newtab-pinyin-search.png`。

给后续票（07 / 08）的事实：

- **拼音索引接缝**：`createPinyinController(loader?)` 返回 `{ subscribe, getState, setSnapshot, requestLoad }`，`getState()` 为 `{ status, revision, layer }`；`status` 五态 `idle / loading / ready / failed / not-needed`，`layer` 仅在 `ready` 且对应当前 `revision` 时非空。`App.tsx` 里 `pinyinController` 是模块级单例，`usePinyinIndex(pinyinController, snapshot)` 在快照变化时喂给控制器；`searchIndex = useMemo(() => buildSearchIndex(snapshot, layer ? [layer] : []), [snapshot, pinyinLayer])`，其中 `pinyinLayer` 先核对 `pinyin.revision === snapshot.revision`，避免快照更新瞬间用旧层。拼音层变更会让 `index` 换新引用，`SearchPanel` 的 `searchResult` `useMemo` 自动重跑当前查询并刷新结果（选中位置会 clamp 到第 0 条）。07 加主题 / 视图偏好时不要改写或复制这个控制器；08 的帮助对话框不要触发 `requestLoad()`。
- **搜索意图触发点**：`/`（`usePageShortcuts(handleOpenSearch)`）与工具栏点击都走 `handleOpenSearch`（先 `pinyinController.requestLoad()` 再 `openPanel()`）；工具栏按钮的 `onPointerEnter` / `onFocus` 走 `onSearchIntent={pinyinController.requestLoad}`。这三个回调引用稳定（控制器方法闭包 + `useCallback`），不会破坏 `Toolbar` 的 `memo`。07 往工具栏加视图切换按钮时，别把搜索入口的 `onFocus` / `onPointerEnter` 或 `onClick` 弄丢；只有搜索意图才加载拼音库。
- **状态栏与 Enter 契约**：`footer.search-panel__status > .search-panel__status-text[role=status]` 的优先级现在是 `pinyinStatus === 'loading'`（「拼音索引加载中…」）> 空查询（「找到 0 条结果」）> 无结果（「没有找到」）> 截断（「仅显示前 100 条，请继续输入」）> 「找到 N 条结果」。拼音加载中基础层结果照常显示；结果为空时 `aria-activedescendant` 不设，Enter 在 `SearchPanel.handleKeyDown` 里 `selectedId === null` 时直接返回（不调用 `onOpenResult`，也不关面板）；结果就绪出现后默认选中第一条，Enter 走原有 `openResult`（会话号 + 快照核对不变）。08 补帮助对话框 / toast 时保持这个优先级和 Enter 行为。
- **拼音匹配口径**：`toPinyinUnits` 用 `pinyin(title, { toneType: 'none', type: 'all' })`：`isZh` 项取 `item.pinyin` 小写作为音节，非汉字只保留 ASCII 英文字母（`/^[A-Za-z]$/`）逐个作为字母单元，数字 / 空格 / 标点 / 符号丢弃；`createPinyinLayer` 只收 `containsHan(displayName)` 的书签（纯英文标题不进拼音层；无标题书签的显示名「无标题」含汉字，会进拼音层并触发加载），`match` 只接受 `/^[a-z]+$/`（数字 / 标点 / 中文查询直接跳过拼音层），前缀匹配：音节可完整拼出或只取首字母，英文字母必须精确相等；命中等级 `SEARCH_RANK.pinyin = 4`（排在 `hostContains = 3` 之后），同等级按快照前序。
- **构建产物事实**：`npm run build` 输出 `chunks/newtab-<hash>.js`（约 246 kB）与独立的 `chunks/pinyin-<hash>.js`（约 288 kB）；`newtab.html` 只引用入口 JS 与 `assets/newtab-*.css`；入口 JS 里只有动态 import 引用 `./pinyin-<hash>.js`，不含 pinyin-pro 的数据结构标记（`polyphonic` / `inZhRange` / `finalHead`）。不要在首屏路径里静态 import `src/search/pinyin.ts` 或 `pinyin-pro`（需要类型就用 `import type`，会被擦除）；改构建配置或新增动态 chunk 后，冒烟 `assertPinyinChunkBuild` 的 `pinyinChunkPaths` 仍按 `chunks/pinyin-*.js` 识别。
- **冒烟新增辅助与关键 CDP 事实**：`fixture.ts` 新增 `EXPECTED_SEARCH_STATUS.emptyQuery = '找到 0 条结果'`、`EXPECTED_PINYIN_LOADING_TEXT`、`EXPECTED_PINYIN_QUERIES`（`xhs` / `xiaohs`）、`EXPECTED_PINYIN_RESULT`（小红书 / xiaohongshu.com / 书签栏 / 原地址）、`EXPECTED_PINYIN_COUNT_STATUS`。`run.ts` 新增 `parseHtmlJsAssets`、`readExtFile`、`pinyinChunkPaths`、`assertPinyinChunkBuild(checks)`（在 `main()` 里启动 Edge 前调用，返回 `pinyinChunks` 传给 `driveNewtab`）、`RESOURCE_URLS_EXPRESSION`、`OBSERVE_STATUS_EXPRESSION` / `STOP_OBSERVE_STATUS_EXPRESSION`（用 `MutationObserver` 记录状态栏文本变化，验证加载中提示确实上屏）、`isPinyinResource`、`readResourceUrls`、`waitForNetworkUrl`、`assertPinyinIdle`（在页面首次加载完成、任何搜索交互之前 sleep 5 秒）、`assertPinyinSearch`（调用顺序在 `assertSidebarNavigation` 之后、`assertSearchPanel` 之前）。**重要实测事实**：Edge 159 的扩展页里 `performance.getEntriesByType('resource')` **不记录模块脚本（`chunks/*.js`）**——首次加载为空数组，`Page.reload` 后只出现 `_favicon` 图片条目；因此冒烟仍按票用 `performance.getEntriesByType('resource')` 断言没有任何拼音资源，同时用已收集的 CDP `Network.requestWillBeSent`（`collector.events.requests`）交叉验证：空闲 5 秒没有任何 `chunks/pinyin-*.js` 请求，按 `/` 后才出现该请求。后续票若要断言 chunk / 资源加载，别只依赖 `performance.getEntriesByType('resource')`，用 `collector.events.requests` 或构建产物断言更可靠。
- **输入法 / 搜索冒烟顺序**：票 06 冒烟在票 05 搜索面板断言之前跑：先记录状态栏文本变化并验证加载中提示，再依次输入 `xhs`（截图 `newtab-pinyin-search.png`）和 `xiaohs`（用 `input.select()` + `Input.insertText` 替换查询），最后用一个无结果查询验证无选中项时 Enter 不打开新标签页、面板不关，Esc 关闭面板，把干净状态留给票 05 的搜索面板断言。票 05 的 `git` 查询在拼音层就绪后仍恰好命中 2 条（拼音层没有额外命中）。
- **与 07 / 08 的边界**：07 的主题 / 视图 / 侧栏偏好与 08 的帮助 / toast 不改动 `src/search/*` 与 `pinyin-pro` 的加载边界；搜索面板样式若随深浅主题调整，保持状态栏 DOM 类名与 `role=status` 不变（冒烟与票 05 断言依赖）。
