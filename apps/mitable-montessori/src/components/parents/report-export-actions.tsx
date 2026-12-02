"use client";

import * as React from "react";
import { Download, Printer } from "lucide-react";
import { downloadReportPdfFromUrl } from "@/lib/pdf/download-client";

export function ParentReportActions({
  downloadHref,
  fallbackFilename = "report.pdf",
}: {
  downloadHref: string;
  fallbackFilename?: string;
}) {
  const [downloading, setDownloading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handlePrint = () => {
    setError(null);
    window.print();
  };

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    setError(null);
    try {
      await downloadReportPdfFromUrl(downloadHref, fallbackFilename);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not download the PDF report.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="print:hidden flex flex-col items-stretch gap-2 sm:items-end">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handlePrint}
          className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-3.5 py-2 text-sm font-medium text-ink shadow-xs transition-colors hover:border-border-strong hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-terracotta/40 focus-visible:outline-none"
        >
          <Printer className="h-4 w-4 text-ink-secondary" strokeWidth={1.8} aria-hidden />
          <span>Print</span>
        </button>
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={downloading}
          className="inline-flex items-center gap-2 rounded-xl border border-terracotta bg-terracotta px-3.5 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-terracotta-deep disabled:cursor-not-allowed disabled:opacity-65 focus-visible:ring-2 focus-visible:ring-terracotta/40 focus-visible:outline-none"
        >
          <Download className="h-4 w-4" strokeWidth={2} aria-hidden />
          <span>{downloading ? "Preparing PDF…" : "Download PDF"}</span>
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-terracotta-deep">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ParentReportCardDownloadButton({
  downloadHref,
  reportTitle,
  fallbackFilename = "report.pdf",
}: {
  downloadHref: string;
  reportTitle: string;
  fallbackFilename?: string;
}) {
  const [downloading, setDownloading] = React.useState(false);

  const handleDownload = async (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadReportPdfFromUrl(downloadHref, fallbackFilename);
    } catch {
      // Fall back to opening the PDF route directly so browser handles download/error
      window.location.assign(downloadHref);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={(e) => void handleDownload(e)}
      disabled={downloading}
      aria-label={`Download PDF for ${reportTitle}`}
      className="print:hidden inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-border-strong hover:bg-muted hover:text-ink disabled:opacity-60"
    >
      <Download className="h-3.5 w-3.5" strokeWidth={1.9} aria-hidden />
      <span>{downloading ? "Downloading…" : "PDF"}</span>
    </button>
  );
}
