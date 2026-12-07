import { describe, expect, it } from "vitest";
import { asLabValues, criticalFindings } from "@/lib/ai/lab";

const one = (test: string, value: string, unit = "") => criticalFindings([{ test, value, unit, range: "" }]).length;

describe("fixed red-alert limits for report values", () => {
  it.each([
    ["Hb", "6.2", "g/dL"], ["Haemoglobin", "65", "g/L"], ["Hemoglobin (Hb)", "5", ""],
    ["BP", "170/100", "mmHg"], ["Blood pressure", "150/112", ""],
    ["Platelet count", "80", "x10^9/L"], ["Platelets", "45,000", "/uL"], ["PLT", "0.7", "lac"], ["Platelets", "60", ""],
    ["Urine protein", "+++", ""], ["Urine Albumin", "3+", ""], ["Albumin", "++", ""],
    ["Glucose random", "320", "mg/dL"], ["Blood sugar fasting", "18", "mmol/L"], ["BSR", "40", "mg/dL"],
    ["Bilirubin total", "18", "mg/dL"],
  ])("%s %s %s alerts", (t, v, u) => expect(one(t, v, u)).toBe(1));

  it.each([
    ["Hb", "11.2", "g/dL"], ["Haemoglobin", "112", "g/L"], ["HbA1c", "5.4", "%"], ["HBsAg", "0.1", ""], ["Mean corpuscular haemoglobin", "5", "pg"],
    ["BP", "120/80", "mmHg"], ["Platelet count", "250", "x10^9/L"], ["Platelets", "2.5", "lac"], ["Platelets", "250,000", "/uL"], ["Platelets", "1,50,000", ""],
    ["Urine protein", "Nil", ""], ["Urine protein", "+", ""], ["Albumin", "3.9", "g/dL"],
    ["Glucose fasting", "92", "mg/dL"], ["Urine glucose", "0", ""], ["Bilirubin total", "0.8", "mg/dL"], ["TSH", "2", "mIU/L"],
  ])("%s %s %s does not", (t, v, u) => expect(one(t, v, u)).toBe(0));

  it("drops rows without a name or value and trims long text", () => {
    const rows = asLabValues([{ test: "Hb", value: 11.2 }, { test: "", value: "1" }, { test: "X" }, null, { test: "y".repeat(500), value: "1" }]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ test: "Hb", value: "11.2", unit: "", range: "" });
    expect(rows[1].test).toHaveLength(80);
    expect(asLabValues("no")).toEqual([]);
  });
});
