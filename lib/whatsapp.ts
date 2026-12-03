/** WhatsApp share URL with a ready-made invite message (no API, no cost). */
export function whatsappInviteUrl(link: string, name: string, clinic: string, phone?: string | null) {
  const message =
    `Assalam o Alaikum ${name}, you have been invited to ${clinic} on MamaCare PK. ` +
    `Open this link to set your password (valid for 24 hours): ${link}`;
  const to = phone ? phone.replace(/^\+/, "") : "";
  return `https://wa.me/${to}?text=${encodeURIComponent(message)}`;
}
