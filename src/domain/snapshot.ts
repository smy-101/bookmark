import type { RawBookmarkNode } from './raw-tree';
import { classifyUrl, type UrlClassification } from './url';

/** 文件夹类型：三个根文件夹各一种，其余是普通文件夹。 */
export type FolderType = 'bookmark-bar' | 'other' | 'synced' | 'normal';

/** 根文件夹在 Chrome 原始树里的位置顺序（即根节点的子节点顺序）。 */
const ROOT_TYPES_BY_INDEX: readonly FolderType[] = ['bookmark-bar', 'other', 'synced'];

type RootFolderType = Exclude<FolderType, 'normal'>;

/** 根文件夹的默认显示名：用户没改过名就用它，界面因此始终是简体中文。 */
const DEFAULT_ROOT_NAMES: Readonly<Record<RootFolderType, string>> = {
  'bookmark-bar': '书签栏',
  other: '其他书签',
  synced: '移动设备书签',
};

/** Chrome / Edge 在各 locale 下给根文件夹起的默认标题；命中就当作用户没改过名。 */
const DEFAULT_ROOT_TITLES: Readonly<Record<RootFolderType, ReadonlySet<string>>> = {
  'bookmark-bar': new Set(['书签栏', '收藏夹栏', 'Bookmarks bar']),
  other: new Set(['其他书签', '其他收藏夹', 'Other bookmarks']),
  synced: new Set(['移动设备书签', 'Mobile bookmarks']),
};

/** 没有标题的条目在界面上的显示名。 */
export const UNTITLED_DISPLAY_NAME = '无标题';

/** 去掉首尾空白后当显示名；空的话显示「无标题」，不留空白行。 */
function displayNameOf(title: string): string {
  const trimmed = title.trim();
  return trimmed === '' ? UNTITLED_DISPLAY_NAME : trimmed;
}

/** 根文件夹：用户改过名用用户的名，否则用简体中文默认名。 */
function rootDisplayName(type: RootFolderType, title: string): string {
  const trimmed = title.trim();
  if (trimmed === '' || DEFAULT_ROOT_TITLES[type].has(trimmed)) return DEFAULT_ROOT_NAMES[type];
  return trimmed;
}

export interface SnapshotFolder {
  readonly id: string;
  /** 根文件夹没有父文件夹。 */
  readonly parentId: string | null;
  readonly title: string;
  readonly displayName: string;
  /** 在父文件夹里的位置，即 Chrome 里的顺序。 */
  readonly index: number;
  readonly type: FolderType;
  readonly childFolderIds: readonly string[];
  readonly bookmarkIds: readonly string[];
}

export interface SnapshotBookmark {
  readonly id: string;
  readonly parentId: string;
  readonly title: string;
  readonly displayName: string;
  readonly untitled: boolean;
  readonly url: string;
  /** 网址分类结果：构建快照时算一次，界面与搜索都读它，不再解析地址。 */
  readonly classification: UrlClassification;
  /** 在父文件夹里的位置，即 Chrome 里的顺序。 */
  readonly index: number;
}

interface Collected {
  readonly folders: ReadonlyMap<string, SnapshotFolder>;
  readonly bookmarks: ReadonlyMap<string, SnapshotBookmark>;
  readonly rootFolderIds: readonly string[];
  /** 每个文件夹的全部后代书签数（含直属）。 */
  readonly descendantCounts: ReadonlyMap<string, number>;
  /** 全部书签的前序遍历（Chrome 原顺序）。 */
  readonly bookmarksInOrder: readonly SnapshotBookmark[];
}

function collect(tree: readonly RawBookmarkNode[]): Collected {
  const folders = new Map<string, SnapshotFolder>();
  const bookmarks = new Map<string, SnapshotBookmark>();
  const descendantCounts = new Map<string, number>();
  const bookmarksInOrder: SnapshotBookmark[] = [];
  const rootFolderIds: string[] = [];
  // Chrome 的根节点是 getTree()[0]；它的子节点才是书签栏、其他书签、移动设备书签。
  const rootChildren = tree[0]?.children ?? [];

  /** 访问一个文件夹，返回它全部后代书签数（含直属）。 */
  function visitFolder(node: RawBookmarkNode, parentId: string | null, index: number, type: FolderType): number {
    const childFolderIds: string[] = [];
    const bookmarkIds: string[] = [];
    let descendantCount = 0;
    folders.set(
      node.id,
      Object.freeze({
        id: node.id,
        parentId,
        title: node.title,
        displayName: type === 'normal' ? displayNameOf(node.title) : rootDisplayName(type, node.title),
        index,
        type,
        childFolderIds,
        bookmarkIds,
      }),
    );
    (node.children ?? []).forEach((child, childIndex) => {
      if (child.children !== undefined) {
        childFolderIds.push(child.id);
        descendantCount += visitFolder(child, node.id, childIndex, 'normal');
      } else {
        bookmarkIds.push(child.id);
        descendantCount += 1;
        const url = child.url ?? '';
        const bookmark: SnapshotBookmark = Object.freeze({
          id: child.id,
          parentId: node.id,
          title: child.title,
          displayName: displayNameOf(child.title),
          untitled: child.title.trim() === '',
          url,
          classification: classifyUrl(url),
          index: childIndex,
        });
        bookmarks.set(child.id, bookmark);
        bookmarksInOrder.push(bookmark);
      }
    });
    descendantCounts.set(node.id, descendantCount);
    return descendantCount;
  }

  rootChildren.forEach((node, index) => {
    rootFolderIds.push(node.id);
    visitFolder(node, null, index, ROOT_TYPES_BY_INDEX[index] ?? 'normal');
  });
  // 子项列表是建完才知道的，所以最后再冻。
  for (const folder of folders.values()) {
    Object.freeze(folder.childFolderIds);
    Object.freeze(folder.bookmarkIds);
  }

  return { folders, bookmarks, rootFolderIds, descendantCounts, bookmarksInOrder };
}

/**
 * 书签快照：由原始书签树整体构建，不可变。每次提交整体重建，不做增量修改。
 * `revision` 由提交方（同步协调器）递增。
 */
export class BookmarkSnapshot {
  readonly revision: number;
  readonly rootFolderIds: readonly string[];
  readonly folders: ReadonlyMap<string, SnapshotFolder>;
  readonly bookmarks: ReadonlyMap<string, SnapshotBookmark>;
  readonly #descendantCounts: ReadonlyMap<string, number>;
  readonly #bookmarksInOrder: readonly SnapshotBookmark[];

  constructor(revision: number, collected: Collected) {
    this.revision = revision;
    this.rootFolderIds = Object.freeze([...collected.rootFolderIds]);
    this.folders = collected.folders;
    this.bookmarks = collected.bookmarks;
    this.#descendantCounts = collected.descendantCounts;
    this.#bookmarksInOrder = Object.freeze([...collected.bookmarksInOrder]);
    Object.freeze(this);
  }

  folder(id: string): SnapshotFolder | undefined {
    return this.folders.get(id);
  }

  bookmark(id: string): SnapshotBookmark | undefined {
    return this.bookmarks.get(id);
  }

  /** 某文件夹的直属书签，按 Chrome 顺序。文件夹不存在时为空数组。 */
  directBookmarks(folderId: string): readonly SnapshotBookmark[] {
    const folder = this.folders.get(folderId);
    if (folder === undefined) return [];
    return folder.bookmarkIds.flatMap((id) => this.bookmarks.get(id) ?? []);
  }

  /** 某文件夹的祖先链，从根到自身（含自身），用于面包屑。文件夹不存在时为空数组。 */
  ancestors(folderId: string): readonly SnapshotFolder[] {
    const chain: SnapshotFolder[] = [];
    let folder = this.folders.get(folderId);
    while (folder !== undefined) {
      chain.push(folder);
      folder = folder.parentId === null ? undefined : this.folders.get(folder.parentId);
    }
    return chain.reverse();
  }

  /** 某文件夹的全部后代书签数（含直属）。文件夹不存在时为 0。 */
  descendantBookmarkCount(folderId: string): number {
    return this.#descendantCounts.get(folderId) ?? 0;
  }

  /** 全部书签的前序遍历，即 Chrome 原顺序。 */
  allBookmarks(): readonly SnapshotBookmark[] {
    return this.#bookmarksInOrder;
  }
}

export function buildBookmarkSnapshot(tree: readonly RawBookmarkNode[], revision: number): BookmarkSnapshot {
  return new BookmarkSnapshot(revision, collect(tree));
}
