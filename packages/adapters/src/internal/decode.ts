const NUL_SCAN_BYTES = 8 * 1024;

export type DecodeResult =
  | { readonly ok: true; readonly text: string; readonly replaced: boolean }
  | { readonly ok: false; readonly reason: 'NOT_TEXT' };

/**
 * Decode file bytes as UTF-8 (SECURITY_AND_PERFORMANCE section 2.4). A NUL byte in the first
 * 8 KiB marks the file as binary. A BOM is stripped. Invalid sequences become U+FFFD and
 * are reported through `replaced`.
 */
export function decodeText(bytes: Uint8Array): DecodeResult {
  const scan = Math.min(bytes.length, NUL_SCAN_BYTES);
  for (let i = 0; i < scan; i++) if (bytes[i] === 0) return { ok: false, reason: 'NOT_TEXT' };
  try {
    return {
      ok: true,
      text: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
      replaced: false,
    };
  } catch {
    return { ok: true, text: new TextDecoder('utf-8').decode(bytes), replaced: true };
  }
}
