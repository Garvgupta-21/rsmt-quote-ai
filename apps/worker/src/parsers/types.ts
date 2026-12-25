export type DocumentBlockKind =
  | "text"
  | "table_row"
  | "email_body"
  | "email_quoted"
  | "needs_ocr";

export interface ParsedBlock {
  blockId: string;
  kind: DocumentBlockKind;
  text: string;
  location: Record<string, unknown>;
}

export interface ParsedAttachment {
  filename: string;
  mimeType: string;
  content: Buffer;
}

export interface ParseResult {
  blocks: ParsedBlock[];
  attachments: ParsedAttachment[];
}

/**
 * Thrown for errors that will NEVER succeed on retry (password-protected PDF,
 * legacy .xls, corrupted/unsupported file). Worker converts this into BullMQ UnrecoverableError.
 */
export class PermanentParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentParseError";
  }
}
