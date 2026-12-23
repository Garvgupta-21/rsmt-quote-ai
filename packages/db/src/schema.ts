import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

/**
 * Catalog items across all 10 product families.
 * Common commercial fields (SKU, HSN, GST rate, integer-paise price) are typed SQL columns;
 * family-specific engineering attributes live in `specs` (JSONB).
 */
export const catalogItems = pgTable(
  "catalog_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sku: text("sku").notNull().unique(),
    family: text("family").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    hsnCode: text("hsn_code").notNull(),
    // Stored in basis points (1800 = 18.00%) so tax rates never use floats.
    gstRateBps: integer("gst_rate_bps").notNull(),
    // Stored in integer paise (₹1 = 100 paise) per Non-Negotiable Rule #3.
    unitPricePaise: integer("unit_price_paise").notNull(),
    unit: text("unit").notNull().default("pcs"),
    specs: jsonb("specs").$type<Record<string, unknown>>().notNull(),
    // 768-dim vector populated in Phase 4 for pgvector semantic search.
    embedding: vector("embedding", { dimensions: 768 }),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("catalog_items_family_idx").on(table.family),
    index("catalog_items_specs_gin_idx").using("gin", table.specs),
  ]
);

export const customers = pgTable("customers", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  gstin: text("gstin"),
  stateCode: text("state_code").notNull(),
  email: text("email"),
  phone: text("phone"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action").notNull(),
    actorRole: text("actor_role").notNull(),
    requestId: text("request_id"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("audit_events_entity_idx").on(table.entityType, table.entityId)]
);

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  passwordHash: text("password_hash").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    // Store SHA-256 hash of the cookie token so a DB read leak cannot hijack live sessions
    tokenHash: text("token_hash").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("sessions_user_id_idx").on(table.userId)]
);
