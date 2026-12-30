# 09: 界面改版（素墨 · 安静工具）

Spec: `.scratch/newtab-core/spec.md`（本票改写其中「界面结构」「搜索引擎」「搜索面板」「可访问性」四节的表述）；审查报告与依据见仓库根的 `AUDIT.md`。

**What to build:** 按主人拍板的方向 A「素墨 · 安静工具」落地整份审查清单：先修基准字号与字体栈（P0），再做响应式抽屉、真·列表视图、状态态与搜索面板（P1），然后简化信息架构并补可达性（P2），最后落令牌与视觉（P3）和品牌细节（P4）。每阶段一个 commit，全程守住纯 CSS + CSS 变量、不引 UI 库、不加壁纸、不联网、不新增权限，BEM 类名与冒烟 DOM 契约同步维护。

**Blocked by:** 08 快捷键帮助与收尾

**Status:** in_progress

- [x] Phase 0：`body` 显式基准字号与字体栈；文字角色显式字号（卡片标题 15px / 500）；卡片 `title` 与两行省略；`prefers-reduced-motion`；树展开箭头命中区 24×24；骨架与真实布局同形；冒烟加字号断言
- [ ] Phase 1：响应式断点与 ≤900px 侧栏抽屉（320px 宽零横向滚动）；列表视图改紧凑多列；空态 / 错误态 / 骨架重做；搜索面板（不可打开书签排后并显示原因、键盘跳过、命中高亮、无结果空态、提示改 `kbd`）
- [ ] Phase 2：分组头整行可点进入文件夹；直属书签组不渲染同名分组头；面包屑只留祖先、当前项即 H1；空的子文件夹显示为芯片；`<main>` 与跳转链接；侧栏树 roving tabindex 与 ↑↓ / Home / End、`role="group"`；对话框正文可聚焦滚动、Tab 循环、初始焦点；芯片 ≥ 32px、视图按钮 ≥ 32px；品牌行改为「文件夹」标题行
- [ ] Phase 3：A 方向令牌与卡片 / 分组 / 侧栏 / 图标块视觉（卡片去描边，悬停 = 1px 焦点色描边 + 标题下划线；分组间留白 + 1px 细线；侧栏与主区同底 + 1px 分界；圆角三档、嵌套半径；首字母色块 40px；网站图标放进统一图标块）
- [ ] Phase 4：图标与强调色统一为 `#0969DA`；spec / GLOSSARY / README / 手动验收清单同步；`IMPLEMENTATION.md` 记录与审查报告的差异与未能验证的点

## Comments

**2026-12-30 Phase 0 完成。** `entrypoints/newtab/style.css`：`body` 显式 `font-size: 100%` 与系统字体栈（原来写在 `:root` 上，被浏览器注入的 `body{font-size:75%;font-family:…}` 覆盖），`.card__title` 显式 15px / 500、最多两行省略，`.tree-row__toggle` 命中区 24×24（行高 31 → 32px），补 `prefers-reduced-motion`；`src/ui/bookmark-card.tsx` 可打开书签的链接加 `title`（完整标题；`li` 上的 `title` 仍只属于不可打开书签的原因，冒烟契约不变）；`src/ui/main-view.tsx` / `sidebar.tsx` 的骨架改成与真实布局同形（主视图 `.cards` 网格里 9 张占位卡片、侧栏 4 行占位）。冒烟新增「票 09」两组断言：根元素与 body 计算字号都是 16px、卡片标题 15px > 域名 13px、body 字体栈以 `system-ui` 开头；读取中骨架 9 张 / 3 列 / 侧栏 4 行且列宽、行高与加载后一致（用 `Page.addScriptToEvaluateOnNewDocument` 让首次读取永不返回来停在骨架态）。验证：typecheck / lint / test（128 项）/ smoke（134 项通过，0 失败）。
