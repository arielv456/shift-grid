import { createTransport } from 'nodemailer';
import { describe, expect, it } from 'vitest';
import { buildTestEmail, gmailTransportOptions } from './test-email.ts';

const FROM = 'sender@example.test';
const TO = 'reader@example.test';

describe('test email', () => {
  it('is right-to-left Hebrew with a plain-text body and a link to the site', () => {
    const email = buildTestEmail(FROM, TO, 'https://app.example.test');
    expect(email.html).toContain('<html lang="he" dir="rtl">');
    expect(email.html).toContain('href="https://app.example.test"');
    expect(email.text).toContain('https://app.example.test');
    expect(email.subject).toMatch(/[א-ת]/);
  });

  it('escapes the site address inside the HTML', () => {
    const email = buildTestEmail(FROM, TO, 'https://app.example.test/?a=1&b="x"');
    expect(email.html).not.toContain('b="x"');
    expect(email.html).toContain('&#38;');
  });

  it('is accepted by Nodemailer and encodes the Hebrew subject for transport', async () => {
    const transport = createTransport({ streamTransport: true, buffer: true });
    const info = await transport.sendMail(buildTestEmail(FROM, TO, 'https://app.example.test'));
    const raw = (info.message as Buffer).toString('utf8');
    expect(raw).toContain('Subject: =?UTF-8?');
    expect(raw).toContain(`To: ${TO}`);
  });

  it('uses Gmail SMTP on port 587 with STARTTLS required', () => {
    expect(gmailTransportOptions('user', 'pass')).toMatchObject({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      requireTLS: true,
    });
  });
});
