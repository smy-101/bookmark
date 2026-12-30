import { useCallback, useState, type JSX } from 'react';
import type { SyncState } from '~/src/sync/coordinator';
import type { ViewPreference } from '~/src/domain/preferences';
import type { BookmarkSnapshot, SnapshotFolder } from '~/src/domain/snapshot';
import { folderGroups, isEmptyFolder } from '~/src/domain/navigation';
import { FolderGroupSection } from './group';
import { AlertIcon, FolderIcon } from './icons';

/** 当前文件夹标题（H1）的 id：直属书签组用它做 aria-labelledby。 */
export const FOLDER_TITLE_ID = 'folder-title';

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

/** 一个书签都没有：说明原因，并告诉用户下一步去哪做（扩展只读，不能代劳）。 */
function EmptyLibrary(): JSX.Element {
  return (
    <div className="empty empty--library" role="status">
      <FolderIcon className="empty__icon" />
      <p className="empty__title">还没有书签</p>
      <p className="empty__hint">在 Chrome 里点地址栏右边的星标，把网页存成书签；存好后这里会自动出现。</p>
    </div>
  );
}

/** 当前文件夹是空的。 */
function EmptyFolder(): JSX.Element {
  return (
    <div className="empty empty--folder" role="status">
      <FolderIcon className="empty__icon" />
      <p className="empty__title">这个文件夹是空的</p>
      <p className="empty__hint">书签照旧在 Chrome 里整理；往这个文件夹里放进书签或文件夹后，这里会自动出现。</p>
    </div>
  );
}

/**
 * 读取失败：给一句人话和一步能做的事（重试），原始错误信息折进「详情」。
 * stale 为真表示还有上一次的快照在显示，只是这次没读到最新的。
 */
function ReadError({
  message,
  stale,
  onRetry,
}: {
  readonly message: string;
  readonly stale: boolean;
  readonly onRetry: () => void;
}): JSX.Element {
  return (
    <div className="error" role="alert">
      <AlertIcon className="error__icon" />
      <div className="error__body">
        <p className="error__title">书签读取失败</p>
        <p className="error__detail">
          {stale
            ? '这次没读到最新的书签，下面显示的是上一次的内容。'
            : '没能读到 Chrome 里的书签，多半是一时的问题。'}
        </p>
        <button type="button" className="error__retry" onClick={onRetry}>
          重试
        </button>
        {message !== '' && (
          <details className="error__more">
            <summary>详情</summary>
            <p className="error__message">{message}</p>
          </details>
        )}
      </div>
    </div>
  );
}

/**
 * 主视图头部：文件夹图标 + 面包屑。祖先文件夹是可点的面包屑，最后一项就是当前文件夹的 H1
 * （同一行里放大加粗，不再在标题下面重复一遍当前文件夹）。
 */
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
  const path = ancestors.slice(0, -1);
  const list = (
    <ol className="breadcrumbs__list">
      {path.map((ancestor) => (
        <li key={ancestor.id} className="breadcrumbs__item">
          <button type="button" className="breadcrumbs__link" onClick={() => onSelectFolder(ancestor.id)}>
            {ancestor.displayName}
          </button>
        </li>
      ))}
      <li className="breadcrumbs__item">
        <h1 id={FOLDER_TITLE_ID} className="breadcrumbs__current" aria-current="page">
          {folder.displayName}
        </h1>
      </li>
    </ol>
  );
  return (
    <header className="folder-header">
      <FolderIcon className="folder-header__icon" />
      {path.length > 0 ? (
        <nav className="breadcrumbs" aria-label="面包屑">
          {list}
        </nav>
      ) : (
        <div className="breadcrumbs">{list}</div>
      )}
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
  if (snapshot === null) return <ReadError message={state.status === 'error' ? state.message : ''} stale={false} onRetry={onRetry} />;
  if (snapshot.allBookmarks().length === 0 || currentFolder === null) return <EmptyLibrary />;
  const groupsClassName = view === 'list' ? 'groups groups--list' : 'groups groups--grid';
  return (
    <>
      {state.status === 'error' && <ReadError message={state.message} stale onRetry={onRetry} />}
      <FolderHeader snapshot={snapshot} folder={currentFolder} onSelectFolder={onSelectFolder} />
      {isEmptyFolder(currentFolder) ? (
        <EmptyFolder />
      ) : (
        <div className={groupsClassName} data-view={view}>
          {folderGroups(snapshot, currentFolder.id).map((group) => (
            <FolderGroupSection
              key={`${group.kind}:${group.folderId}`}
              snapshot={snapshot}
              folderId={group.folderId}
              kind={group.kind}
              chips={group.chips}
              collapsed={collapsedGroups.has(`${group.kind}:${group.folderId}`)}
              labelledBy={FOLDER_TITLE_ID}
              onToggle={toggleGroup}
              onEnterFolder={onSelectFolder}
            />
          ))}
        </div>
      )}
    </>
  );
}
