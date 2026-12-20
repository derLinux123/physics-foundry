import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/{unit,integration,conservation}/**/*.test.ts'],
    environment: 'node',
  },
});
