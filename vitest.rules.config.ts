import { defineConfig } from 'vitest/config';

/**
 * Firestore rules tests, outside `ng test`: they need the emulator, which `npm run test:rules`
 * starts (and stops) around them.
 */
export default defineConfig({
  test: {
    include: ['tests/rules/**/*.spec.ts'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});
