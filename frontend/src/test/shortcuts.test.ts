import { describe, expect, it } from "vitest";
import { NAV } from "@/components/layout/nav";
import { GO_KEYS, isTyping, SHORTCUTS } from "@/lib/shortcuts";

describe("keyboard shortcuts", () => {
  it("give every page in the sidebar exactly one G shortcut", () => {
    const targets = Object.values(GO_KEYS).sort();
    expect(targets).toEqual(NAV.map((n) => n.to).sort());
    expect(new Set(targets).size).toBe(targets.length);
  });

  it("list every G shortcut on the help sheet", () => {
    const sheet = SHORTCUTS.find((g) => g.group === "Go to a page")!.items.map((i) => i.keys[1].toLowerCase());
    expect(sheet.sort()).toEqual(Object.keys(GO_KEYS).sort());
  });

  it("stay quiet while the user types", () => {
    const input = document.createElement("input");
    const div = document.createElement("div");
    const editable = document.createElement("div");
    editable.contentEditable = "true";
    expect(isTyping(input)).toBe(true);
    expect(isTyping(document.createElement("textarea"))).toBe(true);
    expect(isTyping(div)).toBe(false);
    expect(isTyping(null)).toBe(false);
  });
});
