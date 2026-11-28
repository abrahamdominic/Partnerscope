import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/**
 * Portable Drizzle schema. All timestamps are epoch milliseconds (integer);
 * all JSON payloads are text columns parsed at the adapter/service boundary.
 * This keeps the same schema usable with the Postgres driver later.
 */

export const chains = sqliteTable(
  "chains",
  {
    key: text("key").primaryKey(),
    name: text("name").notNull(),
    chainId: integer("chain_id"),
    rpcEnv: text("rpc_env"),
    explorerApiBase: text("explorer_api_base"),
    isTestnet: integer("is_testnet", { mode: "boolean" }).notNull().default(false),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    updatedAt: integer("updated_at").notNull(),
  },
);

export const protocols = sqliteTable(
  "protocols",
  {
    slug: text("slug").primaryKey(),
    defillamaId: text("defillama_id"),
    name: text("name").notNull(),
    displayName: text("display_name"),
    symbol: text("symbol"),
    category: text("category"),
    protocolType: text("protocol_type"),
    description: text("description"),
    url: text("url"),
    logo: text("logo"),
    twitter: text("twitter"),
    github: text("github"), // JSON string[]
    chains: text("chains"), // JSON string[]
    audits: text("audits"),
    auditLinks: text("audit_links"), // JSON string[]
    tvl: real("tvl"),
    change1d: real("change_1d"),
    change7d: real("change_7d"),
    source: text("source").notNull(),
    sourceUrl: text("source_url"),
    observedAt: integer("observed_at").notNull(),
  },
  (t) => [
    index("protocols_category_idx").on(t.category),
    index("protocols_tvl_idx").on(t.tvl),
    index("protocols_name_idx").on(t.name),
  ],
);

/** One row per measured value. NULL means unknown, never zero-by-default. */
export const metricObservations = sqliteTable(
  "metric_observations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    protocolSlug: text("protocol_slug").notNull().references(() => protocols.slug),
    kind: text("kind").notNull(),
    value: real("value"),
    valueText: text("value_text"),
    unit: text("unit"),
    chain: text("chain").notNull().default("all"),
    chainId: integer("chain_id"),
    blockNumber: integer("block_number"),
    window: text("window"),
    source: text("source").notNull(),
    sourceUrl: text("source_url"),
    observedAt: integer("observed_at").notNull(),
  },
  (t) => [
    index("metrics_slug_kind_idx").on(t.protocolSlug, t.kind),
    index("metrics_kind_idx").on(t.kind),
  ],
);

export const tvlHistory = sqliteTable(
  "tvl_history",
  {
    protocolSlug: text("protocol_slug").notNull().references(() => protocols.slug),
    chain: text("chain").notNull(),
    date: integer("date").notNull(), // unix seconds from DefiLlama
    tvl: real("tvl"),
    source: text("source").notNull(),
    sourceUrl: text("source_url"),
    observedAt: integer("observed_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.protocolSlug, t.chain, t.date] }),
    index("tvl_history_slug_date_idx").on(t.protocolSlug, t.date),
  ],
);

export const syncState = sqliteTable(
  "sync_state",
  {
    key: text("key").primaryKey(),
    adapter: text("adapter").notNull(),
    status: text("status").notNull(), // ok | degraded | failed
    lastAttemptAt: integer("last_attempt_at"),
    lastSuccessAt: integer("last_success_at"),
    lastError: text("last_error"),
    itemCount: integer("item_count"),
    metadata: text("metadata"), // JSON
  },
);

export const cacheEntries = sqliteTable(
  "cache_entries",
  {
    key: text("key").primaryKey(),
    value: text("value").notNull(),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
  },
  (t) => [index("cache_expires_idx").on(t.expiresAt)],
);

export const onchainReports = sqliteTable(
  "onchain_reports",
  {
    id: text("id").primaryKey(),
    protocolSlug: text("protocol_slug").references(() => protocols.slug),
    chain: text("chain").notNull(),
    address: text("address").notNull(),
    kind: text("kind").notNull(), // contract | usage | money | overlap | full
    fromBlock: integer("from_block"),
    toBlock: integer("to_block"),
    payload: text("payload").notNull(), // JSON
    source: text("source").notNull(),
    sourceUrl: text("source_url"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("onchain_reports_target_idx").on(t.chain, t.address, t.kind)],
);

export const onchainCheckpoints = sqliteTable(
  "onchain_checkpoints",
  {
    chain: text("chain").notNull(),
    address: text("address").notNull(),
    kind: text("kind").notNull(),
    lastBlock: integer("last_block").notNull(),
    lastTimestamp: integer("last_timestamp"),
    cursor: text("cursor"),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.chain, t.address, t.kind] })],
);

export const pipelineLeads = sqliteTable(
  "pipeline_leads",
  {
    id: text("id").primaryKey(),
    protocolSlug: text("protocol_slug").references(() => protocols.slug),
    status: text("status").notNull(),
    nextStep: text("next_step"),
    owner: text("owner"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [uniqueIndex("pipeline_protocol_idx").on(t.protocolSlug)],
);

export const notes = sqliteTable(
  "notes",
  {
    id: text("id").primaryKey(),
    protocolSlug: text("protocol_slug").references(() => protocols.slug),
    kind: text("kind").notNull(), // contact | audit | note | incident
    title: text("title"),
    body: text("body").notNull(),
    sourceUrl: text("source_url"),
    source: text("source").notNull().default("manual"),
    observedAt: integer("observed_at").notNull(),
  },
  (t) => [index("notes_slug_kind_idx").on(t.protocolSlug, t.kind)],
);

export const alerts = sqliteTable(
  "alerts",
  {
    id: text("id").primaryKey(),
    protocolSlug: text("protocol_slug").references(() => protocols.slug),
    kind: text("kind").notNull(), // tvl_move | admin_change | incident
    severity: text("severity").notNull(), // info | warning | critical
    title: text("title").notNull(),
    body: text("body").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    sourceUrl: text("source_url"),
    readAt: integer("read_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("alerts_dedupe_idx").on(t.dedupeKey)],
);

export const scoreSnapshots = sqliteTable(
  "score_snapshots",
  {
    protocolSlug: text("protocol_slug").notNull().references(() => protocols.slug),
    profileId: text("profile_id").notNull(),
    score: real("score").notNull(),
    breakdown: text("breakdown").notNull(), // JSON
    confidence: text("confidence").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.protocolSlug, t.profileId] })],
);

export type ProtocolRow = typeof protocols.$inferSelect;
export type MetricRow = typeof metricObservations.$inferSelect;
