export function parseFilenameFromDisposition(
  header: string | null,
  fallback = "report.pdf"
): string {
  if (!header) return fallback;
  const utf8Match = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      // fall through
    }
  }
  const quotedMatch = header.match(/filename="([^"]+)"/i);
  if (quotedMatch?.[1]?.trim()) return quotedMatch[1].trim();
  const bareMatch = header.match(/filename=([^;]+)/i);
  if (bareMatch?.[1]?.trim()) return bareMatch[1].trim();
  return fallback;
}

export async function downloadReportPdfFromUrl(
  url: string,
  fallbackFilename = "report.pdf"
): Promise<string> {
  const res = await fetch(url, {
    method: "GET",
    credentials: "include",
  });

  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error || "Could not download the PDF report. Please try again.");
  }

  const blob = await res.blob();
  const filename = parseFilenameFromDisposition(
    res.headers.get("Content-Disposition"),
    fallbackFilename
  );

  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = blobUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  return filename;
}
