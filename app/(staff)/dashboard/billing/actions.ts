"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireBilling, requireClinicAdmin } from "@/lib/auth/guards";
import { ruleErrorMessage, type ActionState } from "@/lib/actions";
import { daysBetween, pkToday } from "@/lib/pregnancy";
import { resolvePatient } from "@/lib/patient-lookup";
import { createClient } from "@/lib/supabase/server";
import { text } from "@/lib/validation/pk";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const METHODS = ["cash", "jazzcash", "easypaisa", "bank", "card"];

/** Whole rupees from a form field ("12,500" is fine). Null when empty. */
function rupees(fd: FormData, key: string): number | null {
  const raw = text(fd, key).replace(/[,\s]/g, "").replace(/^rs\.?/i, "");
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}

function validAmount(n: number | null, min = 1, max = 10_000_000): n is number {
  return n !== null && Number.isInteger(n) && n >= min && n <= max;
}

function refreshBilling(personId?: string | null) {
  revalidatePath("/dashboard/billing");
  revalidatePath("/dashboard");
  if (personId) revalidatePath(`/dashboard/patients/${personId}`);
}

// ---------------------------------------------------------------------------
// Price list (Clinic Admin)
// ---------------------------------------------------------------------------
export async function savePackage(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicAdmin();
  const id = text(fd, "package_id");
  const name = text(fd, "name");
  const kind = text(fd, "kind") || "service";
  const price = rupees(fd, "price");
  const description = text(fd, "description");
  const active = fd.get("active") !== "off";
  const errors: Record<string, string> = {};
  if (name.length < 2 || name.length > 120) errors.name = "Name: 2 to 120 letters.";
  if (!["service", "package"].includes(kind)) errors.kind = "Choose a type.";
  if (!validAmount(price, 0)) errors.price = "Price in whole rupees, e.g. 2500.";
  if (description.length > 500) errors.description = "Keep it under 500 characters.";
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };

  const supabase = await createClient(); // RLS: Clinic Admin of a Pro clinic, own clinic only
  const values = { name, kind, price, description: description || null, active };
  const { error } = id
    ? await supabase.from("packages").update(values).eq("id", id)
    : await supabase.from("packages").insert(values);
  if (error) return { error: error.code === "23505" ? "A price with this name already exists." : ruleErrorMessage(error) };
  revalidatePath("/dashboard/billing");
  return { ok: true, message: id ? "Price updated." : "Added to the price list." };
}

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------
export async function createInvoice(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireBilling();
  const errors: Record<string, string> = {};
  const today = pkToday();
  const supabase = await createClient(); // RLS: front desk of a Pro clinic, own clinic only

  const found = await resolvePatient(supabase, text(fd, "person_id"), text(fd, "patient"));
  if ("error" in found) errors.patient = found.error;

  const names = fd.getAll("item_name").map((v) => String(v).trim());
  const qtys = fd.getAll("item_qty").map((v) => Number(String(v).trim() || "1"));
  const prices = fd.getAll("item_price").map((v) => Number(String(v).replace(/[,\s]/g, "")));
  const pkgs = fd.getAll("item_package").map(String);
  const items = names
    .map((name, i) => ({ name: name.slice(0, 120), qty: qtys[i], unit_price: prices[i], package_id: UUID.test(pkgs[i] ?? "") ? pkgs[i] : null }))
    .filter((it) => it.name.length > 0);
  if (items.length === 0) errors.items = "Add at least one item.";
  if (items.length > 50) errors.items = "Up to 50 items.";
  for (const it of items) {
    if (!Number.isInteger(it.qty) || it.qty < 1 || it.qty > 1000) errors.items = `Quantity for "${it.name}": 1 to 1000.`;
    if (!Number.isInteger(it.unit_price) || it.unit_price < 0 || it.unit_price > 10_000_000) errors.items = `Price for "${it.name}" in whole rupees.`;
  }
  const subtotal = items.reduce((s, it) => s + (Number.isFinite(it.qty * it.unit_price) ? it.qty * it.unit_price : 0), 0);
  const discount = rupees(fd, "discount") ?? 0;
  if (!validAmount(discount, 0) || discount > subtotal) errors.discount = "Discount cannot be more than the total.";
  const total = subtotal - (Number.isFinite(discount) ? discount : 0);
  const notes = text(fd, "notes");
  if (notes.length > 1000) errors.notes = "Keep it under 1000 characters.";

  // Optional instalment plan (rows built in the form; must add up to the total).
  const dues = fd.getAll("inst_due").map(String);
  const amounts = fd.getAll("inst_amount").map((v) => Number(String(v).replace(/[,\s]/g, "")));
  const instalments = dues
    .map((due_on, i) => ({ due_on, amount: amounts[i] }))
    .filter((r) => r.due_on || Number.isFinite(r.amount));
  if (fd.get("use_instalments") === "on") {
    if (instalments.length < 2) errors.instalments = "An instalment plan needs at least 2 rows.";
    let prev = "";
    for (const r of instalments) {
      if (!DATE.test(r.due_on) || !Number.isInteger(r.amount) || r.amount < 1) errors.instalments = "Each instalment needs a date and an amount.";
      else if (prev && r.due_on <= prev) errors.instalments = "Instalment dates must go forward in time.";
      prev = r.due_on;
    }
    if (!errors.instalments && instalments.reduce((s, r) => s + r.amount, 0) !== total) errors.instalments = "Instalments must add up to the invoice total.";
  }
  const plan = fd.get("use_instalments") === "on" ? instalments : [];

  // Optional advance / payment received now.
  const advance = rupees(fd, "advance_amount");
  const advanceMethod = text(fd, "advance_method") || "cash";
  const advanceRef = text(fd, "advance_reference");
  if (advance !== null && (!validAmount(advance) || advance > total)) errors.advance_amount = "Amount received cannot be more than the total.";
  if (!METHODS.includes(advanceMethod)) errors.advance_method = "Choose how it was paid.";
  if (Object.keys(errors).length || !("personId" in found)) return { fieldErrors: errors, error: "Please check the highlighted fields." };

  const { data: inv, error } = await supabase
    .from("invoices")
    .insert({ person_id: found.personId, items, discount, instalments: plan, notes: notes || null })
    .select("id")
    .single();
  if (error || !inv) return { error: ruleErrorMessage(error) };
  if (advance) {
    const { error: payErr } = await supabase.from("payments").insert({
      person_id: found.personId, invoice_id: inv.id, amount: advance, method: advanceMethod, reference: advanceRef || null, paid_on: today,
      notes: "Received when the invoice was made",
    });
    if (payErr) {
      refreshBilling(found.personId);
      redirect(`/dashboard/billing/invoices/${inv.id}?payment_failed=1`);
    }
  }
  refreshBilling(found.personId);
  redirect(`/dashboard/billing/invoices/${inv.id}?created=1`);
}

export async function recordPayment(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireBilling();
  const invoiceId = text(fd, "invoice_id");
  const amount = rupees(fd, "amount");
  const method = text(fd, "method") || "cash";
  const reference = text(fd, "reference");
  const paidOn = text(fd, "paid_on") || pkToday();
  const errors: Record<string, string> = {};
  if (!UUID.test(invoiceId)) return { error: "Invoice not found." };
  if (!validAmount(amount)) errors.amount = "Amount in whole rupees.";
  if (!METHODS.includes(method)) errors.method = "Choose how it was paid.";
  if (reference.length > 100) errors.reference = "Keep it under 100 characters.";
  if (!DATE.test(paidOn) || daysBetween(paidOn, pkToday()) < 0 || daysBetween(paidOn, pkToday()) > 31) errors.paid_on = "Today or in the last 31 days.";
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };

  const supabase = await createClient();
  const { data: inv } = await supabase.from("invoices").select("person_id").eq("id", invoiceId).maybeSingle();
  if (!inv) return { error: "Invoice not found." };
  const { data, error } = await supabase
    .from("payments")
    .insert({ person_id: inv.person_id, invoice_id: invoiceId, amount, method, reference: reference || null, paid_on: paidOn })
    .select("id, receipt_no")
    .single();
  if (error || !data) return { error: ruleErrorMessage(error) };
  refreshBilling(inv.person_id);
  revalidatePath(`/dashboard/billing/invoices/${invoiceId}`);
  return { ok: true, message: `Payment saved. Receipt no. ${data.receipt_no}.`, id: data.id };
}

export async function voidPayment(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicAdmin();
  const id = text(fd, "payment_id");
  const reason = text(fd, "reason");
  if (!UUID.test(id)) return { error: "Payment not found." };
  if (reason.length < 3) return { fieldErrors: { reason: "Give a short reason." }, error: "A reason is needed." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("payments").update({ voided: true, voided_reason: reason.slice(0, 500) }).eq("id", id)
    .select("person_id, invoice_id, savings_plan_id");
  if (error) return { error: ruleErrorMessage(error) };
  if (!data?.length) return { error: "Payment not found." };
  refreshBilling(data[0].person_id);
  if (data[0].invoice_id) revalidatePath(`/dashboard/billing/invoices/${data[0].invoice_id}`);
  if (data[0].savings_plan_id) revalidatePath(`/dashboard/billing/savings/${data[0].savings_plan_id}`);
  return { ok: true, message: "Payment voided." };
}

export async function cancelInvoice(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicAdmin();
  const id = text(fd, "invoice_id");
  const reason = text(fd, "reason");
  if (!UUID.test(id)) return { error: "Invoice not found." };
  if (reason.length < 3) return { fieldErrors: { reason: "Give a short reason." }, error: "A reason is needed." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("invoices").update({ status: "cancelled", cancelled_reason: reason.slice(0, 500) }).eq("id", id).select("person_id");
  if (error) return { error: ruleErrorMessage(error) };
  if (!data?.length) return { error: "Invoice not found." };
  refreshBilling(data[0].person_id);
  revalidatePath(`/dashboard/billing/invoices/${id}`);
  return { ok: true, message: "Invoice cancelled." };
}

// ---------------------------------------------------------------------------
// Delivery savings plan
// ---------------------------------------------------------------------------
export async function createSavingsPlan(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireBilling();
  const errors: Record<string, string> = {};
  const supabase = await createClient();
  const found = await resolvePatient(supabase, text(fd, "person_id"), text(fd, "patient"));
  if ("error" in found) errors.patient = found.error;
  const target = rupees(fd, "target_amount");
  const monthly = rupees(fd, "monthly_amount");
  const startOn = text(fd, "start_on") || pkToday();
  const first = rupees(fd, "first_deposit");
  const method = text(fd, "method") || "cash";
  const notes = text(fd, "notes");
  if (!validAmount(target, 1000)) errors.target_amount = "Target in whole rupees, at least 1,000.";
  if (!validAmount(monthly, 100) || (validAmount(target, 1000) && monthly > target)) errors.monthly_amount = "Monthly amount: at least 100 and not more than the target.";
  if (!DATE.test(startOn) || daysBetween(pkToday(), startOn) < -31 || daysBetween(pkToday(), startOn) > 60) errors.start_on = "Start within a month before or two months after today.";
  if (first !== null && (!validAmount(first) || (validAmount(target, 1000) && first > target))) errors.first_deposit = "First deposit in whole rupees, not more than the target.";
  if (!METHODS.includes(method)) errors.method = "Choose how it was paid.";
  if (notes.length > 1000) errors.notes = "Keep it under 1000 characters.";
  if (Object.keys(errors).length || !("personId" in found)) return { fieldErrors: errors, error: "Please check the highlighted fields." };

  // Link the active pregnancy when there is one (the front desk cannot read
  // pregnancies, so this only links for clinical-capable admins; it is optional).
  const { data: preg } = await supabase.from("pregnancies").select("id").eq("person_id", found.personId).eq("status", "active").maybeSingle();
  const { data: plan, error } = await supabase
    .from("savings_plans")
    .insert({ person_id: found.personId, pregnancy_id: preg?.id ?? null, target_amount: target, monthly_amount: monthly, start_on: startOn, notes: notes || null })
    .select("id")
    .single();
  if (error || !plan) return { error: ruleErrorMessage(error) };
  let depositFailed = false;
  if (first) {
    const { error: depErr } = await supabase.from("payments").insert({ person_id: found.personId, savings_plan_id: plan.id, amount: first, method, notes: "First deposit" });
    depositFailed = Boolean(depErr);
  }
  refreshBilling(found.personId);
  redirect(`/dashboard/billing/savings/${plan.id}?${depositFailed ? "deposit_failed" : "created"}=1`);
}

export async function addDeposit(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireBilling();
  const planId = text(fd, "savings_plan_id");
  const amount = rupees(fd, "amount");
  const method = text(fd, "method") || "cash";
  const reference = text(fd, "reference");
  if (!UUID.test(planId)) return { error: "Savings plan not found." };
  const errors: Record<string, string> = {};
  if (!validAmount(amount)) errors.amount = "Amount in whole rupees.";
  if (!METHODS.includes(method)) errors.method = "Choose how it was paid.";
  if (reference.length > 100) errors.reference = "Keep it under 100 characters.";
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };
  const supabase = await createClient();
  const { data: plan } = await supabase.from("savings_plans").select("person_id").eq("id", planId).maybeSingle();
  if (!plan) return { error: "Savings plan not found." };
  const { data, error } = await supabase
    .from("payments")
    .insert({ person_id: plan.person_id, savings_plan_id: planId, amount, method, reference: reference || null })
    .select("id, receipt_no")
    .single();
  if (error || !data) return { error: ruleErrorMessage(error) };
  refreshBilling(plan.person_id);
  revalidatePath(`/dashboard/billing/savings/${planId}`);
  return { ok: true, message: `Deposit saved. Receipt no. ${data.receipt_no}.`, id: data.id };
}

/** Moves saved money to one of the same patient's open invoices. */
export async function applySavings(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireBilling();
  const planId = text(fd, "savings_plan_id");
  const invoiceId = text(fd, "invoice_id");
  if (!UUID.test(planId)) return { error: "Savings plan not found." };
  if (!UUID.test(invoiceId)) return { fieldErrors: { invoice_id: "Choose an invoice." }, error: "Choose an invoice." };
  const supabase = await createClient();
  const [{ data: plan }, { data: inv }, { data: pays }] = await Promise.all([
    supabase.from("savings_plans").select("person_id").eq("id", planId).maybeSingle(),
    supabase.from("invoices").select("person_id, total, paid, status").eq("id", invoiceId).maybeSingle(),
    supabase.from("payments").select("amount, invoice_id").eq("savings_plan_id", planId).eq("voided", false),
  ]);
  if (!plan || !inv || inv.person_id !== plan.person_id) return { error: "Choose an open invoice of the same patient." };
  const balance = (pays ?? []).reduce((s, p) => s + (p.invoice_id ? -p.amount : p.amount), 0);
  const amount = Math.min(balance, inv.total - inv.paid);
  if (inv.status !== "open" || amount <= 0) return { error: balance <= 0 ? "Nothing saved in this plan yet." : "This invoice has nothing left to pay." };
  const { error } = await supabase.from("payments").insert({
    person_id: plan.person_id, invoice_id: invoiceId, savings_plan_id: planId, amount, method: "savings", notes: "Moved from delivery savings plan",
  });
  if (error) return { error: ruleErrorMessage(error) };
  refreshBilling(plan.person_id);
  revalidatePath(`/dashboard/billing/savings/${planId}`);
  revalidatePath(`/dashboard/billing/invoices/${invoiceId}`);
  return { ok: true, message: `Rs ${amount.toLocaleString("en-PK")} moved to the invoice.` };
}

export async function closeSavingsPlan(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireBilling();
  const planId = text(fd, "savings_plan_id");
  if (!UUID.test(planId)) return { error: "Savings plan not found." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("savings_plans").update({ status: "closed" }).eq("id", planId).select("person_id");
  if (error) return { error: ruleErrorMessage(error) };
  if (!data?.length) return { error: "Savings plan not found." };
  refreshBilling(data[0].person_id);
  revalidatePath(`/dashboard/billing/savings/${planId}`);
  return { ok: true, message: "Savings plan closed." };
}

// ---------------------------------------------------------------------------
// Referral commissions (Clinic Admin)
// ---------------------------------------------------------------------------
export async function addCommission(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicAdmin();
  const partner = text(fd, "partner_name");
  const kind = text(fd, "kind") || "lab";
  const test = text(fd, "test_name");
  const amount = rupees(fd, "amount");
  const referredOn = text(fd, "referred_on") || pkToday();
  const received = fd.get("received") === "on";
  const errors: Record<string, string> = {};
  if (partner.length < 2 || partner.length > 120) errors.partner_name = "Lab or centre name: 2 to 120 letters.";
  if (!["lab", "ultrasound", "other"].includes(kind)) errors.kind = "Choose a type.";
  if (test.length > 200) errors.test_name = "Keep it under 200 characters.";
  if (!validAmount(amount, 0)) errors.amount = "Amount in whole rupees.";
  if (!DATE.test(referredOn) || daysBetween(referredOn, pkToday()) < 0) errors.referred_on = "Date cannot be in the future.";
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please check the highlighted fields." };
  const supabase = await createClient();
  let personId: string | null = null;
  if (text(fd, "patient")) {
    const found = await resolvePatient(supabase, "", text(fd, "patient"));
    if ("error" in found) return { fieldErrors: { patient: found.error }, error: "Please check the highlighted fields." };
    personId = found.personId;
  }
  const { error } = await supabase.from("referral_commissions").insert({
    partner_name: partner, kind, test_name: test || null, amount, referred_on: referredOn, person_id: personId,
    received_on: received ? pkToday() : null,
  });
  if (error) return { error: ruleErrorMessage(error) };
  revalidatePath("/dashboard/billing");
  return { ok: true, message: "Commission recorded." };
}

export async function setCommissionReceived(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireClinicAdmin();
  const id = text(fd, "commission_id");
  const received = fd.get("received") === "1";
  if (!UUID.test(id)) return { error: "Not found." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("referral_commissions").update({ received_on: received ? pkToday() : null }).eq("id", id).select("id");
  if (error) return { error: ruleErrorMessage(error) };
  if (!data?.length) return { error: "Not found." };
  revalidatePath("/dashboard/billing");
  return { ok: true };
}
