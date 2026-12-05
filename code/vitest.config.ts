import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Loads .env so the database isolation test can find DATABASE_URL.
    env: loadEnv("test", process.cwd(), ""),
  },
});
