export interface NormalizedValue {
  value: string;
  unit: string | null;
}

const DOZEN_RE = /^(\d+(?:\.\d+)?)\s*(?:dozen|doz)\b/i;
const QTY_RE = /^(\d[\d,]*(?:\.\d+)?)\s*(?:nos?|pcs?|pieces?|sets?|units?)?$/i;
const METRIC_DIA_RE = /^(?:M\s*(\d{1,3})|(\d{1,3})\s*mm\s*(?:dia|diameter)?)$/i;
const LENGTH_MTR_RE = /^(\d+(?:\.\d+)?)\s*(?:mtrs?|meters?|metres?|m)\b/i;
const LENGTH_CM_RE = /^(\d+(?:\.\d+)?)\s*cm\b/i;
const LENGTH_MM_RE = /^(\d+(?:\.\d+)?)\s*mm\b/i;
const WEIGHT_MT_RE = /^(\d+(?:\.\d+)?)\s*(?:mt|metric\s*tons?|tonnes?|tons?)\b/i;
const WEIGHT_KG_RE = /^(\d+(?:\.\d+)?)\s*kgs?\b/i;

export function parseCombinedDimension(raw: string): {
  diameter: string;
  lengthMm: string;
} | null {
  const match = raw.trim().match(/^(M\s*\d{1,3})\s*[xX×*]\s*(\d+(?:\.\d+)?)\s*(mm|cm|m|mtr)?$/i);
  if (!match) return null;

  const dia = match[1]!.replace(/\s+/g, "").toUpperCase();
  const num = Number(match[2]);
  const unit = (match[3] ?? "mm").toLowerCase();
  let lengthMm = num;
  if (unit === "cm") lengthMm = num * 10;
  if (unit === "m" || unit === "mtr") lengthMm = num * 1000;

  return { diameter: dia, lengthMm: String(Math.round(lengthMm)) };
}

/**
 * Pure unit & spec normalizer (Rule #2).
 * Never mutates or discards `rawValue`; returns `{ value, unit }` to store alongside it.
 */
export function normalizeSpecValue(
  fieldName: string,
  rawValue: string | null
): NormalizedValue | null {
  if (!rawValue) return null;
  const trimmed = rawValue.trim();
  if (trimmed.length === 0) return null;

  const field = fieldName.toLowerCase();

  if (field === "quantity") {
    const doz = trimmed.match(DOZEN_RE);
    if (doz) {
      return { value: String(Math.round(Number(doz[1]) * 12)), unit: "pcs" };
    }
    const qty = trimmed.match(QTY_RE);
    if (qty) {
      return { value: qty[1]!.replace(/,/g, ""), unit: "pcs" };
    }
    return { value: trimmed, unit: null };
  }

  if (field === "diameter" || field === "outerdiameter") {
    const combined = parseCombinedDimension(trimmed);
    if (combined) return { value: combined.diameter, unit: "mm" };

    const dia = trimmed.match(METRIC_DIA_RE);
    if (dia) {
      const mm = dia[1] ?? dia[2];
      return { value: `M${mm}`, unit: "mm" };
    }
    return { value: trimmed, unit: null };
  }

  if (
    field === "length" ||
    field === "totallength" ||
    field === "threadlength" ||
    field === "bendlength" ||
    field === "segmentlength"
  ) {
    const combined = parseCombinedDimension(trimmed);
    if (combined) return { value: combined.lengthMm, unit: "mm" };

    const mtr = trimmed.match(LENGTH_MTR_RE);
    if (mtr) return { value: String(Math.round(Number(mtr[1]) * 1000)), unit: "mm" };

    const cm = trimmed.match(LENGTH_CM_RE);
    if (cm) return { value: String(Math.round(Number(cm[1]) * 10)), unit: "mm" };

    const mm = trimmed.match(LENGTH_MM_RE);
    if (mm) return { value: String(Math.round(Number(mm[1]))), unit: "mm" };

    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      return { value: trimmed, unit: "mm" };
    }
    return { value: trimmed, unit: null };
  }

  if (field === "weight") {
    const mt = trimmed.match(WEIGHT_MT_RE);
    if (mt) return { value: String(Math.round(Number(mt[1]) * 1000)), unit: "kg" };

    const kg = trimmed.match(WEIGHT_KG_RE);
    if (kg) return { value: String(Math.round(Number(kg[1]))), unit: "kg" };
  }

  if (field === "coating") {
    const lower = trimmed.toLowerCase();
    if (lower.includes("hdg") || lower.includes("hot dip") || lower.includes("hot-dip")) {
      return { value: "hdg", unit: null };
    }
    if (lower.includes("zp") || lower.includes("zinc")) {
      return { value: "zp", unit: null };
    }
    if (lower.includes("black") || lower.includes("self")) {
      return { value: "black", unit: null };
    }
    if (lower.includes("ss304") || lower.includes("304")) return { value: "ss_natural", unit: null };
    if (lower.includes("ss316") || lower.includes("316")) return { value: "ss_natural", unit: null };
  }

  if (field === "grade") {
    const cleaned = trimmed.replace(/^(?:gr|grade)\.?\s*/i, "").trim();
    return { value: cleaned, unit: null };
  }

  return { value: trimmed, unit: null };
}
