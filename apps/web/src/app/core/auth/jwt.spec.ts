import { isExpiring, jwtExpiresAtMs } from './jwt';

function base64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function makeJwt(claims: Record<string, unknown>): string {
  return `${base64Url('{"alg":"HS256","typ":"JWT"}')}.${base64Url(JSON.stringify(claims))}.sig`;
}

describe('jwtExpiresAtMs', () => {
  it('reads exp (seconds) as epoch milliseconds', () => {
    expect(jwtExpiresAtMs(makeJwt({ exp: 1_700_000_000 }))).toBe(1_700_000_000_000);
  });

  it('decodes base64url payloads containing "-" / "_" and without padding', () => {
    const token = makeJwt({ exp: 1000, sub: '~~~???' });
    expect(token.split('.')[1]).toMatch(/[-_]/);
    expect(token.split('.')[1]).not.toContain('=');
    expect(jwtExpiresAtMs(token)).toBe(1_000_000);
  });

  it.each([
    ['empty string', ''],
    ['no payload segment', 'header-only'],
    ['undecodable payload', 'a.!!!.c'],
    ['payload is not JSON', `a.${base64Url('not json')}.c`],
    ['payload is a JSON primitive', `a.${base64Url('42')}.c`],
    ['no exp claim', makeJwt({ sub: 'u1' })],
    ['exp is a string', makeJwt({ exp: '1000' })],
    ['exp is null', makeJwt({ exp: null })],
  ])('returns null for %s', (_label, token) => {
    expect(jwtExpiresAtMs(token)).toBeNull();
  });
});

describe('isExpiring', () => {
  const token = makeJwt({ exp: 1000 }); // expires at 1_000_000 ms

  it.each([
    // [now, skew, expected]
    [980_000, 10_000, false],
    [989_999, 10_000, false],
    [990_000, 10_000, true], // exactly at exp - skew
    [999_999, 10_000, true],
    [1_000_000, 10_000, true],
    [2_000_000, 10_000, true], // already expired
    [999_999, 0, false],
    [1_000_000, 0, true],
    [939_999, 60_000, false],
    [940_000, 60_000, true],
  ])('now=%i skew=%i -> %s', (now, skew, expected) => {
    expect(isExpiring(token, now, skew)).toBe(expected);
  });

  it('uses a 10 s default skew', () => {
    expect(isExpiring(token, 989_999)).toBe(false);
    expect(isExpiring(token, 990_000)).toBe(true);
  });

  // NOTE: the doc comment says "True when the token is missing an `exp`", the code returns false.
  it('treats tokens without a readable exp as not expiring (current behaviour)', () => {
    expect(isExpiring(makeJwt({ sub: 'u1' }), 0)).toBe(false);
    expect(isExpiring('garbage', Number.MAX_SAFE_INTEGER)).toBe(false);
  });
});
