"use client";

import { useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Printer, Usb } from "lucide-react";
import { useT } from "@/components/i18n/lang";
import { Button } from "@/components/ui/button";
import { encodeReceipt, PAPER_WIDTHS, receiptLines, type Paper, type ReceiptDoc } from "@/lib/escpos";

/*
 * Thermal receipt printing from Chrome or Edge, with no app to install:
 *  - "USB / Bluetooth (serial)": Web Serial, for printers that show up as a COM port.
 *  - "USB (direct)": WebUSB, for printers without a Windows driver claiming them.
 *  - "Browser print (80 mm)": the normal print dialog with an 80 mm page, for
 *    printers installed as a Windows printer.
 * The paper width is remembered on this device.
 */

type SerialPortLike = { open(o: { baudRate: number }): Promise<void>; writable: WritableStream<Uint8Array> | null; close(): Promise<void> };
type UsbEndpoint = { direction: "in" | "out"; type: string; endpointNumber: number };
type UsbDeviceLike = {
  open(): Promise<void>; close(): Promise<void>; selectConfiguration(n: number): Promise<void>;
  configuration: { interfaces: { interfaceNumber: number; alternate: { endpoints: UsbEndpoint[] } }[] } | null;
  claimInterface(n: number): Promise<void>; transferOut(ep: number, data: Uint8Array): Promise<unknown>;
};
type Nav = Navigator & {
  serial?: { requestPort(): Promise<SerialPortLike> };
  usb?: { requestDevice(o: { filters: object[] }): Promise<UsbDeviceLike> };
};

const PAPER_KEY = "mc_receipt_paper";
const listeners = new Set<() => void>();
const readPaper = (): Paper => (typeof localStorage !== "undefined" && localStorage.getItem(PAPER_KEY) === "58" ? "58" : "80");
function usePaper(): [Paper, (p: Paper) => void] {
  const paper = useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, readPaper, () => "80" as Paper);
  return [paper, (p) => { localStorage.setItem(PAPER_KEY, p); listeners.forEach((l) => l()); }];
}

async function printSerial(bytes: Uint8Array) {
  const nav = navigator as Nav;
  if (!nav.serial) throw new Error("This browser cannot reach serial printers. Use Chrome or Edge on a computer.");
  const port = await nav.serial.requestPort();
  await port.open({ baudRate: 9600 });
  try {
    const writer = port.writable!.getWriter();
    await writer.write(bytes);
    writer.releaseLock();
  } finally {
    await port.close();
  }
}

async function printUsb(bytes: Uint8Array) {
  const nav = navigator as Nav;
  if (!nav.usb) throw new Error("This browser cannot reach USB printers. Use Chrome or Edge on a computer.");
  const dev = await nav.usb.requestDevice({ filters: [] });
  await dev.open();
  try {
    if (!dev.configuration) await dev.selectConfiguration(1);
    const iface = dev.configuration?.interfaces.find((i) => i.alternate.endpoints.some((e) => e.direction === "out" && e.type === "bulk"));
    if (!iface) throw new Error("This USB device is not a receipt printer.");
    await dev.claimInterface(iface.interfaceNumber);
    const ep = iface.alternate.endpoints.find((e) => e.direction === "out" && e.type === "bulk")!;
    for (let i = 0; i < bytes.length; i += 4096) await dev.transferOut(ep.endpointNumber, bytes.slice(i, i + 4096));
  } finally {
    await dev.close();
  }
}

export function ThermalPrint({ doc }: { doc: ReceiptDoc }) {
  const t = useT();
  const [paper, setPaper] = usePaper();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const width = PAPER_WIDTHS[paper];
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);

  async function run(kind: "serial" | "usb") {
    setBusy(true); setMsg(null);
    try {
      const bytes = encodeReceipt(doc, width);
      await (kind === "serial" ? printSerial(bytes) : printUsb(bytes));
      setMsg(t("Sent to the printer."));
    } catch (e) {
      const name = (e as { name?: string }).name;
      if (name !== "NotFoundError") setMsg(e instanceof Error && !/^\w+Error$/.test(e.message) ? t(e.message) : t("Could not reach the printer. Check it is on and connected."));
    } finally {
      setBusy(false);
    }
  }

  function browserPrint() {
    document.documentElement.classList.add("thermal-mode");
    const done = () => { document.documentElement.classList.remove("thermal-mode"); window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done);
    window.print();
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <select aria-label={t("Paper width")} value={paper} onChange={(e) => setPaper(e.target.value as Paper)}
          className="h-9 rounded-full border border-input bg-white px-3 text-sm text-plum">
          <option value="80">80 mm</option>
          <option value="58">58 mm</option>
        </select>
        <Button type="button" variant="outline" disabled={busy} onClick={() => run("serial")} className="h-9 rounded-full"><Printer className="size-4" /> {t("Thermal (serial / Bluetooth)")}</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => run("usb")} className="h-9 rounded-full"><Usb className="size-4" /> {t("Thermal (USB)")}</Button>
        <Button type="button" variant="outline" onClick={browserPrint} className="h-9 rounded-full">{t("Browser print (narrow)")}</Button>
        {msg && <span className="text-sm text-ink-soft">{msg}</span>}
      </div>
      {mounted && createPortal(<pre className="thermal-receipt hidden" style={{ width: `${width}ch` }}>{receiptLines(doc, width).join("\n")}</pre>, document.body)}
    </>
  );
}
