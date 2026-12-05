import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Finds the patient picked in a form: a hidden person_id, a "P-0012 · name" choice,
 * or a typed full name that matches exactly one patient. Uses the caller's RLS
 * client, so only patients of the caller's own clinic can ever match.
 */
export async function resolvePatient(
  supabase: SupabaseClient,
  personIdField: string,
  patientField: string,
): Promise<{ personId: string } | { error: string }> {
  if (UUID.test(personIdField)) return { personId: personIdField };
  const m = patientField.match(/P-?0*(\d{1,7})/i);
  if (m) {
    const { data } = await supabase.from("persons").select("id").eq("patient_no", Number(m[1])).maybeSingle();
    return data ? { personId: data.id } : { error: "No patient with that number in your clinic." };
  }
  const name = patientField.trim();
  if (name.length < 2) return { error: "Choose a patient from the list (e.g. P-0012)." };
  const { data } = await supabase.from("persons").select("id").ilike("full_name", name.replace(/[\\%_]/g, "\\$&")).limit(2);
  if (data?.length === 1) return { personId: data[0].id };
  if (data && data.length > 1) return { error: "More than one patient has this name. Choose from the list (e.g. P-0012)." };
  return { error: "Choose a patient from the list (e.g. P-0012)." };
}

/** "P-0012 · Name" options for the patient picker (most recent first). */
export async function patientOptions(supabase: SupabaseClient, limit = 500) {
  const { data } = await supabase.from("persons").select("id, full_name, patient_no").order("created_at", { ascending: false }).limit(limit);
  return (data ?? []).map((p) => ({ id: p.id as string, label: `P-${String(p.patient_no).padStart(4, "0")} · ${p.full_name}` }));
}
