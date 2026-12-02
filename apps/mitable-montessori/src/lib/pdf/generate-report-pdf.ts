import fs from "node:fs/promises";
import path from "node:path";
import React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import sharp from "sharp";
import { getSchoolBranding } from "@/lib/branding/school";
import type { ReportMediaItem } from "@/lib/media/report-media";
import type { ToddlerRoutineKind } from "@/lib/reports/toddler-daily-log-parser";
import { ReportDocument, type ReportPdfData } from "./report-template";

function slugifySegment(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function buildReportPdfFilename(data: ReportPdfData): string {
  const studentSlug = slugifySegment(data.studentName || "Student") || "Student";
  const descriptorRaw =
    data.title?.trim() && data.title.trim().toLowerCase() !== "report"
      ? data.title.trim()
      : data.periodStart && data.periodEnd && data.periodStart !== data.periodEnd
        ? `${data.reportType}-Report-${data.periodStart}-to-${data.periodEnd}`
        : data.reportDate
          ? `${data.reportType}-Report-${String(data.reportDate).slice(0, 10)}`
          : `${data.reportType || "Progress"}-Report`;
  const descriptorSlug = slugifySegment(descriptorRaw) || "Report";
  return `${studentSlug}-${descriptorSlug}.pdf`;
}

async function normalizeImageBufferToDataUri(raw: Buffer): Promise<string | null> {
  try {
    const pngBuffer = await sharp(raw).png().toBuffer();
    return `data:image/png;base64,${pngBuffer.toString("base64")}`;
  } catch {
    return null;
  }
}

async function resolveImageUrlForPdf(url: string | null | undefined): Promise<string | null> {
  if (!url?.trim()) return null;
  const trimmed = url.trim();
  if (trimmed.startsWith("data:image/png;") || trimmed.startsWith("data:image/jpeg;")) {
    return trimmed;
  }
  if (trimmed.startsWith("data:image/")) {
    const comma = trimmed.indexOf(",");
    if (comma < 0) return null;
    const raw = Buffer.from(trimmed.slice(comma + 1), "base64");
    return normalizeImageBufferToDataUri(raw);
  }

  // Relative public asset (e.g. "/school-brands/the-learning-place.png")
  if (trimmed.startsWith("/")) {
    const publicRoot = path.resolve(process.cwd(), "public");
    const candidate = path.resolve(publicRoot, "." + trimmed);
    if (!candidate.startsWith(publicRoot + path.sep)) return null;
    try {
      const fileBytes = await fs.readFile(candidate);
      return normalizeImageBufferToDataUri(fileBytes);
    } catch {
      return null;
    }
  }

  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    // Also check if it points to our own public /school-brands/ asset so we can load locally offline
    try {
      const parsed = new URL(trimmed);
      if (parsed.pathname.startsWith("/school-brands/")) {
        const local = await resolveImageUrlForPdf(parsed.pathname);
        if (local) return local;
      }
    } catch {
      // fall through
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(trimmed, { signal: controller.signal });
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        return normalizeImageBufferToDataUri(Buffer.from(arr));
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return null;
    }
  }

  return null;
}

let cachedRoutineSpritesPromise: Promise<Partial<Record<ToddlerRoutineKind, string>>> | null = null;

async function loadToddlerRoutineSprites(): Promise<Partial<Record<ToddlerRoutineKind, string>>> {
  if (cachedRoutineSpritesPromise) return cachedRoutineSpritesPromise;
  cachedRoutineSpritesPromise = (async () => {
    try {
      const spritePath = path.resolve(process.cwd(), "public/toddler/daily-log-sprite.webp");
      const spriteBytes = await fs.readFile(spritePath);
      const meta = await sharp(spriteBytes).metadata();
      const w = meta.width ?? 800;
      const h = meta.height ?? 800;
      const colW = Math.floor(w / 4);
      const tileH = Math.min(h, Math.round((108 / 304) * h));
      const row0Top = Math.max(0, Math.min(h - tileH, Math.round(0.16 * (h - tileH))));
      const row1Top = Math.max(0, Math.min(h - tileH, Math.round(0.85 * (h - tileH))));

      const specs: Array<[ToddlerRoutineKind, number, number]> = [
        ["mood", 0, row0Top],
        ["nap", colW, row0Top],
        ["participation", colW * 2, row0Top],
        ["toileting", colW * 3, row0Top],
        ["feeding", 0, row1Top],
        ["outdoor", colW, row1Top],
        ["activities", colW * 2, row1Top],
        ["materials", colW * 3, row1Top],
      ];

      const entries = await Promise.all(
        specs.map(async ([kind, left, top]) => {
          const buf = await sharp(spriteBytes)
            .extract({ left, top, width: colW, height: tileH })
            .png()
            .toBuffer();
          return [kind, `data:image/png;base64,${buf.toString("base64")}`] as const;
        })
      );
      const map: Partial<Record<ToddlerRoutineKind, string>> = Object.fromEntries(entries);
      map.notes = map.materials;
      return map;
    } catch {
      return {};
    }
  })();
  return cachedRoutineSpritesPromise;
}

async function resolveMediaItems(media: ReportMediaItem[]): Promise<ReportMediaItem[]> {
  if (!media?.length) return [];
  return Promise.all(
    media.map(async (item) => {
      if (item.kind !== "photo" || !item.url) return item;
      const resolvedUrl = await resolveImageUrlForPdf(item.url);
      return { ...item, url: resolvedUrl };
    })
  );
}

export async function generateReportPdf(data: ReportPdfData): Promise<{
  buffer: Buffer;
  filename: string;
}> {
  const brand = getSchoolBranding(data.schoolName);
  const candidateLogo = data.logoUrl || brand?.logoPath || null;
  const needsToddlerSprites = data.blocks.some(
    (b) => b.kind === "section" && b.heading.trim().toLowerCase() === "daily log"
  );

  const [resolvedLogo, resolvedMedia, routineSprites] = await Promise.all([
    resolveImageUrlForPdf(candidateLogo),
    resolveMediaItems(data.media),
    needsToddlerSprites
      ? (data.routineSprites ?? loadToddlerRoutineSprites())
      : Promise.resolve(undefined),
  ]);

  const enrichedData: ReportPdfData = {
    ...data,
    logoUrl: resolvedLogo,
    media: resolvedMedia,
    ...(routineSprites ? { routineSprites } : {}),
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const element = React.createElement(ReportDocument, { data: enrichedData }) as any;
  const buffer = await renderToBuffer(element);
  const filename = buildReportPdfFilename(data);

  return { buffer: Buffer.from(buffer), filename };
}
