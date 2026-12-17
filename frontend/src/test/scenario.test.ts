import { describe, expect, it } from "vitest";
import { budgetError, limitError, ruleLimit, scenarioBody } from "@/lib/scenario";

describe("scenario inputs", () => {
  it("reads the guardrail limit from the client's rule", () => {
    expect(ruleLimit("late_delivery_rate <= 12%")).toBe(12);
    expect(ruleLimit("seven_day_uninstall_rate <= 7.5 %")).toBe(7.5);
    expect(Number.isNaN(ruleLimit("no number here"))).toBe(true);
  });

  it("refuses empty, non-numeric, zero and oversized budgets", () => {
    for (const bad of ["", "  ", "abc", "0", "-10", "Infinity"]) expect(budgetError(bad)).not.toBeNull();
    expect(budgetError("1000001")).toMatch(/1,000,000/);
    expect(budgetError("140")).toBeNull();
  });

  it("allows the guardrail to be tightened but never loosened", () => {
    expect(limitError("", 10)).toBeNull();
    expect(limitError("5.5", 10)).toBeNull();
    expect(limitError("10", 10)).toBeNull();
    expect(limitError("10.01", 10)).toMatch(/never loosen/);
    expect(limitError("-1", 10)).toMatch(/negative/);
    expect(limitError("ten", 10)).toBe("Enter a number.");
  });

  it("sends only what changed", () => {
    const original = { budget: 140, limit: 10 };
    expect(scenarioBody("case_01", original, { budget: "140", limit: "10" }, [])).toEqual({ case_id: "case_01" });
    expect(scenarioBody("case_01", original, { budget: "200", limit: "8" }, [["ad_01", "scope_004"]])).toEqual({
      case_id: "case_01", budget_usd: 200, secondary_limit_pct: 8, exclude_pairs: [["ad_01", "scope_004"]],
    });
  });
});
