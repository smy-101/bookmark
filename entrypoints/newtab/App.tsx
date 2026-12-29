import { useCallback, useMemo, useState } from 'react';
import { createSyncCoordinator } from '~/src/sync/coordinator';
import { bookmarkSource } from '~/src/platform/chrome/bookmarks';
import { useBookmarkSync } from '~/src/hooks/use-bookmark-sync';
import { useCurrentFolder } from '~/src/hooks/use-current-folder';
import { usePageShortcuts } from '~/src/hooks/use-page-shortcuts';
import { usePinyinIndex } from '~/src/hooks/use-pinyin-search';
import { useSearchPanel } from '~/src/hooks/use-search-panel';
import { createPinyinController } from '~/src/search/pinyin-controller';
import { buildSearchIndex } from '~/src/search/search-index';
import { MainView } from '~/src/ui/main-view';
import { SearchPanel } from '~/src/ui/search-panel';
import { Sidebar } from '~/src/ui/sidebar';
import { Toast } from '~/src/ui/toast';
import { Toolbar } from '~/src/ui/toolbar';

/** 页面级的同步协调器：模块加载时创建，挂载后 start()，所有状态从它这里来。 */
const coordinator = createSyncCoordinator(bookmarkSource);

/** 页面级的拼音索引控制器：只在出现搜索意图时按需加载拼音库。 */
const pinyinController = createPinyinController();

/** 当前文件夹被删除时回退到书签栏的提示文案（spec 用户故事 23）。 */
const FOLDER_DELETED_MESSAGE = '该文件夹已被删除';

export function App() {
  const state = useBookmarkSync(coordinator);
  const snapshot = state.snapshot;
  const { folder: currentFolder, missingFolderId, selectFolder, dismissMissing } = useCurrentFolder(snapshot);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const toggleSidebar = useCallback(() => setSidebarCollapsed((collapsed) => !collapsed), []);
  const pinyin = usePinyinIndex(pinyinController, snapshot);
  // 拼音层只在就绪且对应同一 revision 时追加；搜索索引随快照或拼音层整体重建。
  const pinyinLayer = snapshot !== null && pinyin.layer !== null && pinyin.revision === snapshot.revision ? pinyin.layer : null;
  const searchIndex = useMemo(
    () => (snapshot === null ? null : buildSearchIndex(snapshot, pinyinLayer === null ? [] : [pinyinLayer])),
    [snapshot, pinyinLayer],
  );
  const { session: searchSession, openPanel, closePanel, openResult } = useSearchPanel(snapshot);
  // 打开搜索面板（`/` 或点工具栏搜索框）也算搜索意图，触发拼音库按需加载。
  const handleOpenSearch = useCallback(() => {
    pinyinController.requestLoad();
    openPanel();
  }, [openPanel]);
  usePageShortcuts(handleOpenSearch);

  return (
    <div className="app">
      <Sidebar
        snapshot={snapshot}
        currentFolderId={currentFolder?.id ?? null}
        onSelectFolder={selectFolder}
        collapsed={sidebarCollapsed}
      />
      <div className="main">
        <Toolbar
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={toggleSidebar}
          onOpenSearch={handleOpenSearch}
          onSearchIntent={pinyinController.requestLoad}
        />
        <div className="content">
          <MainView
            state={state}
            currentFolder={currentFolder}
            onRetry={coordinator.retry}
            onSelectFolder={selectFolder}
          />
        </div>
      </div>
      {searchSession === null ? null : (
        <SearchPanel
          snapshot={snapshot}
          index={searchIndex}
          pinyinStatus={pinyin.status}
          session={searchSession}
          onClose={closePanel}
          onOpenResult={openResult}
        />
      )}
      {missingFolderId === null ? null : <Toast message={FOLDER_DELETED_MESSAGE} onDismiss={dismissMissing} />}
    </div>
  );
}
