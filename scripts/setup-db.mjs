import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const dbPath = path.resolve(process.cwd(), process.env.DATABASE_URL ?? "./data/partnerscope.db");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS __migrations (
    name TEXT PRIMARY KEY,
    applied_at INTEGER NOT NULL
  );
`);

const migrationDir = path.resolve(process.cwd(), "drizzle");
const files = fs.existsSync(migrationDir)
  ? fs.readdirSync(migrationDir).filter((f) => f.endsWith(".sql")).sort()
  : [];

for (const file of files) {
  const already = db.prepare("SELECT 1 FROM __migrations WHERE name = ?").get(file);
  if (already) continue;
  const sql = fs.readFileSync(path.join(migrationDir, file), "utf8");
  const statements = sql
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);
  const apply = db.transaction(() => {
    for (const statement of statements) db.exec(statement);
    db.prepare("INSERT INTO __migrations (name, applied_at) VALUES (?, ?)").run(file, Date.now());
  });
  apply();
  console.log(`[db] applied ${file}`);
}

const chains = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "config/chains.json"), "utf8"),
);
const seedChain = db.prepare(`
  INSERT INTO chains (key, name, chain_id, rpc_env, explorer_api_base, is_testnet, enabled, updated_at)
  VALUES (@key, @name, @chainId, @rpcEnv, @explorerApiBase, @isTestnet, @enabled, @updatedAt)
  ON CONFLICT(key) DO UPDATE SET
    name = excluded.name,
    chain_id = excluded.chain_id,
    rpc_env = excluded.rpc_env,
    explorer_api_base = excluded.explorer_api_base,
    is_testnet = excluded.is_testnet,
    enabled = excluded.enabled,
    updated_at = excluded.updated_at
`);
for (const chain of chains) {
  seedChain.run({
    ...chain,
    isTestnet: chain.isTestnet ? 1 : 0,
    enabled: chain.enabled ? 1 : 0,
    updatedAt: Date.now(),
  });
}
console.log(`[db] ready at ${dbPath} (${files.length} migrations, ${chains.length} chains)`);
db.close();
