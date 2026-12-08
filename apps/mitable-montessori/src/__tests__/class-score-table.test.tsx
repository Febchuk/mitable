// @vitest-environment jsdom
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ClassScoreTable } from "@/app/app/grades/class-score-table";
import { parseScores, scoreDraft } from "@/lib/grades/class-score-entry";
import type { ElementaryGradesPageData } from "@/lib/queries/elementary-grades";

const data: ElementaryGradesPageData = {
  classrooms: [{ id: "room", name: "Lower Elementary 1a Red Team" }],
  terms: [
    { id: "term", name: "Term I", startDate: "2026-09-01", endDate: "2026-12-31", sortOrder: 0 },
  ],
  students: [
    { id: "a", classroomId: "room", name: "Student A" },
    { id: "b", classroomId: "room", name: "Student B" },
    { id: "other", classroomId: "other-room", name: "Other class" },
  ],
  subjects: [{ classroomId: "room", name: "Mathematics" }],
  grades: [],
  termComments: [],
  gradingScale: null,
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function setup() {
  const save = vi.fn();
  render(
    <ClassScoreTable
      initialData={data}
      grades={data.grades}
      onSaved={save}
      onDirtyChange={vi.fn()}
    />
  );
  fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Mathematics" } });
  return save;
}
function enter(student: string, ca = "0", afl = "40", participation = "20") {
  for (const [label, value] of [
    ["CA", ca],
    ["AFL", afl],
    ["Class participation", participation],
  ]) {
    fireEvent.change(screen.getByLabelText(`${student} ${label}`), { target: { value } });
  }
}
it("keeps blank separate from zero and maps the existing 40/40/20 schema", () => {
  expect(scoreDraft()).toEqual({ caScore: "", aflScore: "", classParticipationScore: "" });
  expect(parseScores({ caScore: "0", aflScore: "39.25", classParticipationScore: "20" })).toEqual({
    caScore: 0,
    aflScore: 39.25,
    classParticipationScore: 20,
    percentage: 59.25,
  });
  for (const caScore of ["", "41", "-1", "NaN", "2.001"]) {
    expect(() => parseScores({ caScore, aflScore: "40", classParticipationScore: "20" })).toThrow();
  }
});
it("shows the whole class, supports keyboard entry, and refuses incomplete rows without writes", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  setup();
  expect(screen.queryByText("Other class")).toBeNull();
  const first = screen.getByLabelText("Student A CA");
  fireEvent.keyDown(first, { key: "Enter" });
  expect(document.activeElement).toBe(screen.getByLabelText("Student B CA"));
  enter("Student A", "0", "", "20");
  fireEvent.click(screen.getByRole("button", { name: /Save scores/ }));
  await screen.findByText(/Complete all three/);
  expect(fetch).not.toHaveBeenCalled();
});
it("preserves failed rows and retries only unsaved students", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ grade: { id: "saved-a", studentId: "a" } }))
    .mockResolvedValueOnce(Response.json({ error: "Try again" }, { status: 500 }))
    .mockResolvedValueOnce(Response.json({ grade: { id: "saved-b", studentId: "b" } }));
  vi.stubGlobal("fetch", fetch);
  const save = setup();
  enter("Student A");
  enter("Student B", "30");
  fireEvent.click(screen.getByRole("button", { name: /Save scores/ }));
  await screen.findByText("Try again");
  expect(save).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({
    studentId: "a",
    classroomId: "room",
    termId: "term",
    subject: "Mathematics",
    caScore: 0,
    aflScore: 40,
    classParticipationScore: 20,
    percentage: 60,
  });
  expect((screen.getByLabelText("Student B CA") as HTMLInputElement).value).toBe("30");
  fireEvent.click(screen.getByRole("button", { name: /Save scores/ }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(JSON.parse(fetch.mock.calls[2][1].body).studentId).toBe("b");
});
it("requires confirmation before discarding scores on a scope change", () => {
  setup();
  enter("Student A");
  vi.spyOn(window, "confirm").mockReturnValue(false);
  fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "" } });
  expect((screen.getByLabelText("Subject") as HTMLSelectElement).value).toBe("Mathematics");
  expect((screen.getByLabelText("Student A CA") as HTMLInputElement).value).toBe("0");
});
it("loads current component values without inventing scores for legacy totals", () => {
  const grades = [
    {
      id: "a",
      classroomId: "room",
      studentId: "a",
      termId: "term",
      subject: "Mathematics",
      assessmentName: "End-of-term exam",
      caScore: 0,
      aflScore: 30,
      classParticipationScore: 10,
      percentage: 40,
      gradeLabel: "",
      comments: null,
      updatedAt: "version",
    },
    {
      id: "b",
      classroomId: "room",
      studentId: "b",
      termId: "term",
      subject: "Mathematics",
      assessmentName: "End-of-term exam",
      percentage: 75,
      gradeLabel: "",
      comments: null,
      updatedAt: "version",
    },
  ];
  render(
    <ClassScoreTable initialData={data} grades={grades} onSaved={vi.fn()} onDirtyChange={vi.fn()} />
  );
  fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Mathematics" } });
  expect((screen.getByLabelText("Student A CA") as HTMLInputElement).value).toBe("0");
  expect((screen.getByLabelText("Student A AFL") as HTMLInputElement).value).toBe("30");
  expect((screen.getByLabelText("Student B CA") as HTMLInputElement).value).toBe("");
  expect(screen.getByText(/Saved total: 75%/)).toBeTruthy();
});
