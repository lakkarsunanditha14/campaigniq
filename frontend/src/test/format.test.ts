import { describe, expect, it } from "vitest";
import { byId, compact, money, pct, pvalue, shortDate, toCsv } from "@/lib/format";

describe("money", () => {
  it("shows whole dollars unless there are cents", () => {
    expect(money(470)).toBe("$470");
    expect(money(12.5)).toBe("$12.50");
    expect(money("80.00")).toBe("$80");
    expect(money(3, true)).toBe("$3.00");
  });
  it("shows a dash for missing values", () => {
    expect(money(null)).toBe("–");
    expect(money("not a number")).toBe("–");
  });
});

describe("number formats", () => {
  it("formats percentages, p-values and compact counts", () => {
    expect(pct(0.8379)).toBe("83.8%");
    expect(pvalue(0.0004)).toBe("< 0.001");
    expect(pvalue(0.6789)).toBe("0.679");
    expect(compact(1_652_727)).toBe("1.7M");
  });
  it("reads dates as calendar days, independent of the time zone", () => {
    expect(shortDate("2026-11-20")).toBe("Nov 20, 2026");
  });
  it("sorts ids by their number, not as text", () => {
    expect(["case_10", "case_2", "case_1"].sort(byId)).toEqual(["case_1", "case_2", "case_10"]);
  });
});

describe("toCsv", () => {
  it("quotes commas, quotes and new lines", () => {
    const csv = toCsv([{ a: 'He said "hi", twice', b: "line\nbreak" }], ["a", "b"]);
    expect(csv).toBe('a,b\n"He said ""hi"", twice","line\nbreak"\n');
  });
  it("neutralises spreadsheet formulas but keeps negative numbers", () => {
    const csv = toCsv([{ a: "=HYPERLINK(\"x\")", b: "-5", c: "+cmd", d: "@SUM(A1)" }], ["a", "b", "c", "d"]);
    const [, row] = csv.trim().split("\n");
    expect(row).toBe(`"'=HYPERLINK(""x"")",-5,'+cmd,'@SUM(A1)`);
  });
  it("writes empty cells for missing values", () => {
    expect(toCsv([{ a: null }], ["a", "b"])).toBe("a,b\n,\n");
  });
});
