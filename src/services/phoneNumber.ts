/**
 * Phone numbers for urgent SMS alerts (STEP8 section 5). Stored in one format:
 * "+" country code and number, no spaces, so the SMS sender gets one shape.
 *
 * Accepted input (spaces, dashes, dots and brackets are ignored):
 *   - a 10-digit Indian mobile starting 6-9      -> +91 prefix added
 *   - "+" country code and number, 8-15 digits   -> kept as is
 */
export type PhoneCheck = { ok: true; value: string } | { ok: false; error: string };

export const PHONE_FORMAT_ERROR =
  'Enter a 10-digit Indian mobile or a number starting with + and the country code.';

export function normalizePhone(input: string): PhoneCheck {
  const compact = input.replace(/[\s\-().]/g, '');
  if (compact === '') return { ok: true, value: '' };
  if (/^[6-9]\d{9}$/.test(compact)) return { ok: true, value: `+91${compact}` };
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return { ok: true, value: compact };
  return { ok: false, error: PHONE_FORMAT_ERROR };
}

/** Roles that can receive SMS for RED alerts. Customers never do. */
export const SMS_STAFF_ROLES = ['ADMIN', 'FINANCE_ANALYST', 'SUPPORT_EXECUTIVE'] as const;

export function isSmsStaffRole(role: string | undefined): boolean {
  return !!role && (SMS_STAFF_ROLES as readonly string[]).includes(role);
}
