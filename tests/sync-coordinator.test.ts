import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookmarkChangeEvent, BookmarkSource } from '~/src/sync/bookmark-source';
import { createSyncCoordinator } from '~/src/sync/coordinator';
import type { RawBookmarkNode } from '~/src/domain/raw-tree';
import type { SyncState } from '~/src/sync/coordinator';

const TREE: readonly RawBookmarkNode[] = [
  {
    id: '0',
    title: '',
    children: [
      { id: '1', title: '书签栏', children: [{ id: 'a', title: 'A', url: 'https://a.example/' }] },
      { id: '2', title: '其他书签', children: [] },
    ],
  },
];

/** 带一条书签的树，用来和 TREE 区分"提交的是哪次读取"。 */
const TREE_WITH_B: readonly RawBookmarkNode[] = [
  {
    id: '0',
    title: '',
    children: [
      {
        id: '1',
        title: '书签栏',
        children: [
          { id: 'a', title: 'A', url: 'https://a.example/' },
          { id: 'b', title: 'B', url: 'https://b.example/' },
        ],
      },
      { id: '2', title: '其他书签', children: [] },
    ],
  },
];

interface PendingRead {
  resolve: (tree: readonly RawBookmarkNode[]) => void;
  reject: (error: unknown) => void;
}

/** 假的书签来源：读取挂起，由测试决定何时、以什么结果完成；事件由测试显式发出。 */
function fakeBookmarkSource() {
  const listeners = new Set<(event: BookmarkChangeEvent) => void>();
  const pending: PendingRead[] = [];
  const source: BookmarkSource = {
    readTree: () =>
      new Promise((resolve, reject) => {
        pending.push({ resolve, reject });
      }),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return {
    source,
    get readCount(): number {
      return pending.length;
    },
    emit: (event: BookmarkChangeEvent): void => {
      for (const listener of listeners) listener(event);
    },
    nextRead: (): PendingRead => {
      const read = pending.shift();
      if (read === undefined) throw new Error('没有挂起的读取');
      return read;
    },
  };
}

/** 让已 resolve / reject 的 promise 的后续代码跑完。 */
async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

describe('同步协调器', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('启动时读取一次并提交；之后 start() 再被调用也不重复读取', async () => {
    const fake = fakeBookmarkSource();
    const coordinator = createSyncCoordinator(fake.source);
    expect(coordinator.getState()).toEqual({ status: 'loading', snapshot: null });

    coordinator.start();
    coordinator.start();
    expect(fake.readCount).toBe(1);

    fake.nextRead().resolve(TREE);
    await flush();

    const state = coordinator.getState();
    expect(state.status).toBe('ready');
    expect(state.status === 'ready' && state.snapshot.revision).toBe(1);
    expect(state.status === 'ready' && state.snapshot.folder('1')?.displayName).toBe('书签栏');
  });

  it('事件风暴防抖后只重新读取一次、只提交一次，revision 递增', async () => {
    const fake = fakeBookmarkSource();
    const coordinator = createSyncCoordinator(fake.source);
    const commits: number[] = [];
    coordinator.subscribe(() => {
      const state = coordinator.getState();
      if (state.status === 'ready') commits.push(state.snapshot.revision);
    });
    coordinator.start();
    fake.nextRead().resolve(TREE);
    await flush();
    expect(commits).toEqual([1]);

    for (let i = 0; i < 20; i++) {
      fake.emit({ type: i % 2 === 0 ? 'created' : 'removed' });
      await vi.advanceTimersByTimeAsync(10);
    }
    // 20 × 10 ms = 200 ms 已过，但每个事件都重置了防抖，所以此刻还没读。
    expect(fake.readCount).toBe(0);
    await vi.advanceTimersByTimeAsync(100);

    expect(fake.readCount).toBe(1);
    fake.nextRead().resolve(TREE_WITH_B);
    await flush();

    expect(commits).toEqual([1, 2]);
    expect(coordinator.getState().status).toBe('ready');
  });

  it('过期的在途读取被丢弃：期间来过需要立即刷新的事件，就以更晚的读取为准', async () => {
    const fake = fakeBookmarkSource();
    const coordinator = createSyncCoordinator(fake.source);
    coordinator.start();

    fake.emit({ type: 'changed' });
    await vi.advanceTimersByTimeAsync(100);
    expect(fake.readCount).toBe(2);

    // 第一次读取（过期）先回来：不该提交。
    fake.nextRead().resolve(TREE);
    await flush();
    expect(coordinator.getState()).toEqual({ status: 'loading', snapshot: null });

    fake.nextRead().resolve(TREE_WITH_B);
    await flush();
    const state = coordinator.getState();
    expect(state.status).toBe('ready');
    expect(state.status === 'ready' && state.snapshot.bookmark('b')).toBeDefined();
    expect(state.status === 'ready' && state.snapshot.revision).toBe(1);
  });

  it('导入期间的创建事件不作废在途读取；导入结束后再做一次权威读取', async () => {
    const fake = fakeBookmarkSource();
    const coordinator = createSyncCoordinator(fake.source);
    coordinator.start();

    fake.emit({ type: 'import-began' });
    for (let i = 0; i < 50; i++) fake.emit({ type: 'created' });
    await vi.advanceTimersByTimeAsync(100);
    // 导入中要等静默，100 ms 防抖过了也不读。
    expect(fake.readCount).toBe(1);

    // 在途的首次读取照常提交，没有被导入事件作废。
    fake.nextRead().resolve(TREE);
    await flush();
    const afterImportEvents = coordinator.getState();
    expect(afterImportEvents.status === 'ready' && afterImportEvents.snapshot.revision).toBe(1);

    fake.emit({ type: 'import-ended' });
    await vi.advanceTimersByTimeAsync(100);
    expect(fake.readCount).toBe(1);
    fake.nextRead().resolve(TREE_WITH_B);
    await flush();
    const final = coordinator.getState();
    expect(final.status === 'ready' && final.snapshot.revision).toBe(2);
  });

  it('导入迟迟不结束：静默约 5 秒后兜底读取，并退出导入态', async () => {
    const fake = fakeBookmarkSource();
    const coordinator = createSyncCoordinator(fake.source);
    coordinator.start();
    fake.nextRead().resolve(TREE);
    await flush();

    fake.emit({ type: 'import-began' });
    fake.emit({ type: 'created' });
    await vi.advanceTimersByTimeAsync(3_000);
    fake.emit({ type: 'created' }); // 静默窗口重新计时
    await vi.advanceTimersByTimeAsync(4_999);
    expect(fake.readCount).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.readCount).toBe(1);
    fake.nextRead().resolve(TREE_WITH_B);
    await flush();
    const afterWatchdog = coordinator.getState();
    expect(afterWatchdog.status === 'ready' && afterWatchdog.snapshot.revision).toBe(2);

    // 已经不在导入态：普通的创建事件又是 100 ms 防抖。
    fake.emit({ type: 'created' });
    await vi.advanceTimersByTimeAsync(100);
    expect(fake.readCount).toBe(1);
    fake.nextRead().resolve(TREE);
    await flush();
    const end = coordinator.getState();
    expect(end.status === 'ready' && end.snapshot.revision).toBe(3);
  });

  it('读取失败进入 error 并给出原因；retry() 成功后恢复 ready', async () => {
    const fake = fakeBookmarkSource();
    const coordinator = createSyncCoordinator(fake.source);
    coordinator.start();
    fake.nextRead().reject(new Error('boom'));
    await flush();

    const failed = coordinator.getState();
    expect(failed).toEqual({ status: 'error', snapshot: null, message: 'boom' });

    coordinator.retry();
    expect(coordinator.getState()).toEqual({ status: 'loading', snapshot: null });
    fake.nextRead().resolve(TREE);
    await flush();
    const recovered = coordinator.getState();
    expect(recovered.status === 'ready' && recovered.snapshot.revision).toBe(1);
  });

  it('刷新失败时保留上一次的快照，重试成功后提交新快照', async () => {
    const fake = fakeBookmarkSource();
    const coordinator = createSyncCoordinator(fake.source);
    coordinator.start();
    fake.nextRead().resolve(TREE);
    await flush();

    fake.emit({ type: 'created' });
    await vi.advanceTimersByTimeAsync(100);
    fake.nextRead().reject(new Error('quota'));
    await flush();

    const failed = coordinator.getState();
    expect(failed.status).toBe('error');
    expect(failed.status === 'error' && failed.snapshot?.revision).toBe(1);
    expect(failed.status === 'error' && failed.message).toBe('quota');

    coordinator.retry();
    fake.nextRead().resolve(TREE_WITH_B);
    await flush();
    const recovered: SyncState = coordinator.getState();
    expect(recovered.status === 'ready' && recovered.snapshot.revision).toBe(2);
  });

  it('状态变化时通知订阅者，退订后不再通知', async () => {
    const fake = fakeBookmarkSource();
    const coordinator = createSyncCoordinator(fake.source);
    let notified = 0;
    const unsubscribe = coordinator.subscribe(() => {
      notified++;
    });
    coordinator.start();
    fake.nextRead().resolve(TREE);
    await flush();
    expect(notified).toBe(1);

    unsubscribe();
    fake.emit({ type: 'moved' });
    await vi.advanceTimersByTimeAsync(100);
    fake.nextRead().resolve(TREE);
    await flush();
    expect(notified).toBe(1);
  });
});
