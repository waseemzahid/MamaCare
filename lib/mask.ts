/** "w*****4@gmail.com" */
export function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  if (!domain) return "your email";
  if (name.length <= 2) return `${name[0] ?? ""}*@${domain}`;
  return `${name[0]}${"*".repeat(Math.min(5, name.length - 2))}${name[name.length - 1]}@${domain}`;
}
