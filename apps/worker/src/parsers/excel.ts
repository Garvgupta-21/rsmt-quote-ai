import ExcelJS from "exceljs";
import { PermanentParseError, type ParsedBlock, type ParseResult } from "./types.js";

function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    if ("result" in value && value.result !== undefined) {
      return cellToString(value.result as ExcelJS.CellValue);
    }
    if ("text" in value && typeof value.text === "string") {
      return value.text.trim();
    }
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((r) => r.text).join("").trim();
    }
  }
  return String(value).trim();
}

/**
 * Parses .xlsx workbooks across all sheets, expanding merged cells and
 * detecting header rows even when they do not start on row 1 (T3.2).
 */
export async function parseExcelBuffer(buffer: Buffer): Promise<ParseResult> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch (err: unknown) {
    throw new PermanentParseError(
      `Invalid or unsupported .xlsx file: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const blocks: ParsedBlock[] = [];

  for (const sheet of workbook.worksheets) {
    let headerMap: Map<number, string> | null = null;

    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const cellsByCol = new Map<number, { address: string; value: string }>();

      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        const rawVal = cell.isMerged && cell.master ? cell.master.value : cell.value;
        const textVal = cellToString(rawVal);
        if (textVal.length > 0) {
          cellsByCol.set(colNumber, { address: cell.address, value: textVal });
        }
      });

      if (cellsByCol.size === 0) return;

      // Detect header row: first row with >= 2 non-empty text cells
      if (!headerMap && cellsByCol.size >= 2) {
        const stringCount = [...cellsByCol.values()].filter((c) => Number.isNaN(Number(c.value))).length;
        if (stringCount >= 2) {
          headerMap = new Map<number, string>();
          for (const [col, entry] of cellsByCol.entries()) {
            headerMap.set(col, entry.value);
          }
          blocks.push({
            blockId: `xlsx-${sheet.name}-r${rowNumber}`,
            kind: "table_row",
            text: `HEADER: ${[...cellsByCol.values()].map((c) => c.value).join(" | ")}`,
            location: {
              sheet: sheet.name,
              row: rowNumber,
              cell: [...cellsByCol.values()][0]?.address ?? `A${rowNumber}`,
              isHeader: true,
            },
          });
          return;
        }
      }

      const formattedParts: string[] = [];
      const cellLocations: Record<string, string> = {};

      for (const [col, entry] of cellsByCol.entries()) {
        const header = headerMap?.get(col);
        formattedParts.push(header ? `${header}: ${entry.value}` : entry.value);
        cellLocations[entry.address] = entry.value;
      }

      blocks.push({
        blockId: `xlsx-${sheet.name}-r${rowNumber}`,
        kind: "table_row",
        text: formattedParts.join(" | "),
        location: {
          sheet: sheet.name,
          row: rowNumber,
          cell: [...cellsByCol.values()][0]?.address ?? `A${rowNumber}`,
          cells: cellLocations,
        },
      });
    });
  }

  return { blocks, attachments: [] };
}
