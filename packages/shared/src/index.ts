export { loadEnv, type Env } from "./env.js";
export {
  logger,
  getLogger,
  getRequestId,
  withRequestContext,
  type LogContext,
} from "./logger.js";

export {
  ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  isValidRole,
  hasPermission,
  type Role,
  type Permission,
} from "./rbac.js";
export {
  LocalDiskStorageAdapter,
  type StorageAdapter,
} from "./storage.js";
export {
  PARSE_DOCUMENT_QUEUE,
  EXTRACT_SPECS_QUEUE,
  buildParseJobId,
  buildExtractJobId,
  type ParseDocumentJobData,
  type ExtractSpecsJobData,
} from "./queue.js";
export {
  SPEC_STATUSES,
  extractedSpecFieldSchema,
  extractedLineSchema,
  extractionResponseSchema,
  type SpecStatus,
  type ExtractedSpecField,
  type ExtractedLine,
  type ExtractionResponse,
} from "./extraction.js";

export const PRODUCT_FAMILIES = [
  "foundation_anchor_bolt",
  "mechanical_anchor",
  "chemical_anchor_stud",
  "rock_bolt",
  "hex_bolt_nut_washer",
  "bearing_plate",
  "lattice_girder",
  "steel_rib",
  "formwork_beam_support",
  "custom_fabricated_part",
] as const;

export type ProductFamily = (typeof PRODUCT_FAMILIES)[number];
