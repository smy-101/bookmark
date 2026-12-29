# 02: 书签快照与只读同步

Spec: `.scratch/newtab-core/spec.md`（数据流、同步协调器、书签快照、当前文件夹解析、Testing Decisions）。

**What to build:** 打开新标签页就能看到**当前文件夹**直属**书签**的朴素列表（标题 + 域名文字，先不做卡片样式）；在 Chrome 书签管理器里新增、删除、修改、移动书签，页面不用刷新就跟上；没有书签时看到空状态，读取失败时看到错误和「重试」。数据经由只读适配器 → 同步协调器 → 不可变快照这条路，快照是后续所有界面和搜索的唯一输入。

**Blocked by:** 01 脚手架与冒烟骨架

**Status:** done

- [x] Seam 1 快照构建测试：根文件夹识别（书签栏 / 其他书签 / 移动设备书签）；显示名规则（用户改名优先，否则 Chrome 默认名；无标题书签显示「无标题」）；子文件夹与直属书签的顺序与 Chrome 一致；祖先链（根到自身）；后代书签数；全部书签的前序遍历；不可变（同一原始树构建两次结果相等）
- [x] Seam 1 协调器测试：启动读取并提交一次；事件风暴防抖后只提交一次；导入期间的创建事件不作废在途读取、导入结束后再权威读取一次；过期的在途读取被丢弃；读取失败进入 error，`retry()` 成功后恢复 ready；每次提交递增 revision
- [x] 只读适配器只调用 `getTree` 和只读事件，lint 守卫通过
- [x] Seam 1 当前文件夹解析测试：上次浏览的文件夹存在则用它；不存在（首次、被删）回退到书签栏；再回退到第一个根
- [x] 新标签页渲染当前文件夹的直属书签列表（标题 + 域名），最简样式即可；书签顺序与 Chrome 一致
- [x] 空状态文案「暂无书签，先在 Chrome 里添加一些吧」；读取中显示骨架；读取失败显示错误信息 + 「重试」按钮，重试后恢复
- [x] 冒烟：预置夹具后列表条数等于书签栏直属书签数；通过 CDP 在页面上下文调用 `chrome.bookmarks.create` / `remove`（这是测试代码，不是扩展代码）后，页面在 1 秒内跟随；截图
- [x] `npm test`、`npm run typecheck`、`npm run lint`、`npm run smoke` 全绿

## Comments

**2026-12-29 实现完成。** 模块：`src/domain/snapshot.ts`（快照）、`src/domain/current-folder.ts`（当前文件夹解析）、`src/domain/url.ts`（显示域名）、`src/sync/bookmark-source.ts`（端口）+ `src/sync/coordinator.ts`（同步协调器）、`src/platform/chrome/bookmarks.ts`（只读适配器）、`src/platform/browser/last-folder.ts`（读上次浏览的文件夹）、`src/hooks/use-bookmark-sync.ts` + `use-current-folder.ts`、`src/ui/main-view.tsx` + `bookmark-list.tsx`。Vitest 加了 `~` 别名（与 WXT 的 tsconfig paths 一致）。

验证：`typecheck` / `lint` / `test`（44 项：快照 13、当前文件夹 5、协调器 8、显示域名 3、只读守卫 15）/ `smoke`（29 项）全绿；Edge headless 实测通过 CDP 增删书签后页面约 155 ms 跟随。

给后续票的事实：

- 根文件夹按**位置**识别（根节点的子节点 0 / 1 / 2 → 书签栏 / 其他书签 / 移动设备书签），不靠标题也不靠 `folderType`；「移动设备书签」为空时 Edge 不返回第三个根。
- 根文件夹显示名：标题命中已知默认名集合（书签栏 / 收藏夹栏 / Bookmarks bar 等）或为空 → 用简体中文默认名；否则视为用户改名，保留原标题。普通文件夹和书签标题为空显示「无标题」。
- `new URL('chrome://bookmarks/').host` 是 `'bookmarks'`，不是空串：显示域名必须先看协议是不是 http / https，票 03 的网址分类同理。
- 快照查询：`folder(id)` / `bookmark(id)` / `directBookmarks(folderId)` / `ancestors(folderId)`（根到自身）/ `descendantBookmarkCount(folderId)` / `allBookmarks()`（前序）。网址分类结果（票 03）加在 `SnapshotBookmark` 上，构建时算一次。
- 同步协调器：`createSyncCoordinator(bookmarkSource)` 返回 `getState` / `subscribe` / `start`（幂等）/ `retry`，签名贴合 `useSyncExternalStore`。状态 `loading | ready | error`，error 带 `message` 和上一次成功的快照（没有则 null）；刷新期间保持 ready 不闪骨架。导入期间静默窗口 5 s，到期自动退出导入态。
- `resolveCurrentFolder(snapshot, rememberedFolderId)` 返回 `{ folderId, missingFolderId }`，`missingFolderId` 非空就是"上次浏览的文件夹已被删除"，票 04 用它弹 toast。上次浏览的文件夹键名 `bookmark-newtab.last-folder`（localStorage），目前只有 `readLastFolderId`，写入在票 04。
- 冒烟：页面 `<h1>` 是当前文件夹显示名（不再是占位标题），只在快照就绪后出现，所以 `waitForPage` 顺带等到了数据；票 01 的「占位标题」断言已改为「主视图标题是当前文件夹『书签栏』」。行的选择器是 `ul[role="list"] > li` 内的 `.row__title` / `.row__host`，票 03 改卡片时要同步改。
- 与 spec 的一个取舍（code-review 指出）：spec「双序号」写的是"一个序号记录所有事件、一个只由需要立即刷新的事件递增"。实现里后者是 `urgentSeq`，前者没有单独的计数器——"每个事件都重置防抖"就是它的实际作用，另外用读取令牌保证"最新一次读取才算数"。spec 要求的行为（防抖只提交一次、导入期不作废在途读取、导入结束权威读取、静默 5 秒兜底、过期读取丢弃）全部有 Seam 1 测试；不另加一个没人读的计数器。spec 原文未改，是否回写由用户定。
- code-review（票 01 + 02）其余修复：冒烟期望值 `EXPECTED_BAR_ROWS` / `SMOKE_CREATED_BOOKMARK` 移到 `fixture.ts`（AGENTS.md：夹具与期望值只改那个文件）；删掉没人用的 `CdpClient.isClosed`；`readLastFolderId` 读存储失败时返回 null。
