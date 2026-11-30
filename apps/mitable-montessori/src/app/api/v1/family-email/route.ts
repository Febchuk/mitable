import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, type AuthedUser } from "@/lib/api/auth";
import { listTeacherClassroomsForCurrentUser } from "@/lib/app/active-classroom";
import {
  FAMILY_EMAIL_MAX_BODY,
  FAMILY_EMAIL_MAX_RECIPIENTS,
  FAMILY_EMAIL_MAX_SUBJECT,
  type FamilyEmailClassroom,
  type FamilyEmailSelection,
} from "@/lib/email/family-email";
import { sendFamilyEmailBatch } from "@/lib/email/resend";
import { createAdminClient } from "@/utils/supabase/admin";

function isPlainText(value: string, multiline: boolean) {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (multiline && (code === 9 || code === 10 || code === 13)) continue;
    if (code < 32 || code === 127) return false;
  }
  return true;
}

const Draft = z
  .object({
    requestId: z.string().uuid(),
    selection: z
      .array(z.object({ classroomId: z.string().uuid(), studentId: z.string().uuid() }))
      .min(1)
      .max(FAMILY_EMAIL_MAX_RECIPIENTS),
    subject: z
      .string()
      .trim()
      .min(1)
      .max(FAMILY_EMAIL_MAX_SUBJECT)
      .refine((value) => isPlainText(value, false)),
    text: z
      .string()
      .trim()
      .min(1)
      .max(FAMILY_EMAIL_MAX_BODY)
      .refine((value) => isPlainText(value, true)),
    reviewToken: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    reviewExpiresAt: z.number().int().safe().optional(),
  })
  .strict()
  .refine((draft) => Boolean(draft.reviewToken) === (draft.reviewExpiresAt !== undefined));
const Email = z.string().max(254).email();
const PAGE_SIZE = 500;
const MAX_DRAFT_BYTES = 48 * 1024;
const SEND_COOLDOWN_MS = 6_000;
const REVIEW_LIFETIME_MS = 30 * 60_000;
const lastSend = new Map<string, number>();

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

async function readDraft(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) return Draft.safeParse(null);
  const decoder = new TextDecoder();
  let size = 0;
  let body = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_DRAFT_BYTES) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
    return Draft.safeParse(JSON.parse(body + decoder.decode()));
  } catch {
    return Draft.safeParse(null);
  }
}

async function loadRoster(schoolId: string, selection?: FamilyEmailSelection[]) {
  const assigned = await listTeacherClassroomsForCurrentUser();
  const assignedIds = new Set(assigned.map(({ id }) => id));
  if (selection?.some(({ classroomId }) => !assignedIds.has(classroomId))) return null;
  const classroomIds = selection
    ? [...new Set(selection.map(({ classroomId }) => classroomId))]
    : [...assignedIds];
  const students: (FamilyEmailSelection & { name: string })[] = [];
  if (!classroomIds.length) return { assigned, students };
  const supabase = createAdminClient();
  for (let offset = 0; ; offset += PAGE_SIZE) {
    let query = supabase
      .from("student_classroom_enrollments")
      .select(
        "classroom_id, student_id, classrooms!inner(school_id), students!inner(first_name, last_name, preferred_name)"
      )
      .in("classroom_id", classroomIds)
      .is("end_date", null)
      .eq("classrooms.school_id", schoolId)
      .eq("students.school_id", schoolId)
      .is("students.archived_at", null);
    if (selection)
      query = query.in("student_id", [...new Set(selection.map(({ studentId }) => studentId))]);
    const { data, error } = await query.order("id").range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error("Could not load enrolled students");
    for (const row of data ?? []) {
      const student = Array.isArray(row.students) ? row.students[0] : row.students;
      if (!student) continue;
      students.push({
        classroomId: row.classroom_id,
        studentId: row.student_id,
        name: `${student.preferred_name || student.first_name} ${student.last_name}`.trim(),
      });
    }
    if (!data || data.length < PAGE_SIZE) break;
  }
  return { assigned, students };
}

async function loadGuardianAddresses(schoolId: string, studentIds: string[]) {
  const addresses = new Map<string, Set<string>>();
  const supabase = createAdminClient();
  for (let start = 0; start < studentIds.length; start += FAMILY_EMAIL_MAX_RECIPIENTS) {
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await supabase
        .from("student_guardians")
        .select("student_id, guardians!inner(email)")
        .in("student_id", studentIds.slice(start, start + FAMILY_EMAIL_MAX_RECIPIENTS))
        .eq("receives_reports", true)
        .eq("guardians.school_id", schoolId)
        .order("id")
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) throw new Error("Could not load family contacts");
      for (const row of data ?? []) {
        const guardian = Array.isArray(row.guardians) ? row.guardians[0] : row.guardians;
        const email = Email.safeParse(guardian?.email?.trim().toLowerCase());
        if (!email.success) continue;
        const current = addresses.get(row.student_id) ?? new Set<string>();
        current.add(email.data);
        addresses.set(row.student_id, current);
      }
      if (!data || data.length < PAGE_SIZE) break;
    }
  }
  return addresses;
}

export async function GET() {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  if (auth.user.role !== "teacher") return fail("Teacher access required.", 403);
  try {
    const { assigned, students } = (await loadRoster(auth.user.schoolId))!;
    const addresses = await loadGuardianAddresses(auth.user.schoolId, [
      ...new Set(students.map(({ studentId }) => studentId)),
    ]);
    const classrooms: FamilyEmailClassroom[] = assigned.map(({ id, name }) => ({
      id,
      name,
      children: Array.from(
        new Map(
          students
            .filter((student) => student.classroomId === id)
            .map((student) => [
              student.studentId,
              {
                id: student.studentId,
                name: student.name,
                canEmail: addresses.has(student.studentId),
              },
            ])
        ).values()
      ).sort((a, b) => a.name.localeCompare(b.name)),
    }));
    return NextResponse.json({ classrooms }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return fail("Couldn't load family email recipients.", 500);
  }
}

function createReviewToken(
  user: AuthedUser,
  draft: z.infer<typeof Draft>,
  addresses: string[],
  expiresAt: number
) {
  return createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY!)
    .update(
      JSON.stringify([
        "family-email/v1",
        user.schoolId,
        user.userId,
        draft.requestId,
        expiresAt,
        [
          ...new Set(
            draft.selection.map(({ classroomId, studentId }) => `${classroomId}/${studentId}`)
          ),
        ].sort(),
        draft.subject,
        draft.text,
        addresses,
      ])
    )
    .digest("hex");
}

export async function POST(req: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  if (auth.user.role !== "teacher") return fail("Teacher access required.", 403);
  if (
    req.headers.get("sec-fetch-site") === "cross-site" ||
    req.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
  ) {
    return fail("A same-site JSON request is required.", 415);
  }
  const parsed = await readDraft(req);
  if (!parsed) return fail("The email draft is too large.", 413);
  if (!parsed.success) return fail("Choose recipients and enter a valid subject and message.", 400);
  const draft = parsed.data;
  const { schoolId, userId } = auth.user;

  try {
    const roster = await loadRoster(schoolId, draft.selection);
    const enrolled = new Set(
      roster?.students.map(({ classroomId, studentId }) => `${classroomId}/${studentId}`)
    );
    if (
      !roster ||
      draft.selection.some(
        ({ classroomId, studentId }) => !enrolled.has(`${classroomId}/${studentId}`)
      )
    ) {
      return fail("One or more selected children are no longer available in those classes.", 403);
    }
    const studentIds = [...new Set(draft.selection.map(({ studentId }) => studentId))];
    const byStudent = await loadGuardianAddresses(schoolId, studentIds);
    if (studentIds.some((id) => !byStudent.has(id))) {
      return fail(
        "A selected child no longer has an eligible family email. Refresh the recipient list.",
        409
      );
    }
    const addresses = [...new Set([...byStudent.values()].flatMap((emails) => [...emails]))].sort();
    if (addresses.length > FAMILY_EMAIL_MAX_RECIPIENTS) {
      return fail(
        `Choose a smaller group: at most ${FAMILY_EMAIL_MAX_RECIPIENTS} email addresses per send.`,
        400
      );
    }
    const now = Date.now();
    const reviewExpiresAt = draft.reviewExpiresAt ?? now + REVIEW_LIFETIME_MS;
    if (reviewExpiresAt <= now)
      return fail(
        "This review expired. If a send was already attempted, check with the school before trying again.",
        409
      );
    const reviewToken = createReviewToken(auth.user, draft, addresses, reviewExpiresAt);
    const recipientCount = addresses.length;
    if (!draft.reviewToken)
      return NextResponse.json({ recipientCount, reviewToken, reviewExpiresAt });
    if (!timingSafeEqual(Buffer.from(draft.reviewToken, "hex"), Buffer.from(reviewToken, "hex"))) {
      return fail(
        "The message or recipients changed. Review the selection again before sending.",
        409
      );
    }
    for (const [key, expires] of lastSend) if (expires <= now) lastSend.delete(key);
    const senderKey = `${schoolId}/${userId}`;
    if (lastSend.has(senderKey)) return fail("Wait a few seconds before sending again.", 429);
    lastSend.set(senderKey, now + SEND_COOLDOWN_MS);

    const result = await sendFamilyEmailBatch({
      addresses,
      subject: draft.subject,
      text: draft.text,
      idempotencyKey: `family-email/${reviewToken}`,
    });
    if (result === "accepted" || result === "stubbed") {
      return NextResponse.json({ recipientCount, simulated: result === "stubbed" });
    }
    if (result === "unconfigured")
      return fail("Family email delivery isn't configured. Ask an admin.", 503);
    if (result === "rejected") return fail("The email service rejected this attempt.", 422);
    return fail(
      "We couldn't confirm delivery. Retry this same send to avoid duplicate emails.",
      502
    );
  } catch {
    return fail("Couldn't process the family email. Try again.", 500);
  }
}
