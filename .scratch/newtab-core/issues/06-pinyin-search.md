# 06: 拼音搜索与按需加载

Spec: `.scratch/newtab-core/spec.md`（搜索引擎：拼音层、拼音匹配规则、按需加载）。

**What to build:** 在搜索面板里不用切输入法就能用**拼音搜索**中文标题：全拼 `xiaohongshu`、首字母 `xhs`、混输 `xiaohs` 都能找到「小红书」。拼音库 `pinyin-pro` 只在出现搜索意图时按需加载，书签标题没有汉字就完全不加载；加载中面板有提示，就绪后结果自动刷新。

**Blocked by:** 05 搜索面板（标题 + 域名）

**Status:** ready-for-agent

- [ ] Seam 1 拼音序列测试：汉字 → 默认读音的无声调音节；英文字母保留自身；数字、空格、标点、符号丢弃；用真 `pinyin-pro`
- [ ] Seam 1 拼音匹配测试：`xiaohongshu` / `xhs` / `xiaohs` → 「小红书」；`txyapi` → 「腾讯云 API 文档」；`bz` → 「B站」；非纯字母查询不走拼音层；纯英文标题不进拼音层；匹配只从标题开头起算；拼音等级排在域名包含之后，同等级按快照顺序
- [ ] 拼音层在拼音库就绪后追加到索引；同一 revision 只构建一次（Seam 1 断言）
- [ ] 按需加载：悬停或聚焦工具栏搜索框、按 `/`、打开面板时触发；全部标题没有汉字时状态为 not-needed 且不加载；状态对外是 idle / loading / ready / failed；加载失败不影响基础层搜索
- [ ] 构建产物里 `pinyin-pro` 是独立 chunk，首屏脚本不包含它
- [ ] 状态栏在加载中显示「拼音索引加载中…」，就绪后自动重跑当前查询并更新结果；Enter 的行为始终是"打开当前选中项"，没有选中项就什么都不做
- [ ] 冒烟：页面空闲 5 秒不加载拼音 chunk（用 `performance.getEntriesByType('resource')` 断言）；按 `/` 后加载；输入 `xhs` 后出现「小红书」；输入 `xiaohs` 同样；截图
- [ ] `npm test`、`npm run typecheck`、`npm run lint`、`npm run smoke` 全绿
