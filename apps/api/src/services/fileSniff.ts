import { fileTypeFromBuffer } from "file-type";

export interface SniffResult {
  ok: true;
  mimeType: string;
}

export interface SniffError {
  ok: false;
  reason: string;
}

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const XLS_MIME = "application/vnd.ms-excel";

function looksLikeRfc5322Email(buffer: Buffer): boolean {
  const head = buffer.subarray(0, 2048).toString("utf8");
  const headerMatches = head.match(/^(From|To|Subject|Date|MIME-Version|Message-ID):/gim);
  return (headerMatches?.length ?? 0) >= 2;
}

/**
 * Validates uploaded files by inspecting actual content bytes (magic bytes),
 * never trusting the filename extension (T3.4).
 */
export async function sniffUploadedFile(
  buffer: Buffer,
  originalFilename: string
): Promise<SniffResult | SniffError> {
  if (buffer.length === 0) {
    return { ok: false, reason: "Uploaded file is empty" };
  }

  const detected = await fileTypeFromBuffer(buffer);
  const lowerName = originalFilename.toLowerCase();

  if (detected) {
    if (detected.mime === "application/pdf") {
      return { ok: true, mimeType: "application/pdf" };
    }
    if (detected.mime === XLSX_MIME) {
      return { ok: true, mimeType: XLSX_MIME };
    }
    // Some .xlsx files are detected as generic ZIP; check for OOXML workbook entry
    if (detected.mime === "application/zip" && buffer.includes("xl/workbook.xml")) {
      return { ok: true, mimeType: XLSX_MIME };
    }
    if (detected.mime === XLS_MIME || detected.mime === "application/x-cfb") {
      return {
        ok: false,
        reason: "Legacy .xls format is not supported. Please save as .xlsx and re-upload.",
      };
    }
    return {
      ok: false,
      reason: `Unsupported file content (${detected.mime}). Only PDF, .xlsx, and .eml are allowed.`,
    };
  }

  // Plain-text formats have no binary magic bytes: allow .eml only if RFC 5322 headers exist.
  // A .txt file renamed to .pdf (T3.4) will be rejected here.
  if (lowerName.endsWith(".eml") && looksLikeRfc5322Email(buffer)) {
    return { ok: true, mimeType: "message/rfc822" };
  }

  return {
    ok: false,
    reason:
      "File content does not match a valid PDF, Excel (.xlsx), or Email (.eml) file.",
  };
}
