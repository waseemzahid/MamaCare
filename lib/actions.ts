export type ActionState = {
  ok?: boolean;
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  /** One-time invite link to hand over (never logged or put in a URL). */
  inviteLink?: string;
  inviteName?: string;
  /** The invitee's address, and whether the invite email went out. */
  inviteEmail?: string;
  inviteEmailed?: boolean;
  invitePhone?: string | null;
  id?: string;
  /** Week 19: prepared "Send on WhatsApp" links (wa.me), for when the clinic has no WhatsApp connection. */
  links?: { name: string; url: string }[];
} | undefined;

/** Friendly message for common Postgres / PostgREST errors. */
export function dbErrorMessage(error: { code?: string; message?: string } | null | undefined): string {
  if (!error) return "Something went wrong. Please try again.";
  if (error.code === "23505") {
    if (error.message?.includes("whatsapp")) return "That WhatsApp number is already used by another clinic.";
    if (error.message?.includes("cnic")) return "A patient with this CNIC is already registered in your clinic.";
    if (error.message?.includes("relationships_pair")) return "These two people are already linked.";
    if (error.message?.includes("pregnancies_one_active")) return "This patient already has an active pregnancy record.";
    return "That record already exists.";
  }
  if (error.code === "23514") {
    if (error.message?.includes("Clinic Admin")) return "A clinic must keep at least one Clinic Admin.";
    if (error.message?.includes("female patients")) return "Pregnancy records are only for female patients.";
    return "Some details are not in the right format.";
  }
  if (error.code === "23503") return "Both people must belong to the same family in your clinic.";
  if (error.code === "42501") {
    if (error.message?.includes("own role")) return "You cannot change your own role.";
    if (error.message?.includes("remove yourself")) return "You cannot remove yourself.";
    return "You do not have permission to do that.";
  }
  return "Something went wrong. Please try again.";
}

/**
 * Like dbErrorMessage, but shows the plain-language rule raised by our own
 * database triggers (e.g. "payment is more than the balance due").
 */
export function ruleErrorMessage(error: { code?: string; message?: string } | null | undefined): string {
  const msg = error?.message ?? "";
  if (error && ["23514", "42501", "23503"].includes(error.code ?? "") && msg && !/violates|constraint|not allowed/i.test(msg)) {
    return msg.charAt(0).toUpperCase() + msg.slice(1) + (msg.endsWith(".") ? "" : ".");
  }
  return dbErrorMessage(error);
}
