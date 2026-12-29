# 07: 主题、视图与偏好

Spec: `.scratch/newtab-core/spec.md`（偏好与首帧、界面结构：工具栏 / 主题 / 网格列数、Testing Decisions）。

**What to build:** 外观按钮点开小菜单，**主题**可选跟随系统 / 浅色 / 深色；新标签页第一帧就是正确主题，不先白后黑；跟随系统时系统主题变化立刻反映。**视图**可在网格 / 列表间切换。按 `[` 收起或展开侧栏。主题、视图、侧栏状态在所有新标签页之间同步、重启后保留。

**Blocked by:** 04 侧栏文件夹树、导航与分组

**Status:** ready-for-agent

- [ ] 外观按钮点开小菜单：主题三选一（单选，`aria-checked`）；点击菜单外部或 Esc 关闭；当前值高亮
- [ ] 主题实际生效的深浅写到根元素 `data-theme`；跟随系统时监听 `prefers-color-scheme` 变化并实时反映到已打开页面
- [ ] 首帧主题脚本是页面里最早的同步脚本：读 `localStorage` 主题缓存或系统偏好，立刻写 `data-theme`；缓存只由权威值写入，永不反向写回 `chrome.storage.local`
- [ ] Seam 1 偏好存储测试（假 `chrome.storage` + 假 `localStorage`）：默认值（跟随系统 / 网格 / 侧栏展开）；写入后读回；`storage.onChanged` 触发跨标签页同步；读取超时约 1.5 s 用默认值，权威值晚到仍以权威值为准；损坏的缓存最多导致首帧回退到系统主题
- [ ] 视图切换（网格 / 列表，`aria-pressed`）；列表视图是单行紧凑排列，卡片信息不丢
- [ ] `[` 在页面级切换侧栏；收起时侧栏 `inert`，状态持久化，工具栏按钮同步显示状态
- [ ] 深浅两套 CSS 变量；所有组件在两种主题下对比度可读；卡片、搜索面板、侧栏、帮助入口都覆盖
- [ ] 冒烟：`Emulation.setEmulatedMedia` 深色下根元素 `data-theme="dark"`、浅色下 `"light"`；切换视图后列表样式类名生效；`[` 收起后侧栏 `inert`；深色首帧（预置深色缓存）截图无闪白（首帧 DOM 已是 dark）；截图浅 / 深各一张
- [ ] `npm test`、`npm run typecheck`、`npm run lint`、`npm run smoke` 全绿
