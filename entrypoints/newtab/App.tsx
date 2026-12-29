import { useCallback, useMemo, useState } from 'react';
import type { ThemePreference, ViewPreference } from '~/src/domain/preferences';
import { createSyncCoordinator } from '~/src/sync/coordinator';
import { bookmarkSource } from '~/src/platform/chrome/bookmarks';
import { chromePreferencesStorage } from '~/src/platform/chrome/preferences';
import { readThemeCache, writeThemeCache } from '~/src/platform/browser/theme-cache';
import { useBookmarkSync } from '~/src/hooks/use-bookmark-sync';
import { useCurrentFolder } from '~/src/hooks/use-current-folder';
import { useDocumentTheme, usePreferences } from '~/src/hooks/use-preferences';
import { useHelpDialog } from '~/src/hooks/use-help-dialog';
import { usePageShortcuts } from '~/src/hooks/use-page-shortcuts';
import { usePinyinIndex } from '~/src/hooks/use-pinyin-search';
import { useSearchPanel } from '~/src/hooks/use-search-panel';
import { createPreferencesStore } from '~/src/preferences/preferences-store';
import { createPinyinController } from '~/src/search/pinyin-controller';
import { buildSearchIndex } from '~/src/search/search-index';
import { HelpDialog } from '~/src/ui/help-dialog';
import { MainView } from '~/src/ui/main-view';
import { SearchPanel } from '~/src/ui/search-panel';
import { Sidebar } from '~/src/ui/sidebar';
import { Toast } from '~/src/ui/toast';
import { Toolbar } from '~/src/ui/toolbar';

/** 页面级的同步协调器：模块加载时创建，挂载后 start()，所有状态从它这里来。 */
const coordinator = createSyncCoordinator(bookmarkSource);

/** 页面级的拼音索引控制器：只在出现搜索意图时按需加载拼音库。 */
const pinyinController = createPinyinController();

/** 页面级的偏好存储：chrome.storage.local 权威，首帧主题缓存只给初始渲染提示。 */
const preferencesStore = createPreferencesStore({
  storage: chromePreferencesStorage,
  themeCache: { write: writeThemeCache },
  initialTheme: readThemeCache(),
});

/** 当前文件夹被删除时回退到书签栏的提示文案（spec 用户故事 23）。 */
const FOLDER_DELETED_MESSAGE = '该文件夹已被删除';

export function App() {
  const state = useBookmarkSync(coordinator);
  const snapshot = state.snapshot;
  const { folder: currentFolder, missingFolderId, selectFolder, dismissMissing } = useCurrentFolder(snapshot);
  const preferences = usePreferences(preferencesStore);
  useDocumentTheme(preferences.theme);
  const [appearanceMenuOpen, setAppearanceMenuOpen] = useState(false);
  const toggleSidebar = useCallback(() => {
    setAppearanceMenuOpen(false);
    preferencesStore.toggleSidebar();
  }, []);
  const selectTheme = useCallback((theme: ThemePreference) => {
    preferencesStore.setTheme(theme);
  }, []);
  const selectView = useCallback((view: ViewPreference) => {
    preferencesStore.setView(view);
  }, []);
  const pinyin = usePinyinIndex(pinyinController, snapshot);
  // 拼音层只在就绪且对应同一 revision 时追加；搜索索引随快照或拼音层整体重建。
  const pinyinLayer = snapshot !== null && pinyin.layer !== null && pinyin.revision === snapshot.revision ? pinyin.layer : null;
  const searchIndex = useMemo(
    () => (snapshot === null ? null : buildSearchIndex(snapshot, pinyinLayer === null ? [] : [pinyinLayer])),
    [snapshot, pinyinLayer],
  );
  const { session: searchSession, openPanel, closePanel, openResult } = useSearchPanel(snapshot);
  const { open: helpOpen, openHelp, closeHelp } = useHelpDialog();
  // 打开搜索面板（`/` 或点工具栏搜索框）也算搜索意图，触发拼音库按需加载；帮助对话框不触发。
  const handleOpenSearch = useCallback(() => {
    setAppearanceMenuOpen(false);
    pinyinController.requestLoad();
    openPanel();
  }, [openPanel]);
  const handleOpenHelp = useCallback(() => {
    setAppearanceMenuOpen(false);
    openHelp();
  }, [openHelp]);
  usePageShortcuts({ onOpenSearch: handleOpenSearch, onToggleSidebar: toggleSidebar, onOpenHelp: handleOpenHelp });

  return (
    <div className="app" data-view={preferences.view}>
      <Sidebar
        snapshot={snapshot}
        currentFolderId={currentFolder?.id ?? null}
        onSelectFolder={selectFolder}
        collapsed={preferences.sidebarCollapsed}
        onOpenHelp={handleOpenHelp}
      />
      <div className="main">
        <Toolbar
          sidebarCollapsed={preferences.sidebarCollapsed}
          view={preferences.view}
          theme={preferences.theme}
          appearanceMenuOpen={appearanceMenuOpen}
          onToggleSidebar={toggleSidebar}
          onOpenSearch={handleOpenSearch}
          onSearchIntent={pinyinController.requestLoad}
          onSelectView={selectView}
          onSelectTheme={selectTheme}
          onAppearanceMenuOpenChange={setAppearanceMenuOpen}
        />
        <div className="content">
          <MainView
            state={state}
            currentFolder={currentFolder}
            view={preferences.view}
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
      {helpOpen ? <HelpDialog onClose={closeHelp} /> : null}
      {missingFolderId === null ? null : <Toast message={FOLDER_DELETED_MESSAGE} onDismiss={dismissMissing} />}
    </div>
  );
}
