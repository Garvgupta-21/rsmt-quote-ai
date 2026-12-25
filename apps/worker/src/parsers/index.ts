import { parseEmailBuffer } from "./email.js";
import { parseExcelBuffer } from "./excel.js";
import { parsePdfBuffer } from "./pdf.js";
import { PermanentParseError, type ParseResult } from "./types.js";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function parseDocumentBuffer(
  mimeType: string,
  buffer: Buffer
): Promise<ParseResult> {
  if (mimeType === "application/pdf") {
    return parsePdfBuffer(buffer);
  }
  if (mimeType === XLSX_MIME) {
    return parseExcelBuffer(buffer);
  }
  if (mimeType === "message/rfc822") {
    return parseEmailBuffer(buffer);
  }
  throw new PermanentParseError(`Unsupported MIME type for parsing: ${mimeType}`);
}

export { PermanentParseError, type ParsedBlock, type ParsedAttachment, type ParseResult } from "./types.js";
