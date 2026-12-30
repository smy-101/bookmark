# 10: 卡片悬停改「柔墨浅底」+ 侧栏「暖纸底 / 计数 / 底部概览」

Spec: `.scratch/newtab-core/spec.md`（本票改写「界面结构」的视觉方向、侧栏、卡片、状态与「Testing Decisions」相关表述）；前置票 09（方向 A「素墨 · 安静工具」）。

**What to build:** 只改主人点名的两处，保留现有识别度与其他所有行为，不引入依赖或新权限。卡片悬停从「1px 蓝色描边 + 标题下划线」改为方案 1「柔墨浅底」（网格 / 列表统一 `--bg-hover`，去掉描边与下划线，图标底板再深一档，保留键盘 `:focus-visible` 蓝环）；侧栏按方案 A 加暖纸底（`--bg-sidebar` 浅色 `#fafaf7` / 深色 `#14161b`，抽屉仍用 `--bg-elevated`）、每行后代书签计数、当前文件夹默认展开、底部「共 N 条书签 · M 个文件夹」统计行与 `/<kbd> 搜索书签` 小抄行。

**Blocked by:** 09 界面改版

**Status:** done

- [x] 卡片悬停：`.card__body` / `.card__icon` / `.card__generic` 的 `background-color` 120ms ease 过渡，`prefers-reduced-motion` 时关闭；可打开卡片（网格与列表统一）悬停 `background: var(--bg-hover)`，删除 inset 蓝色描边与标题下划线；悬停时图标底板 `--bg-subtle-hover`，首字母色块 / favicon 图片不变；不可打开卡片仍无悬停效果；`:focus-visible` 2px 焦点环不动
- [x] 侧栏暖纸底：`--bg-sidebar` 浅色 `#fafaf7`、深色 `#14161b`（对比度：浅色弱化墨 5.53:1、深色 7.23:1）；右侧 1px 分界线保留；≤900px 抽屉仍用 `--bg-elevated`
- [x] 侧栏行计数：`SidebarRow` 新增原始类型 `bookmarkCount`（`snapshot.descendantBookmarkCount(folderId)`），12px / `--fg-muted` / `tabular-nums` / 不收缩，当前行用 `--fg-secondary` 且不加粗；骨架期不显示
- [x] 当前文件夹默认展开：`autoExpandedIds` = `ancestors(currentFolderId)`（含自身），沿用 `lockedOpen` 静态箭头机制；当前文件夹子文件夹默认可见，离开后收回，roving tabindex / 方向键 / Home End / Enter 行为不变
- [x] 底部概览：`.sidebar__summary` 在「快捷键与说明」上方两行（统计行 + `<kbd>/</kbd> 搜索书签`），仅在 snapshot 非 null 时渲染，12px 弱化墨，与帮助按钮同缩进
- [x] 冒烟：新增票 10 断言（悬停底色 / 无描边 / 无下划线 / 不可打开卡片排除 / 列表一致；侧栏底色浅深与抽屉；行计数与底部概览；默认展开；骨架期无计数与概览；`/` 提示）；按新默认展开调整票 04 / 09 的侧栏断言；manifest 版本改为读取 `package.json`（不再硬编码 0.1.0）
- [x] 文档：spec / acceptance / IMPLEMENTATION 同步；截图刷新（含 `newtab.png`、`newtab-dark.png`、`newtab-theme-dark.png`、`newtab-theme-light.png`、`newtab-hover.png`、`newtab-hover-list.png`）

## Comments

**2026-12-30 完成。** 改动集中在 `entrypoints/newtab/style.css`、`src/ui/sidebar.tsx`、`src/ui/sidebar-row.tsx`、`scripts/smoke/{run,fixture}.ts`。冒烟夹具实测 `snapshot.folders.size` 为 5（Edge 未返回空的移动设备书签根），底部概览按既有口径显示「共 13 条书签 · 5 个文件夹」。验证：`typecheck` / `lint`（零警告）/ `test`（140 项）/ `build` / `smoke`（174 项通过，0 失败）。详见 `IMPLEMENTATION.md` 的票 10 小节。

**2026-12-30 后续修复（当前文件夹展开后无法收拢）。** 主人反馈点击左侧文件夹后有些文件夹展开就收不拢：票 10 把当前文件夹自身也归入 `lockedOpen` 静态箭头，点击文件夹行成为当前文件夹后其箭头不可点。现改为只把**严格祖先**保留为 `lockedOpen`（否则当前行会从树里消失），当前文件夹自身默认展开但箭头是可点的折叠按钮，可手动收起 / 再展开（收起后当前行仍保留）；手动展开 / 收起改为按文件夹记录覆盖（`expandedOverrides`），切换文件夹时严格祖先强制展开、当前文件夹默认展开。同步更新 spec / acceptance 第 3、69 条与票 04 冒烟断言（新增当前文件夹收起 / 再展开断言）。
