import { notFound } from "next/navigation";
import { TermReviewPreview } from "./preview-desk";

/**
 * A synthetic class for reviewing the end-of-term desk without touching real
 * reports. Nothing here reads or writes the database, and publishing is stubbed.
 */
export const metadata = { robots: { index: false, follow: false } };

export default function TermReviewPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <TermReviewPreview />;
}
