import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { maxWorkers: 2, hookTimeout: 180000, testTimeout: 15000 },
});
