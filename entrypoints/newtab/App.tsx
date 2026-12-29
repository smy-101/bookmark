import { useCallback, useMemo, useState } from 'react';
import { createSyncCoordinator } from '~/src/sync/coordinator';
import { bookmarkSource } from '~/src/platform/chrome/bookmarks';
import { useBookmarkSync } from '~/src/hooks/use-bookmark-sync';
import { useCurrentFolder } from '~/src/hooks/use-current-folder';
import { usePageShortcuts } from '~/src/hooks/use-page-shortcuts';
import { useSearchPanel } from '~/src/hooks/use-search-panel';
import { buildSearchIndex } from '~/src/search/search-index';
import { MainView } from '~/src/ui/main-view';
import { SearchPanel } from '~/src/ui/search-panel';
import { Sidebar } from '~/src/ui/sidebar';
import { Toast } from '~/src/ui/toast';
import { Toolbar } from '~/src/ui/toolbar';

/** 页面级的同步协调器：模块加载时创建，挂载后 start()，所有状态从它这里来。 */
const coordinator = createSyncCoordinator(bookmarkSource);

/** 当前文件夹被删除时回退到书签栏的提示文案（spec 用户故事 23）。 */
const FOLDER_DELETED_MESSAGE = '该文件夹已被删除';

export function App() {
  const state = useBookmarkSync(coordinator);
  const snapshot = state.snapshot;
  const { folder: currentFolder, missingFolderId, selectFolder, dismissMissing } = useCurrentFolder(snapshot);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const toggleSidebar = useCallback(() => setSidebarCollapsed((collapsed) => !collapsed), []);
  // 搜索索引随快照整体重建（基础层在快照提交时立刻构建）。
  const searchIndex = useMemo(() => (snapshot === null ? null : buildSearchIndex(snapshot)), [snapshot]);
  const { session: searchSession, openPanel, closePanel, openResult } = useSearchPanel(snapshot);
  usePageShortcuts(openPanel);

  return (
    <div className="app">
      <Sidebar
        snapshot={snapshot}
        currentFolderId={currentFolder?.id ?? null}
        onSelectFolder={selectFolder}
        collapsed={sidebarCollapsed}
      />
      <div className="main">
        <Toolbar sidebarCollapsed={sidebarCollapsed} onToggleSidebar={toggleSidebar} onOpenSearch={openPanel} />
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
          session={searchSession}
          onClose={closePanel}
          onOpenResult={openResult}
        />
      )}
      {missingFolderId === null ? null : <Toast message={FOLDER_DELETED_MESSAGE} onDismiss={dismissMissing} />}
    </div>
  );
}
