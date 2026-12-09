// The test email. Hebrew, right to left, a plain-text body plus a link to the site.
// The callable that sends it is wired once the Gmail secrets are stored; until then this
// module and its tests fix the message shape and the SMTP settings.
import he from '../i18n/he.json';

/** A display name and an address, kept apart so a name can never add a header. */
export type EmailAddress = { name: string; address: string };

export type EmailMessage = {
  from: string | EmailAddress;
  to: string;
  subject: string;
  text: string;
  html: string;
};

/** Gmail SMTP with an App Password: port 587, STARTTLS required. */
export function gmailTransportOptions(user: string, appPassword: string): SmtpOptions {
  return {
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    requireTLS: true,
    auth: { user, pass: appPassword },
  };
}

type SmtpOptions = {
  host: string;
  port: number;
  secure: false;
  requireTLS: true;
  auth: { user: string; pass: string };
};

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${String(char.charCodeAt(0))};`);
}

export function buildTestEmail(
  from: EmailMessage['from'],
  to: string,
  siteOrigin: string,
): EmailMessage {
  const { subject, body, link } = he.email.test;
  return {
    from,
    to,
    subject,
    text: `${body}\n\n${link}: ${siteOrigin}\n`,
    html: `<!doctype html><html lang="he" dir="rtl"><body dir="rtl" style="text-align:start"><p>${escapeHtml(body)}</p><p><a href="${escapeHtml(siteOrigin)}">${escapeHtml(link)}</a></p></body></html>`,
  };
}
