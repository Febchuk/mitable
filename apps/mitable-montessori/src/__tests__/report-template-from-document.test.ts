import { crc32, deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  paragraphsFromDocxXml,
  readZipEntry,
  sectionsFromDocument,
  sectionsFromParagraphs,
  TemplateDocumentError,
} from "@/lib/report-templates/from-document";
import { TemplateSectionsSchema } from "@/lib/report-templates/sections";

/** Builds a minimal zip, the container format of a .docx. */
function zip(files: Record<string, string>, method: 0 | 8 = 8): Uint8Array<ArrayBuffer> {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content);
    const data = method === 8 ? deflateRawSync(raw) : raw;
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc32(raw), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc32(raw), 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const centralDir = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, centralDir, eocd]));
}

const para = (text: string, style?: string) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

// Sample end-of-term layout; no real student data.
const documentXml = `<?xml version="1.0"?><w:document><w:body>
  ${para("End of Term Report", "Title")}
  ${para("Subject Grades", "Heading1")}
  ${para("Average and letter grade for each subject.")}
  ${para("Teacher&apos;s Comments", "Heading1")}
  ${para("Written by the class teacher &amp; signed.")}
  ${para("Specials", "Heading2")}
</w:body></w:document>`;

describe("creating a report template from a school's document", () => {
  it("turns Word headings into sections in document order, with the text below as guidance", async () => {
    const file = new File(
      [zip({ "[Content_Types].xml": "<Types/>", "word/document.xml": documentXml })],
      "Report.DOCX"
    );
    const sections = await sectionsFromDocument(file);
    expect(sections).toEqual([
      { section: "End of Term Report", description: "", fieldType: "text", options: [] },
      {
        section: "Subject Grades",
        description: "Average and letter grade for each subject.",
        fieldType: "text",
        options: [],
      },
      {
        section: "Teacher's Comments",
        description: "Written by the class teacher & signed.",
        fieldType: "text",
        options: [],
      },
      { section: "Specials", description: "", fieldType: "text", options: [] },
    ]);
    expect(TemplateSectionsSchema.safeParse(sections).success).toBe(true);
  });

  it("reads stored (uncompressed) zip entries too", async () => {
    const entry = await readZipEntry(zip({ "word/document.xml": "hello" }, 0), "word/document.xml");
    expect(new TextDecoder().decode(entry!)).toBe("hello");
  });

  it("uses Markdown headings, and short lines of a plain text file", async () => {
    const md = new File(
      ["# Attendance\nDays present this term\n\n## Teacher comments\n- one paragraph"],
      "layout.md"
    );
    expect((await sectionsFromDocument(md)).map((s) => [s.section, s.description])).toEqual([
      ["Attendance", "Days present this term"],
      ["Teacher comments", "one paragraph"],
    ]);
    const long = "Describe the child's progress across the term in two or three sentences please.";
    const txt = new File([`Practical Life:\n${long}\nSensorial\n`], "layout.txt");
    expect((await sectionsFromDocument(txt)).map((s) => [s.section, s.description])).toEqual([
      ["Practical Life", long],
      ["Sensorial", ""],
    ]);
  });

  it("skips duplicate headings and stops at the template limit of 20 sections", () => {
    const paragraphs = [
      { text: "Grades", heading: true },
      { text: "grades:", heading: true },
      ...Array.from({ length: 30 }, (_, i) => ({ text: `Block ${i}`, heading: true })),
    ];
    const sections = sectionsFromParagraphs(paragraphs);
    expect(sections).toHaveLength(20);
    expect(sections.filter((s) => s.section.toLowerCase() === "grades")).toHaveLength(1);
    expect(TemplateSectionsSchema.safeParse(sections).success).toBe(true);
  });

  it("keeps tabs and entities in Word text", () => {
    const xml = `<w:p><w:r><w:t>A</w:t><w:tab/><w:t>&#8217;B&#x2014;</w:t></w:r></w:p>`;
    expect(paragraphsFromDocxXml(xml)).toEqual([{ text: "A ’B—", heading: false }]);
  });

  it("explains what went wrong instead of creating an empty template", async () => {
    await expect(sectionsFromDocument(new File(["x"], "report.pdf"))).rejects.toThrow(
      TemplateDocumentError
    );
    await expect(sectionsFromDocument(new File(["not a zip"], "report.docx"))).rejects.toThrow(
      "couldn't be read"
    );
    await expect(sectionsFromDocument(new File(["\n\n"], "empty.txt"))).rejects.toThrow(
      "No section headings"
    );
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.docx");
    await expect(sectionsFromDocument(big)).rejects.toThrow("5MB");
  });
});
