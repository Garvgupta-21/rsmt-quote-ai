export interface ClarificationIssueInput {
  fieldName: string | null;
  code: string;
  severity: string;
  message: string;
  allowedOptions?: readonly string[];
  whyMatters?: string;
  interpretations?: Array<{ label?: string; reason?: string }>;
}

export interface ClarificationLineInput {
  lineNumber: number;
  description: string;
  issues: ClarificationIssueInput[];
}

export interface ClarificationDraftResult {
  subject: string;
  bodyText: string;
  questionCount: number;
}

/**
 * Formats all OPEN BLOCKER issues into one grouped, numbered, multiple-choice message
 * that a busy site engineer can answer in 2 minutes (T5.6).
 * A human always edits and sends this draft; the system never emails autonomously.
 */
export function buildClarificationDraft(input: {
  rfqTitle: string;
  lines: ClarificationLineInput[];
}): ClarificationDraftResult {
  const linesWithOpenIssues = input.lines.filter((l) =>
    l.issues.some((i) => i.severity === "BLOCKER")
  );

  if (linesWithOpenIssues.length === 0) {
    return {
      subject: `Re: ${input.rfqTitle} — Ready to Quote`,
      bodyText: "All line items have complete specifications. No customer clarification is needed.",
      questionCount: 0,
    };
  }

  const sections: string[] = [
    `Hello,`,
    ``,
    `Thank you for your RFQ (${input.rfqTitle}). To quote the exact items safely without guessing, please confirm the numbered details below:`,
    ``,
  ];

  let qNum = 1;

  for (const line of linesWithOpenIssues) {
    sections.push(`Line ${line.lineNumber}: "${line.description}"`);

    const blockers = line.issues.filter((i) => i.severity === "BLOCKER");
    for (const issue of blockers) {
      if (issue.code === "VAGUE_PRODUCT" && issue.interpretations && issue.interpretations.length > 0) {
        const choices = issue.interpretations
          .map((opt, idx) => `(${String.fromCharCode(97 + idx)}) ${opt.label ?? "Option"}`)
          .join("  |  ");
        sections.push(`  ${qNum}. Which exact product do you need? Options: ${choices}`);
      } else if (issue.allowedOptions && issue.allowedOptions.length > 0) {
        sections.push(
          `  ${qNum}. ${issue.fieldName ?? "Specification"}: Please pick one -> [${issue.allowedOptions.join(" / ")}]`
        );
      } else {
        sections.push(`  ${qNum}. ${issue.message}`);
      }

      if (issue.whyMatters) {
        sections.push(`     Why this matters: ${issue.whyMatters}`);
      }
      qNum += 1;
    }

    sections.push(``);
  }

  sections.push(`You can reply directly with the item number and your choice (e.g. "Line 1: J-type, M24, 600mm, Grade 8.8, HDG").`);
  sections.push(``);
  sections.push(`Best regards,`);
  sections.push(`RSMT Sales Engineering Team`);

  return {
    subject: `Clarification needed for your RFQ: ${input.rfqTitle}`,
    bodyText: sections.join("\n"),
    questionCount: qNum - 1,
  };
}
