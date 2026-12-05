"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { Field, NativeSelect, SelectField } from "@/components/app/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adjustStock, receiveStock, recordSale, saveProduct, voidSale } from "@/app/(staff)/dashboard/dispensary/actions";
import { formatRs, PAYMENT_METHOD_OPTIONS } from "@/lib/billing";
import { PRODUCT_FORM_OPTIONS, units } from "@/lib/dispensary";
import { submitKeepingValues } from "@/lib/forms";
import { pkToday } from "@/lib/pregnancy";

function Msg({ state }: { state: { ok?: boolean; error?: string; message?: string } | undefined }) {
  if (state?.error) return <p className="text-sm font-medium text-destructive">{state.error}</p>;
  if (state?.ok && state.message) return <p className="rounded-xl bg-teal-soft px-3 py-2 text-sm font-semibold text-teal">{state.message}</p>;
  return null;
}

export type SaleProduct = { id: string; label: string; price: number; stock: number; unit: string };

// ---------------------------------------------------------------------------
// Point of sale: prices and batches are decided by the database (record_sale);
// the totals shown here are a preview.
// ---------------------------------------------------------------------------
type Line = { key: number; text: string; productId: string; qty: string };

export function SaleForm({ products }: { products: SaleProduct[] }) {
  const [state, action, pending] = useActionState(recordSale, undefined);
  const e = state?.fieldErrors ?? {};
  const nextKey = useRef(1);
  const [lines, setLines] = useState<Line[]>([{ key: 0, text: "", productId: "", qty: "1" }]);
  const [discount, setDiscount] = useState("");
  const byId = new Map(products.map((p) => [p.id, p]));
  const subtotal = lines.reduce((s, l) => s + (byId.get(l.productId)?.price ?? 0) * (Number(l.qty) || 0), 0);
  const total = Math.max(0, subtotal - (Number(discount) || 0));

  function setText(key: number, text: string) {
    const match = products.find((p) => p.label.toLowerCase() === text.trim().toLowerCase());
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, text, productId: match?.id ?? "" } : l)));
  }

  return (
    <form onSubmit={submitKeepingValues(action)} className="flex flex-col gap-5">
      {state?.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <datalist id="pos-products">{products.map((p) => <option key={p.id} value={p.label}>{`${formatRs(p.price)} · ${p.stock} in stock`}</option>)}</datalist>
      <div className="flex flex-col gap-2">
        <div className="hidden grid-cols-[1fr_6rem_7rem_7rem_2rem] gap-2 px-1 text-xs font-medium text-ink-soft sm:grid">
          <span>Medicine</span><span>Qty</span><span>Price</span><span>Amount</span><span />
        </div>
        {lines.map((l) => {
          const p = byId.get(l.productId);
          const qty = Number(l.qty) || 0;
          const short = p && qty > p.stock;
          return (
            <div key={l.key} className="grid grid-cols-[1fr_5rem_2rem] items-center gap-2 sm:grid-cols-[1fr_6rem_7rem_7rem_2rem]">
              <input type="hidden" name="line_product" value={l.productId} />
              <div>
                <Input list="pos-products" value={l.text} onChange={(ev) => setText(l.key, ev.target.value)} placeholder="Type a medicine name"
                  aria-label="Medicine" className="h-11 bg-white" autoComplete="off" />
                {l.text && !p && <p className="mt-1 text-xs text-destructive">Pick a medicine from the list.</p>}
                {p && <p className={short ? "mt-1 text-xs font-medium text-destructive" : "mt-1 text-xs text-ink-soft"}>{units(p.stock, p.unit)} in stock{short ? " — not enough" : ""}</p>}
              </div>
              <Input name="line_qty" value={l.qty} inputMode="numeric" aria-label="Quantity" className="h-11 bg-white"
                onChange={(ev) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, qty: ev.target.value } : x)))} />
              <span className="hidden text-sm text-ink-soft sm:block">{p ? formatRs(p.price) : "—"}</span>
              <span className="hidden text-sm font-semibold text-plum sm:block">{p ? formatRs(p.price * qty) : "—"}</span>
              <button type="button" aria-label="Remove line" disabled={lines.length === 1} className="text-ink-soft hover:text-terracotta disabled:opacity-30"
                onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><X className="size-4" /></button>
            </div>
          );
        })}
        {e.lines && <p className="text-xs font-medium text-destructive">{e.lines}</p>}
        <Button type="button" variant="outline" size="sm" className="w-fit rounded-full"
          onClick={() => setLines((ls) => [...ls, { key: nextKey.current++, text: "", productId: "", qty: "1" }])}>
          <Plus className="size-4" /> Add medicine
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Discount (Rs)" name="discount" inputMode="decimal" value={discount} onChange={(ev) => setDiscount(ev.target.value)} error={e.discount} />
        <SelectField label="Paid by" name="method" options={PAYMENT_METHOD_OPTIONS} defaultValue="cash" error={e.method} />
        <Field label="Customer name (optional)" name="customer_name" error={e.customer_name} />
        <Field label="Mobile (optional)" name="customer_phone" placeholder="0300 1234567" inputMode="tel" error={e.customer_phone} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-cream px-5 py-4 ring-1 ring-border">
        <div>
          <p className="text-xs text-ink-soft">Total to collect</p>
          <p className="font-display text-3xl font-semibold text-plum">{formatRs(total)}</p>
        </div>
        <Button type="submit" disabled={pending} className="h-12 rounded-full px-8 text-base">{pending ? "Saving…" : "Complete sale"}</Button>
      </div>
      <p className="text-xs text-ink-soft">Stock is taken from the batch that expires first. Expired batches are never sold.</p>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Medicines and stock
// ---------------------------------------------------------------------------
type ProductValues = {
  id: string; name: string; generic_name: string | null; form: string; strength: string | null; unit: string;
  sale_price: number; reorder_level: number; active: boolean;
};

export function ProductForm({ product }: { product?: ProductValues }) {
  const [state, action, pending] = useActionState(saveProduct, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const e = state?.fieldErrors ?? {};
  useEffect(() => { if (state?.ok && !product) ref.current?.reset(); }, [state, product]);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3">
      {product && <input type="hidden" name="product_id" value={product.id} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Brand name" name="name" defaultValue={product?.name} placeholder="e.g. Folic Acid" error={e.name} />
        <Field label="Generic (optional)" name="generic_name" defaultValue={product?.generic_name ?? ""} error={e.generic_name} />
        <Field label="Strength (optional)" name="strength" defaultValue={product?.strength ?? ""} placeholder="e.g. 5 mg" error={e.strength} />
        <SelectField label="Form" name="form" options={PRODUCT_FORM_OPTIONS} defaultValue={product?.form ?? "tablet"} error={e.form} />
        <Field label="Sold per" name="unit" defaultValue={product?.unit ?? "tablet"} placeholder="tablet, bottle, vial" error={e.unit} />
        <Field label="Sale price per unit (Rs)" name="sale_price" inputMode="decimal" defaultValue={product ? String(product.sale_price) : ""} error={e.sale_price} />
        <Field label="Alert when stock falls to" name="reorder_level" inputMode="numeric" defaultValue={String(product?.reorder_level ?? 10)} error={e.reorder_level} />
        {product && (
          <label className="flex items-center gap-2 self-end pb-3 text-sm text-plum">
            <input type="hidden" name="active" value="off" />
            <input type="checkbox" name="active" value="on" defaultChecked={product.active} className="size-4 accent-teal" /> On sale
          </label>
        )}
      </div>
      <Msg state={state} />
      {state?.ok && !product && state.id && <a href={`/dashboard/dispensary/products/${state.id}`} className="text-sm font-semibold text-teal underline">Receive stock for it</a>}
      <Button type="submit" disabled={pending} className="w-fit rounded-full px-6">{pending ? "Saving…" : product ? "Save changes" : "Add medicine"}</Button>
    </form>
  );
}

export function ReceiveStockForm({ products, productId }: { products?: { id: string; label: string }[]; productId?: string }) {
  const [state, action, pending] = useActionState(receiveStock, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const e = state?.fieldErrors ?? {};
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3">
      {productId ? <input type="hidden" name="product_id" value={productId} /> : (
        <SelectField label="Medicine" name="product_id" options={[{ value: "", label: "Choose…" }, ...(products ?? []).map((p) => ({ value: p.id, label: p.label }))]} error={e.product_id} />
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Batch no." name="batch_no" error={e.batch_no} />
        <Field label="Expiry date" name="expiry_on" type="date" min={pkToday()} error={e.expiry_on} />
        <Field label="Units received" name="qty_received" inputMode="numeric" error={e.qty_received} />
        <Field label="Cost per unit (Rs, optional)" name="cost_price" inputMode="decimal" error={e.cost_price} />
        <Field label="Supplier (optional)" name="supplier" error={e.supplier} />
        <Field label="Received on" name="received_on" type="date" max={pkToday()} defaultValue={pkToday()} error={e.received_on} />
      </div>
      <Msg state={state} />
      <Button type="submit" disabled={pending} className="w-fit rounded-full px-6">{pending ? "Saving…" : "Add to stock"}</Button>
    </form>
  );
}

export function AdjustStockForm({ batchId, qtyLeft }: { batchId: string; qtyLeft: number }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(adjustStock, undefined);
  const e = state?.fieldErrors ?? {};
  if (state?.ok && !open) return <span className="text-xs font-semibold text-teal">{state.message}</span>;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="text-xs font-medium text-teal hover:underline">Correct</button>;
  return (
    <form onSubmit={submitKeepingValues(action)} className="flex flex-wrap items-start gap-2">
      <input type="hidden" name="batch_id" value={batchId} />
      <div>
        <Input name="qty_left" defaultValue={String(qtyLeft)} inputMode="numeric" aria-label="Units on the shelf" className="h-8 w-20 bg-white text-sm" />
        {e.qty_left && <p className="text-xs text-destructive">{e.qty_left}</p>}
      </div>
      <div>
        <NativeSelect name="reason" aria-label="Reason" defaultValue="" className="h-8 w-44 text-sm">
          <option value="">Reason…</option>
          <option>Damaged</option>
          <option>Expired, removed from shelf</option>
          <option>Recount</option>
          <option>Returned to supplier</option>
        </NativeSelect>
        {e.reason && <p className="text-xs text-destructive">{e.reason}</p>}
      </div>
      <Button type="submit" size="sm" disabled={pending} className="rounded-full">Save</Button>
      <button type="button" onClick={() => setOpen(false)} className="text-xs text-ink-soft">Close</button>
      {state?.error && <span className="w-full text-xs text-destructive">{state.error}</span>}
      {state?.ok && <span className="w-full text-xs font-semibold text-teal">{state.message}</span>}
    </form>
  );
}

export function VoidSaleForm({ saleId }: { saleId: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(voidSale, undefined);
  if (state?.ok) return <span className="text-sm font-semibold text-teal">{state.message}</span>;
  if (!open) return <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)} className="rounded-full text-terracotta">Void sale</Button>;
  return (
    <form onSubmit={submitKeepingValues(action, "Void this sale? The medicines go back into stock.")} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="sale_id" value={saleId} />
      <Input name="reason" placeholder="Reason" aria-label="Reason" className="h-8 w-56 bg-white text-sm" autoFocus />
      <Button type="submit" size="sm" variant="destructive" disabled={pending} className="rounded-full">Void sale</Button>
      <button type="button" onClick={() => setOpen(false)} className="text-xs text-ink-soft">Keep</button>
      {state?.error && <span className="text-xs text-destructive">{state.error}</span>}
    </form>
  );
}
