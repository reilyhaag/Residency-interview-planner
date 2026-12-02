import "server-only";

/** Send an email through Resend, or print it to the server console when no key is set (local dev only). */
export async function sendEmail(msg: { to: string; subject: string; html: string; text: string }) {
  const key = process.env.AUTH_RESEND_KEY;
  if (!key) {
    // Emails carry working sign-in links: never print them to production logs.
    if (process.env.NODE_ENV === "production") throw new Error("AUTH_RESEND_KEY is not set");
    console.log(`\n[email] To ${msg.to}: ${msg.subject}\n${msg.text}\n`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.AUTH_EMAIL_FROM || "Interview Planner <onboarding@resend.dev>",
      ...msg,
    }),
  });
  if (!res.ok) throw new Error(`Resend error ${res.status}: ${await res.text()}`);
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function bigButtonEmail(title: string, lines: string[], url: string, button: string) {
  return `<div style="font-family:system-ui,sans-serif;font-size:20px;line-height:1.5;padding:24px">
  <p style="font-size:26px;font-weight:700">${escapeHtml(title)}</p>
  ${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("\n  ")}
  <p><a href="${url}" style="display:inline-block;background:#1d4ed8;color:#fff;padding:18px 32px;border-radius:12px;text-decoration:none;font-size:24px;font-weight:700">${escapeHtml(button)}</a></p>
  <p style="color:#555;font-size:16px">If you weren't expecting this, you can ignore this email.</p></div>`;
}
