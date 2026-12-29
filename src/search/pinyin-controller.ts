import type { BookmarkSnapshot } from '~/src/domain/snapshot';
import { containsHan } from './han';
import type { SearchLayer } from './search-index';

/** 拼音索引对外的加载状态（spec「搜索引擎」按需加载）。 */
export type PinyinLoadState = 'idle' | 'loading' | 'ready' | 'failed' | 'not-needed';

/** 从快照构建拼音匹配层（真实实现用 pinyin-pro；测试可注入）。 */
export type PinyinLayerBuilder = (snapshot: BookmarkSnapshot) => SearchLayer;

/** 加载拼音库并返回层构建函数；真实实现动态 import 拼音库所在模块，保证它是独立 chunk。 */
export type PinyinLoader = () => Promise<PinyinLayerBuilder>;

export interface PinyinIndexState {
  readonly status: PinyinLoadState;
  /** 当前快照的 revision；还没有快照时为 null。 */
  readonly revision: number | null;
  /** 就绪后对应当前快照的拼音层；其余状态为 null。 */
  readonly layer: SearchLayer | null;
}

export interface PinyinController {
  /** 状态变化时同步通知；返回取消订阅函数。签名贴合 useSyncExternalStore。 */
  subscribe(listener: () => void): () => void;
  getState(): PinyinIndexState;
  /** 同步当前书签快照（同步协调器每提交一次就调一次）。 */
  setSnapshot(snapshot: BookmarkSnapshot | null): void;
  /** 出现搜索意图（悬停 / 聚焦搜索框、按 `/`、打开面板）时调用；按需开始加载。 */
  requestLoad(): void;
}

/** 真实加载器：动态 import 才会让 pinyin-pro 落到独立 chunk，首屏脚本不包含它。 */
async function loadPinyinLayer(): Promise<PinyinLayerBuilder> {
  const { createPinyinLayer } = await import('./pinyin');
  return createPinyinLayer;
}

/**
 * 拼音索引控制器（spec「搜索引擎」按需加载）：幂等、无 DOM、无 chrome。
 * - 只在出现搜索意图时加载；全部标题没有汉字时状态为 `not-needed`，永不加载。
 * - 拼音库就绪后为当前快照追加拼音层；同一 revision 只构建一次。
 * - 加载失败进入 `failed`，不影响基础层搜索。
 */
export function createPinyinController(loader: PinyinLoader = loadPinyinLayer): PinyinController {
  const listeners = new Set<() => void>();
  let snapshot: BookmarkSnapshot | null = null;
  let status: PinyinLoadState = 'idle';
  let builder: PinyinLayerBuilder | null = null;
  let layer: SearchLayer | null = null;
  let builtRevision: number | null = null;
  let loadStarted = false;
  /** 快照还没到时出现的搜索意图，等快照到了再判断有没有汉字。 */
  let pendingRequest = false;
  let current: PinyinIndexState = Object.freeze({ status, revision: null, layer: null });

  function publish(): void {
    const revision = snapshot === null ? null : snapshot.revision;
    if (current.status === status && current.revision === revision && current.layer === layer) return;
    current = Object.freeze({ status, revision, layer });
    for (const listener of listeners) listener();
  }

  function snapshotHasHan(): boolean {
    return snapshot !== null && snapshot.allBookmarks().some((bookmark) => containsHan(bookmark.displayName));
  }

  function startLoad(): void {
    loadStarted = true;
    pendingRequest = false;
    status = 'loading';
    publish();
    let loading: Promise<PinyinLayerBuilder>;
    try {
      loading = loader();
    } catch {
      loading = Promise.reject(new Error('拼音库加载失败'));
    }
    loading.then(
      (createLayer) => {
        builder = createLayer;
        reconcile();
        publish();
      },
      () => {
        status = 'failed';
        layer = null;
        builtRevision = null;
        publish();
      },
    );
  }

  function reconcile(): void {
    if (snapshot === null) {
      status = 'idle';
      layer = null;
      builtRevision = null;
      return;
    }
    if (!snapshotHasHan()) {
      pendingRequest = false;
      status = 'not-needed';
      layer = null;
      builtRevision = null;
      return;
    }
    if (builder !== null) {
      pendingRequest = false;
      if (layer === null || builtRevision !== snapshot.revision) {
        layer = builder(snapshot);
        builtRevision = snapshot.revision;
      }
      status = 'ready';
      return;
    }
    if (status === 'loading' || status === 'failed') return;
    if (pendingRequest && !loadStarted) {
      startLoad();
      return;
    }
    status = 'idle';
  }

  function setSnapshot(next: BookmarkSnapshot | null): void {
    snapshot = next;
    reconcile();
    publish();
  }

  function requestLoad(): void {
    if (snapshot === null) {
      pendingRequest = true;
      return;
    }
    if (!snapshotHasHan()) {
      reconcile();
      publish();
      return;
    }
    pendingRequest = true;
    reconcile();
    publish();
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getState(): PinyinIndexState {
      return current;
    },
    setSnapshot,
    requestLoad,
  };
}
