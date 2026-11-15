import pkg from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import env from "#config/env.config.js";

const { PrismaClient, Prisma } = pkg;

// SSL is opt-in (DATABASE_SSL=true): the current Postgres host does not terminate TLS.
const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: env.DATABASE_POOL_MAX,
  // Avoid handing out connections that a firewall/NAT silently dropped while idle
  // (a likely cause of the legacy API's intermittent 500 on the first request).
  keepAlive: true,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  maxLifetimeSeconds: 1800,
  ...(env.DATABASE_SSL && {
    ssl: { rejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED },
  }),
});

const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

export async function checkDbConnection() {
  await prisma.$queryRaw`SELECT 1`;
}

export { Prisma };
export default prisma;
