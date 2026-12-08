/** Expenses, analytics functions and the email log. FAKE data only. */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CLINIC_A_ID, CLINIC_B_ID } from "../../scripts/lib/fixtures";
// The helper loads .env.local, so it comes before app code.
import { RLS_DENIED, anonClient, service, signIn, type SignedIn } from "../helpers/supabase";
import { sendEmail, testEmail, trySendEmail } from "@/lib/email";

type Who = "superAdmin" | "adminA" | "adminAAal1" | "doctorA" | "receptionA" | "cashierA" | "adminB";
let u: Record<Who, SignedIn>;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
const from = new Date(Date.parse(`${today}T00:00:00Z`) - 400 * 86_400_000).toISOString().slice(0, 10);
const range = { p_from: from, p_to: today };
const made: string[] = [];

beforeAll(async () => {
  u = {
    superAdmin: await signIn("superadmin@mamacare.test", { mfa: true }),
    adminA: await signIn("admin.a@mamacare.test", { mfa: true }),
    adminAAal1: await signIn("admin.a@mamacare.test"),
    doctorA: await signIn("doctor.a@mamacare.test", { mfa: true }),
    receptionA: await signIn("reception.a@mamacare.test", { mfa: true }),
    cashierA: await signIn("cashier.a@mamacare.test", { mfa: true }),
    adminB: await signIn("admin.b@mamacare.test", { mfa: true }),
  };
});
afterAll(async () => {
  if (made.length) await service.from("expenses").delete().eq("clinic_id", CLINIC_A_ID).in("id", made);
});

describe("expenses", () => {
  it("only the Clinic Admin (with the login code) reads or adds them", async () => {
    expect((await u.adminA.client.from("expenses").select("id")).data!.length).toBeGreaterThan(0);
    for (const who of ["superAdmin", "adminAAal1", "doctorA", "receptionA", "cashierA"] as const) {
      expect((await u[who].client.from("expenses").select("id")).data ?? [], who).toHaveLength(0);
      const add = await u[who].client.from("expenses").insert({ clinic_id: CLINIC_A_ID, category: "other", amount: 5 });
      expect(add.error?.code, who).toBe(RLS_DENIED);
    }
  });

  it("is never edited or deleted; voiding needs a reason and happens once", async () => {
    const c = u.adminA.client;
    const { data, error } = await c.from("expenses").insert({ category: "supplies", amount: 321, note: "Fake gloves" }).select("id, clinic_id, created_by").single();
    expect(error).toBeNull();
    made.push(data!.id);
    expect(data).toMatchObject({ clinic_id: CLINIC_A_ID, created_by: u.adminA.userId });
    expect((await c.from("expenses").update({ amount: 1 }).eq("id", data!.id)).error?.code).toBe("23514");
    expect((await c.from("expenses").update({ voided: true }).eq("id", data!.id)).error?.code).toBe("23514");
    expect((await c.from("expenses").delete().eq("id", data!.id)).error?.code).toBe(RLS_DENIED);
    expect((await c.from("expenses").update({ voided: true, voided_reason: "Typed twice" }).eq("id", data!.id)).error).toBeNull();
    expect((await c.from("expenses").update({ voided: false }).eq("id", data!.id)).error?.code).toBe("23514");
  });
});

describe("analytics functions", () => {
  type Day = Record<string, number | string>;
  const sum = (days: Day[], k: string) => days.reduce((s, d) => s + Number(d[k] ?? 0), 0);

  it("each Clinic Admin sums exactly their own clinic", async () => {
    for (const [who, clinicId] of [["adminA", CLINIC_A_ID], ["adminB", CLINIC_B_ID]] as const) {
      const { data, error } = await u[who].client.rpc("report_daily", range);
      expect(error).toBeNull();
      const q = (t: string, cols: string) => service.from(t).select(cols).eq("clinic_id", clinicId);
      const exp = (await q("expenses", "amount").eq("voided", false).gte("spent_on", from)).data as unknown as { amount: number }[];
      const pay = (await q("payments", "amount").eq("voided", false).neq("method", "savings").gte("paid_on", from)).data as unknown as { amount: number }[];
      const stock = (await q("stock_batches", "qty_received, cost_price").not("cost_price", "is", null).gte("received_on", from)).data as unknown as { qty_received: number; cost_price: number }[];
      expect(sum(data, "expenses")).toBe(exp.reduce((s, r) => s + r.amount, 0));
      expect(sum(data, "billing")).toBe(pay.reduce((s, r) => s + r.amount, 0));
      expect(sum(data, "stock")).toBeCloseTo(stock.reduce((s, r) => s + r.qty_received * Number(r.cost_price), 0), 2);
      const parts = (await u[who].client.rpc("report_breakdown", range)).data as { kind: string; label: string; amount: number }[];
      const spent = parts.filter((p) => p.kind === "expense").reduce((s, p) => s + Number(p.amount), 0);
      expect(spent).toBeCloseTo(sum(data, "expenses") + sum(data, "stock"), 2);
    }
  });

  it("doctors see activity but no money; the team list is for the Clinic Admin", async () => {
    const days = (await u.doctorA.client.rpc("report_daily", range)).data as Day[];
    expect(sum(days, "patients")).toBeGreaterThan(0);
    for (const k of ["billing", "dispensary", "expenses", "stock"]) expect(sum(days, k), k).toBe(0);
    const parts = (await u.doctorA.client.rpc("report_breakdown", range)).data as { kind: string }[];
    expect(parts.filter((p) => ["method", "medicine", "expense"].includes(p.kind))).toHaveLength(0);
    for (const who of ["doctorA", "receptionA", "adminAAal1", "superAdmin"] as const) {
      expect((await u[who].client.rpc("report_team", range)).data ?? [], who).toHaveLength(0);
    }
    const team = (await u.adminA.client.rpc("report_team", range)).data as { staff_id: string }[];
    expect(team.length).toBeGreaterThan(0);
    const own = new Set((await service.from("staff").select("id").eq("clinic_id", CLINIC_A_ID)).data!.map((s) => s.id));
    expect(team.every((t) => own.has(t.staff_id))).toBe(true);
  });

  it("the super admin, a session without the login code and anonymous callers get nothing", async () => {
    expect((await u.superAdmin.client.rpc("report_daily", range)).data).toEqual([]);
    expect((await u.superAdmin.client.rpc("report_breakdown", range)).data).toEqual([]);
    const aal1 = (await u.adminAAal1.client.rpc("report_daily", range)).data as Day[];
    for (const k of ["billing", "dispensary", "expenses", "stock"]) expect(sum(aal1, k), k).toBe(0);
    for (const fn of ["report_daily", "report_breakdown", "report_team"]) expect((await anonClient().rpc(fn, range)).error, fn).not.toBeNull();
  });
});

describe("email delivery", () => {
  let server: Server;
  let brevo = 201;
  const calls: { path: string; body: string }[] = [];
  const saved = { ...process.env };
  const start = new Date().toISOString();
  const TO = "fake-person@example.com";

  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        calls.push({ path: req.url!, body: raw });
        const status = req.url!.startsWith("/v3") ? brevo : 200;
        res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(status < 300 ? { messageId: "m-1", id: "r-1" } : { code: "unauthorized", message: `bad key for ${TO}` }));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    Object.assign(process.env, { BREVO_API_BASE: base, RESEND_API_BASE: base, BREVO_API_KEY: "fake", BREVO_SENDER_EMAIL: "s@example.com", RESEND_API_KEY: "fake", EMAIL_FROM: "x@example.com" });
  });
  afterAll(() => { process.env = saved; server.close(); });
  const logged = async () => (await service.from("email_log").select("*").eq("kind", "test").gte("created_at", start).order("created_at")).data!;

  it("uses Brevo and logs a masked address without the content", async () => {
    await sendEmail(testEmail(TO));
    expect(calls.map((c) => c.path)).toEqual(["/v3/smtp/email"]);
    const [row] = await logged();
    expect(row).toMatchObject({ provider: "brevo", status: "sent", http_status: 201, message_id: "m-1" });
    expect(JSON.stringify(row)).not.toContain("fake-person");
  });

  it("falls back to Resend, and reports failure when nothing works", async () => {
    brevo = 401;
    expect(await trySendEmail(testEmail(TO))).toBe(true);
    expect(calls.at(-1)!.path).toBe("/emails");
    process.env.RESEND_API_KEY = "";
    expect(await trySendEmail(testEmail(TO))).toBe(false);
    const rows = await logged();
    expect(rows.filter((r) => r.status === "failed").every((r) => r.error === "unauthorized")).toBe(true);
    expect(JSON.stringify(rows)).not.toContain("fake-person");
  });
});
