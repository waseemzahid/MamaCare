import { randomBytes } from "node:crypto";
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
    // Never send real WhatsApp messages either (Meta or WasenderAPI).
    env: {
      DEV_MAIL_FORWARD_TO: "", WHATSAPP_ACCESS_TOKEN: "", WHATSAPP_SEND_TO_ALL: "", WHATSAPP_SEND_ALLOWLIST: "",
      WASENDER_ENABLED: "true", WA_SECRETS_KEY: randomBytes(32).toString("base64"), WASENDER_API_URL: "http://127.0.0.1:9/never",
    },
    hookTimeout: 180_000,
  },
});
