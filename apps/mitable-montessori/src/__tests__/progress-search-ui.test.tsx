// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MontessoriProvider } from "@/components/montessori/store";
import { ProgressFeature } from "@/components/montessori/progress";
import type { ClassroomProgress } from "@/lib/queries/classroom-progress";

function makeClassroomFixture(): ClassroomProgress {
  return {
    classroomId: "cls-tlp-1",
    classroomName: "Casa Blossom",
    curriculumAssigned: true,
    curriculumName: "TLP Casa Curriculum",
    programs: ["montessori"],
    groups: [
      { id: "grp-morning", name: "Morning Circle", color: "sage", sortOrder: 1 },
      { id: "grp-afternoon", name: "Afternoon Explorers", color: "butter", sortOrder: 2 },
    ],
    subjects: [
      { id: "subj-prac", name: "Practical Life", sortOrder: 1 },
      { id: "subj-sens", name: "Sensorial", sortOrder: 2 },
      { id: "subj-math", name: "Mathematics", sortOrder: 3 },
    ],
    topics: [
      { id: "t-pour", name: "Pouring", subjectId: "subj-prac", sortOrder: 1, markingSchema: "ipm" },
      {
        id: "t-visual",
        name: "Visual Sense",
        subjectId: "subj-sens",
        sortOrder: 1,
        markingSchema: "ipm",
      },
      {
        id: "t-photos",
        name: "Photographs/Illustrations of building using Montessori materials",
        subjectId: "subj-sens",
        sortOrder: 2,
        markingSchema: "ipm",
      },
      {
        id: "t-decimal",
        name: "Decimal System",
        subjectId: "subj-math",
        sortOrder: 1,
        markingSchema: "ipm",
      },
    ],
    subtopics: [
      { id: "st-water-pour", name: "Water Pitcher Pouring", topicId: "t-pour", sortOrder: 1 },
      { id: "st-pink-std", name: "Pink Tower", topicId: "t-visual", sortOrder: 1 },
      {
        id: "st-binomial",
        name: "Binomial Cube",
        topicId: "t-visual",
        sortOrder: 2,
        aliases: ["Algebraic Cube"],
      },
      { id: "st-pink-photo", name: "Pink Tower", topicId: "t-photos", sortOrder: 1 },
      { id: "st-golden-beads", name: "Golden Bead Layout", topicId: "t-decimal", sortOrder: 1 },
    ],
    students: [
      {
        id: "stu-maya",
        fullName: "Maya Lin",
        preferredName: "Maya",
        present: true,
        iepItemCount: 0,
        speechTargetCount: 0,
        groupId: "grp-morning",
      },
      {
        id: "stu-leo",
        fullName: "Leo Patel",
        preferredName: "Leo",
        present: true,
        iepItemCount: 0,
        speechTargetCount: 0,
        groupId: "grp-afternoon",
      },
    ],
    progress: {
      "stu-maya": {
        "st-water-pour": "practicing",
      },
    },
    recentUpdates: [],
  };
}

describe("ProgressFeature topic/subtopic search UI", () => {
  const fetchSpy = vi.fn();

  beforeEach(() => {
    fetchSpy.mockReset();
    fetchSpy.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/v1/student-progress/bulk")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          updates?: Array<{ studentId: string; subtopicId: string }>;
        };
        return new Response(
          JSON.stringify({
            updates: (body.updates ?? []).map((u, idx) => ({
              studentId: u.studentId,
              subtopicId: u.subtopicId,
              commandId: `cmd-${idx + 1}`,
            })),
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          date: "2026-12-01",
          summary: { total: 0, ready: 0, sent: 0, skipped: 0 },
          children: [],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    });
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function renderProgress(fixture = makeClassroomFixture()) {
    return render(
      <MontessoriProvider
        initialClassroomProgress={fixture}
        initialClassrooms={[{ id: fixture.classroomId, name: fixture.classroomName }]}
      >
        <ProgressFeature />
      </MontessoriProvider>
    );
  }

  it("surfaces matches across all subjects even when drilled into another subject/topic, disambiguates duplicate subtopics, and restores prior view on clear", () => {
    const { container } = renderProgress();
    const desktopPane = container.querySelector(".lg\\:grid") as HTMLElement;

    // Drill into Practical Life -> Pouring first
    fireEvent.click(within(desktopPane).getByRole("button", { name: /^Practical Life/ }));
    fireEvent.click(within(desktopPane).getByRole("button", { name: /^Pouring/ }));
    expect(within(desktopPane).queryByText("Golden Bead Layout")).toBeNull();
    expect(within(desktopPane).getByText("Water Pitcher Pouring")).toBeTruthy();

    // Search for "pink tower" without switching back to All subjects
    const searchInput = screen.getByTestId("progress-search-input") as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "pink tower" } });

    // Mobile search input stays in sync
    expect((screen.getByTestId("progress-search-input-mobile") as HTMLInputElement).value).toBe(
      "pink tower"
    );

    // Both Pink Tower subtopics across Sensorial topics surface cleanly (single matching subject -> topic-only headers)
    expect(within(desktopPane).getByText("2 subtopics · 2 topics")).toBeTruthy();
    expect(
      within(desktopPane).getByRole("button", {
        name: "Select all cells in Visual Sense",
      })
    ).toBeTruthy();
    expect(
      within(desktopPane).getByRole("button", {
        name: "Select all cells in Photographs/Illustrations of building using Montessori materials",
      })
    ).toBeTruthy();

    // Duplicate subtopic cells carry disambiguated parent context in aria-labels
    expect(
      within(desktopPane).getByRole("button", {
        name: "Maya Lin — Pink Tower (Sensorial · Visual Sense): Not started",
      })
    ).toBeTruthy();
    expect(
      within(desktopPane).getByRole("button", {
        name: "Maya Lin — Pink Tower (Sensorial · Photographs/Illustrations of building using Montessori materials): Not started",
      })
    ).toBeTruthy();

    // Left rail filters down to matching subject only (Practical Life & Mathematics hidden while searching "pink tower")
    expect(within(desktopPane).queryByRole("button", { name: /^Practical Life/ })).toBeNull();
    expect(within(desktopPane).getByRole("button", { name: /^Sensorial/ })).toBeTruthy();

    // Clear via X button restores the exact pre-search Practical Life -> Pouring view
    fireEvent.click(screen.getByTestId("progress-search-clear"));
    expect(searchInput.value).toBe("");
    expect(within(desktopPane).getByText("Water Pitcher Pouring")).toBeTruthy();
    expect(within(desktopPane).queryByText("Golden Bead Layout")).toBeNull();
  });

  it("marks and clears progress directly from filtered results while keeping search active, and supports alias + popover context", async () => {
    const { container } = renderProgress();
    const desktopPane = container.querySelector(".lg\\:grid") as HTMLElement;
    const searchInput = screen.getByTestId("progress-search-input") as HTMLInputElement;

    // Search by subtopic alias "algebraic"
    fireEvent.change(searchInput, { target: { value: "algebraic" } });
    expect(within(desktopPane).getByText("Binomial Cube")).toBeTruthy();
    expect(within(desktopPane).getByText("Alias: Algebraic Cube")).toBeTruthy();

    // Open subtopic info popover while searching and verify Subject · Topic + alias context
    fireEvent.click(within(desktopPane).getByRole("button", { name: "About Binomial Cube" }));
    const pop = screen.getByRole("dialog", { name: "About Binomial Cube" });
    expect(within(pop).getByText("Sensorial · Visual Sense")).toBeTruthy();
    expect(within(pop).getByText(/Also known as: Algebraic Cube/)).toBeTruthy();
    fireEvent.click(within(pop).getByRole("button", { name: "Close" }));

    // Mark Maya Lin as Mastered directly from the filtered search row
    const mayaCell = within(desktopPane).getByRole("button", {
      name: "Maya Lin — Binomial Cube: Not started",
    });
    fireEvent.pointerDown(mayaCell);
    fireEvent.pointerUp(window);

    const bulkDialog = screen.getByRole("dialog", { name: "Bulk apply progress" });
    fireEvent.click(within(bulkDialog).getByRole("button", { name: "Mastered" }));
    fireEvent.click(within(bulkDialog).getByRole("button", { name: "Apply to 1" }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/v1/student-progress/bulk",
        expect.objectContaining({ method: "POST" })
      );
    });

    const bulkCall = fetchSpy.mock.calls.find(([u]) =>
      String(u).includes("/student-progress/bulk")
    );
    const sentPayload = JSON.parse(
      String((bulkCall?.[1] as RequestInit | undefined)?.body ?? "{}")
    );
    expect(sentPayload).toEqual({
      classroomId: "cls-tlp-1",
      updates: [
        {
          studentId: "stu-maya",
          subtopicId: "st-binomial",
          status: "mastered",
        },
      ],
    });

    // Search stays active and cell immediately reflects Mastered ("m")
    expect(searchInput.value).toBe("algebraic");
    const updatedCell = within(desktopPane).getByRole("button", {
      name: "Maya Lin — Binomial Cube: Mastered",
    });
    expect(updatedCell.getAttribute("data-state")).toBe("m");

    // Undo / clear back to Not started directly while still in search
    fireEvent.pointerDown(updatedCell);
    fireEvent.pointerUp(window);
    const bulkDialog2 = screen.getByRole("dialog", { name: "Bulk apply progress" });
    fireEvent.click(within(bulkDialog2).getByRole("button", { name: "Clear" }));
    fireEvent.click(within(bulkDialog2).getByRole("button", { name: "Apply to 1" }));

    const clearedCell = within(desktopPane).getByRole("button", {
      name: "Maya Lin — Binomial Cube: Not started",
    });
    expect(clearedCell.getAttribute("data-state")).toBe("-");
  });

  it("supports group student filtering, subject narrowing during search, Escape behavior, and empty-state Clear search", () => {
    const { container } = renderProgress();
    const desktopPane = container.querySelector(".lg\\:grid") as HTMLElement;
    const searchInput = screen.getByTestId("progress-search-input") as HTMLInputElement;

    // Search "e" matches subtopics across Practical Life, Sensorial, and Mathematics
    fireEvent.change(searchInput, { target: { value: "e" } });
    expect(within(desktopPane).getByText(/3 subjects/)).toBeTruthy();

    // Narrow search results to Mathematics in the left rail
    fireEvent.click(within(desktopPane).getByRole("button", { name: /^Mathematics/ }));
    expect(within(desktopPane).getByText("Showing 1 of 5 matches")).toBeTruthy();
    expect(within(desktopPane).getByText("Golden Bead Layout")).toBeTruthy();
    expect(within(desktopPane).queryByText("Water Pitcher Pouring")).toBeNull();

    // Filter students to Morning Circle while searching — Leo is filtered out, Maya remains
    fireEvent.click(within(desktopPane).getByRole("button", { name: "Morning Circle" }));
    expect(
      within(desktopPane).getByRole("button", { name: "Select all subtopics for Maya Lin" })
    ).toBeTruthy();
    expect(
      within(desktopPane).queryByRole("button", { name: "Select all subtopics for Leo Patel" })
    ).toBeNull();

    // Select a cell, then press Escape outside input -> cancels cell selection first while preserving search!
    const goldenCell = within(desktopPane).getByRole("button", {
      name: "Maya Lin — Golden Bead Layout: Not started",
    });
    fireEvent.pointerDown(goldenCell);
    fireEvent.pointerUp(window);
    expect(screen.queryByRole("dialog", { name: "Bulk apply progress" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Bulk apply progress" })).toBeNull();
    expect(searchInput.value).toBe("e");

    // Second Escape clears the search query
    fireEvent.keyDown(window, { key: "Escape" });
    expect(searchInput.value).toBe("");

    // Zero-match query renders clean empty state with one-click Clear search button
    fireEvent.change(searchInput, { target: { value: "nonexistent xylophone" } });
    expect(within(desktopPane).getByText("No matches for “nonexistent xylophone”")).toBeTruthy();
    fireEvent.click(screen.getByTestId("progress-empty-clear-search"));
    expect(searchInput.value).toBe("");
    expect(within(desktopPane).getByText("Golden Bead Layout")).toBeTruthy();
  });

  it("keeps All subjects browse headers clean without subject prefix and deduplicates matching Subject === Topic names during cross-subject search", () => {
    const fixture = makeClassroomFixture();
    fixture.topics = [
      {
        id: "t-prac-same",
        name: "Practical Life",
        subjectId: "subj-prac",
        sortOrder: 0,
        markingSchema: "ipm",
      },
      {
        id: "t-prelim",
        name: "Preliminary Exercises",
        subjectId: "subj-prac",
        sortOrder: 1,
        markingSchema: "ipm",
      },
      {
        id: "t-visual",
        name: "Visual Sense",
        subjectId: "subj-sens",
        sortOrder: 1,
        markingSchema: "ipm",
      },
    ];
    fixture.subtopics = [
      { id: "st-tray", name: "Carry a Tray", topicId: "t-prac-same", sortOrder: 1 },
      { id: "st-shared", name: "Matching Tray", topicId: "t-prac-same", sortOrder: 2 },
      { id: "st-spoon", name: "Spoon Transfer Tray", topicId: "t-prelim", sortOrder: 1 },
      { id: "st-sens-tray", name: "Matching Tray", topicId: "t-visual", sortOrder: 1 },
    ];

    const { container } = renderProgress(fixture);
    const desktopPane = container.querySelector(".lg\\:grid") as HTMLElement;

    // 1. Normal non-search All subjects browse view renders topicName only — no subject prefix/chevron
    const pracBrowseHeader = within(desktopPane).getByRole("button", {
      name: "Select all cells in Practical Life",
    });
    const prelimBrowseHeader = within(desktopPane).getByRole("button", {
      name: "Select all cells in Preliminary Exercises",
    });
    const visualBrowseHeader = within(desktopPane).getByRole("button", {
      name: "Select all cells in Visual Sense",
    });
    expect(pracBrowseHeader.textContent).toBe("Practical Life");
    expect(prelimBrowseHeader.textContent).toBe("Preliminary Exercises");
    expect(visualBrowseHeader.textContent).toBe("Visual Sense");
    expect(
      within(desktopPane).queryByRole("button", {
        name: /Select all cells in Practical Life —/,
      })
    ).toBeNull();

    // 2. Cross-subject search ("tray" matches Practical Life + Sensorial)
    const searchInput = screen.getByTestId("progress-search-input") as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "tray" } });
    expect(within(desktopPane).getByText(/2 subjects/)).toBeTruthy();

    // Distinct subject & topic -> inline "Subject › Topic" context
    const prelimSearchHeader = within(desktopPane).getByRole("button", {
      name: "Select all cells in Practical Life — Preliminary Exercises",
    });
    expect(prelimSearchHeader.textContent).toBe("Practical Life›Preliminary Exercises");

    const visualSearchHeader = within(desktopPane).getByRole("button", {
      name: "Select all cells in Sensorial — Visual Sense",
    });
    expect(visualSearchHeader.textContent).toBe("Sensorial›Visual Sense");

    // Matching subject === topic ("Practical Life" / "Practical Life") -> rendered ONCE, never repeated
    const pracSearchHeader = within(desktopPane).getByRole("button", {
      name: "Select all cells in Practical Life",
    });
    expect(pracSearchHeader.textContent).toBe("Practical Life");
    expect(
      within(desktopPane).queryByRole("button", {
        name: "Select all cells in Practical Life — Practical Life",
      })
    ).toBeNull();

    // Left rail topic button for "Practical Life" does not repeat "Practical Life" subtitle
    const railTopicButtons = Array.from(desktopPane.querySelectorAll("button")).filter((btn) =>
      btn.textContent?.includes("Carry a Tray") ? false : btn.textContent === "Practical Life2"
    );
    expect(railTopicButtons.length).toBeGreaterThanOrEqual(1);

    // Duplicate subtopic ("Matching Tray") under Practical Life / Practical Life deduplicates aria context
    expect(
      within(desktopPane).getByRole("button", {
        name: "Maya Lin — Matching Tray (Practical Life): Not started",
      })
    ).toBeTruthy();
    expect(
      within(desktopPane).getByRole("button", {
        name: "Maya Lin — Matching Tray (Sensorial · Visual Sense): Not started",
      })
    ).toBeTruthy();

    // SubtopicPopover breadcrumb renders "Practical Life" once instead of "Practical Life · Practical Life"
    fireEvent.click(within(desktopPane).getByRole("button", { name: "About Carry a Tray" }));
    const pop = screen.getByRole("dialog", { name: "About Carry a Tray" });
    expect(within(pop).getByText("Practical Life")).toBeTruthy();
    expect(within(pop).queryByText("Practical Life · Practical Life")).toBeNull();
  });
});
