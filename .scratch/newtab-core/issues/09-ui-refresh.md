# 09: 界面改版（素墨 · 安静工具）

Spec: `.scratch/newtab-core/spec.md`（本票改写其中「界面结构」「搜索引擎」「搜索面板」「可访问性」四节的表述）；审查报告与依据见仓库根的 `AUDIT.md`。

**What to build:** 按主人拍板的方向 A「素墨 · 安静工具」落地整份审查清单：先修基准字号与字体栈（P0），再做响应式抽屉、真·列表视图、状态态与搜索面板（P1），然后简化信息架构并补可达性（P2），最后落令牌与视觉（P3）和品牌细节（P4）。每阶段一个 commit，全程守住纯 CSS + CSS 变量、不引 UI 库、不加壁纸、不联网、不新增权限，BEM 类名与冒烟 DOM 契约同步维护。

**Blocked by:** 08 快捷键帮助与收尾

**Status:** in_progress

- [x] Phase 0：`body` 显式基准字号与字体栈；文字角色显式字号（卡片标题 15px / 500）；卡片 `title` 与两行省略；`prefers-reduced-motion`；树展开箭头命中区 24×24；骨架与真实布局同形；冒烟加字号断言
- [x] Phase 1：响应式断点与 ≤900px 侧栏抽屉（320px 宽零横向滚动）；列表视图改紧凑多列；空态 / 错误态 / 骨架重做；搜索面板（不可打开书签排后并显示原因、键盘跳过、命中高亮、无结果空态、提示改 `kbd`）
- [ ] Phase 2：分组头整行可点进入文件夹；直属书签组不渲染同名分组头；面包屑只留祖先、当前项即 H1；空的子文件夹显示为芯片；`<main>` 与跳转链接；侧栏树 roving tabindex 与 ↑↓ / Home / End、`role="group"`；对话框正文可聚焦滚动、Tab 循环、初始焦点；芯片 ≥ 32px、视图按钮 ≥ 32px；品牌行改为「文件夹」标题行
- [ ] Phase 3：A 方向令牌与卡片 / 分组 / 侧栏 / 图标块视觉（卡片去描边，悬停 = 1px 焦点色描边 + 标题下划线；分组间留白 + 1px 细线；侧栏与主区同底 + 1px 分界；圆角三档、嵌套半径；首字母色块 40px；网站图标放进统一图标块）
- [ ] Phase 4：图标与强调色统一为 `#0969DA`；spec / GLOSSARY / README / 手动验收清单同步；`IMPLEMENTATION.md` 记录与审查报告的差异与未能验证的点

## Comments

**2026-12-30 Phase 0 完成。** `entrypoints/newtab/style.css`：`body` 显式 `font-size: 100%` 与系统字体栈（原来写在 `:root` 上，被浏览器注入的 `body{font-size:75%;font-family:…}` 覆盖），`.card__title` 显式 15px / 500、最多两行省略，`.tree-row__toggle` 命中区 24×24（行高 31 → 32px），补 `prefers-reduced-motion`；`src/ui/bookmark-card.tsx` 可打开书签的链接加 `title`（完整标题；`li` 上的 `title` 仍只属于不可打开书签的原因，冒烟契约不变）；`src/ui/main-view.tsx` / `sidebar.tsx` 的骨架改成与真实布局同形（主视图 `.cards` 网格里 9 张占位卡片、侧栏 4 行占位）。冒烟新增「票 09」两组断言：根元素与 body 计算字号都是 16px、卡片标题 15px > 域名 13px、body 字体栈以 `system-ui` 开头；读取中骨架 9 张 / 3 列 / 侧栏 4 行且列宽、行高与加载后一致（用 `Page.addScriptToEvaluateOnNewDocument` 让首次读取永不返回来停在骨架态）。验证：typecheck / lint / test（128 项）/ smoke（134 项通过，0 失败）。

**2026-12-30 Phase 1 完成。** 响应式：`src/platform/browser/media-query.ts` + `src/hooks/use-media-query.ts` 订阅断点，`src/hooks/use-sidebar-drawer.ts` 管抽屉开关（不写偏好，视口跨断点自动失效），`src/ui/layout.ts` 的 `SIDEBAR_DRAWER_QUERY` 与 `style.css` 的 `@media (max-width: 900px)` 成对；≤1100 侧栏 220px、≤900 侧栏变抽屉（遮罩、主视图 inert、`role="dialog"`、打开时焦点进当前文件夹行、Esc / 遮罩 / 选完文件夹 / 再按 `[` 都关抽屉并经 `flushSync` 后把焦点还给工具栏开关）、≤640 搜索入口只留图标、H1 20px、边距 16px。列表视图：`.groups--list .cards` 改成 `auto-fill minmax(280px)` 多列、单行 40px（图标 24px、标题与域名同一行、域名靠右）、行间 1px 细线、卡片无框。状态态：空书签库 / 空文件夹改成「图标 + 标题 + 一句怎么做」（`.empty__title` 仍是「这个文件夹是空的」/ 原「暂无书签，先在 Chrome 里添加一些吧」改为「还没有书签」+ 提示），错误态改成人话 + 强调色「重试」主按钮 + 可折叠的「详情」，不可打开书签卡片的原因直接写在域名那一行（`.card__reason` 不再 `visually-hidden`，通用图标从断链换成 `ban`）。搜索：`search-index.ts` 排序改为可打开书签一律在前（同组内仍按等级 + 快照顺序）并新增 `terms()`；`pinyin.ts` 的匹配函数改成返回用掉的单元数，新增 `titlePrefixLength`；新增纯逻辑 `src/search/highlight.ts`（`highlightRanges` / `splitByRanges`）；面板里不可打开结果排在后面、方向键只循环可打开结果、行内显示原因、标题 / 域名命中片段包 `<mark>`（焦点色加粗）、没有结果时正文显示「没有找到「xx」」+ 建议、底部提示改成 `kbd` 样式、加载中在输入框右侧显示小转圈（状态栏文案不变）；状态栏在有不可打开结果时写「其中 N 条不可打开」/「都不可打开」；`use-modal-dialog` 关闭时不会把焦点还给 inert 里的元素。新增单测：`tests/search-index.test.ts`（可打开在前、拆词）、`tests/pinyin.test.ts`（前缀长度）、`tests/highlight.test.ts`（切片与合并）。冒烟：票 09 搜索面板（`<mark>`、混合查询排序与跳过、全不可打开、无结果空态、行内原因）、票 09 响应式（901 宽屏 / 900 抽屉、按钮 / `[` / Esc 焦点归还、抽屉选文件夹不写偏好、320 起各宽度零横向滚动），列表视图断言从「单列 flex」改为「网格 ≥2 列、行高 ≤44px」。验证：typecheck / lint / test（137 项）/ smoke（150 项通过，0 失败）。
