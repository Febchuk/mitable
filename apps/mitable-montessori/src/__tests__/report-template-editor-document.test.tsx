// @vitest-environment jsdom
import React from "react";
// jsdom's File lacks text()/arrayBuffer(), which browsers provide; use Node's.
import { File } from "node:buffer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ReportTemplateEditor } from "@/app/admin/report-templates/report-template-editor";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }),
}));
const toast = vi.fn();
vi.mock("@/components/montessori/primitives", () => ({
  ToastBus: { push: (input: unknown) => toast(input) },
  HandDivider: () => null,
}));

const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  toast.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function upload(file: File) {
  fireEvent.change(screen.getByLabelText("Template document"), { target: { files: [file] } });
}

it("fills the sections from an uploaded document and saves them as a new template", async () => {
  fetchMock.mockResolvedValue(Response.json({ id: "new-template" }));
  render(<ReportTemplateEditor mode="create" />);
  upload(
    new File(
      ["# Subject grades\nAverage for each subject.\n# Teacher comments\n# Specials\n"],
      "TLP end of term.md"
    )
  );
  await waitFor(() =>
    expect((screen.getByLabelText("Section 1 heading") as HTMLInputElement).value).toBe(
      "Subject grades"
    )
  );
  expect((screen.getByLabelText("Section 3 heading") as HTMLInputElement).value).toBe("Specials");
  expect((screen.getByPlaceholderText("e.g. Sunflower daily") as HTMLInputElement).value).toBe(
    "TLP end of term"
  );

  fireEvent.click(screen.getByRole("button", { name: "Save template" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  const [url, init] = fetchMock.mock.calls[0]!;
  expect(url).toBe("/api/admin/templates");
  expect(JSON.parse(init.body).templateSections).toEqual([
    {
      section: "Subject grades",
      description: "Average for each subject.",
      fieldType: "text",
      options: [],
    },
    { section: "Teacher comments", description: "", fieldType: "text", options: [] },
    { section: "Specials", description: "", fieldType: "text", options: [] },
  ]);
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin/report-templates/new-template"));
});

it("keeps the current sections when the admin cancels the replacement", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<ReportTemplateEditor mode="create" />);
  fireEvent.change(screen.getByLabelText("Section 1 heading"), { target: { value: "Keep me" } });
  upload(new File(["# Other"], "other.md"));
  expect(window.confirm).toHaveBeenCalledOnce();
  expect((screen.getByLabelText("Section 1 heading") as HTMLInputElement).value).toBe("Keep me");
});

it("tells the admin when a file type isn't supported", async () => {
  render(<ReportTemplateEditor mode="create" />);
  upload(new File(["%PDF"], "report.pdf"));
  await waitFor(() =>
    expect(toast).toHaveBeenCalledWith({
      message: "Upload a Word (.docx), text (.txt) or Markdown (.md) file.",
    })
  );
  expect((screen.getByLabelText("Section 1 heading") as HTMLInputElement).value).toBe("");
});
