import "server-only";
import mysql, { type Pool } from "mysql2/promise";

// Shared TiDB (MySQL-compatible) connection pool. Server-side only.
// Cached on globalThis so dev hot-reloads don't open a new pool each time.
const globalForDb = globalThis as unknown as { tidbPool?: Pool };

export const db: Pool =
  globalForDb.tidbPool ??
  mysql.createPool({
    host: process.env.TIDB_HOST,
    port: Number(process.env.TIDB_PORT ?? 4000),
    user: process.env.TIDB_USER,
    password: process.env.TIDB_PASSWORD,
    database: process.env.TIDB_DATABASE,
    ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true }, // TiDB Cloud requires TLS
    connectionLimit: 5,
    supportBigNumbers: true,
    timezone: "+05:30", // read and write DATETIME values as Indian time
  });

// Make NOW() and CURRENT_TIMESTAMP return Indian time. Only for a new pool, so hot-reloads don't add listeners.
if (!globalForDb.tidbPool) {
  db.on("connection", (conn) => {
    conn.query("SET time_zone = '+05:30'");
  });
}

if (process.env.NODE_ENV !== "production") globalForDb.tidbPool = db;
