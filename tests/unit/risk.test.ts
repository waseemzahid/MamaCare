import { describe, expect, it } from "vitest";
import {
  compatibleDonorGroups, donorMatch, flagsAboveLevel, riskFlags, suggestedLevel, thalassemiaCheck, type RiskInput,
} from "@/lib/risk";

const TODAY = "2026-12-09";
const base: RiskInput = {
  date_of_birth: "1998-01-01", blood_group: "B+", thalassemia: "normal", cousin_marriage: false, edd: "2027-03-01",
  risk_level: "low", gravida: 1, para: 0, miscarriages: 0, c_sections: 0, previous_twins: false,
  husband: { thalassemia: "normal", blood_group: "O+" }, conditions: [], visits: [], donors_ready: 0, donors_total: 0,
};
const keys = (p: Partial<RiskInput>) => riskFlags({ ...base, ...p }, TODAY).map((f) => f.key);
const v = (date: string, x: Partial<{ sys: number; dia: number; hb: number; sugar: number; sugar_type: string }>) =>
  ({ date, sys: x.sys ?? null, dia: x.dia ?? null, hb: x.hb ?? null, sugar: x.sugar ?? null, sugar_type: x.sugar_type ?? null });

describe("blood donor matching", () => {
  it("follows ABO and RhD red-cell rules", () => {
    expect(compatibleDonorGroups("O-")).toEqual(["O-"]);
    expect(compatibleDonorGroups("O+")).toEqual(["O+", "O-"]);
    expect(compatibleDonorGroups("A-")).toEqual(["A-", "O-"]);
    expect(compatibleDonorGroups("B+")).toEqual(["B+", "B-", "O+", "O-"]);
    expect(compatibleDonorGroups("AB-")).toEqual(["A-", "B-", "AB-", "O-"]);
    expect(compatibleDonorGroups("AB+")).toHaveLength(8);
    expect(compatibleDonorGroups("unknown")).toEqual([]);
  });
  it("labels same, compatible, not compatible and unknown", () => {
    expect(donorMatch("B+", "B+")).toBe("same");
    expect(donorMatch("B+", "O-")).toBe("compatible");
    expect(donorMatch("B+", "A+")).toBe("no");
    expect(donorMatch("O-", "O+")).toBe("no");
    expect(donorMatch("unknown", "O-")).toBe("unknown");
    expect(donorMatch("A+", null)).toBe("unknown");
  });
});

describe("thalassemia couple check", () => {
  it("alerts when both spouses carry the gene", () => {
    expect(thalassemiaCheck("carrier", "carrier")?.key).toBe("thal_both");
    expect(thalassemiaCheck("carrier", "major")?.level).toBe("high");
  });
  it("asks to test the other spouse when one is a carrier", () => {
    expect(thalassemiaCheck("carrier", "unknown")?.key).toBe("thal_test_husband");
    expect(thalassemiaCheck("carrier", null, false, false)?.key).toBe("thal_test_husband");
    expect(thalassemiaCheck("unknown", "carrier")?.label).toMatch(/mother/);
  });
  it("asks cousin couples with unknown status to test both", () => {
    expect(thalassemiaCheck("unknown", "unknown", true)?.key).toBe("thal_test_both");
    expect(thalassemiaCheck("normal", "normal", true)).toBeNull();
    expect(thalassemiaCheck("carrier", "normal", true)).toBeNull();
    expect(thalassemiaCheck("unknown", "unknown", false)).toBeNull();
  });
});

describe("high-risk flags", () => {
  it("no flags for a healthy young mother far from term", () => {
    expect(keys({})).toEqual([]);
    expect(suggestedLevel(riskFlags(base, TODAY))).toBe("low");
  });
  it("blood pressure: severe, high and rising", () => {
    expect(keys({ visits: [v("2026-12-01", { sys: 165, dia: 100 })] })).toContain("bp_severe");
    expect(keys({ visits: [v("2026-12-01", { sys: 130, dia: 92 })] })).toContain("bp_high");
    expect(keys({ visits: [v("2026-12-01", { sys: 136, dia: 84 }), v("2026-11-01", { sys: 118, dia: 76 })] })).toContain("bp_rising");
    expect(keys({ visits: [v("2026-12-01", { sys: 122, dia: 78 }), v("2026-11-01", { sys: 105, dia: 65 })] })).toEqual([]);
  });
  it("haemoglobin uses the latest reading", () => {
    expect(keys({ visits: [v("2026-12-01", { hb: 6.5 })] })).toContain("hb_severe");
    expect(keys({ visits: [v("2026-12-01", { hb: 9.2 })] })).toContain("hb_low");
    expect(keys({ visits: [v("2026-12-01", { hb: 11.5 }), v("2026-11-01", { hb: 8 })] })).not.toContain("hb_low");
  });
  it("blood sugar by test type", () => {
    expect(keys({ visits: [v("2026-12-01", { sugar: 130, sugar_type: "fasting" })] })).toContain("sugar_high");
    expect(keys({ visits: [v("2026-12-01", { sugar: 95, sugar_type: "fasting" })] })).toContain("sugar_watch");
    expect(keys({ visits: [v("2026-12-01", { sugar: 160, sugar_type: "post_meal" })] })).toContain("sugar_watch");
    expect(keys({ visits: [v("2026-12-01", { sugar: 150, sugar_type: "random" })] })).toEqual([]);
    expect(keys({ visits: [v("2026-12-01", { sugar: 210, sugar_type: "random" })] })).toContain("sugar_high");
  });
  it("history, age and conditions", () => {
    expect(keys({ c_sections: 1 })).toContain("c_section_1");
    expect(keys({ c_sections: 2 })).toContain("c_section_2");
    expect(keys({ date_of_birth: "1990-06-01" })).toContain("age_35");
    expect(keys({ date_of_birth: "1985-01-01" })).toContain("age_40");
    expect(keys({ date_of_birth: "2009-06-01" })).toContain("age_young");
    expect(keys({ para: 5, miscarriages: 2, previous_twins: true })).toEqual(expect.arrayContaining(["grand_multipara", "miscarriages", "previous_twins"]));
    expect(keys({ conditions: ["hypertension", "diabetes", "heart_disease", "thyroid"] }))
      .toEqual(expect.arrayContaining(["hypertension", "diabetes", "heart", "thyroid"]));
  });
  it("thalassemia, Rh negative and missing blood group near term", () => {
    expect(keys({ thalassemia: "carrier", husband: { thalassemia: "carrier", blood_group: null } })).toContain("thal_both");
    expect(keys({ thalassemia: "major" })).toContain("thal_major");
    expect(keys({ blood_group: "O-" })).toContain("rh_negative");
    expect(keys({ blood_group: "unknown" })).not.toContain("blood_group_unknown");
    expect(keys({ blood_group: "unknown", edd: "2027-01-20" })).toContain("blood_group_unknown");
  });
  it("blood donors are due 30 days before the EDD: 2 ready, 3 when high risk", () => {
    expect(keys({ edd: "2026-12-30", donors_ready: 1 })).toContain("donors_needed");
    expect(keys({ edd: "2026-12-30", donors_ready: 2 })).not.toContain("donors_needed");
    expect(keys({ edd: "2026-12-30", donors_ready: 2, c_sections: 1 })).toContain("donors_needed");
    expect(keys({ edd: "2026-12-30", donors_ready: 3, risk_level: "high" })).not.toContain("donors_needed");
    expect(keys({ edd: "2027-02-01", donors_ready: 0 })).not.toContain("donors_needed");
  });
  it("past due by more than a week", () => {
    expect(keys({ edd: "2026-11-30" })).toContain("post_term");
    expect(keys({ edd: "2026-12-05" })).not.toContain("post_term");
  });
  it("high flags come first; the suggestion never lowers the doctor's level", () => {
    const flags = riskFlags({ ...base, c_sections: 1, visits: [v("2026-12-01", { sys: 150, dia: 95 })] }, TODAY);
    expect(flags[0].level).toBe("high");
    expect(suggestedLevel(flags)).toBe("high");
    expect(flagsAboveLevel(flags, "medium")).toBe(true);
    expect(flagsAboveLevel(flags, "high")).toBe(false);
    expect(flagsAboveLevel(riskFlags({ ...base, c_sections: 1 }, TODAY), "high")).toBe(false);
    expect(suggestedLevel(riskFlags({ ...base, edd: "2026-12-30" }, TODAY))).toBe("low"); // donors only
  });
});
