import { describe, expect, it } from 'vitest';
import { redactSecrets } from '../src';

const j = (...p: string[]) => p.join(''); // Split so secret scanners do not flag this file.
describe('redactSecrets', () => {
  it.each([
    ['Anthropic key', j('key is sk-', 'ant-api03-abcdefghijklmnop1234')],
    ['Stripe key', j('sk_', 'live_abcdefghijklmnop')],
    ['AWS key id', j('AKIA', 'ABCDEFGHIJKLMNOP')],
    ['GitHub token', j('ghp_', 'abcdefghijklmnopqrstuvwxyz0123')],
    ['Google key', j('AIza', 'SyA1234567890abcdefghijklmnopqrstuv')],
    ['JWT', j('eyJhbGciOiJIUzI1', 'NiJ9.eyJzdWIiOiIxMjM0.abcdefghij')],
    ['private key', j('-----BEGIN RSA ', 'PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----')],
    ['assignment', `const password = 'hunter2hunter2';`],
    ['object property', `{ apiKey: "abcdef123456" }`],
  ])('masks a %s', (_n, text) => {
    const r = redactSecrets(text);
    expect(r.count).toBe(1);
    expect(r.text).toContain('[REDACTED]');
  });
  it('masks the credentials in a connection string but keeps the host', () => {
    expect(redactSecrets('mongodb://admin:pa55word@db.internal:27017/app').text).toBe(
      'mongodb://[REDACTED]@db.internal:27017/app',
    );
  });
  it('masks both halves of a multi-secret text and counts them', () => {
    expect(redactSecrets(`token = "aaaaaaaa"\nsecret: 'bbbbbbbb'`).count).toBe(2);
  });
  it('leaves ordinary code alone', () => {
    const code = `const token = req.headers.authorization;\nconst secret = process.env.JWT_SECRET;\nfetch('https://example.com/a')`;
    expect(redactSecrets(code)).toEqual({ text: code, count: 0 });
  });
});
