export type ActionState = {
  ok?: boolean;
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  /** One-time invite link to hand over (never logged or put in a URL). */
  inviteLink?: string;
  inviteName?: string;
  invitePhone?: string | null;
  id?: string;
} | undefined;

/** Friendly message for common Postgres / PostgREST errors. */
export function dbErrorMessage(error: { code?: string; message?: string } | null | undefined): string {
  if (!error) return "Something went wrong. Please try again.";
  if (error.code === "23505") {
    if (error.message?.includes("whatsapp")) return "That WhatsApp number is already used by another clinic.";
    if (error.message?.includes("cnic")) return "A patient with this CNIC is already registered in your clinic.";
    return "That record already exists.";
  }
  if (error.code === "23514") {
    if (error.message?.includes("Clinic Admin")) return "A clinic must keep at least one Clinic Admin.";
    return "Some details are not in the right format.";
  }
  if (error.code === "42501") {
    if (error.message?.includes("own role")) return "You cannot change your own role.";
    if (error.message?.includes("remove yourself")) return "You cannot remove yourself.";
    return "You do not have permission to do that.";
  }
  return "Something went wrong. Please try again.";
}
