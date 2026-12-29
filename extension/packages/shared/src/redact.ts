/**
 * Secret redaction. Applied to every evidence line and to every byte of AI context.
 * Errs toward redacting: a masked harmless string costs little, a leaked key does not.
 */
const PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bsk-(?:ant-|proj-|or-)?[A-Za-z0-9_-]{16,}/g,
  /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{10,}/g,
  /\bwhsec_[A-Za-z0-9]{10,}/g,
  /\bgsk_[A-Za-z0-9]{20,}/g,
  /\bAIza[A-Za-z0-9_-]{30,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g,
];
// user:password in connection strings
const URL_CREDENTIALS = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@'"`]+:[^\s@'"`]+@/gi;
// password = "literal", apiKey: 'literal'
const ASSIGNED =
  /((?:api[_-]?key|secret|token|passw(?:or)?d|pwd|credential|private[_-]?key|access[_-]?key)["'\w-]*\s*[:=]\s*)(["'`])(?!\s*\2)([^"'`\n$]{6,})\2/gi;

export function redactSecrets(text: string): { text: string; count: number } {
  let count = 0;
  const mask = () => (count++, '[REDACTED]');
  let out = text;
  for (const p of PATTERNS) out = out.replace(p, mask);
  out = out.replace(URL_CREDENTIALS, (_m, scheme: string) => `${scheme}${mask()}@`);
  out = out.replace(ASSIGNED, (m, head: string, quote: string, value: string) =>
    value === '[REDACTED]' ? m : `${head}${quote}${mask()}${quote}`,
  );
  return { text: out, count };
}
