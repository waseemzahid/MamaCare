import "server-only";

import { expiryState, productLabel, sellable, type Batch } from "@/lib/dispensary";
import { pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";

/** Products and their batches, with the alert lists (used here and on Today). */
export async function loadStockAlerts() {
  const today = pkToday();
  const supabase = await createClient(); // RLS: dispensary staff of this clinic
  const [{ data: products }, { data: batches }] = await Promise.all([
    supabase.from("products").select("id, name, strength, unit, reorder_level, active").eq("active", true).order("name").limit(2000),
    supabase.from("stock_batches").select("id, product_id, batch_no, expiry_on, qty_left, qty_received").gt("qty_left", 0).limit(10000),
  ]);
  const byProduct = new Map<string, Batch[]>();
  for (const b of (batches ?? []) as Batch[]) byProduct.set(b.product_id, [...(byProduct.get(b.product_id) ?? []), b]);
  const name = new Map((products ?? []).map((p) => [p.id, productLabel(p)]));
  const low = (products ?? [])
    .map((p) => ({ ...p, stock: sellable(byProduct.get(p.id) ?? [], today).qty }))
    .filter((p) => p.stock <= p.reorder_level)
    .sort((a, b) => a.stock - b.stock);
  const expiring = ((batches ?? []) as Batch[])
    .map((b) => ({ ...b, state: expiryState(b.expiry_on, today), name: name.get(b.product_id) ?? "" }))
    .filter((b) => b.state !== "ok" && b.name)
    .sort((a, b) => a.expiry_on.localeCompare(b.expiry_on));
  return { low, expiring, expired: expiring.filter((b) => b.state === "expired"), near: expiring.filter((b) => b.state === "near") };
}
