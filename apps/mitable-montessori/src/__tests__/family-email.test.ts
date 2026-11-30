import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/v1/family-email/route";
import { requireUser } from "@/lib/api/auth";
import { listTeacherClassroomsForCurrentUser } from "@/lib/app/active-classroom";
import { createAdminClient } from "@/utils/supabase/admin";
import { FAMILY_EMAIL_MAX_RECIPIENTS } from "@/lib/email/family-email";

vi.mock("@/lib/api/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/app/active-classroom", () => ({ listTeacherClassroomsForCurrentUser: vi.fn() }));
vi.mock("@/utils/supabase/admin", () => ({ createAdminClient: vi.fn() }));

const primary = randomUUID();
const secondary = randomUUID();
const unassigned = randomUUID();
const ali = randomUUID();
const bryn = randomUUID();
const carmen = randomUUID();
const dean = randomUUID();
const elsie = randomUUID();
const farah = randomUUID();
const george = randomUUID();
const hana = randomUUID();
const isabel = randomUUID();
const classroom = (id: string, name: string) => ({ id, name, code: null, role: null });
const enrollment = (
  id: string,
  room: string,
  firstName: string,
  options: {
    school?: string;
    classroomSchool?: string;
    archived?: boolean;
    ended?: boolean;
  } = {}
) => ({
  classroom_id: room,
  student_id: id,
  end_date: options.ended ? "2026-06-01" : null,
  classrooms: { school_id: options.classroomSchool ?? "school" },
  students: {
    school_id: options.school ?? "school",
    archived_at: options.archived ? "2026-06-01" : null,
    first_name: firstName,
    preferred_name: null,
    last_name: "Fixture",
  },
});
const guardian = (id: string, email: string, receivesReports = true, school = "school") => ({
  student_id: id,
  guardians: { email, school_id: school },
  receives_reports: receivesReports,
});

type Row = Record<string, unknown>;
function query(rows: Row[]) {
  let current = [...rows];
  const read = (row: Row, key: string) =>
    key.split(".").reduce<unknown>((node, part) => (node as Row)[part], row);
  const filters = {
    select: () => filters,
    in: (key: string, values: unknown[]) => {
      current = current.filter((row) => values.includes(read(row, key)));
      return filters;
    },
    is: (key: string, value: unknown) => {
      current = current.filter((row) => read(row, key) === value);
      return filters;
    },
    eq: (key: string, value: unknown) => filters.is(key, value),
    order: () => filters,
    range: async (start: number, end: number) => ({
      data: current.slice(start, end + 1),
      error: null,
    }),
  };
  return filters;
}

const sendProvider = vi.fn();
let enrollments: Row[];
let guardians: Row[];
let now: number;
function readTable(table: string) {
  if (table === "student_classroom_enrollments") return query(enrollments);
  if (table === "student_guardians") return query(guardians);
  throw new Error("Standalone email must not read or write progress or reports");
}
const from = vi.fn(readTable);
const child = (studentId: string, classroomId = primary) => ({ classroomId, studentId });
const draft = (...selection: ReturnType<typeof child>[]) => ({
  requestId: randomUUID(),
  subject: "Class note",
  text: "Hello families,\n\nHere is this week's reminder.",
  selection,
});

function post(payload: object, type = "application/json") {
  return POST(
    new Request("http://localhost:3100/api/v1/family-email", {
      method: "POST",
      headers: { "content-type": type },
      body: JSON.stringify(payload),
    })
  );
}

async function preview(payload: object) {
  const response = await post(payload);
  expect(response.status).toBe(200);
  const { reviewToken, reviewExpiresAt, recipientCount } = await response.json();
  expect(reviewToken).toMatch(/^[a-f0-9]{64}$/);
  return { reviewToken, reviewExpiresAt, recipientCount };
}

describe("standalone family email", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("RESEND_API_KEY", "fixture");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fixture");
    vi.stubEnv("FAMILY_EMAIL_TRANSPORT", "");
    vi.stubGlobal("fetch", sendProvider);
    now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    vi.mocked(requireUser).mockResolvedValue({
      ok: true,
      user: { userId: randomUUID(), schoolId: "school", role: "teacher", email: "" },
    });
    vi.mocked(listTeacherClassroomsForCurrentUser).mockResolvedValue([
      classroom(primary, "Oak"),
      classroom(secondary, "Fern"),
    ]);
    vi.mocked(createAdminClient).mockReturnValue({ from } as unknown as ReturnType<
      typeof createAdminClient
    >);
    from.mockImplementation(readTable);
    enrollments = [
      enrollment(ali, primary, "Ali"),
      enrollment(bryn, primary, "Bryn"),
      enrollment(carmen, primary, "Carmen"),
      enrollment(dean, primary, "Dean"),
      enrollment(elsie, secondary, "Elsie"),
      enrollment(farah, unassigned, "Farah"),
      enrollment(george, primary, "George", { school: "another school" }),
      enrollment(hana, primary, "Hana", { archived: true }),
      enrollment(isabel, primary, "Isabel", { ended: true }),
    ];
    guardians = [
      guardian(ali, " Shared@example.com "),
      guardian(bryn, "shared@example.com"),
      guardian(bryn, "bryn@example.com"),
      guardian(carmen, "carmen@example.com"),
      guardian(dean, "no-consent@example.com", false),
      guardian(dean, "not an email"),
      guardian(dean, "out-of-school@example.com", true, "another school"),
      guardian(elsie, "elsie@example.com"),
    ];
    sendProvider.mockImplementation(async (_url, options: RequestInit) => {
      const messages = JSON.parse(String(options.body)) as unknown[];
      return Response.json({ data: messages.map((_, index) => ({ id: `email-${index}` })) });
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("lists assigned, active students and contact eligibility without addresses", async () => {
    const response = await GET();
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const body = await response.json();
    expect(body.classrooms.map((room: { id: string }) => room.id)).toEqual([primary, secondary]);
    expect(body.classrooms[0].children).toEqual([
      { id: ali, name: "Ali Fixture", canEmail: true },
      { id: bryn, name: "Bryn Fixture", canEmail: true },
      { id: carmen, name: "Carmen Fixture", canEmail: true },
      { id: dean, name: "Dean Fixture", canEmail: false },
    ]);
    expect(JSON.stringify(body)).not.toContain("@");
  });

  it.each([
    ["one child", [child(ali)], ["shared@example.com"]],
    ["a subset", [child(ali), child(carmen)], ["carmen@example.com", "shared@example.com"]],
    [
      "the whole eligible class",
      [child(ali), child(bryn), child(carmen)],
      ["bryn@example.com", "carmen@example.com", "shared@example.com"],
    ],
    [
      "two assigned classes",
      [child(bryn), child(elsie, secondary)],
      ["bryn@example.com", "elsie@example.com", "shared@example.com"],
    ],
  ] as const)("sends privately to %s without progress", async (_scope, selection, recipients) => {
    const input = draft(...selection);
    const { recipientCount, ...review } = await preview(input);
    expect(recipientCount).toBe(recipients.length);
    expect(sendProvider).not.toHaveBeenCalled();
    const response = await post({ ...input, ...review });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ recipientCount, simulated: false });
    expect(sendProvider).toHaveBeenCalledTimes(1);
    expect(sendProvider).toHaveBeenCalledWith(
      "https://api.resend.com/emails/batch",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "Idempotency-Key": expect.stringMatching(/^family-email\/[a-f0-9]{64}$/),
        }),
      })
    );
    const messages = JSON.parse(sendProvider.mock.calls[0][1].body);
    expect(messages).toEqual(
      recipients.map((address) => ({
        from: expect.any(String),
        to: [address],
        subject: input.subject,
        text: input.text,
      }))
    );
    expect(from.mock.calls.flat()).toEqual(
      expect.arrayContaining(["student_classroom_enrollments", "student_guardians"])
    );
  });

  it("requires the current signed-in actor to be a teacher", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({}, { status: 401 }),
    });
    expect((await GET()).status).toBe(401);
    vi.mocked(requireUser).mockResolvedValue({
      ok: true,
      user: { role: "admin", userId: "admin", schoolId: "school", email: "" },
    });
    expect((await post(draft(child(ali)))).status).toBe(403);
    expect(from).not.toHaveBeenCalled();
  });

  it.each([
    ["unassigned class", child(farah, unassigned)],
    ["wrong class/student pair", child(elsie)],
    ["wrong student school", child(george)],
    ["archived student", child(hana)],
    ["inactive enrollment", child(isabel)],
  ])("rejects the whole batch for a %s", async (_case, wrong) => {
    expect((await post(draft(child(ali), wrong))).status).toBe(403);
    expect(from).not.toHaveBeenCalledWith("student_guardians");
    expect(sendProvider).not.toHaveBeenCalled();
  });

  it("rejects empty, oversized, or malformed drafts and children without a permitted contact", async () => {
    expect((await post(draft())).status).toBe(400);
    expect((await post({ ...draft(child(ali)), text: "x".repeat(49_200) })).status).toBe(413);
    expect((await post(draft(child(ali)), "text/plain")).status).toBe(415);
    expect(
      (await post({ ...draft(child(ali)), subject: "Hello\r\nCc: test@example.com" })).status
    ).toBe(400);
    expect((await post(draft(child(dean)))).status).toBe(409);
    for (let i = 0; i < FAMILY_EMAIL_MAX_RECIPIENTS; i++)
      guardians.push(guardian(ali, `guardian-${i}@example.com`));
    expect((await post(draft(child(ali)))).status).toBe(400);
    expect(sendProvider).not.toHaveBeenCalled();
  });

  it("revalidates authorization, message, and even same-count recipient changes at send time", async () => {
    const input = draft(child(ali));
    const { reviewToken, reviewExpiresAt } = await preview(input);
    const review = { reviewToken, reviewExpiresAt };
    expect((await post({ ...input, ...review, text: "Different message" })).status).toBe(409);
    guardians[0] = guardian(ali, "new@example.com");
    expect((await post({ ...input, ...review })).status).toBe(409);
    vi.mocked(listTeacherClassroomsForCurrentUser).mockResolvedValue([
      classroom(secondary, "Fern"),
    ]);
    expect((await post({ ...input, ...review })).status).toBe(403);
    expect(sendProvider).not.toHaveBeenCalled();
  });

  it("rate-limits repeats and uses the same provider idempotency key after an unknown outcome", async () => {
    const input = draft(child(ali));
    const { reviewToken, reviewExpiresAt } = await preview(input);
    const review = { reviewToken, reviewExpiresAt };
    sendProvider.mockRejectedValueOnce(new Error("Fixture network timeout"));
    expect((await post({ ...input, ...review })).status).toBe(502);
    expect((await post({ ...input, ...review })).status).toBe(429);
    now += 6_000;
    expect((await post({ ...input, ...review })).status).toBe(200);
    expect(sendProvider.mock.calls[0][1].headers["Idempotency-Key"]).toBe(
      sendProvider.mock.calls[1][1].headers["Idempotency-Key"]
    );
    now = review.reviewExpiresAt;
    expect((await post({ ...input, ...review })).status).toBe(409);
    expect(sendProvider).toHaveBeenCalledTimes(2);
  });

  it("explicitly simulates delivery in development without touching the provider even with a key set", async () => {
    vi.stubEnv("FAMILY_EMAIL_TRANSPORT", "stub");
    const input = draft(child(ali));
    const { recipientCount, ...review } = await preview(input);
    const response = await post({ ...input, ...review });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ recipientCount, simulated: true });
    expect(sendProvider).not.toHaveBeenCalled();
  });

  it("never uses the stub in production and fails closed without a provider key", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FAMILY_EMAIL_TRANSPORT", "stub");
    vi.stubEnv("RESEND_API_KEY", "");
    const input = draft(child(ali));
    const { reviewToken, reviewExpiresAt } = await preview(input);
    expect((await post({ ...input, reviewToken, reviewExpiresAt })).status).toBe(503);
    expect(sendProvider).not.toHaveBeenCalled();
  });
});
