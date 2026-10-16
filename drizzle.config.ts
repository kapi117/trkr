import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

// `pnpm db:push` targets local dev; `pnpm db:push:prod` targets Neon
config({ path: process.env.DB_ENV === "prod" ? ".env.local" : ".env.development.local" });

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL!,
  },
});
