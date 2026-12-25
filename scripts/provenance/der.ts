/**
 * The small part of DER (ITU-T X.690) that the attestation verifier needs: reading X.509
 * certificates and re-encoding a certificate body without one extension. Strict on purpose:
 * indefinite or non-minimal lengths, multi-byte tags, and trailing bytes are errors.
 */

export const TAG = {
  boolean: 0x01,
  integer: 0x02,
  bitString: 0x03,
  octetString: 0x04,
  oid: 0x06,
  utf8String: 0x0c,
  sequence: 0x30,
} as const;

export interface DerNode {
  readonly tag: number;
  /** The whole element: tag, length, and content. */
  readonly bytes: Buffer;
  readonly content: Buffer;
}

function readNode(buffer: Buffer): DerNode {
  const tag = buffer[0];
  const first = buffer[1];
  if (tag === undefined || first === undefined) throw new Error('DER: truncated element');
  if ((tag & 0x1f) === 0x1f) throw new Error('DER: multi-byte tag');
  let length = first;
  let start = 2;
  if (first >= 0x80) {
    const count = first & 0x7f;
    if (count === 0 || count > 4) throw new Error('DER: unsupported length');
    if (buffer.length < 2 + count) throw new Error('DER: truncated length');
    length = buffer.readUIntBE(2, count);
    start = 2 + count;
    if (length < 0x80 || length < 2 ** (8 * (count - 1)))
      throw new Error('DER: length not minimal');
  }
  const end = start + length;
  if (end > buffer.length) throw new Error('DER: truncated content');
  return { tag, bytes: buffer.subarray(0, end), content: buffer.subarray(start, end) };
}

/** Every element in `content`, which must hold whole elements only. */
export function derSequence(content: Buffer): DerNode[] {
  const nodes: DerNode[] = [];
  let rest = content;
  while (rest.length > 0) {
    const node = readNode(rest);
    nodes.push(node);
    rest = rest.subarray(node.bytes.length);
  }
  return nodes;
}

/** The single element that `buffer` must hold, optionally with the expected tag. */
export function derElement(buffer: Buffer, tag?: number): DerNode {
  const node = readNode(buffer);
  if (node.bytes.length !== buffer.length) throw new Error('DER: trailing bytes');
  if (tag !== undefined && node.tag !== tag) {
    throw new Error(`DER: tag 0x${node.tag.toString(16)}, expected 0x${tag.toString(16)}`);
  }
  return node;
}

/** Dotted text of an OBJECT IDENTIFIER. */
export function derOid(node: DerNode): string {
  if (node.tag !== TAG.oid || node.content.length === 0) throw new Error('DER: not an OID');
  const arcs: number[] = [];
  let value = 0;
  let open = false;
  for (const byte of node.content) {
    value = value * 128 + (byte & 0x7f);
    if (!Number.isSafeInteger(value)) throw new Error('DER: OID arc too large');
    open = byte >= 0x80;
    if (open) continue;
    if (arcs.length === 0) {
      const root = Math.min(Math.floor(value / 40), 2);
      arcs.push(root, value - root * 40);
    } else {
      arcs.push(value);
    }
    value = 0;
  }
  if (open) throw new Error('DER: truncated OID');
  return arcs.join('.');
}

/** Encode one element. */
export function encodeDer(tag: number, ...content: readonly Uint8Array[]): Buffer {
  const body = Buffer.concat(content);
  if (body.length < 0x80) return Buffer.concat([Buffer.from([tag, body.length]), body]);
  const size = Math.ceil(body.length.toString(16).length / 2);
  const length = Buffer.alloc(size);
  length.writeUIntBE(body.length, 0, size);
  return Buffer.concat([Buffer.from([tag, 0x80 | size]), length, body]);
}
