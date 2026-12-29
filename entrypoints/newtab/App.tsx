import { createSyncCoordinator } from '~/src/sync/coordinator';
import { bookmarkSource } from '~/src/platform/chrome/bookmarks';
import { useBookmarkSync } from '~/src/hooks/use-bookmark-sync';
import { useCurrentFolder } from '~/src/hooks/use-current-folder';
import { MainView } from '~/src/ui/main-view';

/** 页面级的同步协调器：模块加载时创建，挂载后 start()，所有状态从它这里来。 */
const coordinator = createSyncCoordinator(bookmarkSource);

export function App() {
  const state = useBookmarkSync(coordinator);
  const currentFolder = useCurrentFolder(state.snapshot);
  return (
    <main className="page">
      <MainView state={state} currentFolder={currentFolder} onRetry={coordinator.retry} />
    </main>
  );
}
