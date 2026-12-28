import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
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

export const rfqs = pgTable("rfqs", {
  id: uuid("id").defaultRandom().primaryKey(),
  title: text("title").notNull(),
  source: text("source").notNull().default("upload"),
  status: text("status").notNull().default("received"),
  customerId: uuid("customer_id").references(() => customers.id),
  createdByUserId: uuid("created_by_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const rfqDocuments = pgTable(
  "rfq_documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    rfqId: uuid("rfq_id")
      .notNull()
      .references(() => rfqs.id, { onDelete: "cascade" }),
    // Set when an .eml email spawns child attachment documents (T3.3)
    parentDocumentId: uuid("parent_document_id"),
    originalFilename: text("original_filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    storageKey: text("storage_key").notNull(),
    status: text("status").notNull().default("UPLOADED"),
    parseVersion: integer("parse_version").notNull().default(1),
    errorMessage: text("error_message"),
    requestId: text("request_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // Duplicate rule (T3.8): same SHA-256 hash on the same RFQ is not stored/processed twice
    uniqueIndex("rfq_documents_rfq_sha256_uidx").on(table.rfqId, table.sha256),
    // Sweeper index (T3.7): quickly find documents stuck in UPLOADED
    index("rfq_documents_status_idx").on(table.status),
  ]
);

export const documentBlocks = pgTable(
  "document_blocks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => rfqDocuments.id, { onDelete: "cascade" }),
    blockIndex: integer("block_index").notNull(),
    blockId: text("block_id").notNull(),
    kind: text("kind").notNull(),
    text: text("text").notNull(),
    location: jsonb("location").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("document_blocks_doc_idx").on(table.documentId, table.blockIndex)]
);

export const rfqLines = pgTable(
  "rfq_lines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    rfqId: uuid("rfq_id")
      .notNull()
      .references(() => rfqs.id, { onDelete: "cascade" }),
    documentId: uuid("document_id").references(() => rfqDocuments.id, { onDelete: "set null" }),
    lineNumber: integer("line_number").notNull(),
    productFamily: text("product_family").notNull(),
    description: text("description").notNull(),
    lineStatus: text("line_status").notNull().default("NEEDS_CLARIFICATION"),
    needsReview: boolean("needs_review").notNull().default(true),
    reviewReasons: jsonb("review_reasons").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("rfq_lines_rfq_idx").on(table.rfqId, table.lineNumber)]
);

export const lineSpecs = pgTable(
  "line_specs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    lineId: uuid("line_id")
      .notNull()
      .references(() => rfqLines.id, { onDelete: "cascade" }),
    fieldName: text("field_name").notNull(),
    evidenceQuote: text("evidence_quote"),
    blockId: text("block_id"),
    reason: text("reason"),
    rawValue: text("raw_value"),
    normalizedValue: text("normalized_value"),
    normalizedUnit: text("normalized_unit"),
    status: text("status").notNull(), // explicit | inferred | missing | conflict
    note: text("note"),
    evidenceVerified: boolean("evidence_verified").notNull().default(false),
    // Non-destructive Engineer correction stored alongside original rawValue
    engineerValue: text("engineer_value"),
    engineerNote: text("engineer_note"),
    correctedByUserId: uuid("corrected_by_user_id").references(() => users.id),
    correctedAt: timestamp("corrected_at", { withTimezone: true }),
    // Append-only history when customer replies update open issues (T5.7)
    previousValues: jsonb("previous_values")
      .$type<Array<Record<string, unknown>>>()
      .notNull()
      .default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("line_specs_line_field_uidx").on(table.lineId, table.fieldName)]
);

export const llmCalls = pgTable(
  "llm_calls",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    rfqId: uuid("rfq_id").references(() => rfqs.id, { onDelete: "set null" }),
    requestId: text("request_id"),
    provider: text("provider").notNull(), // fake | gemini
    promptVersion: text("prompt_version").notNull(),
    model: text("model").notNull(),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    latencyMs: integer("latency_ms").notNull().default(0),
    costPaise: integer("cost_paise").notNull().default(0),
    outcome: text("outcome").notNull(), // success | retried_success | validation_failed | cost_capped | error
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("llm_calls_rfq_idx").on(table.rfqId)]
);

export const specIssues = pgTable(
  "spec_issues",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    rfqId: uuid("rfq_id")
      .notNull()
      .references(() => rfqs.id, { onDelete: "cascade" }),
    lineId: uuid("line_id")
      .notNull()
      .references(() => rfqLines.id, { onDelete: "cascade" }),
    fieldName: text("field_name"),
    code: text("code").notNull(), // MISSING_FIELD | VAGUE_PRODUCT | CONFLICT | UNIT_UNCLEAR | OUT_OF_RANGE | ASSUMPTION
    severity: text("severity").notNull(), // BLOCKER | WARNING
    status: text("status").notNull().default("OPEN"), // OPEN | RESOLVED
    message: text("message").notNull(),
    evidence: jsonb("evidence").$type<Array<Record<string, unknown>>>().notNull().default([]),
    interpretations: jsonb("interpretations").$type<Array<Record<string, unknown>>>().notNull().default([]),
    resolvedByUserId: uuid("resolved_by_user_id").references(() => users.id),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("spec_issues_rfq_line_idx").on(table.rfqId, table.lineId)]
);

export const clarifications = pgTable(
  "clarifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    rfqId: uuid("rfq_id")
      .notNull()
      .references(() => rfqs.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("DRAFT"), // DRAFT | SENT
    subject: text("subject").notNull(),
    bodyText: text("body_text").notNull(),
    editedByUserId: uuid("edited_by_user_id").references(() => users.id),
    sentByUserId: uuid("sent_by_user_id").references(() => users.id),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("clarifications_rfq_idx").on(table.rfqId)]
);
