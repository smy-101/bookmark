import { buildBookmarkSnapshot, type BookmarkSnapshot } from '~/src/domain/snapshot';
import type { BookmarkChangeEvent, BookmarkSource } from './bookmark-source';

/** 收到事件后等这么久再重新读取，把一连串事件合成一次读取。 */
const DEBOUNCE_MS = 100;
/** 导入期间的静默窗口：创建事件停下来这么久才读；导入结束事件丢了也靠它兜底。 */
const IMPORT_SILENCE_MS = 5_000;

/**
 * 同步协调器对外的状态。
 * - loading：还没有任何快照（只在启动读取期间）。
 * - ready：有快照；刷新期间保持 ready，不闪骨架。
 * - error：读取失败；snapshot 是上一次成功的快照（没有则 null），界面据此决定是整体报错还是在列表上方提示。
 */
export type SyncState =
  | { readonly status: 'loading'; readonly snapshot: null }
  | { readonly status: 'ready'; readonly snapshot: BookmarkSnapshot }
  | { readonly status: 'error'; readonly snapshot: BookmarkSnapshot | null; readonly message: string };

export interface SyncCoordinator {
  getState(): SyncState;
  /** 状态变化时同步通知；返回取消订阅函数。签名贴合 useSyncExternalStore。 */
  subscribe(listener: () => void): () => void;
  /** 开始同步（启动读取 + 监听事件）。重复调用无副作用。 */
  start(): void;
  /** error 状态下重新读取。 */
  retry(): void;
}

/**
 * 同步协调器（spec「同步协调器」）：启动读一次，之后每来一个事件就在防抖后重读整棵树并提交新快照。
 * 不做增量修改。
 *
 * 双序号：`urgentSeq` 只由需要立即刷新的事件递增，用来判断在途读取是否过期；
 * 导入期间的创建事件不递增它，所以不会把在途读取作废（否则大量导入事件会让读取永远完不成）。
 */
export function createSyncCoordinator(source: BookmarkSource): SyncCoordinator {
  let state: SyncState = { status: 'loading', snapshot: null };
  let revision = 0;
  let started = false;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let urgentSeq = 0;
  let importing = false;
  /** 每次读取一个令牌；只有最新一次读取的结果才算数。 */
  let latestRead = 0;
  const listeners = new Set<() => void>();

  function setState(next: SyncState): void {
    state = next;
    for (const listener of listeners) listener();
  }

  function onEvent(event: BookmarkChangeEvent): void {
    switch (event.type) {
      case 'created':
        if (!importing) urgentSeq += 1;
        break;
      case 'import-began':
        importing = true;
        break;
      case 'import-ended':
        importing = false;
        urgentSeq += 1;
        break;
      default:
        urgentSeq += 1;
    }
    scheduleRead();
  }

  function scheduleRead(): void {
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    const waitMs = importing ? IMPORT_SILENCE_MS : DEBOUNCE_MS;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      // 静默到期就当导入已结束，免得导入结束事件丢了之后一直按导入处理。
      importing = false;
      void refresh();
    }, waitMs);
  }

  async function refresh(): Promise<void> {
    const read = ++latestRead;
    const urgentAtStart = urgentSeq;
    try {
      const tree = await source.readTree();
      // 已有更新的读取在途，或期间来过需要立即刷新的事件（防抖后那次读取会顶上）：这次的结果作废。
      if (read !== latestRead || urgentAtStart !== urgentSeq) return;
      revision += 1;
      setState({ status: 'ready', snapshot: buildBookmarkSnapshot(tree, revision) });
    } catch (error) {
      if (read !== latestRead || urgentAtStart !== urgentSeq) return;
      setState({
        status: 'error',
        snapshot: state.snapshot,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start: () => {
      if (started) return;
      started = true;
      source.subscribe(onEvent);
      void refresh();
    },
    retry: () => {
      if (state.status !== 'error') return;
      setState(state.snapshot === null ? { status: 'loading', snapshot: null } : { status: 'ready', snapshot: state.snapshot });
      void refresh();
    },
  };
}
