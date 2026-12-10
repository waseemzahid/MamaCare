import { describe, expect, it } from "vitest";
import {
  EPDS, breastfeedingMessage, contactStatus, epdsResult, nextContact, postnatalFlags, stageMessage, suggestContact, STAGES,
} from "@/lib/postnatal";

describe("EPDS", () => {
  it("has 10 questions with 4 options each and scores 0-3 once per question", () => {
    expect(EPDS).toHaveLength(10);
    for (const q of EPDS) {
      expect(q.options).toHaveLength(4);
      expect(q.options.map((o) => o.score).sort()).toEqual([0, 1, 2, 3]);
    }
    // Items 1, 2 and 4 score top-down; 3 and 5-10 are reverse-scored.
    expect(EPDS.map((q) => q.options[0].score)).toEqual([0, 0, 3, 0, 3, 3, 3, 3, 3, 3]);
  });

  it("applies the cut-offs: 10 possible, 13 likely, any self-harm answer urgent", () => {
    expect(epdsResult([0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toEqual({ score: 0, level: "low", selfHarm: false, needsReview: false });
    expect(epdsResult([1, 1, 1, 1, 1, 1, 1, 1, 1, 0])).toMatchObject({ score: 9, level: "low", needsReview: false });
    expect(epdsResult([1, 1, 1, 1, 1, 1, 1, 1, 2, 0])).toMatchObject({ score: 10, level: "possible", needsReview: true });
    expect(epdsResult([2, 2, 2, 2, 2, 1, 1, 1, 0, 0])).toMatchObject({ score: 13, level: "high", needsReview: true });
    expect(epdsResult([0, 0, 0, 0, 0, 0, 0, 0, 0, 1])).toMatchObject({ score: 1, level: "urgent", selfHarm: true, needsReview: true });
  });

  it("refuses incomplete or out-of-range answers", () => {
    expect(() => epdsResult([0, 0, 0])).toThrow();
    expect(() => epdsResult([0, 0, 0, 0, 0, 0, 0, 0, 0, 4])).toThrow();
    expect(() => epdsResult([0, 0, 0, 0, 0, 0, 0, 0, 0, 1.5])).toThrow();
  });
});

describe("postnatal check-ups", () => {
  const born = "2026-12-01";

  it("suggests the check-up that fits the visit date", () => {
    expect(suggestContact(born, "2026-12-01")).toBe("day1");
    expect(suggestContact(born, "2026-12-04")).toBe("day3");
    expect(suggestContact(born, "2026-12-10")).toBe("week2");
    expect(suggestContact(born, "2027-01-12")).toBe("week6");
    expect(suggestContact(born, "2026-12-04", ["day3"])).toBe("other"); // a second visit on day 3
    expect(suggestContact(born, "2026-12-06", ["day3"])).toBe("week2"); // day 5: the day 7-14 check is close
    expect(suggestContact(born, "2027-04-01")).toBe("other");
  });

  it("marks each check-up done, due, overdue or upcoming", () => {
    const rows = contactStatus(born, [{ contact: "day1", visit_date: "2026-12-01" }], "2026-12-09");
    expect(rows.map((r) => [r.key, r.state])).toEqual([["day1", "done"], ["day3", "overdue"], ["week2", "due"], ["week6", "upcoming"]]);
    expect(rows[3].dueOn).toBe("2027-01-12");
    expect(nextContact(rows)?.key).toBe("week2");
    const late = contactStatus(born, [{ contact: "day3", visit_date: "2026-12-04" }], "2027-01-25"); // day 55
    expect(nextContact(late)?.key).toBe("week6"); // the latest missed one, not the first-day check
  });

  it("flags warning signs", () => {
    const none = { bp_systolic: 120, bp_diastolic: 80, pulse: 80, temperature_c: "37.0", hb: "11.5", bleeding: "normal", wound: "healing", breast_problem: "none", breastfeeding: "exclusive" };
    expect(postnatalFlags(none)).toEqual([]);
    const bad = postnatalFlags({ ...none, bp_systolic: 165, temperature_c: 38.4, bleeding: "heavy", hb: 6.5 }).map((f) => f.text);
    expect(bad).toEqual(["Severe high BP", "Fever", "Severe anaemia", "Heavy bleeding"]);
    expect(postnatalFlags({ ...none, bp_diastolic: 92 })[0]).toEqual({ text: "High BP after delivery", tone: "warning" });
  });
});

describe("delivery updates", () => {
  it("every stage has fixed English and Roman Urdu wording with the names only", () => {
    for (const s of STAGES) {
      const text = stageMessage(s, " Test Mother A ", "Clinic A (Test)");
      expect(text.split("\n\n")).toHaveLength(2);
      expect(text).not.toMatch(/  /);
      expect(text.length).toBeLessThan(500);
    }
    expect(stageMessage("delivered", "Test Mother A", "Clinic A")).toContain("Mubarak! Test Mother A has delivered at Clinic A.");
  });

  it("breastfeeding guidance comes in English and Urdu", () => {
    const m = breastfeedingMessage("Clinic A");
    expect(m).toContain("Give only breast milk for the first 6 months");
    expect(m).toContain("پہلے 6 مہینے صرف ماں کا دودھ دیں");
    expect(m.length).toBeLessThan(4096);
  });
});
