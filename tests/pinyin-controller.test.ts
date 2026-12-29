import { describe, expect, it } from 'vitest';
import type { RawBookmarkNode } from '~/src/domain/raw-tree';
import { buildBookmarkSnapshot } from '~/src/domain/snapshot';
import { createPinyinLayer } from '~/src/search/pinyin';
import { createPinyinController, type PinyinLayerBuilder } from '~/src/search/pinyin-controller';
import { buildSearchIndex } from '~/src/search/search-index';

function bookmark(id: string, title: string, url: string): RawBookmarkNode {
  return { id, title, url };
}

function treeOf(children: readonly RawBookmarkNode[]): readonly RawBookmarkNode[] {
  return [{ id: '0', title: '', children: [{ id: '1', title: '书签栏', children: [...children] }] }];
}

function snapshotOf(children: readonly RawBookmarkNode[], revision = 1) {
  return buildBookmarkSnapshot(treeOf(children), revision);
}

/** 等异步加载链走完（真实加载是动态 import 的 Promise）。 */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('拼音索引按需加载：状态机与层接入', () => {
  it('快照到来只到 idle；出现搜索意图才 loading；库就绪后 ready 并把拼音层接入索引', async () => {
    const snapshot = snapshotOf([bookmark('xhs', '小红书', 'https://example.org/')]);
    let calls = 0;
    let resolveLoad: (builder: PinyinLayerBuilder) => void = () => undefined;
    const controller = createPinyinController(() => {
      calls += 1;
      return new Promise<PinyinLayerBuilder>((resolve) => {
        resolveLoad = resolve;
      });
    });
    controller.setSnapshot(snapshot);
    expect(controller.getState().status).toBe('idle');
    expect(calls).toBe(0);
    expect(buildSearchIndex(snapshot).search('xhs').ids).toEqual([]);

    const statuses: string[] = [];
    controller.subscribe(() => statuses.push(controller.getState().status));
    controller.requestLoad();
    expect(controller.getState().status).toBe('loading');
    expect(calls).toBe(1);
    controller.requestLoad();
    expect(calls).toBe(1);

    resolveLoad(createPinyinLayer);
    await settle();
    const state = controller.getState();
    expect(state.status).toBe('ready');
    expect(state.revision).toBe(1);
    expect(statuses).toEqual(['loading', 'ready']);
    expect(state.layer).not.toBeNull();
    const index = buildSearchIndex(snapshot, state.layer === null ? [] : [state.layer]);
    expect(index.search('xhs').ids).toEqual(['xhs']);
  });

  it('快照还没到时的搜索意图：有汉字的快照到了自动加载', () => {
    let calls = 0;
    const controller = createPinyinController(() => {
      calls += 1;
      return Promise.resolve(createPinyinLayer);
    });
    controller.requestLoad();
    expect(calls).toBe(0);
    controller.setSnapshot(snapshotOf([bookmark('xhs', '小红书', 'https://example.org/')]));
    expect(controller.getState().status).toBe('loading');
    expect(calls).toBe(1);
  });

  it('同一 revision 只构建一次拼音层；新 revision 到来时重建一次', async () => {
    const rev1 = snapshotOf([bookmark('xhs', '小红书', 'https://example.org/')], 1);
    const rev2 = snapshotOf(
      [
        bookmark('xhs', '小红书', 'https://example.org/'),
        bookmark('bili', '哔哩哔哩', 'https://example.net/'),
      ],
      2,
    );
    const builds: number[] = [];
    const controller = createPinyinController(async () => (snapshot) => {
      builds.push(snapshot.revision);
      return createPinyinLayer(snapshot);
    });

    controller.setSnapshot(rev1);
    controller.requestLoad();
    expect(controller.getState().status).toBe('loading');
    await settle();
    expect(controller.getState().status).toBe('ready');
    expect(builds).toEqual([1]);

    controller.requestLoad();
    controller.setSnapshot(rev1);
    await settle();
    expect(builds).toEqual([1]);

    controller.setSnapshot(rev2);
    const state = controller.getState();
    expect(state.status).toBe('ready');
    expect(state.revision).toBe(2);
    expect(builds).toEqual([1, 2]);
    const index = buildSearchIndex(rev2, state.layer === null ? [] : [state.layer]);
    expect(index.search('bl').ids).toEqual(['bili']);

    controller.setSnapshot(rev2);
    controller.requestLoad();
    expect(builds).toEqual([1, 2]);
  });

  it('加载期间快照更新：就绪后按最新 revision 构建一次拼音层', async () => {
    const rev1 = snapshotOf([bookmark('xhs', '小红书', 'https://example.org/')], 1);
    const rev2 = snapshotOf([bookmark('bili', '哔哩哔哩', 'https://example.net/')], 2);
    const builds: number[] = [];
    let resolveLoad: (builder: PinyinLayerBuilder) => void = () => undefined;
    const controller = createPinyinController(
      () =>
        new Promise<PinyinLayerBuilder>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    controller.setSnapshot(rev1);
    controller.requestLoad();
    controller.setSnapshot(rev2);
    expect(controller.getState().status).toBe('loading');
    resolveLoad((snapshot) => {
      builds.push(snapshot.revision);
      return createPinyinLayer(snapshot);
    });
    await settle();
    expect(controller.getState().status).toBe('ready');
    expect(controller.getState().revision).toBe(2);
    expect(builds).toEqual([2]);
  });

  it('全部标题没有汉字：状态为 not-needed，永不加载；之后出现中文回到 idle 再按需加载', async () => {
    let calls = 0;
    const controller = createPinyinController(async () => {
      calls += 1;
      return createPinyinLayer;
    });
    const englishOnly = snapshotOf([
      bookmark('github', 'GitHub', 'https://github.com/'),
      bookmark('vite', 'Vite', 'https://vite.dev/'),
    ]);

    controller.requestLoad();
    controller.setSnapshot(englishOnly);
    expect(controller.getState().status).toBe('not-needed');
    controller.requestLoad();
    controller.requestLoad();
    await settle();
    expect(calls).toBe(0);
    expect(controller.getState().status).toBe('not-needed');
    expect(controller.getState().layer).toBeNull();

    controller.setSnapshot(
      snapshotOf(
        [
          bookmark('github', 'GitHub', 'https://github.com/'),
          bookmark('xhs', '小红书', 'https://example.org/'),
        ],
        2,
      ),
    );
    expect(controller.getState().status).toBe('idle');
    controller.requestLoad();
    expect(controller.getState().status).toBe('loading');
    await settle();
    expect(calls).toBe(1);
    expect(controller.getState().status).toBe('ready');
  });

  it('加载失败：状态为 failed，基础层搜索照常可用，且不会反复重试', async () => {
    let calls = 0;
    const controller = createPinyinController(() => {
      calls += 1;
      return Promise.reject(new Error('拼音库加载失败'));
    });
    const snapshot = snapshotOf([
      bookmark('github', 'GitHub', 'https://github.com/'),
      bookmark('xhs', '小红书', 'https://example.org/'),
    ]);

    controller.setSnapshot(snapshot);
    controller.requestLoad();
    expect(controller.getState().status).toBe('loading');
    await settle();
    const state = controller.getState();
    expect(state.status).toBe('failed');
    expect(state.layer).toBeNull();

    const index = buildSearchIndex(snapshot, state.layer === null ? [] : [state.layer]);
    expect(index.search('git').ids).toEqual(['github']);
    expect(index.search('xhs').ids).toEqual([]);

    controller.requestLoad();
    await settle();
    expect(calls).toBe(1);
    expect(controller.getState().status).toBe('failed');
  });
});
