import { describe, expect, it } from "vitest";
import { asciiOnly, encodeReceipt, leftRight, receiptLines, wrap, type ReceiptDoc } from "@/lib/escpos";

const doc: ReceiptDoc = {
  title: "Fake Maternity Clinic", subtitle: ["Lahore"], heading: "PAYMENT RECEIPT",
  meta: [{ left: "Receipt no.", right: "42" }, { left: "Fatima Bibi (fake) with a rather long name that wraps" }],
  items: [{ name: "Ultrasound", qty: 1, price: "Rs 2,500", amount: "Rs 2,500" }],
  totals: [{ left: "TOTAL", right: "Rs 2,500", bold: true }],
  footer: ["Thank you."], qr: "42",
};

describe("ESC/POS receipts", () => {
  it("keeps every line within the paper width (80 mm and 58 mm)", () => {
    for (const w of [48, 32]) for (const l of receiptLines(doc, w)) expect(l.length, l).toBeLessThanOrEqual(w);
  });

  it("aligns amounts to the right edge and wraps long words", () => {
    expect(leftRight("TOTAL", "Rs 2,500", 20)).toEqual(["TOTAL       Rs 2,500"]);
    expect(wrap("x".repeat(70), 32).every((l) => l.length <= 32)).toBe(true);
  });

  it("turns text the printer cannot show into ASCII", () => {
    expect(asciiOnly("Café – “ok” · فاطمہ")).toBe('Cafe - "ok" - ?????');
  });

  it("starts with initialize, includes bold and QR commands, ends with a cut", () => {
    const b = Array.from(encodeReceipt(doc, 48));
    expect(b.slice(0, 2)).toEqual([0x1b, 0x40]);
    expect(b.slice(-4)).toEqual([0x1d, 0x56, 0x42, 0x00]);
    const has = (seq: number[]) => b.some((_, i) => seq.every((x, j) => b[i + j] === x));
    expect(has([0x1b, 0x45, 1])).toBe(true);                         // bold on
    expect(has([0x1d, 0x28, 0x6b, 5, 0, 0x31, 0x50, 0x30])).toBe(true); // QR store, "42" = 2 bytes + 3
    expect(b.every((x) => x <= 0xff)).toBe(true);
  });
});
