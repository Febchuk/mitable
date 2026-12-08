// @vitest-environment jsdom
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TermReviewDesk } from "@/app/admin/reports/term-review/term-review-desk";
import type { TermReviewClass } from "@/lib/reports/term-review";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const term = {
  id: "term",
  name: "Term I",
  startDate: "2026-09-09",
  endDate: "2026-12-12",
  sortOrder: 0,
  session: "2026/2027",
  schoolDays: 62,
};
const report = (id: string, studentName: string, status: string) => ({
  id,
  studentId: `${id}-child`,
  studentName,
  classroomId: "room",
  classroomName: "Red Team",
  reportType: "major",
  reportDate: "2026-12-07",
  periodStart: "2026-09-09",
  periodEnd: "2026-12-12",
  status,
  title: "End of Term Report · Session 2026/2027 · Term I",
  body: null,
  sections: [
    {
      id: "s-att",
      heading: "Attendance",
      paragraphs: [{ id: "p-att", html: "Present: 39 days<br>Absent: 23 days" }],
    },
    {
      id: "s-specials",
      heading: "Specials report",
      paragraphs: [{ id: "p-sp", html: "Loves music." }],
    },
  ],
  templateId: null,
  templateSectionMeta: { Attendance: { type: "manual_text" } },
  templateLogoUrl: null,
  media: [],
  authorName: "Ms Teacher",
  updatedAt: "v1",
});
const data = {
  classroom: { id: "room", name: "Red Team", elementary: true },
  term: { ...term, reportTitle: "End of Term Report · Session 2026/2027 · Term I" },
  children: [
    {
      studentId: "a-child",
      studentName: "Ada Obi",
      report: report("a", "Ada Obi", "draft"),
      otherReportIds: [],
      grades: [
        {
          id: "g1",
          subject: "Math",
          assessmentName: "End of term",
          caScore: 30,
          aflScore: 30,
          classParticipationScore: 15,
          percentage: 75,
          comments: null,
          updatedAt: "g-v1",
        },
      ],
      termComment: null,
    },
    {
      studentId: "b-child",
      studentName: "Bo Ade",
      report: null,
      otherReportIds: [],
      grades: [],
      termComment: null,
    },
  ],
} as unknown as TermReviewClass;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("loads a class, saves report and grade edits, and publishes the class", async () => {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : null });
      const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
      if (url.startsWith("/api/admin/term-review?")) return ok(data);
      if (url.startsWith("/api/admin/term-review/grades"))
        return ok({
          grade: { ...data.children[0].grades![0], caScore: 35, percentage: 80, updatedAt: "g-v2" },
        });
      if (url.startsWith("/api/v1/reports/a") && method === "PATCH") return ok({ ok: true });
      if (url.startsWith("/api/v1/reports/a"))
        return ok({ report: report("a", "Ada Obi", "draft") });
      if (url.startsWith("/api/v1/reports/publish-team?"))
        return ok({
          classroom: "Red Team",
          term: "Term I",
          reports: [{ id: "a", updatedAt: "v2", status: "draft", studentName: "Ada Obi" }],
        });
      if (url === "/api/v1/reports/publish-team") return ok({ outcomes: [{ id: "a", ok: true }] });
      return new Response("{}", { status: 404 });
    })
  );
  render(
    <TermReviewDesk
      classrooms={[{ id: "room", name: "Red Team" }]}
      terms={[term]}
      schoolName={null}
      initialClassroomId="room"
      initialTermId="term"
      previewOnly={false}
    />
  );
  const ada = await screen.findByRole("region", { name: "Ada Obi end-of-term report" });
  expect(
    within(ada).getByDisplayValue("End of Term Report · Session 2026/2027 · Term I")
  ).toBeTruthy();
  expect(screen.getByText(/hasn't created this child's end-of-term report yet/)).toBeTruthy();
  expect(
    screen.getByRole("link", { name: "Download all reports (zip of PDFs)" }).getAttribute("href")
  ).toBe("/api/admin/term-review/download?classroomId=room&termId=term");

  fireEvent.change(
    within(ada).getByDisplayValue("End of Term Report · Session 2026/2027 · Term I"),
    {
      target: { value: "End of Term Report · Session 2026/2027 · Term I (revised)" },
    }
  );
  await waitFor(
    () =>
      expect(calls.some((c) => c.method === "PATCH" && c.url === "/api/v1/reports/a")).toBe(true),
    { timeout: 3000 }
  );
  expect(calls.find((c) => c.method === "PATCH")!.body).toMatchObject({
    title: "End of Term Report · Session 2026/2027 · Term I (revised)",
  });

  fireEvent.change(within(ada).getByLabelText("Math CA"), { target: { value: "35" } });
  fireEvent.click(within(ada).getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(calls.find((c) => c.url === "/api/admin/term-review/grades")?.body).toMatchObject({
      gradeId: "g1",
      expectedUpdatedAt: "g-v1",
      caScore: 35,
      aflScore: 30,
      classParticipationScore: 15,
    })
  );

  fireEvent.click(screen.getByRole("button", { name: "Publish class…" }));
  const confirm = await screen.findByRole(
    "region",
    { name: "Confirm publication" },
    { timeout: 4000 }
  );
  expect(within(confirm).getByText(/Ada Obi \(Draft\)/)).toBeTruthy();
  fireEvent.click(within(confirm).getByRole("button", { name: "Publish 1 and notify parents" }));
  await screen.findByText("1 report published to parents.");
  expect(
    calls.find((c) => c.url === "/api/v1/reports/publish-team" && c.method === "POST")!.body
  ).toEqual({
    classroomId: "room",
    termId: "term",
    reports: [{ id: "a", updatedAt: "v2" }],
  });
});
