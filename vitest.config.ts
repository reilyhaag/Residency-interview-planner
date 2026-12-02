import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  // Loads .env so tests see the same settings as the app.
  test: { environment: "node", env: loadEnv("test", process.cwd(), "") },
});
