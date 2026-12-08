import { describe, expect, it } from "vitest";
import { bucketDays, changePct, normalizeDays, parsePeriod, periodRange, sumDays } from "@/lib/analytics";

describe("analytics periods", () => {
  it("compares equally long, back-to-back periods", () => {
    expect(periodRange("week", "2026-12-08")).toEqual({ from: "2026-12-02", to: "2026-12-08", prevFrom: "2026-11-25", prevTo: "2026-12-01" });
    expect(periodRange("month", "2026-12-08")).toMatchObject({ from: "2026-11-09", prevTo: "2026-11-08", prevFrom: "2026-10-10" });
    expect(periodRange("year", "2026-12-08")).toEqual({ from: "2026-01-01", to: "2026-12-08", prevFrom: "2025-01-01", prevTo: "2025-12-08" });
  });
  it("handles 29 February a year earlier", () => {
    expect(periodRange("year", "2028-02-29").prevTo).toBe("2027-02-28");
  });
  it("buckets add up to the total, empty days included", () => {
    const days = normalizeDays([{ day: "2026-12-02", billing: 100, expenses: "30" }, { day: "2026-12-08", dispensary: "12.5", stock: 2.5 }]);
    const b = bucketDays(days, "week", "2026-12-02", "2026-12-08");
    expect(b).toHaveLength(7);
    expect(sumDays(days, "2026-12-02", "2026-12-08")).toMatchObject({ income: 112.5, spent: 32.5, profit: 80 });
    expect(b.reduce((s, x) => s + x.profit, 0)).toBe(80);
    expect(bucketDays(days, "year", "2026-01-01", "2026-12-08")).toHaveLength(12);
  });
  it("gives no percentage without something to compare with, and a true direction from a loss", () => {
    expect(changePct(5, 0)).toBeNull();
    expect(changePct(0, 0)).toBe(0);
    expect(changePct(150, 100)).toBe(50);
    expect(changePct(50, -100)).toBe(150);
  });
  it("falls back to the month for unknown periods", () => {
    expect(parsePeriod("decade")).toBe("month");
    expect(parsePeriod(["week"])).toBe("month");
  });
});
