export const PARSE_DOCUMENT_QUEUE = "parse-document";
export const EXTRACT_SPECS_QUEUE = "extract-specs";

export interface ParseDocumentJobData {
  documentId: string;
  rfqId: string;
  requestId: string;
  version: number;
}

export interface ExtractSpecsJobData {
  rfqId: string;
  documentId: string;
  requestId: string;
  version: number;
}

/**
 * Deterministic BullMQ jobId using hyphens (never colons `:`, which BullMQ reserves
 * for internal Redis key namespacing).
 */
export function buildParseJobId(documentId: string, version: number): string {
  return `parse-${documentId}-v${version}`;
}

export function buildExtractJobId(documentId: string, version: number): string {
  return `extract-${documentId}-v${version}`;
}
