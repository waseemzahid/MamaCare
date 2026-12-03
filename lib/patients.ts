export const BLOOD_GROUP_OPTIONS = ["unknown", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((v) => ({
  value: v,
  label: v === "unknown" ? "Not known yet" : v,
}));
export const SEX_OPTIONS = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "other", label: "Other" },
];
export const LANGUAGE_OPTIONS = [
  { value: "ur", label: "Urdu" },
  { value: "pa", label: "Punjabi" },
  { value: "en", label: "English" },
];

export function ageFrom(dob: string | null): string {
  if (!dob) return "—";
  const d = new Date(dob);
  const now = new Date();
  let years = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) years--;
  if (years >= 2) return `${years} yrs`;
  const months = (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth();
  return `${Math.max(months, 0)} mo`;
}

export function patientNo(n: number) {
  return `P-${String(n).padStart(4, "0")}`;
}
