import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  // Loads DATABASE_URL from .env so the database-backed permission tests run locally (they skip without it).
  test: { environment: "node", env: loadEnv("test", process.cwd(), "") },
});
