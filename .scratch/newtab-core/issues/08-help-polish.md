# 08: 快捷键帮助与收尾

Spec: `.scratch/newtab-core/spec.md`（全文收口：快捷键、帮助对话框、可访问性、状态与提示、Testing Decisions）。

**What to build:** 快捷键的发现入口与整体收尾。按 `?` 或点侧栏底部「快捷键与说明」打开静态帮助对话框，列出全部快捷键和规则；补齐可访问性；统一 toast；写 README；冒烟断言覆盖全部快捷键；给用户一份在 Chrome 里手动验收的清单。最后对照 spec 做一次 `/code-review`。

**Blocked by:** 06 拼音搜索与按需加载、07 主题、视图与偏好

**Status:** ready-for-agent

- [ ] `?`（Shift+/）打开帮助对话框；侧栏底部「快捷键与说明」按钮也打开；静态列出：`/`、`↑` `↓`、Enter、Ctrl/⌘+Enter / 中键、`[`、Esc、`?`，以及规则（只读、不联网、不可打开书签、新标签页焦点先在地址栏需先 Tab 或点击）
- [ ] 页面级快捷键在输入框、文本域、可编辑区域、对话框内不生效（对话框自己处理）；Esc 关闭当前打开的菜单或对话框
- [ ] 可访问性补齐：所有图标按钮有 `aria-label`；焦点样式可见；树 / 列表 / 对话框角色完整；Tab 顺序合理；搜索面板关闭后焦点回到触发的元素
- [ ] toast 统一组件（文件夹被删除、结果已更新等），几秒后自动消失，不打断焦点
- [ ] README：项目介绍、开发命令、手动加载步骤（UNC 路径）、冒烟说明、只读与隐私声明、对参考项目的致谢（MIT）
- [ ] 冒烟断言覆盖 `/`、`[`、`?`、Esc 和帮助对话框内容；`npm test`、`npm run typecheck`、`npm run lint`、`npm run smoke` 全绿
- [ ] 手动验收清单：把 spec 的 63 条 user story 转成可在 Chrome 里逐条勾选的检查项，放到 `.scratch/newtab-core/acceptance.md`
- [ ] 对照 spec 与 `AGENTS.md` 编码标准做一次 `/code-review`，问题修完为止
