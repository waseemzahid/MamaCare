// Input normalisation for Pakistani phone numbers, CNIC and emails.

/** Mobile: 03XXXXXXXXX / 3XXXXXXXXX / +923XXXXXXXXX / 00923... -> +923XXXXXXXXX. */
export function normalizePkMobile(input: string): string | null {
  const digits = input.replace(/[^\d+]/g, "").replace(/^00/, "+");
  let rest: string;
  if (digits.startsWith("+92")) rest = digits.slice(3);
  else if (digits.startsWith("92") && digits.length === 12) rest = digits.slice(2);
  else if (digits.startsWith("0")) rest = digits.slice(1);
  else rest = digits;
  return /^3\d{9}$/.test(rest) ? `+92${rest}` : null;
}

/** Any phone (mobile or landline such as 042-35550000) -> +92 followed by 9-10 digits. */
export function normalizePkPhone(input: string): string | null {
  const digits = input.replace(/[^\d+]/g, "").replace(/^00/, "+");
  let rest: string;
  if (digits.startsWith("+92")) rest = digits.slice(3);
  else if (digits.startsWith("0")) rest = digits.slice(1);
  else rest = digits;
  return /^\d{9,10}$/.test(rest) ? `+92${rest}` : null;
}

/** 35202-1234567-1 or 3520212345671 -> 3520212345671. */
export function normalizeCnic(input: string): string | null {
  const digits = input.replace(/\D/g, "");
  return digits.length === 13 ? digits : null;
}

export function formatCnic(cnic: string | null): string {
  if (!cnic) return "";
  return `${cnic.slice(0, 5)}-${cnic.slice(5, 12)}-${cnic.slice(12)}`;
}

/** +923001234567 -> 0300 1234567 (how clinics write numbers). */
export function formatPkPhone(phone: string | null): string {
  if (!phone) return "";
  const local = "0" + phone.replace(/^\+92/, "");
  return local.length === 11 ? `${local.slice(0, 4)} ${local.slice(4)}` : local;
}

export function isEmail(input: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input);
}

export function text(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}
