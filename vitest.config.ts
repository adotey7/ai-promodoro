import { defineConfig } from "vitest/config";

// Vite 8+ resolves tsconfig paths natively (resolve.tsconfigPaths) — the
// vite-tsconfig-paths plugin is deprecated and redundant.
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
