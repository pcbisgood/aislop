import { randomBytes } from "node:crypto";
import { loadEnv } from "../src/lib/env";

loadEnv();

async function main() {
  const { pool, q1 } = await import("../src/lib/db");
  const { hashPassword } = await import("../src/lib/auth");
  const { newId } = await import("../src/lib/ids");

  const username = process.argv[2] ?? process.env.ADMIN_USERNAME ?? "admin";
  const password = process.argv[3] ?? process.env.ADMIN_PASSWORD ?? randomBytes(12).toString("base64url");
  const generated = !process.argv[3] && !process.env.ADMIN_PASSWORD;
  if (password.length < 12) {
    console.error("Password must be at least 12 characters.");
    process.exit(1);
  }
  const existing = await q1<{ id: string }>(`SELECT id FROM admins WHERE username = $1`, [username]);
  if (existing) {
    await pool.query(`UPDATE admins SET password_hash = $2 WHERE id = $1`, [existing.id, hashPassword(password)]);
    console.log(`Updated password for admin "${username}".`);
  } else {
    await pool.query(`INSERT INTO admins (id, username, password_hash) VALUES ($1,$2,$3)`, [
      newId("adm"),
      username,
      hashPassword(password),
    ]);
    console.log(`Created admin "${username}".`);
  }
  if (generated) console.log(`Generated password: ${password}`);
  await pool.end();
}

void main();
