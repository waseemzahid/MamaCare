/**
 * Minimal ESC/POS receipt encoder (no dependency). Works with common 80 mm
 * (48 characters) and 58 mm (32 characters) thermal printers.
 *
 * The same receipt description renders to printer bytes (encodeReceipt) and to
 * plain monospaced lines (receiptLines) for the browser 80 mm fallback.
 * Thermal printers print ASCII reliably; other characters become "?".
 */

export type ReceiptRow = { left: string; right?: string; bold?: boolean };
export type ReceiptItem = { name: string; qty: number; price: string; amount: string; note?: string };
export type ReceiptDoc = {
  title: string;              // clinic name
  subtitle?: string[];        // city, phone
  heading: string;            // "PAYMENT RECEIPT"
  meta: ReceiptRow[];         // receipt no., date, patient
  items?: ReceiptItem[];
  totals: ReceiptRow[];       // subtotal, discount, total, paid by
  footer?: string[];
  qr?: string;                // optional QR content (e.g. receipt number)
  void?: boolean;
};

export const PAPER_WIDTHS = { "80": 48, "58": 32 } as const;
export type Paper = keyof typeof PAPER_WIDTHS;

const ESC = 0x1b;
const GS = 0x1d;

/** ASCII only; Urdu and symbols the printer cannot show become "?". */
export function asciiOnly(s: string): string {
  return s
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, "-").replace(/·/g, "-").replace(/…/g, "...")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e]/g, "?");
}

/** Wraps text to the width (hard-breaking very long words). */
export function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of asciiOnly(text).split("\n")) {
    let line = "";
    for (let word of para.split(/\s+/).filter(Boolean)) {
      while (word.length > width) {
        if (line) { out.push(line); line = ""; }
        out.push(word.slice(0, width));
        word = word.slice(width);
      }
      if (!line) line = word;
      else if (line.length + 1 + word.length <= width) line += ` ${word}`;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

/** "Left ..... right" on one line; the left side wraps if needed. */
export function leftRight(left: string, right: string, width: number): string[] {
  const r = asciiOnly(right);
  const room = Math.max(1, width - r.length - 1);
  const lines = wrap(left, room);
  const last = lines.pop() ?? "";
  return [...lines, last + " ".repeat(Math.max(1, width - last.length - r.length)) + r];
}

export function center(text: string, width: number): string[] {
  return wrap(text, width).map((l) => " ".repeat(Math.floor((width - l.length) / 2)) + l);
}

const rule = (width: number, ch = "-") => ch.repeat(width);

/** Plain monospaced lines of the receipt (browser fallback and tests). */
export function receiptLines(doc: ReceiptDoc, width: number): string[] {
  const out: string[] = [];
  out.push(...center(doc.title, width));
  for (const s of doc.subtitle ?? []) out.push(...center(s, width));
  out.push(rule(width, "="));
  out.push(...center(doc.void ? `${doc.heading} (VOID)` : doc.heading, width));
  out.push(rule(width));
  for (const m of doc.meta) out.push(...(m.right != null ? leftRight(m.left, m.right, width) : wrap(m.left, width)));
  if (doc.items?.length) {
    out.push(rule(width));
    for (const it of doc.items) {
      out.push(...wrap(it.name, width));
      if (it.note) out.push(...wrap(`  ${it.note}`, width));
      out.push(...leftRight(`  ${it.qty} x ${it.price}`, it.amount, width));
    }
  }
  out.push(rule(width));
  for (const t of doc.totals) out.push(...leftRight(t.left, t.right ?? "", width));
  if (doc.footer?.length) {
    out.push(rule(width));
    for (const f of doc.footer) out.push(...center(f, width));
  }
  return out;
}

class Bytes {
  private parts: number[] = [];
  raw(...b: number[]) { this.parts.push(...b); return this; }
  text(s: string) { for (const ch of asciiOnly(s)) this.parts.push(ch.charCodeAt(0)); return this; }
  line(s = "") { return this.text(s).raw(0x0a); }
  align(a: "left" | "center" | "right") { return this.raw(ESC, 0x61, a === "left" ? 0 : a === "center" ? 1 : 2); }
  bold(on: boolean) { return this.raw(ESC, 0x45, on ? 1 : 0); }
  size(double: boolean) { return this.raw(GS, 0x21, double ? 0x11 : 0x00); }
  qr(data: string) {
    const d = asciiOnly(data).slice(0, 300);
    const len = d.length + 3;
    this.raw(GS, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0x00);      // model 2
    this.raw(GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, 0x06);            // module size 6
    this.raw(GS, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31);            // error correction M
    this.raw(GS, 0x28, 0x6b, len & 0xff, (len >> 8) & 0xff, 0x31, 0x50, 0x30).text(d); // store
    return this.raw(GS, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30);     // print
  }
  bytes() { return Uint8Array.from(this.parts); }
}

/** ESC/POS bytes for the receipt, ending with a feed and a partial cut. */
export function encodeReceipt(doc: ReceiptDoc, width: number): Uint8Array {
  const b = new Bytes().raw(ESC, 0x40); // initialize
  const half = Math.floor(width / 2);   // double-size text is twice as wide
  b.align("center").bold(true).size(true);
  for (const l of wrap(doc.title, half)) b.line(l);
  b.size(false).bold(false);
  for (const s of doc.subtitle ?? []) for (const l of wrap(s, width)) b.line(l);
  b.line(rule(width, "="));
  b.bold(true);
  for (const l of wrap(doc.void ? `${doc.heading} (VOID)` : doc.heading, width)) b.line(l);
  b.bold(false).align("left").line(rule(width));
  for (const m of doc.meta) for (const l of m.right != null ? leftRight(m.left, m.right, width) : wrap(m.left, width)) b.line(l);
  if (doc.items?.length) {
    b.line(rule(width));
    for (const it of doc.items) {
      for (const l of wrap(it.name, width)) b.line(l);
      if (it.note) for (const l of wrap(`  ${it.note}`, width)) b.line(l);
      for (const l of leftRight(`  ${it.qty} x ${it.price}`, it.amount, width)) b.line(l);
    }
  }
  b.line(rule(width));
  for (const t of doc.totals) {
    b.bold(Boolean(t.bold));
    for (const l of leftRight(t.left, t.right ?? "", width)) b.line(l);
  }
  b.bold(false);
  if (doc.footer?.length || doc.qr) {
    b.line(rule(width)).align("center");
    if (doc.qr) b.qr(doc.qr).line();
    for (const f of doc.footer ?? []) for (const l of wrap(f, width)) b.line(l);
    b.align("left");
  }
  return b.raw(0x0a, 0x0a, 0x0a, GS, 0x56, 0x42, 0x00).bytes(); // feed + partial cut
}
