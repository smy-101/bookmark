# 04: 侧栏文件夹树、导航与分组

Spec: `.scratch/newtab-core/spec.md`（界面结构：侧栏、主视图、分组、芯片、面包屑；当前文件夹解析；快捷键）。

**What to build:** 完整的浏览导航。左侧**侧栏**列出每个根**文件夹**的树，点一行就切换**当前文件夹**；**主视图**头部有标题和面包屑，正文按**分组**排开：当前文件夹的直属书签是第一组，每个子文件夹各一个分组（可折叠、带直属书签数），更深的子文件夹以芯片展示（带共含书签数，点击进入）。新标签页回到上次浏览的文件夹；它被删除时回退到书签栏并提示。宽屏自动增加列数。

**Blocked by:** 03 网址策略、卡片与网站图标

**Status:** done

- [x] 侧栏：每个根文件夹一棵树（书签栏、其他书签；移动设备书签非空才显示）；行 = 文件夹图标 + 显示名 + 展开箭头（有子文件夹时）；展开集合只在内存，当前文件夹的祖先自动展开、离开后收回；当前文件夹高亮（`aria-current`）并滚动到可见；`role="tree"` / `treeitem`
- [x] 点行切换当前文件夹，并把该文件夹写入 `localStorage` 作为上次浏览的文件夹；新标签页打开时回到它；被删除时回退到书签栏 + toast「该文件夹已被删除」（回退逻辑有 Seam 1 测试，复用 02 的解析函数）
- [x] 工具栏侧栏开关按钮可用（本票只做内存态，持久化和 `[` 键在 07）；收起时侧栏 `inert`，主视图占满
- [x] 主视图头部：当前文件夹图标 + 显示名 + 面包屑（祖先可点，点击进入该文件夹）
- [x] 分组：第一组是当前文件夹的直属书签（分组头为当前文件夹名）；之后每个子文件夹按 Chrome 顺序一个分组，分组头 = 文件夹图标、名称、直属书签数、折叠按钮；默认展开，折叠状态只在内存；分组体 = 直属书签卡片 + 更深一层子文件夹的芯片（图标、名称、共含书签数，点击进入）
- [x] 空文件夹显示「这个文件夹是空的」；全部书签顺序与 Chrome 一致
- [x] 网格：内容区最大宽 1760 px，`auto-fill` + 最小 300 px 自适应；1280 宽约 3 列、1760 宽约 6 列；200% 缩放不溢出
- [x] 侧栏行与分组用 `memo`；切换文件夹不重渲染无关部分
- [x] 冒烟：断言侧栏根数、分组数 = 1 + 子文件夹数、芯片文案含数量、面包屑；通过 CDP 点击侧栏行后主视图标题变化；删除当前文件夹后回退到书签栏；截图（浅色）
- [x] `npm test`、`npm run typecheck`、`npm run lint`、`npm run smoke` 全绿

## Comments

**2026-12-30 实现完成。** 模块：`src/domain/navigation.ts`（侧栏根 / 扁平树行 / 分组 / 芯片 / 空文件夹）、`src/platform/browser/last-folder.ts`（加 `writeLastFolderId`）、`src/hooks/use-current-folder.ts`（切换 + 持久化 + 丢失提示）、`src/ui/sidebar.tsx` + `sidebar-row.tsx` + `toolbar.tsx` + `group.tsx` + `toast.tsx` + `icons.tsx`、`src/ui/main-view.tsx`（头部 / 面包屑 / 分组）、`entrypoints/newtab/App.tsx`（布局）、`entrypoints/newtab/style.css`。

验证：`typecheck` / `lint` / `test`（66 项：快照 14、当前文件夹 5、导航 11、last-folder 3、协调器 8、网址 9、只读守卫 15）/ `smoke`（66 项，含票 02/03/04）全绿。

给后续票的事实：

- **DOM 契约**：侧栏是 `aside.sidebar > .sidebar__tree[role="tree"]`，行是扁平的 `[role="treeitem"][data-folder-id][aria-level][data-depth]`（当前行 `aria-current="true"`，有子文件夹才有 `aria-expanded`），行内 `.tree-row__name`、`button.tree-row__toggle`（无子文件夹时是同 class 的 `span`，visibility hidden）。主视图头部 `.folder-header` > `.folder-header__title`（`FolderIcon` + `h1`）+ `nav.breadcrumbs`（`.breadcrumbs__list > .breadcrumbs__item`，祖先为 `button.breadcrumbs__link`，当前项为 `span.breadcrumbs__current[aria-current="page"]`，分隔符用 CSS `::before` 不进 textContent）。正文 `.groups > section.group[data-kind="direct"|"folder"][data-folder-id]` > `.group__header`（`.group__icon`、`h2.group__title`、`.group__count`、`button.group__toggle`）+ `.group__body`（`ul.cards[role="list"]` + `.chips > button.chip[data-folder-id]`，芯片有 `.chip__name` / `.chip__count` 和含数量的 `aria-label`）。工具栏 `button.toolbar__sidebar-toggle`；toast `.toast[role="status"]`。
- **侧栏展开集合**：生效集合 = 用户手动展开集合 ∪ 当前文件夹的祖先（派生，不用 effect）。祖先自动展开、离开后自然收回；用户无法折叠当前文件夹的祖先（否则当前行会消失）。行是扁平列表，`memo` 的 `SidebarRow` 只收原始类型 props + 稳定回调，切换文件夹时只有 `current` / `expanded` 变了的行重渲染。
- **当前文件夹**：`useCurrentFolder` 返回 `{ folder, missingFolderId, selectFolder, dismissMissing }`。切换时 `writeLastFolderId` 写 `bookmark-newtab.last-folder`；被删除时不写 localStorage（只在用户主动切换时写），只报 `missingFolderId` 弹 4 秒 toast；同一 id 的提示只弹一次（`dismissedMissingId`）。
- **分组折叠**：状态在 `MainView` 的 `collapsedGroups`（按文件夹 id，含直属组；只在内存、默认展开）。`FolderGroupSection` 收 `snapshot`（引用稳定）+ `folderId` + `isDirect` + `collapsed` + 稳定回调，`memo` 生效。直属组分组的芯片为空，只有一个子文件夹都没有、也没有直属书签的文件夹才显示「这个文件夹是空的」（`isEmptyFolder`）。
- **网格**：`.content` `max-width: 1760px`、padding 24/32；`.cards` `repeat(auto-fill, minmax(300px, 1fr))`、gap 12。左侧栏 260px，所以 1280 视口下内容区 956px → 3 列，1760 视口下内容区 1436px → 4 列。ticket 里「1760 宽约 6 列」与「内容区最大宽 1760px + 最小 300px」算不出来（6 列至少要 280px 以下的最小宽）；冒烟断言的是 1280 下 3 列、变宽列数增加、200% 缩放（CSS 视口 640）不横向溢出；容差是否回写 spec 由用户定。
- **冒烟改动**：`CARD_EXPRESSION` 现在只取直属分组 `.group[data-kind="direct"] ul[role="list"] > li`（否则子文件夹分组的卡片会混进票 02/03 的断言）。图标请求期望换成 `EXPECTED_BAR_VIEW_CARDS`（书签栏视图里渲染出来的 7 个可打开书签 + 1 个探针）。夹具新增票 04 的期望值常量。删除当前文件夹的回退用例用 `chrome.bookmarks.create` 建一个临时空文件夹（顺带验证空文件夹文案），不破坏夹具里的「工作」；刷新持久化用例用 `window.__smokeReloadMarker` 证明真的重新加载过。
- **`.page` 样式移除**：页面布局改为 `.app`（侧栏 + `.main`），`.content` 承载最大宽 1760。票 07 设 `data-theme` 时 `color-scheme` 记得一起切；首帧主题脚本还没加，`entrypoints/newtab/index.html` 目前只有 `<title>` 和 `main.tsx` 挂载脚本，07 要自己加外部脚本（CSP 禁内联）。

**2026-12-30 code-review 修复（`3f45b0a` 之后）。** 两轴审查无硬性违规，以下判断性意见已改：

- 芯片投影收敛到 `folderChips`（`src/domain/navigation.ts`），`FolderGroupSection` 直接用它，不再另写一份；`FolderGroup.isDirect` 改成 `kind: 'direct' | 'folder'`，DOM `data-kind` 与折叠键共用这个概念。
- 分组折叠键改成 `kind:folderId`：在书签栏折叠「工具」组后再进入「工具」，它的直属书签组不会因为同一个 folderId 而继承折叠状态。
- 祖先行强制展开，不再渲染可点但无效的折叠按钮（`SidebarRow` 的 `lockedOpen`，箭头改静态 span，键盘 ArrowLeft/Right 也跳过）。
- 侧栏展开集合去掉 NUL 拼接 key，直接 memo 祖先 id 数组；滚动副作用只依赖 `collapsed` / `currentFolderId`，快照提交时不再把侧栏拽回当前行。`SidebarRow` 缩进档位封顶 10（`aria-level` 仍报真实深度），`style.css` 补了 `data-depth` 9/10。
- 工具栏侧栏开关去掉多余的 `aria-pressed`（动态 `aria-label` 已表达状态）；折叠的分组不再输出指向已卸载节点的 `aria-controls`。
- `Toast` 的计时只跟 `message` 走（`onDismiss` 放 ref），父组件重渲染不会重置 4 秒计时。
- 冒烟夹具的文件夹名收敛到 `fixture.ts` 的 `FIXTURE_FOLDER_NAMES`，`run.ts` 的点击与期望都引用它。
- 未改：网格「1760 宽约 6 列」与「内容区最大宽 1760 + 最小 300」算不出来（冒烟断言 1280 下 3 列、变宽列数增加、200% 不溢出），是否回写 spec 留给用户定；侧栏行都 `tabIndex=0` 且支持 Enter/Space/方向键（票没要求但保留可用键盘）；`icons.tsx` 里 svg 属性重复（很小）。
