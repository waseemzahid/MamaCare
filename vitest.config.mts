import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
      // Server modules import "server-only"; tests run in Node, so stub it.
      "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // One file at a time: tests share seeded accounts.
    fileParallelism: false,
    testTimeout: 60_000,
    // Never forward test-account codes to a real inbox during tests.
    env: { DEV_MAIL_FORWARD_TO: "", WHATSAPP_ACCESS_TOKEN: "", WHATSAPP_SEND_TO_ALL: "" },
    hookTimeout: 180_000,
  },
});
