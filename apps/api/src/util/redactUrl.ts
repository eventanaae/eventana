/**
 * Request-log URL redaction (28 Nov audit; widened audit 11 Dec). Secrets that travel in
 * URLs never reach the logs: the 360dialog webhook token (path), the office board token
 * (/board/<t>) and TV code (/tv/<code>), and query keys such as ?token=, ?key=, voice-rec's
 * ?k= and the one-time setup / order-view ?t=.
 */
export function redactUrl(raw: unknown): string {
  return String(raw ?? '')
    .replace(/(\/api\/webhooks\/360dialog\/)[^/?#]+/i, '$1[redacted]')
    .replace(/(\/board\/)[^/?#]+/i, '$1[redacted]')
    .replace(/(\/tv\/)[^/?#]+/i, '$1[redacted]')
    .replace(/([?&](?:k|t|token|key|secret|signature|sig|access_token|api_key)=)[^&#]*/gi, '$1[redacted]');
}
