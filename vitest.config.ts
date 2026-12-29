import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** Seam 1：纯逻辑单测，node 环境，不碰 DOM、不引用 chrome。 */
export default defineConfig({
  resolve: {
    // 与 WXT 生成的 tsconfig paths 一致，源码里统一用 `~/` 引用仓库根。
    alias: { '~': fileURLToPath(new URL('.', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
