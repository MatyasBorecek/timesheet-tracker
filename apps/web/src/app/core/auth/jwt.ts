/** Reads the `exp` claim (seconds since epoch) of a JWT without verifying it. */
export function jwtExpiresAtMs(token: string): number | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '='));
    const claims: unknown = JSON.parse(json);
    if (typeof claims === 'object' && claims !== null && 'exp' in claims) {
      const exp = (claims as { exp: unknown }).exp;
      return typeof exp === 'number' ? exp * 1000 : null;
    }
  } catch {
    /* not a decodable JWT */
  }
  return null;
}

/** True when the token is already expired or expires within `skewMs`. A token without `exp` is not treated as expiring. */
export function isExpiring(token: string, nowMs: number, skewMs = 10_000): boolean {
  const exp = jwtExpiresAtMs(token);
  return exp === null ? false : exp - skewMs <= nowMs;
}
