import type { JSX } from 'react';
import type { SyncState } from '~/src/sync/coordinator';
import type { SnapshotFolder } from '~/src/domain/snapshot';
import { BookmarkList } from './bookmark-list';

interface MainViewProps {
  readonly state: SyncState;
  readonly currentFolder: SnapshotFolder | null;
  readonly onRetry: () => void;
}

/** 读取中的骨架：几行灰色占位，标记 aria-busy 让辅助技术知道内容还没到。 */
function Skeleton(): JSX.Element {
  return (
    <div className="skeleton" aria-busy="true" aria-hidden="true">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="skeleton__row" />
      ))}
    </div>
  );
}

function EmptyState(): JSX.Element {
  return <p className="empty">暂无书签，先在 Chrome 里添加一些吧</p>;
}

function ReadError({ message, onRetry }: { readonly message: string; readonly onRetry: () => void }): JSX.Element {
  return (
    <div className="error" role="alert">
      <p className="error__title">书签读取失败</p>
      {message !== '' && <p className="error__detail">{message}</p>}
      <button type="button" className="error__retry" onClick={onRetry}>
        重试
      </button>
    </div>
  );
}

/**
 * 主视图：按同步状态显示骨架、错误、空状态或当前文件夹的直属书签列表。
 * 刷新失败但还有上一次的快照时，列表照常显示，只在上方提示。
 */
export function MainView({ state, currentFolder, onRetry }: MainViewProps): JSX.Element {
  if (state.status === 'loading') return <Skeleton />;
  const snapshot = state.snapshot;
  // 没有快照只可能是读取失败且从未成功过（loading 已在上面返回）。
  if (snapshot === null) return <ReadError message={state.status === 'error' ? state.message : ''} onRetry={onRetry} />;
  if (snapshot.allBookmarks().length === 0 || currentFolder === null) return <EmptyState />;
  return (
    <>
      {state.status === 'error' && <ReadError message={state.message} onRetry={onRetry} />}
      <h1>{currentFolder.displayName}</h1>
      <BookmarkList bookmarks={snapshot.directBookmarks(currentFolder.id)} />
    </>
  );
}
