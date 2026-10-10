import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// .mts = módulo ES explícito. Evita que Vite cargue la configuración como CommonJS.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/server-only-vacio.ts", import.meta.url)),
    },
  },
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
});
