import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    testTimeout: 30_000,
    hookTimeout: 30_000,
    maxConcurrency: 4,
    maxWorkers: 2,
    exclude: [...configDefaults.exclude, "dist/**"],
  },
});
