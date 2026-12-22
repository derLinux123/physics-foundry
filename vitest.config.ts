import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/{unit,integration,conservation}/**/*.test.ts'],
    // Lange Thermikläufe konkurrieren auf langsamen Rechnern um CPU.
    testTimeout: 30_000,
    environment: 'node',
  },
});
