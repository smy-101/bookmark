# 实施记录：票 09 界面改版（方向 A「素墨 · 安静工具」）

对应审查报告 `AUDIT.md`、票 `.scratch/newtab-core/issues/09-ui-refresh.md`、spec `.scratch/newtab-core/spec.md`。
分支 `smy-101/bm-ui-audit`，未 push。

## 提交（每阶段一个 commit）

| 阶段 | commit | 内容 |
|---|---|---|
| 报告与票 | `a7751f1` | 提交 `AUDIT.md` 与票 09 |
| Phase 0 | `be74387` | `body` 显式基准字号与字体栈、卡片标题 15px/500 两行省略、卡片 `title`、`prefers-reduced-motion`、树箭头命中区 24×24、同形骨架、冒烟字号与骨架断言 |
| Phase 1 | `20aee95` | 响应式断点与 ≤900px 侧栏抽屉、紧凑多列列表、空态 / 错误态 / 骨架重做、搜索面板（不可打开排后并跳过、行内原因、`<mark>` 命中高亮、无结果空态、`kbd` 提示、加载转圈） |
| Phase 2 | `da70282` | 分组头整行进文件夹、直属组去头、面包屑只留祖先（H1 即路径尾项）、空子文件夹芯片、`<main>` + 跳转链接、树 roving tabindex / `role="group"` / ↑↓ Home End → ←、对话框正文聚焦与 Tab 循环、芯片与视图按钮 ≥ 32px、「文件夹」标题行 |
| Phase 3 | `ee5187c` | 方向 A 令牌整体重写：卡片去描边与悬停描边、分组间留白细线、侧栏同底分界、圆角三档、40px 图标块、真图标放进统一底板、列表 24px 图标、计数与路径去药丸 |
| Phase 4 | `1949af2` | `assets/icon.svg` 与 `public/icon/*.png` 统一到 `#0969da`、spec / GLOSSARY / README / 手动验收清单同步、`IMPLEMENTATION.md`、票 09 收尾 |
| 收尾 | `076d422`、`88c2aeb` | 去掉三个未使用的 CSS 令牌；从抽屉里打开搜索面板时先把焦点交给工具栏开关 |

## 验证（最终状态）

- `npm run typecheck`、`npm run lint`（零警告）、`npm test`（13 个文件 140 项）、`npm run build`、`npm run smoke`（**163 项通过，0 失败**）。
- 冒烟跑真实扩展（Edge headless，1280×800，夹具见 `scripts/smoke/fixture.ts`），本票新增断言：基准字号 / 标题大于域名 / 字体栈以 `system-ui` 开头；同形骨架（9 卡片 3 列 + 侧栏 4 行，列宽与行高与加载后一致）；列表视图（`display: grid`、≥ 2 列、行高 ≤ 44px）；搜索的 `<mark>`、混合结果里不可打开排后并写出原因、↑↓ 跳过、全不可打开无选中项且 Enter 不动作、无结果空态；分组头整行进入（含 aria-label）、空子文件夹芯片（「空」/aria-label）；跳转链接与 `<main>`；树 roving tabindex（唯一 Tab 停靠点）/ `role="group"` / ↑↓ Home End → ← / Enter / Tab 往返；帮助对话框初始焦点在正文、矮窗口 PageDown 滚动、Tab 循环；搜索面板 Tab 留在输入框；命中区尺寸；901 宽屏 / 900 抽屉切换、Esc / `[` / 选文件夹的焦点归还、抽屉不写偏好、900→320 六档宽度零横向滚动。
- 页面内量测（`audit-tools/driver.mjs`，夹具 43 条书签 / 7 个分组 / 6 层深 / 4 条不可打开，1440×900）：
  - 字号：12px×11（kbd / 计数 / 原因）、13px×50（域名、芯片、侧栏标题）、14px×6、**15px×43（卡片标题）**、16px×6（分组名、搜索输入）、24px×1（H1）。
  - 对比度：浅色最低 **5.25 : 1**（`#5f6672` on `#f4f4f1`），深色最低 **6.60 : 1**；无低对比文字；首字母色块不变（浅 ≥ 4.96 / 深 ≥ 5.09）。
  - 目标尺寸：63 个可点目标全部 ≥ 24px（`small24 = []`）；24 个仍 < 44px（24–36px 的桌面控件：树箭头、分组折叠、视图按钮、工具栏按钮、搜索入口、侧栏帮助）。
  - 宽度 1280 / 1024 / 900 / 800 / 640 / 480 / 360 / 320 全部横向溢出 0；网格 1280→3 列、1760→4 列、1760 收起→4 列；列表 1280→3 列。
  - 语义：`hasMain = true`、`skipLink = true`、树 `withTabStop = 1`、树容器子角色只有 `treeitem`（子行在 `role="group"` 里）。
  - 字体修复：浏览器仍往新标签页注入 `body { font-size: 75%; font-family: … }`，页面 `body` 计算字号 16px、字体栈以 `system-ui` 开头。

## 与 AUDIT.md 的差异（实现时的取舍）

1. **弱化墨用 `#5f6672` 而不是 `#6b7280`**：`#6b7280` 在次级面 `#f4f4f1` 上只有 4.39 : 1（不达标），`#5f6672` 在白底 5.78、次级面 5.25。
2. **选中底用 `#ecf4fe`（原 `#e3efff`）**：让选中行里焦点色的命中片段保持 ≥ 4.5 : 1（实测 4.68），原值只有 4.46。
3. **不可打开通用图标用 `ban`（禁止符号）而不是「锁定」**：5 种原因里「地址无效」「暂不支持打开」用锁不贴切，禁止符号对 5 种原因都成立。
4. **侧栏顶部是「文件夹」标题行**（抽屉时右侧加关闭按钮），不是「图标 + 开关」，也不是完全留空：它既是区域名（原来只有静态的「书签新标签页」品牌行，已去掉），也是抽屉的标题与关闭入口。
5. **分组之间是 16px + 1px 细线 + 16px**（AUDIT 写的「32px 留白 + 1px 细线」按总留白 32px 实现）。
6. **列表视图保留 1px 行间细线**（AUDIT 建议可去线）：多列列表里细线帮助横向扫读，列表行本身无卡片描边。
7. **计数徽章与搜索结果的路径标签去掉药丸底色**，改成次要文字；**芯片**改成 8px 圆角的安静填充按钮（不再是 999px 描边药丸），和控件圆角一致。
8. **Phase 0 不是纯 CSS**：还包括卡片的 `title`（TSX）与同形骨架（TSX）。
9. **Phase 0 的 `title` 只加在可打开书签的 `<a>` 上**；不可打开书签的原因仍在 `li` 的 `title` 上，冒烟契约不变。
10. **44px 触控目标未全量满足**：按 WCAG 2.5.8 的 24px 下限处理桌面新标签页（全部 ≥ 24px；芯片与视图按钮 ≥ 32px），仍有 24 个 24–36px 的桌面控件 < 44px。
11. **卡片高度随行内最长标题**（标题最多两行，网格行内等高）；骨架卡片按最常见的单行卡片高度（56px）画。
12. **无 `prefers-reduced-motion` 之外的动效**：新加的唯一过渡是分组折叠按钮的透明度显形（120ms）和抽屉滑动（200ms），减少动效时都关掉。

## 仍未验证 / 需要实机确认

- **真网站图标放进灰底图标块里的观感**：headless 下无法把站点图标写进 profile 的图标缓存（试过前后台访问，`_favicon` 仍返回默认图），所以截图里全是首字母色块。实机看真图标时：图标块 40px、圆角 8、底色 `--bg-subtle`、图标 24px（`.card__icon` / `.card__favicon` 两条规则）；如果觉得灰底太重，把 `.card__icon` 的 `background` 改成 `transparent` 即可。列表里图标块 24px、图标 16px。
- 品牌版 Chrome 实机（用同版本 Chrome for Testing 159 验证了 NTP 注入与修复；品牌版未加载扩展实测）。
- 触屏 / 移动端宽度与其它系统（macOS PingFang、Linux Noto）的字体渲染。
- 图标 PNG 由 headless Edge 从 `assets/icon.svg` 栅格化（透明背景，1:1 像素）；需要换风格时按 SVG 顶部注释用 sharp 重新生成。

## 复核方式

```bash
npm run typecheck && npm run lint && npm test && npm run build && npm run smoke
```

- 冒烟截图（1280×800，Edge）：`.scratch/smoke/newtab*.png`（`newtab.png` 浅色、`newtab-dark.png` 深色、`newtab-search.png`、`newtab-pinyin-search.png`、`newtab-search-empty.png`、`newtab-folder.png`、`newtab-help.png`、`newtab-skeleton.png`、`newtab-narrow-320.png`、`newtab-narrow-640.png`）。
- 审查驱动截图（1440×900 等，Edge，夹具 43 条书签）：`.scratch/smoke/audit-rich-*.png`、`.scratch/smoke/audit-empty-*.png`，重点：`05-light-list.png`、`13k-search-mixed-unopenable.png`、`13l-search-only-unopenable.png`、`13m-drawer-closed-900.png` / `13n-drawer-open-900.png`、`08-narrow-480x800.png` / `320x256.png`、`10b-deep-folder-7-levels.png`、`11a-work-folder-empty-subfolder-chip.png` / `11b-empty-folder.png`、`18a-error-no-snapshot.png`、`19-skeleton.png`、`03-card-hover.png`、`04-tab-01.png`（跳转链接焦点）、`15c-dark-grid-1440.png`、`30a-no-bookmarks-light.png`。
- 审查当时的截图（改版前）保留为 `.scratch/smoke/audit-chrome-*.png`，供对比。
- 复跑审查驱动：`AUDIT_SET=rich,empty node .scratch/smoke/audit-tools/driver.mjs`（只读引用仓库的冒烟工具模块；结果 JSON 在 `/tmp/bm-ui-audit/`，截图写 `.scratch/smoke/`）。
- 手动验收清单：`.scratch/newtab-core/acceptance.md`（第 1–63 条已按新界面改写，第 64–66 条是本票新增）。

## 票 10：悬停改「柔墨浅底」+ 侧栏「暖纸底 / 计数 / 底部概览」

对应票 `.scratch/newtab-core/issues/10-hover-sidebar-polish.md`；本轮提交：`9de7374`。

- **卡片悬停**：`entrypoints/newtab/style.css` 把可打开卡片的悬停从「1px 焦点色 inset 描边 + 标题下划线」改为网格 / 列表统一的柔墨浅底 `background: var(--bg-hover)`，删除 `box-shadow` 与 `text-decoration`；悬停时 `.card__icon` / `.card__generic` 图标底板改 `var(--bg-subtle-hover)`（`.card__avatar` 与 favicon 图片不变）；`.card__body` / `.card__icon` / `.card__generic` 的 `background-color` 加 120ms ease 过渡，`prefers-reduced-motion: reduce` 时关闭；不可打开卡片（`.card--disabled`）保持无悬停效果；`:focus-visible` 的 2px 焦点环未改。
- **侧栏暖纸底**：`--bg-sidebar` 浅色 `#fafaf7`、深色 `#14161b`（对比度实测：浅色弱化墨 `#5f6672` 5.53 : 1、次墨 `#57606a` 6.11 : 1；深色弱化墨 `#9aa5b1` 7.23 : 1、次墨 `#b7c0ca` 9.83 : 1），右侧 1px 分界线保留；≤900px 抽屉仍用 `--bg-elevated`。
- **侧栏行计数**：`SidebarRow` 新增原始类型 prop `bookmarkCount = snapshot.descendantBookmarkCount(folderId)`，最右侧 `.tree-row__count` 12px / `--fg-muted` / `tabular-nums` / `flex: 0 0 auto`（当前行用 `--fg-secondary` 且 `font-weight: 400`）；`sidebar.tsx` 只在 snapshot 非 null 时渲染行，骨架期没有计数。
- **当前文件夹默认展开**：`sidebar.tsx` 的 `autoExpandedIds` 从 `ancestors(current).slice(0, -1)` 改为完整的 `ancestors(current)`（含当前文件夹自身），沿用 `lockedOpen` 静态箭头机制（当前文件夹和祖先一样不可手动折叠），离开后自动收回；roving tabindex / ↑↓ / → ← / Home End / Enter 行为未变。
- **底部概览**：`.sidebar__footer` 在「快捷键与说明」按钮上方新增 `.sidebar__summary` 两行（「共 N 条书签 · M 个文件夹」与 `<kbd class="sidebar__kbd">/</kbd> 搜索书签」），只在 snapshot 非 null 时渲染；12px、`--fg-muted`，与帮助按钮同 8px 缩进；`kbd` 与 `.toolbar__search-key` 共用同一条圆角细边样式规则。
- **冒烟**：`scripts/smoke/fixture.ts` 新增 `EXPECTED_BAR_SIDEBAR_ROWS`、`EXPECTED_SIDEBAR_ROW_COUNTS`、`EXPECTED_SIDEBAR_POLISH`，并把 `EXPECTED_TOOLS_SIDEBAR_ROWS` 改为含「前端」（当前文件夹自身展开）；`scripts/smoke/run.ts` 新增「票 10」一节（悬停底色 / 无描边 / 无下划线 / 不可打开卡片排除 / 列表一致、侧栏暖纸底浅深与抽屉底色、行计数与底部概览、骨架期不显示计数与概览）、按新默认展开调整票 04 / 09 的侧栏与树键盘断言；manifest 版本断言改为读 `package.json`（修掉 0.1.0 vs 0.2.0 的已知失败）。截图新增 `newtab-hover.png`、`newtab-hover-list.png`，并刷新 `newtab.png` / `newtab-dark.png` / `newtab-theme-dark.png` / `newtab-theme-light.png` 等。
- **验证**：`npm run typecheck` 通过；`npm run lint` 零警告；`npm test`（13 个文件 **140 项**）通过；`npm run build` 通过；`npm run smoke` **174 项通过，0 失败**（含新增票 10 与版本断言修复）。截图复核：浅色 / 深色侧栏暖纸底与主区区分克制，计数 / 底部概览可读，网格与列表悬停仅柔墨浅底、无描边与下划线。
- **口径说明**：夹具在 Edge 下 `snapshot.folders.size` 为 5（空的「移动设备书签」根未返回），底部概览按 spec 口径显示「共 13 条书签 · 5 个文件夹」。

## 后续修复：当前文件夹展开后无法收拢

**现象。** 点左侧文件夹行进入它（或它成为当前文件夹的祖先自动展开）后，展开箭头变成静态不可点，文件夹伸展开后收不拢；票 10 把当前文件夹自身也纳入了 `lockedOpen`。

**原因与修法。** `src/ui/sidebar.tsx` 里 `autoExpandedIds` 同时包含当前文件夹与其严格祖先，并全部传给 `SidebarRow.lockedOpen`。改为：
- `lockedExpandedIds` 只含**严格祖先**（`ancestors(current).slice(0, -1)`），继续渲染静态箭头、`←` / `→` 也跳过，保证当前行不会从树里消失；
- 展开集合改由 `expandedOverrides`（`Map<string, boolean>`，手动展开 / 收起覆盖）与默认规则派生：严格祖先始终展开，当前文件夹默认展开（`expandedOverrides.get(current) !== false`），其余文件夹默认收起；
- 当前文件夹的箭头是可点的折叠按钮：收起后当前行保留、`aria-expanded=false`，再点一次重新展开；键盘 `←` 收起 / `→` 展开同样生效；手动收起是用户的显式选择，切换文件夹再回来仍保持（与手动展开一致），重开新标签页恢复默认展开。

**文档与冒烟。** spec「侧栏」、acceptance 第 3 / 69 条同步；`scripts/smoke/run.ts` 把当前文件夹「静态不可折叠」的断言改为「可点折叠按钮」，并新增收起 / 再展开断言（当前行保留、高亮不变、子文件夹行隐藏 / 复现）。

**验证。** `npm run typecheck` 通过；`npm run lint` 零警告；`npm test`（13 个文件 140 项）通过；`npm run build` 通过；`npm run smoke` **175 项通过，0 失败**（较票 10 的 174 项新增当前文件夹收起 / 再展开断言）。

