const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK = 0xffffffffffffffffn;

/**
 * 64-bit FNV-1a over the UTF-16 code units of a string, as 16 lowercase hex digits.
 * Used only to detect configuration mismatches (analyzer fingerprint). It is not a
 * cryptographic hash; artifact integrity uses SHA-256 outside the core.
 */
export function fingerprint(value: string): string {
  let hash = FNV_OFFSET;
  for (let i = 0; i < value.length; i++) {
    hash ^= BigInt(value.charCodeAt(i));
    hash = (hash * FNV_PRIME) & MASK;
  }
  return hash.toString(16).padStart(16, '0');
}
