/**
 * SHA-256 for artifact verification (TECHNICAL_DECISIONS TD-20, TD-28 M3-D4).
 *
 * Only `crypto.subtle` is used; there is no JavaScript SHA-256. Browsers expose
 * `crypto.subtle` only in secure contexts (HTTPS, localhost). Elsewhere verification is
 * unavailable: the client reports `integrity: 'unavailable'`, and the exact byte length of
 * every artifact is still enforced (fetch-artifact.ts).
 */

/** Hex SHA-256 of exactly the given bytes. */
export type Sha256Hex = (bytes: Uint8Array<ArrayBuffer>) => Promise<string>;

/**
 * A `crypto.subtle`-backed SHA-256, or `undefined` when the context has none. Callers pass
 * `globalThis.crypto` explicitly; there is deliberately no default, so an explicit
 * `undefined` can never fall back to the global object. The parameter is typed loosely
 * because DOM typings declare `subtle` as always present, while browsers leave it undefined
 * in insecure contexts.
 */
export function subtleSha256(
  cryptoObject: { readonly subtle?: SubtleCrypto } | undefined,
): Sha256Hex | undefined {
  const subtle = cryptoObject?.subtle;
  if (subtle === undefined) return undefined;
  return async (bytes) => toHex(new Uint8Array(await subtle.digest('SHA-256', bytes)));
}

function toHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return hex;
}
