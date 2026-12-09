// An org's own Gmail account. The status (admins read it) and the sealed App Password (no
// client reads it) are separate documents, since Security Rules can't hide a field.
import { z } from 'zod';
import { id, instant, V } from './common.ts';

export const MAIL_SENDER_STATUSES = ['ok', 'failed'] as const;

/** `orgs/{orgId}/mailSender/current`: which address the org's emails come from, and whether it works. */
const mailSender = z.object({
  v: V,
  orgId: id,
  address: z.email(),
  status: z.enum(MAIL_SENDER_STATUSES),
  connectedAt: instant,
  failedAt: instant.nullable(),
});
export type MailSender = z.infer<typeof mailSender>;
export const parseMailSender = (data: unknown): MailSender => mailSender.parse(data);

const base64 = z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/);

/** `orgs/{orgId}/mailSecret/current`: the App Password, AES-256-GCM with the org ID as associated data. */
const mailSecret = z.object({
  v: V,
  orgId: id,
  address: z.email(),
  keyVersion: z.number().int().min(1),
  iv: base64,
  tag: base64,
  data: base64,
});
export type MailSecret = z.infer<typeof mailSecret>;
export const parseMailSecret = (data: unknown): MailSecret => mailSecret.parse(data);

/** `orgs/{orgId}/mailSecret/day-{YYYY-MM-DD}`: emails the org's account sent that UTC day. */
const mailDay = z.object({ v: V, orgId: id, sent: z.number().int().min(0) });
export type MailDay = z.infer<typeof mailDay>;
export const parseMailDay = (data: unknown): MailDay => mailDay.parse(data);
