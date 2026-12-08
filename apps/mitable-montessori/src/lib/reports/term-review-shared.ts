import { z } from "zod";

export const termReviewScopeSchema = z.object({
  classroomId: z.string().uuid(),
  termId: z.string().uuid(),
});

/** Every status an end-of-term report can have before it is published to parents. */
export const UNSENT_STATUSES = [
  "draft",
  "changes_requested",
  "submitted_for_review",
  "in_review",
  "approved",
] as const;
