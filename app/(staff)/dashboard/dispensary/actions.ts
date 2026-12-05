"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireClinicAdmin, requireDispensary } from "@/lib/auth/guards";
import { ruleErrorMessage, type ActionState } from "@/lib/actions";
import { daysBetween, pkToday } from "@/lib/pregnancy";
import { createClient } from "@/lib/supabase/server";
import { normalizePkMobile, text } from "@/lib/validation/pk";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FORMS = ["tablet", "capsule", "syrup", "injection", "drops", "cream", "sachet", "inhaler", "other"];
const METHODS = ["cash", "jazzcash", "easypaisa", "bank", "card"];

function money(fd: FormData, key: string): number | null {
  const raw = text(fd, key).replace(/[,\s]/g, "").replace(/^rs\.?/i, "");
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && Math.round(n * 100) === n * 100 ? n : NaN;
}

function refresh(productId?: string) {
  revalidatePath("/dashboard/dispensary");
  revalidatePath("/dashboard/dispensary/stock");
  revalidatePath("/dashboard");
  if (productId) revalidatePath(`/dashboard/dispensary/products/${productId}`);
}

export async function saveProduct(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireDispensary();
  const id = text(fd, "product_id");
  const name = text(fd, "name");
  const generic = text(fd, "generic_name");
  const form = text(fd, "form") || "tablet";
  const strength = text(fd, "strength");
  const unit = text(fd, "unit") || "tablet";
  const price = money(fd, "sale_price");
  const reorder = Number(text(fd, "reorder_level") || "10");
  const active = fd.get("active") !== "off";
  const errors: Record<string, string> = {};
  if (name.length < 2 || name.length > 120) errors.name = "Name: 2 to 120 letters.";
  if (generic.length > 120) errors.generic_name = "Keep it under 120 letters.";
  if (!FORMS.includes(form)) errors.form = "Choose a form.";
  if (strength.length > 60) errors.strength = "Keep it under 60 letters.";
  if (unit.length < 1 || unit.length > 30) errors.unit = "Unit, e.g. tablet, bottle, vial.";
  if (price === null || Number.isNaN(price) || price < 0 || price > 1_000_000) errors.sale_price = "Price per unit, e.g. 12 or 2.50.";
  if (!Number.isInteger(reorder) || reorder < 0 || reorder > 100_000) errors.reorder_level = "Whole number, e.g. 20.";
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };
  const supabase = await createClient(); // RLS: dispensary staff of a Pro clinic, own clinic only
  const values = { name, generic_name: generic || null, form, strength: strength || null, unit, sale_price: price, reorder_level: reorder, active };
  const { data, error } = id
    ? await supabase.from("products").update(values).eq("id", id).select("id")
    : await supabase.from("products").insert(values).select("id");
  if (error) return { error: error.code === "23505" ? "This medicine (name and strength) is already in the list." : ruleErrorMessage(error) };
  if (!data?.length) return { error: "Medicine not found." };
  refresh(data[0].id);
  return { ok: true, message: id ? "Medicine updated." : "Medicine added. Now receive its stock.", id: data[0].id };
}

export async function receiveStock(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireDispensary();
  const productId = text(fd, "product_id");
  const batchNo = text(fd, "batch_no");
  const expiry = text(fd, "expiry_on");
  const qty = Number(text(fd, "qty_received"));
  const cost = money(fd, "cost_price");
  const supplier = text(fd, "supplier");
  const receivedOn = text(fd, "received_on") || pkToday();
  const errors: Record<string, string> = {};
  if (!UUID.test(productId)) errors.product_id = "Choose a medicine.";
  if (batchNo.length < 1 || batchNo.length > 60) errors.batch_no = "Batch number from the pack.";
  if (!DATE.test(expiry)) errors.expiry_on = "Expiry date from the pack.";
  else if (daysBetween(pkToday(), expiry) <= 0) errors.expiry_on = "This batch has already expired; do not add it to stock.";
  if (!Number.isInteger(qty) || qty < 1 || qty > 1_000_000) errors.qty_received = "Number of units, e.g. 100.";
  if (cost !== null && (Number.isNaN(cost) || cost < 0 || cost > 1_000_000)) errors.cost_price = "Cost per unit, e.g. 8.50.";
  if (supplier.length > 120) errors.supplier = "Keep it under 120 letters.";
  if (!DATE.test(receivedOn) || daysBetween(receivedOn, pkToday()) < 0) errors.received_on = "Date cannot be in the future.";
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };
  const supabase = await createClient();
  const { error } = await supabase.from("stock_batches").insert({
    product_id: productId, batch_no: batchNo, expiry_on: expiry, qty_received: qty, qty_left: qty,
    cost_price: cost, supplier: supplier || null, received_on: receivedOn,
  });
  if (error) return { error: ruleErrorMessage(error) };
  refresh(productId);
  return { ok: true, message: `${qty} units added to stock.` };
}

export async function adjustStock(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireDispensary();
  const batchId = text(fd, "batch_id");
  const qtyLeft = Number(text(fd, "qty_left"));
  const reason = text(fd, "reason");
  if (!UUID.test(batchId)) return { error: "Batch not found." };
  const errors: Record<string, string> = {};
  if (!Number.isInteger(qtyLeft) || qtyLeft < 0) errors.qty_left = "Units actually on the shelf.";
  if (reason.length < 3 || reason.length > 300) errors.reason = "Why, e.g. damaged, expired removed, recount.";
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("stock_batches")
    .update({ qty_left: qtyLeft, adjust_reason: `${pkToday()}: ${reason}`.slice(0, 300) })
    .eq("id", batchId)
    .select("product_id");
  if (error) return { error: error.code === "23514" && /qty_left/.test(error.message) ? "Stock left cannot be more than was received." : ruleErrorMessage(error) };
  if (!data?.length) return { error: "Batch not found." };
  refresh(data[0].product_id);
  return { ok: true, message: "Stock corrected." };
}

export async function recordSale(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireDispensary();
  const ids = fd.getAll("line_product").map(String);
  const qtys = fd.getAll("line_qty").map((v) => Number(String(v).trim()));
  const lines = ids.map((product_id, i) => ({ product_id, qty: qtys[i] })).filter((l) => l.product_id);
  const discount = money(fd, "discount") ?? 0;
  const method = text(fd, "method") || "cash";
  const customer = text(fd, "customer_name");
  const phoneRaw = text(fd, "customer_phone");
  const phone = phoneRaw ? normalizePkMobile(phoneRaw) : null;
  const errors: Record<string, string> = {};
  if (lines.length === 0) errors.lines = "Add at least one medicine.";
  if (lines.length > 50) errors.lines = "Up to 50 lines.";
  if (lines.some((l) => !UUID.test(l.product_id) || !Number.isInteger(l.qty) || l.qty < 1 || l.qty > 100_000)) errors.lines = "Each line needs a medicine and a quantity.";
  if (Number.isNaN(discount) || discount < 0) errors.discount = "Discount in rupees.";
  if (!METHODS.includes(method)) errors.method = "Choose how it was paid.";
  if (customer.length > 120) errors.customer_name = "Keep it under 120 letters.";
  if (phoneRaw && !phone) errors.customer_phone = "Mobile number, e.g. 0300 1234567.";
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };

  const supabase = await createClient(); // record_sale checks role, plan and clinic itself
  const { data, error } = await supabase.rpc("record_sale", {
    p_items: lines, p_discount: discount, p_method: method, p_customer_name: customer || null, p_customer_phone: phone,
  });
  if (error || !data) return { error: ruleErrorMessage(error) };
  refresh();
  redirect(`/dashboard/dispensary/sales/${data}?new=1`);
}

export async function voidSale(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicAdmin();
  const id = text(fd, "sale_id");
  const reason = text(fd, "reason");
  if (!UUID.test(id)) return { error: "Sale not found." };
  if (reason.length < 3) return { fieldErrors: { reason: "Give a short reason." }, error: "A reason is needed." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("void_sale", { p_sale: id, p_reason: reason });
  if (error) return { error: ruleErrorMessage(error) };
  refresh();
  revalidatePath(`/dashboard/dispensary/sales/${id}`);
  return { ok: true, message: "Sale voided and the stock returned." };
}
