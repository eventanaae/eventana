/**
 * The last 9 digits of a phone number, ignoring every non-digit. UAE mobiles
 * are 9 digits after the country code, so this matches "+971 50 123 4567",
 * "0501234567" and "971501234567" to the same key. Empty input gives ''.
 */
export const last9 = (p: unknown): string => String(p ?? '').replace(/\D/g, '').slice(-9);
