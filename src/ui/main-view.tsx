import { useCallback, useState, type JSX } from 'react';
import type { SyncState } from '~/src/sync/coordinator';
import type { ViewPreference } from '~/src/domain/preferences';
import type { BookmarkSnapshot, SnapshotFolder } from '~/src/domain/snapshot';
import { folderGroups, isEmptyFolder } from '~/src/domain/navigation';
import { FolderGroupSection } from './group';
import { FolderIcon } from './icons';

/** 读取中的骨架卡片数：按最常见的 3 列网格铺满一屏。 */
const SKELETON_CARDS = 9;

interface MainViewProps {
  readonly state: SyncState;
  readonly currentFolder: SnapshotFolder | null;
  readonly view: ViewPreference;
  readonly onRetry: () => void;
  readonly onSelectFolder: (folderId: string) => void;
}

/** 读取中的骨架：与真实布局同形的一屏卡片（侧栏另有几行占位），用 status 告知辅助技术内容还没到。 */
function Skeleton(): JSX.Element {
  return (
    <div className="skeleton" role="status" aria-busy="true">
      <span className="visually-hidden">正在读取书签</span>
      <div className="cards skeleton__cards" aria-hidden="true">
        {Array.from({ length: SKELETON_CARDS }, (_, i) => (
          <div key={i} className="skeleton__card">
            <span className="skeleton__icon" />
            <span className="skeleton__lines">
              <span className="skeleton__line skeleton__line--title" />
              <span className="skeleton__line skeleton__line--host" />
            </span>
          </div>
        ))}
      </div>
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

/** 主视图头部：当前文件夹图标 + 显示名 + 面包屑（祖先可点，点击进入该文件夹）。 */
function FolderHeader({
  snapshot,
  folder,
  onSelectFolder,
}: {
  readonly snapshot: BookmarkSnapshot;
  readonly folder: SnapshotFolder;
  readonly onSelectFolder: (folderId: string) => void;
}): JSX.Element {
  const ancestors = snapshot.ancestors(folder.id);
  return (
    <header className="folder-header">
      <div className="folder-header__title">
        <FolderIcon className="folder-header__icon" />
        <h1>{folder.displayName}</h1>
      </div>
      <nav className="breadcrumbs" aria-label="面包屑">
        <ol className="breadcrumbs__list">
          {ancestors.map((ancestor, index) => {
            const isLast = index === ancestors.length - 1;
            return (
              <li key={ancestor.id} className="breadcrumbs__item">
                {isLast ? (
                  <span className="breadcrumbs__current" aria-current="page">
                    {ancestor.displayName}
                  </span>
                ) : (
                  <button type="button" className="breadcrumbs__link" onClick={() => onSelectFolder(ancestor.id)}>
                    {ancestor.displayName}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
    </header>
  );
}

/**
 * 主视图：按同步状态显示骨架、错误、空状态或当前文件夹的分组。
 * 视图偏好只决定分组容器的样式类名（网格 / 列表），不改变分组数据或卡片内容。
 * 刷新失败但还有上一次的快照时，内容照常显示，只在上方提示。
 */
export function MainView({ state, currentFolder, view, onRetry, onSelectFolder }: MainViewProps): JSX.Element {
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(() => new Set());
  const toggleGroup = useCallback((groupKey: string) => {
    setCollapsedGroups((current) => {
      const next = new Set(current);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  }, []);

  if (state.status === 'loading') return <Skeleton />;
  const snapshot = state.snapshot;
  // 没有快照只可能是读取失败且从未成功过（loading 已在上面返回）。
  if (snapshot === null) return <ReadError message={state.status === 'error' ? state.message : ''} onRetry={onRetry} />;
  if (snapshot.allBookmarks().length === 0 || currentFolder === null) return <EmptyState />;
  const groupsClassName = view === 'list' ? 'groups groups--list' : 'groups groups--grid';
  return (
    <>
      {state.status === 'error' && <ReadError message={state.message} onRetry={onRetry} />}
      <FolderHeader snapshot={snapshot} folder={currentFolder} onSelectFolder={onSelectFolder} />
      {isEmptyFolder(currentFolder) ? (
        <p className="empty empty--folder">这个文件夹是空的</p>
      ) : (
        <div className={groupsClassName} data-view={view}>
          {folderGroups(snapshot, currentFolder.id).map((group) => (
            <FolderGroupSection
              key={`${group.kind}:${group.folderId}`}
              snapshot={snapshot}
              folderId={group.folderId}
              kind={group.kind}
              collapsed={collapsedGroups.has(`${group.kind}:${group.folderId}`)}
              onToggle={toggleGroup}
              onEnterFolder={onSelectFolder}
            />
          ))}
        </div>
      )}
    </>
  );
}
