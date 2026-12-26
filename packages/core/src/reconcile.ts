export interface ExtractionBlockInput {
  blockId: string;
  kind: string;
  text: string;
  location: Record<string, unknown>;
}

export interface ExtractionChunk {
  chunkIndex: number;
  blocks: ExtractionBlockInput[];
  expectedDataRows: number;
}

/**
 * Splits parsed blocks into safe LLM chunks:
 * - Excel `table_row` blocks are batched (e.g., 25 data rows per chunk) with their
 *   sheet header prepended so a 140-row sheet never overflows output tokens (T4.4).
 * - Non-table blocks (`text`, `email_body`) are grouped separately.
 */
export function chunkBlocksForExtraction(
  blocks: ExtractionBlockInput[],
  maxRowsPerChunk = 25
): { chunks: ExtractionChunk[]; expectedTableDataRows: number } {
  const chunks: ExtractionChunk[] = [];
  const tableBlocks = blocks.filter((b) => b.kind === "table_row");
  const textBlocks = blocks.filter(
    (b) => b.kind === "text" || b.kind === "email_body" || b.kind === "needs_ocr"
  );

  if (textBlocks.length > 0) {
    chunks.push({
      chunkIndex: chunks.length,
      blocks: textBlocks,
      expectedDataRows: 0,
    });
  }

  // Group table rows by sheet so each chunk keeps its own sheet header
  const bySheet = new Map<string, ExtractionBlockInput[]>();
  for (const row of tableBlocks) {
    const sheet = typeof row.location.sheet === "string" ? row.location.sheet : "Sheet1";
    const list = bySheet.get(sheet) ?? [];
    list.push(row);
    bySheet.set(sheet, list);
  }

  let expectedTableDataRows = 0;

  for (const sheetRows of bySheet.values()) {
    const headerRow = sheetRows.find((r) => r.location.isHeader === true);
    const dataRows = sheetRows.filter((r) => r.location.isHeader !== true);
    expectedTableDataRows += dataRows.length;

    for (let i = 0; i < dataRows.length; i += maxRowsPerChunk) {
      const slice = dataRows.slice(i, i + maxRowsPerChunk);
      const chunkBlocks = headerRow ? [headerRow, ...slice] : slice;
      chunks.push({
        chunkIndex: chunks.length,
        blocks: chunkBlocks,
        expectedDataRows: slice.length,
      });
    }
  }

  return { chunks, expectedTableDataRows };
}

/**
 * Compares Excel data rows in vs extracted lines out and returns a visible warning
 * if they disagree (T4.4).
 */
export function reconcileRowCount(
  expectedDataRows: number,
  extractedLinesCount: number
): string | null {
  if (expectedDataRows > 0 && extractedLinesCount !== expectedDataRows) {
    const diff = Math.abs(expectedDataRows - extractedLinesCount);
    return `Row-count mismatch: Excel had ${expectedDataRows} data rows, but ${extractedLinesCount} lines were extracted (difference: ${diff}).`;
  }
  return null;
}
