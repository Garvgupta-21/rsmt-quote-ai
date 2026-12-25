import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { PermanentParseError, type ParsedBlock, type ParseResult } from "./types.js";

const MIN_TEXT_CHARS_PER_PAGE = 25;

/**
 * Extracts text layer page-by-page from a PDF.
 * - Password-protected PDFs throw PermanentParseError (zero retries, T3.5).
 * - Low-text pages are marked `needs_ocr` for OCR/vision fallback.
 */
export async function parsePdfBuffer(buffer: Buffer): Promise<ParseResult> {
  const blocks: ParsedBlock[] = [];

  try {
    const loadingTask = getDocument({
      data: new Uint8Array(buffer),
      verbosity: 0,
      useSystemFonts: true,
    });

    const pdf = await loadingTask.promise;

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();

      const pageText = textContent.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();

      if (pageText.length < MIN_TEXT_CHARS_PER_PAGE) {
        blocks.push({
          blockId: `pdf-p${pageNum}-ocr`,
          kind: "needs_ocr",
          text: "[NEEDS_OCR] Page has insufficient selectable text layer",
          location: { page: pageNum, needsOcr: true },
        });
      } else {
        blocks.push({
          blockId: `pdf-p${pageNum}`,
          kind: "text",
          text: pageText,
          location: { page: pageNum },
        });
      }
    }

    await pdf.destroy();
    return { blocks, attachments: [] };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const name = err instanceof Error ? err.name : "";
    if (
      name === "PasswordException" ||
      /password|encrypted/i.test(msg)
    ) {
      throw new PermanentParseError("PDF is password-protected or encrypted");
    }
    if (/invalid pdf|corrupt/i.test(msg)) {
      throw new PermanentParseError(`Corrupted PDF: ${msg}`);
    }
    throw err;
  }
}
