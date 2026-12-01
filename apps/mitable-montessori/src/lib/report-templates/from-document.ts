import type { TemplateSectionRow } from "@/lib/report-templates/sections";

/**
 * Turns a school's existing report document into editable template sections.
 * No AI: headings become sections, and the text under each heading becomes its guidance.
 * The admin then adjusts field types, order and wording in the template editor.
 */

export type DocumentParagraph = { text: string; heading: boolean };

const MAX_SECTIONS = 20;
const MAX_TITLE = 120;
const MAX_DESCRIPTION = 8000;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

export class TemplateDocumentError extends Error {}

export function sectionsFromParagraphs(paragraphs: DocumentParagraph[]): TemplateSectionRow[] {
  const cleaned = paragraphs
    .map((p) => ({ text: p.text.replace(/\s+/g, " ").trim(), heading: p.heading }))
    .filter((p) => p.text);
  const hasHeadings = cleaned.some((p) => p.heading);
  // A document without heading styles: short lines read as headings, sentences as guidance.
  const outline = hasHeadings
    ? cleaned
    : cleaned.map((p) => ({
        text: p.text,
        heading: p.text.length <= 80 && !/[.!?]$/.test(p.text),
      }));

  const sections: { section: string; body: string[] }[] = [];
  const seen = new Set<string>();
  for (const p of outline) {
    if (p.heading) {
      const title = p.text
        .replace(/[:\s]+$/, "")
        .slice(0, MAX_TITLE)
        .trim();
      const key = title.toLowerCase();
      if (!title || seen.has(key)) continue;
      if (sections.length >= MAX_SECTIONS) break;
      seen.add(key);
      sections.push({ section: title, body: [] });
    } else if (sections.length) {
      sections[sections.length - 1]!.body.push(p.text);
    }
  }
  return sections.map(({ section, body }) => ({
    section,
    description: body.join("\n").slice(0, MAX_DESCRIPTION),
    fieldType: "text",
    options: [],
  }));
}

export function paragraphsFromText(text: string): DocumentParagraph[] {
  // Markdown # lines are headings. Plain text has none, so sectionsFromParagraphs falls back to line shape.
  return text.split(/\r?\n/).map((line) => {
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) return { text: heading[1]!, heading: true };
    return { text: line.replace(/^\s*[-*]\s+/, ""), heading: false };
  });
}

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

/** Reads paragraphs from word/document.xml. Heading and Title styles mark headings. */
export function paragraphsFromDocxXml(xml: string): DocumentParagraph[] {
  const paragraphs: DocumentParagraph[] = [];
  for (const match of xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)) {
    const p = match[0];
    const style = /<w:pStyle\s+w:val="([^"]+)"/.exec(p)?.[1] ?? "";
    const heading = /^(heading\d*|title|subtitle)$/i.test(style);
    const text = [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>/g)]
      .map((t) => (t[0] === "<w:tab/>" ? " " : decodeXml(t[1] ?? "")))
      .join("");
    paragraphs.push({ text, heading });
  }
  return paragraphs;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([new Uint8Array(data)])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Extracts one file from a zip archive (a .docx is a zip). */
export async function readZipEntry(zip: Uint8Array, name: string): Promise<Uint8Array | null> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (offset + 46 > zip.length || view.getUint32(offset, true) !== 0x02014b50) return null;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const entryName = decoder.decode(zip.subarray(offset + 46, offset + 46 + nameLength));
    if (entryName === name) {
      if (view.getUint32(localOffset, true) !== 0x04034b50) return null;
      const start =
        localOffset +
        30 +
        view.getUint16(localOffset + 26, true) +
        view.getUint16(localOffset + 28, true);
      const data = zip.subarray(start, start + compressedSize);
      if (method === 0) return data;
      if (method === 8) return inflateRaw(data);
      return null;
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return null;
}

export async function sectionsFromDocument(file: File): Promise<TemplateSectionRow[]> {
  if (file.size > MAX_FILE_BYTES)
    throw new TemplateDocumentError("The document must be 5MB or smaller.");
  const name = file.name.toLowerCase();
  let paragraphs: DocumentParagraph[];
  if (name.endsWith(".docx")) {
    const xml = await readZipEntry(new Uint8Array(await file.arrayBuffer()), "word/document.xml");
    if (!xml) throw new TemplateDocumentError("That Word document couldn't be read.");
    paragraphs = paragraphsFromDocxXml(new TextDecoder().decode(xml));
  } else if (name.endsWith(".txt") || name.endsWith(".md")) {
    paragraphs = paragraphsFromText(await file.text());
  } else {
    throw new TemplateDocumentError("Upload a Word (.docx), text (.txt) or Markdown (.md) file.");
  }
  const sections = sectionsFromParagraphs(paragraphs);
  if (!sections.length)
    throw new TemplateDocumentError("No section headings were found in that document.");
  return sections;
}
