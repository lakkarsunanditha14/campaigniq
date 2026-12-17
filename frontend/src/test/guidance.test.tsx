import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KindTag, MetricStrip, PageHeader } from "@/components/page";

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const guide = { what: "What it shows.", why: "Why it matters.", next: "What to do.", nextLink: { to: "/compliance", label: "Open the queue" } };
const page = () => render(<MemoryRouter><PageHeader title="Overview" description="Purpose." guide={guide} /></MemoryRouter>);

describe("PageHeader guide", () => {
  it("answers what, why and what next, with the next-step link", () => {
    page();
    const region = screen.getByRole("region", { name: "How to read this page" });
    for (const h of ["What this shows", "Why it matters", "What to do next"]) expect(region.textContent).toContain(h);
    expect(screen.getByRole("link", { name: /Open the queue/ }).getAttribute("href")).toBe("/compliance");
  });

  it("can be hidden, stays hidden for the next page, and can be shown again", () => {
    const first = page();
    fireEvent.click(screen.getByRole("button", { name: "Hide page guides" }));
    expect(screen.queryByRole("region", { name: "How to read this page" })).toBeNull();
    first.unmount();
    page();
    expect(screen.queryByRole("region", { name: "How to read this page" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /How to read this page/ }));
    expect(screen.getByRole("region", { name: "How to read this page" })).toBeTruthy();
  });

  it("is absent on a page that has no guide", () => {
    render(<MemoryRouter><PageHeader title="Page not found" /></MemoryRouter>);
    expect(screen.queryByRole("region", { name: "How to read this page" })).toBeNull();
    expect(screen.queryByRole("button", { name: /How to read this page/ })).toBeNull();
  });
});

describe("Figure kinds", () => {
  it("label each kind of number in words, with an explanation for screen readers", () => {
    const labels = { recommended: "Plan", estimated: "Estimated", historical: "Historical", live: "Live", check: "Check" } as const;
    for (const [kind, label] of Object.entries(labels)) {
      const { container, unmount } = render(<KindTag kind={kind as keyof typeof labels} />);
      const tag = container.querySelector(`[data-kind=${kind}]`)!;
      expect(tag.textContent!.startsWith(label)).toBe(true);
      expect(tag.querySelector(".sr-only")!.textContent!.length).toBeGreaterThan(5);
      unmount();
    }
  });

  it("are shown only on the metrics that declare one", () => {
    const { container } = render(<MetricStrip metrics={[
      { label: "Recommended budget", value: "$100", kind: "recommended" },
      { label: "Campaigns", value: 3 },
    ]} />);
    expect(container.querySelectorAll("[data-kind]").length).toBe(1);
    expect(container.querySelector("[data-kind=recommended]")!.closest("div")!.textContent).toContain("Recommended budget");
  });
});
