"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { Field, NativeSelect, SelectField } from "@/components/app/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  addCommission, addDeposit, cancelInvoice, closeSavingsPlan, createInvoice, createSavingsPlan, recordPayment, savePackage,
  setCommissionReceived, applySavings, voidPayment,
} from "@/app/(staff)/dashboard/billing/actions";
import {
  addMonths, buildInstalments, formatRs, PACKAGE_KIND_OPTIONS, PAYMENT_METHOD_OPTIONS, REFERRAL_KIND_OPTIONS, type Instalment,
} from "@/lib/billing";
import { submitKeepingValues } from "@/lib/forms";
import { pkToday } from "@/lib/pregnancy";

type Option = { id: string; label: string };
type Pkg = { id: string; name: string; price: number; kind: string };

function Msg({ state }: { state: { ok?: boolean; error?: string; message?: string } | undefined }) {
  if (state?.error) return <p className="text-sm font-medium text-destructive">{state.error}</p>;
  if (state?.ok && state.message) return <p className="rounded-xl bg-teal-soft px-3 py-2 text-sm font-semibold text-teal">{state.message}</p>;
  return null;
}

function PatientPicker({ patients, error, listId }: { patients: Option[]; error?: string; listId: string }) {
  return (
    <>
      <datalist id={listId}>{patients.map((p) => <option key={p.id} value={p.label} />)}</datalist>
      <Field label="Patient" name="patient" list={listId} placeholder="Type a name or P-0012" autoComplete="off" error={error} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Invoice builder: items from the price list (or typed), discount, optional
// instalment plan with an advance, and money received now.
// ---------------------------------------------------------------------------
type Row = { key: number; name: string; qty: string; price: string; packageId: string };

export function InvoiceForm({ patients, personId, packages }: { patients?: Option[]; personId?: string; packages: Pkg[] }) {
  const [state, action, pending] = useActionState(createInvoice, undefined);
  const today = pkToday();
  const e = state?.fieldErrors ?? {};
  const nextKey = useRef(1);
  const [rows, setRows] = useState<Row[]>([{ key: 0, name: "", qty: "1", price: "", packageId: "" }]);
  const [discount, setDiscount] = useState("");
  const [usePlan, setUsePlan] = useState(false);
  const [advance, setAdvance] = useState("");
  const [count, setCount] = useState("3");
  const [firstDue, setFirstDue] = useState(addMonths(today, 1));
  const [plan, setPlan] = useState<Instalment[]>([]);
  const [received, setReceived] = useState("");

  const num = (s: string) => Number(s.replace(/[,\s]/g, "")) || 0;
  const subtotal = rows.reduce((s, r) => s + num(r.qty) * num(r.price), 0);
  const total = Math.max(0, subtotal - num(discount));
  const planSum = plan.reduce((s, p) => s + (p.amount || 0), 0);

  function update(key: number, patch: Partial<Row>) {
    setRows((rs) => rs.map((r) => {
      if (r.key !== key) return r;
      const next = { ...r, ...patch };
      if (patch.name !== undefined) {
        const pkg = packages.find((p) => p.name.toLowerCase() === patch.name!.trim().toLowerCase());
        if (pkg) { next.price = String(pkg.price); next.packageId = pkg.id; } else next.packageId = "";
      }
      return next;
    }));
  }

  function makePlan() {
    const p = buildInstalments(total, num(advance), Math.max(1, Math.min(24, Number(count) || 1)), today, firstDue);
    setPlan(p);
    if (num(advance) > 0 && !received) setReceived(String(num(advance)));
  }

  return (
    <form onSubmit={submitKeepingValues(action)} className="flex flex-col gap-6">
      {personId && <input type="hidden" name="person_id" value={personId} />}
      {state?.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      {!personId && <PatientPicker patients={patients ?? []} error={e.patient} listId="inv-patients" />}

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-plum">Items</h3>
          <span className="text-xs text-ink-soft">Pick from the price list or type any item</span>
        </div>
        <datalist id="inv-packages">{packages.map((p) => <option key={p.id} value={p.name}>{formatRs(p.price)}</option>)}</datalist>
        {rows.map((r) => (
          <div key={r.key} className="grid grid-cols-[1fr_5rem_8rem_2rem] items-center gap-2">
            <input type="hidden" name="item_package" value={r.packageId} />
            <Input name="item_name" list="inv-packages" value={r.name} onChange={(ev) => update(r.key, { name: ev.target.value })}
              placeholder="e.g. Normal delivery package" aria-label="Item" className="h-11 bg-white" autoComplete="off" />
            <Input name="item_qty" value={r.qty} onChange={(ev) => update(r.key, { qty: ev.target.value })} inputMode="numeric" aria-label="Quantity" className="h-11 bg-white" />
            <Input name="item_price" value={r.price} onChange={(ev) => update(r.key, { price: ev.target.value })} inputMode="numeric" placeholder="Price (Rs)" aria-label="Price" className="h-11 bg-white" />
            <button type="button" aria-label="Remove item" className="text-ink-soft hover:text-terracotta disabled:opacity-30"
              disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><X className="size-4" /></button>
          </div>
        ))}
        {e.items && <p className="text-xs font-medium text-destructive">{e.items}</p>}
        <Button type="button" variant="outline" size="sm" className="w-fit rounded-full"
          onClick={() => setRows((rs) => [...rs, { key: nextKey.current++, name: "", qty: "1", price: "", packageId: "" }])}>
          <Plus className="size-4" /> Add item
        </Button>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Discount (Rs)" name="discount" inputMode="numeric" value={discount} onChange={(ev) => setDiscount(ev.target.value)} error={e.discount} />
          <div className="flex flex-col justify-end rounded-xl bg-cream px-4 py-2 sm:col-span-2">
            <p className="text-xs text-ink-soft">Total</p>
            <p className="font-display text-2xl font-semibold text-plum">{formatRs(total)}</p>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl bg-cream p-4 ring-1 ring-border">
        <label className="flex items-center gap-2 text-sm font-semibold text-plum">
          <input type="checkbox" name="use_instalments" checked={usePlan} onChange={(ev) => setUsePlan(ev.target.checked)} className="size-4 accent-teal" />
          Pay in instalments (advance + monthly)
        </label>
        {usePlan && (
          <>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Advance today (Rs)" name="plan_advance" inputMode="numeric" value={advance} onChange={(ev) => setAdvance(ev.target.value)} />
              <Field label="Monthly instalments" name="plan_count" inputMode="numeric" value={count} onChange={(ev) => setCount(ev.target.value)} />
              <Field label="First instalment on" name="plan_first" type="date" min={today} value={firstDue} onChange={(ev) => setFirstDue(ev.target.value)} />
              <div className="flex items-end"><Button type="button" variant="outline" className="h-11 w-full rounded-full" onClick={makePlan}>Make plan</Button></div>
            </div>
            {plan.length > 0 && (
              <div className="flex flex-col gap-2">
                {plan.map((p, i) => (
                  <div key={i} className="grid grid-cols-[2rem_1fr_9rem] items-center gap-2 text-sm">
                    <span className="text-ink-soft">{i + 1}.</span>
                    <Input type="date" name="inst_due" value={p.due_on} aria-label={`Instalment ${i + 1} date`} className="h-10 bg-white"
                      onChange={(ev) => setPlan((ps) => ps.map((x, j) => (j === i ? { ...x, due_on: ev.target.value } : x)))} />
                    <Input name="inst_amount" inputMode="numeric" value={String(p.amount)} aria-label={`Instalment ${i + 1} amount`} className="h-10 bg-white"
                      onChange={(ev) => setPlan((ps) => ps.map((x, j) => (j === i ? { ...x, amount: num(ev.target.value) } : x)))} />
                  </div>
                ))}
                <p className={planSum === total ? "text-xs text-teal" : "text-xs font-medium text-destructive"}>
                  Plan adds up to {formatRs(planSum)} of {formatRs(total)}{planSum === total ? " ✓" : " — adjust the amounts or make the plan again"}
                </p>
              </div>
            )}
            {e.instalments && <p className="text-xs font-medium text-destructive">{e.instalments}</p>}
            <p className="text-xs text-ink-soft">A WhatsApp reminder is prepared the day before each instalment.</p>
          </>
        )}
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <Field label="Received now (Rs, optional)" name="advance_amount" inputMode="numeric" value={received} onChange={(ev) => setReceived(ev.target.value)} error={e.advance_amount} hint="Advance or full payment" />
        <SelectField label="Paid by" name="advance_method" options={PAYMENT_METHOD_OPTIONS} defaultValue="cash" error={e.advance_method} />
        <Field label="Reference (optional)" name="advance_reference" placeholder="JazzCash / bank ref." />
      </section>
      <Field label="Note (optional)" name="notes" error={e.notes} />
      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="h-11 rounded-full px-6">{pending ? "Saving…" : "Save invoice"}</Button>
      </div>
    </form>
  );
}

export function PaymentForm({ invoiceId, balance }: { invoiceId: string; balance: number }) {
  const [state, action, pending] = useActionState(recordPayment, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const e = state?.fieldErrors ?? {};
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3">
      <input type="hidden" name="invoice_id" value={invoiceId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount (Rs)" name="amount" inputMode="numeric" defaultValue={String(balance)} error={e.amount} />
        <SelectField label="Paid by" name="method" options={PAYMENT_METHOD_OPTIONS} defaultValue="cash" error={e.method} />
        <Field label="Reference (optional)" name="reference" placeholder="JazzCash / bank ref." error={e.reference} />
        <Field label="Date" name="paid_on" type="date" max={pkToday()} defaultValue={pkToday()} error={e.paid_on} />
      </div>
      <Msg state={state} />
      {state?.ok && state.id && <a href={`/print/receipt/${state.id}`} target="_blank" className="text-sm font-semibold text-teal underline">Print receipt</a>}
      <Button type="submit" disabled={pending} className="rounded-full">{pending ? "Saving…" : "Record payment"}</Button>
    </form>
  );
}

/** Small inline "reason + confirm" form used for voiding and cancelling. */
function ReasonForm({ label, button, hidden, act, confirmText }: {
  label: string; button: string; hidden: Record<string, string>; confirmText: string;
  act: (prev: Awaited<ReturnType<typeof voidPayment>>, fd: FormData) => ReturnType<typeof voidPayment>;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(act, undefined);
  if (state?.ok) return <span className="text-xs font-semibold text-teal">{state.message}</span>;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="text-xs font-medium text-terracotta hover:underline">{label}</button>;
  return (
    <form onSubmit={submitKeepingValues(action, confirmText)} className="flex flex-wrap items-center gap-2">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <Input name="reason" placeholder="Reason" aria-label="Reason" className="h-8 w-48 bg-white text-sm" autoFocus />
      <Button type="submit" size="sm" variant="destructive" disabled={pending} className="rounded-full">{button}</Button>
      <button type="button" onClick={() => setOpen(false)} className="text-xs text-ink-soft">Keep</button>
      {state?.error && <span className="text-xs text-destructive">{state.error}</span>}
    </form>
  );
}

export function VoidPaymentForm({ paymentId }: { paymentId: string }) {
  return <ReasonForm label="Void" button="Void payment" hidden={{ payment_id: paymentId }} act={voidPayment}
    confirmText="Void this payment? It stays on record, marked void, and the balance goes back up." />;
}

export function CancelInvoiceForm({ invoiceId }: { invoiceId: string }) {
  return <ReasonForm label="Cancel invoice" button="Cancel invoice" hidden={{ invoice_id: invoiceId }} act={cancelInvoice}
    confirmText="Cancel this invoice? It stays on record, marked cancelled." />;
}

// ---------------------------------------------------------------------------
// Price list (Clinic Admin)
// ---------------------------------------------------------------------------
export function PackageForm({ pkg }: { pkg?: Pkg & { description: string | null; active: boolean } }) {
  const [state, action, pending] = useActionState(savePackage, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const e = state?.fieldErrors ?? {};
  useEffect(() => { if (state?.ok && !pkg) ref.current?.reset(); }, [state, pkg]);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-[2fr_1.4fr_1fr_auto] sm:items-end">
      {pkg && <input type="hidden" name="package_id" value={pkg.id} />}
      <Field label="Name" name="name" defaultValue={pkg?.name} placeholder="e.g. Normal delivery package" error={e.name} />
      <SelectField label="Type" name="kind" options={PACKAGE_KIND_OPTIONS} defaultValue={pkg?.kind ?? "service"} error={e.kind} />
      <Field label="Price (Rs)" name="price" inputMode="numeric" defaultValue={pkg ? String(pkg.price) : ""} error={e.price} />
      <div className="flex items-center gap-3">
        {pkg && (
          <label className="flex items-center gap-1.5 text-xs text-plum">
            <input type="hidden" name="active" value="off" />
            <input type="checkbox" name="active" value="on" defaultChecked={pkg.active} className="size-4 accent-teal" /> In use
          </label>
        )}
        <Button type="submit" disabled={pending} className="h-11 rounded-full">{pending ? "Saving…" : pkg ? "Save" : "Add"}</Button>
      </div>
      <div className="sm:col-span-4"><Msg state={state} /></div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Delivery savings plan
// ---------------------------------------------------------------------------
export function SavingsPlanForm({ patients, personId }: { patients?: Option[]; personId?: string }) {
  const [state, action, pending] = useActionState(createSavingsPlan, undefined);
  const e = state?.fieldErrors ?? {};
  const [target, setTarget] = useState("60000");
  const [months, setMonths] = useState("6");
  const monthly = useMemo(() => {
    const t = Number(target.replace(/[,\s]/g, "")) || 0;
    const m = Math.max(1, Number(months) || 1);
    return Math.ceil(t / m / 100) * 100;
  }, [target, months]);
  return (
    <form onSubmit={submitKeepingValues(action)} className="flex flex-col gap-4">
      {personId && <input type="hidden" name="person_id" value={personId} />}
      {state?.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      {!personId && <PatientPicker patients={patients ?? []} error={e.patient} listId="sav-patients" />}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Target (Rs)" name="target_amount" inputMode="numeric" value={target} onChange={(ev) => setTarget(ev.target.value)} error={e.target_amount} hint="e.g. the delivery package price" />
        <Field label="Months until delivery" name="months_hint" inputMode="numeric" value={months} onChange={(ev) => setMonths(ev.target.value)} />
        <Field label="Monthly deposit (Rs)" name="monthly_amount" inputMode="numeric" key={monthly} defaultValue={String(monthly)} error={e.monthly_amount} />
        <Field label="Start date" name="start_on" type="date" defaultValue={pkToday()} error={e.start_on} />
        <Field label="First deposit now (Rs, optional)" name="first_deposit" inputMode="numeric" error={e.first_deposit} />
        <SelectField label="Paid by" name="method" options={PAYMENT_METHOD_OPTIONS} defaultValue="cash" error={e.method} />
      </div>
      <Field label="Note (optional)" name="notes" error={e.notes} />
      <p className="text-xs text-ink-soft">A WhatsApp reminder is prepared the day before each monthly deposit when the plan is behind.</p>
      <div className="flex justify-end"><Button type="submit" disabled={pending} className="h-11 rounded-full px-6">{pending ? "Saving…" : "Start savings plan"}</Button></div>
    </form>
  );
}

export function DepositForm({ planId, monthly }: { planId: string; monthly: number }) {
  const [state, action, pending] = useActionState(addDeposit, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const e = state?.fieldErrors ?? {};
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3">
      <input type="hidden" name="savings_plan_id" value={planId} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Amount (Rs)" name="amount" inputMode="numeric" defaultValue={String(monthly)} error={e.amount} />
        <SelectField label="Paid by" name="method" options={PAYMENT_METHOD_OPTIONS} defaultValue="cash" error={e.method} />
        <Field label="Reference (optional)" name="reference" error={e.reference} />
      </div>
      <Msg state={state} />
      {state?.ok && state.id && <a href={`/print/receipt/${state.id}`} target="_blank" className="text-sm font-semibold text-teal underline">Print receipt</a>}
      <Button type="submit" disabled={pending} className="rounded-full">{pending ? "Saving…" : "Add deposit"}</Button>
    </form>
  );
}

export function UseSavingsForm({ planId, invoices }: { planId: string; invoices: { id: string; label: string }[] }) {
  const [state, action, pending] = useActionState(applySavings, undefined);
  return (
    <form onSubmit={submitKeepingValues(action, "Move the saved money to this invoice?")} className="flex flex-col gap-3">
      <input type="hidden" name="savings_plan_id" value={planId} />
      <NativeSelect name="invoice_id" aria-label="Invoice" defaultValue="">
        <option value="">Choose an open invoice…</option>
        {invoices.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
      </NativeSelect>
      <Msg state={state} />
      <Button type="submit" variant="outline" disabled={pending || invoices.length === 0} className="rounded-full">{pending ? "Moving…" : "Use savings for this invoice"}</Button>
    </form>
  );
}

export function CloseSavingsForm({ planId, refund = false }: { planId: string; refund?: boolean }) {
  const [state, action, pending] = useActionState(closeSavingsPlan, undefined);
  if (state?.ok) return <span className="text-sm font-semibold text-teal">{state.message}</span>;
  return (
    <form onSubmit={submitKeepingValues(action, refund
      ? "Close this plan and refund the saved money to the family? Hand over the cash first. No more deposits can be added."
      : "Close this savings plan? No more deposits can be added.")}>
      <input type="hidden" name="savings_plan_id" value={planId} />
      <Button type="submit" variant="ghost" size="sm" disabled={pending} className="rounded-full text-terracotta">{refund ? "Close and refund" : "Close plan"}</Button>
      {state?.error && <span className="text-xs text-destructive">{state.error}</span>}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Referral commissions (Clinic Admin)
// ---------------------------------------------------------------------------
export function CommissionForm({ patients }: { patients: Option[] }) {
  const [state, action, pending] = useActionState(addCommission, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const e = state?.fieldErrors ?? {};
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-3">
      <Field label="Lab / centre" name="partner_name" placeholder="e.g. City Lab" error={e.partner_name} />
      <SelectField label="Type" name="kind" options={REFERRAL_KIND_OPTIONS} defaultValue="lab" error={e.kind} />
      <Field label="Test (optional)" name="test_name" placeholder="e.g. CBC, anomaly scan" error={e.test_name} />
      <datalist id="com-patients">{patients.map((p) => <option key={p.id} value={p.label} />)}</datalist>
      <Field label="Patient (optional)" name="patient" list="com-patients" autoComplete="off" error={e.patient} />
      <Field label="Commission (Rs)" name="amount" inputMode="numeric" error={e.amount} />
      <Field label="Referred on" name="referred_on" type="date" max={pkToday()} defaultValue={pkToday()} error={e.referred_on} />
      <label className="flex items-center gap-2 text-sm text-plum sm:col-span-2">
        <input type="checkbox" name="received" className="size-4 accent-teal" /> Already received
      </label>
      <Button type="submit" disabled={pending} className="h-11 rounded-full">{pending ? "Saving…" : "Record commission"}</Button>
      <div className="sm:col-span-3"><Msg state={state} /></div>
    </form>
  );
}

export function CommissionReceivedButton({ id, received }: { id: string; received: boolean }) {
  const [state, action, pending] = useActionState(setCommissionReceived, undefined);
  return (
    <form action={action} className="inline-flex items-center gap-2">
      <input type="hidden" name="commission_id" value={id} />
      <input type="hidden" name="received" value={received ? "0" : "1"} />
      <Button type="submit" size="sm" variant={received ? "ghost" : "outline"} disabled={pending} className="rounded-full">
        {received ? "Undo" : "Mark received"}
      </Button>
      {state?.error && <span className="text-xs text-destructive">{state.error}</span>}
    </form>
  );
}
