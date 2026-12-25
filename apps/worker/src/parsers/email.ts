import { simpleParser } from "mailparser";
import { PermanentParseError, type ParsedAttachment, type ParsedBlock, type ParseResult } from "./types.js";

/**
 * Splits new email text from quoted reply chains ("On ... wrote:", "-----Original Message-----", "> ...").
 */
function splitEmailReply(rawText: string): { freshBody: string; quotedBody: string } {
  const lines = rawText.split(/\r?\n/);
  const splitIndex = lines.findIndex((line) => {
    const trimmed = line.trim();
    return (
      /^On .+ wrote:$/i.test(trimmed) ||
      /^-{2,}\s*Original Message\s*-{2,}$/i.test(trimmed) ||
      /^From:\s.+$/i.test(trimmed) ||
      trimmed.startsWith(">")
    );
  });

  if (splitIndex === -1) {
    return { freshBody: rawText.trim(), quotedBody: "" };
  }

  return {
    freshBody: lines.slice(0, splitIndex).join("\n").trim(),
    quotedBody: lines.slice(splitIndex).join("\n").trim(),
  };
}

export async function parseEmailBuffer(buffer: Buffer): Promise<ParseResult> {
  let parsed;
  try {
    parsed = await simpleParser(buffer);
  } catch (err: unknown) {
    throw new PermanentParseError(
      `Corrupted .eml file: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const blocks: ParsedBlock[] = [];
  const rawBody = parsed.text ?? "";
  const { freshBody, quotedBody } = splitEmailReply(rawBody);

  const metaLocation = {
    subject: parsed.subject ?? "",
    from: parsed.from?.text ?? "",
  };

  if (freshBody.length > 0) {
    blocks.push({
      blockId: "eml-body-1",
      kind: "email_body",
      text: freshBody,
      location: { section: "body", ...metaLocation },
    });
  }

  if (quotedBody.length > 0) {
    blocks.push({
      blockId: "eml-quoted-1",
      kind: "email_quoted",
      text: quotedBody,
      location: { section: "quoted_reply", ...metaLocation },
    });
  }

  const attachments: ParsedAttachment[] = parsed.attachments.map((att, idx) => ({
    filename: att.filename ?? `attachment-${idx + 1}`,
    mimeType: att.contentType,
    content: att.content,
  }));

  return { blocks, attachments };
}
