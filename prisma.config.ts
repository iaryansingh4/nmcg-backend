import { existsSync } from "fs";
import dotenv from "dotenv";
import { defineConfig } from "prisma/config";

// Server: .env. Local development: .env.dev (same file `npm run dev` uses).
dotenv.config({ path: existsSync(".env") ? ".env" : ".env.dev" });

// Introspection/generation only. This service shares its database with GeoServer
// and the vector layers (gtbl_*), so `prisma migrate` / `prisma db push` must NOT
// be run against it. Use `npm run db:pull` to check schema.prisma against the live DB.
export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    // Not env("DATABASE_URL"): that throws when unset, which would break
    // `prisma generate` (postinstall) on machines without a .env.
    url: process.env.DATABASE_URL ?? "",
  },
});
