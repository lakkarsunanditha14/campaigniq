import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Status } from "@/components/status";
import { Segmented } from "@/components/ui/segmented";
import { Pagination } from "@/components/ui/table";

afterEach(cleanup);

describe("Status", () => {
  it("always pairs the colour with a text label and an icon", () => {
    const { container } = render(<Status state="human_review" />);
    expect(container.textContent).toBe("Review required");
    expect(container.querySelector("svg")).not.toBeNull();
  });
  it("shows an unknown state verbatim rather than hiding it", () => {
    const { container } = render(<Status state="something_new" />);
    expect(container.textContent).toBe("something_new");
  });
});

describe("Pagination", () => {
  it("shows the range and disables buttons at the ends", () => {
    const onPage = vi.fn();
    render(<Pagination page={0} pageSize={10} total={24} onPage={onPage} />);
    expect(screen.getByText("1–10 of 24")).toBeTruthy();
    expect((screen.getByLabelText("Previous page") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Next page"));
    expect(onPage).toHaveBeenCalledWith(1);
  });
  it("handles an empty list", () => {
    render(<Pagination page={0} pageSize={10} total={0} onPage={() => {}} />);
    expect(screen.getByText("0–0 of 0")).toBeTruthy();
    expect((screen.getByLabelText("Next page") as HTMLButtonElement).disabled).toBe(true);
  });
});

function Harness() {
  const [v, setV] = useState<"a" | "b" | "c">("a");
  return <Segmented label="View" value={v} onChange={setV} options={[{ value: "a", label: "A" }, { value: "b", label: "B" }, { value: "c", label: "C" }]} />;
}

describe("Segmented", () => {
  it("is a radio group that arrow keys move through, wrapping at the ends", () => {
    render(<Harness />);
    const group = screen.getByRole("radiogroup", { name: "View" });
    const checked = () => screen.getAllByRole("radio").find((r) => r.getAttribute("aria-checked") === "true")?.textContent;
    expect(checked()).toBe("A");
    fireEvent.keyDown(group, { key: "ArrowRight" });
    expect(checked()).toBe("B");
    fireEvent.keyDown(group, { key: "ArrowLeft" });
    fireEvent.keyDown(group, { key: "ArrowLeft" });
    expect(checked()).toBe("C");
    fireEvent.click(screen.getByRole("radio", { name: "A" }));
    expect(checked()).toBe("A");
  });
});
