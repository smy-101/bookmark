import { defineConfig } from 'vitest/config';

/** Seam 1：纯逻辑单测，node 环境，不碰 DOM、不引用 chrome。 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
