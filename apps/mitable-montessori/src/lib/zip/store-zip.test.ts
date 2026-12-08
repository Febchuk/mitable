import { expect, it } from "vitest";
import { buildZip, crc32, uniqueZipNames } from "./store-zip";

it("computes the standard CRC-32", () => {
  expect(crc32(new TextEncoder().encode("hello"))).toBe(0x3610a686);
});

it("writes a readable zip with one stored entry per file", () => {
  const data = new TextEncoder().encode("%PDF-1.4 sample");
  const zip = buildZip([{ name: "Ada Obi.pdf", data }], new Date(2026, 11, 8, 10, 30));
  const view = new DataView(zip.buffer);
  expect(view.getUint32(0, true)).toBe(0x04034b50);
  const endAt = zip.length - 22;
  expect(view.getUint32(endAt, true)).toBe(0x06054b50);
  expect(view.getUint16(endAt + 10, true)).toBe(1);
  expect(new TextDecoder().decode(zip.slice(30, 30 + "Ada Obi.pdf".length))).toBe("Ada Obi.pdf");
  expect(new TextDecoder().decode(zip.slice(41, 41 + data.length))).toBe("%PDF-1.4 sample");
});

it("keeps file names unique and safe", () => {
  expect(uniqueZipNames(["Ada.pdf", "ada.pdf", "A/B.pdf"])).toEqual([
    "Ada.pdf",
    "ada (2).pdf",
    "A-B.pdf",
  ]);
});
