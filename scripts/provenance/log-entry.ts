/**
 * Entries of the Sigstore transparency log (Rekor): reading one from the log's API or from a
 * Sigstore bundle, and proving that the log recorded it.
 *
 * Three independent signatures or hashes are checked: the log's signed entry timestamp (which
 * makes the signing time trustworthy), the log's signature on a checkpoint, and the Merkle
 * inclusion proof (RFC 6962) that connects the entry to that checkpoint.
 */
import { createHash, verify } from 'node:crypto';

import { during } from './certificate.ts';
import { ProvenanceError } from './error.ts';
import type { TrustedLog } from './trusted-root.ts';

export interface LogEntry {
  /** The canonical entry, exactly as the log hashed it. */
  readonly body: Buffer;
  /** When the log accepted the entry, in seconds since the epoch. */
  readonly integratedTime: number;
  readonly logId: string;
  readonly logIndex: number;
  readonly signedEntryTimestamp: Buffer;
  readonly proof: {
    /** Position in the current tree, which differs from the global `logIndex`. */
    readonly index: number;
    readonly treeSize: number;
    readonly rootHash: Buffer;
    readonly hashes: readonly Buffer[];
    readonly checkpoint: string;
  };
}

const LOG_API = 'https://rekor.sigstore.dev/api/v1/log/entries';

type Json = Readonly<Record<string, unknown>>;

function object(value: unknown, name: string): Json {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ProvenanceError('entry', `${name} is missing`);
  }
  return value as Json;
}
function text(value: unknown, name: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new ProvenanceError('entry', `${name} is missing`);
  }
  return value;
}
/** A non-negative integer, as a JSON number or (in bundles) a decimal string. */
function count(value: unknown, name: string): number {
  const number =
    typeof value === 'string' && /^(?:0|[1-9]\d*)$/.test(value) ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 0) {
    throw new ProvenanceError('entry', `${name} is missing`);
  }
  return number;
}
function hashes(value: unknown, encoding: 'hex' | 'base64'): Buffer[] {
  if (!Array.isArray(value)) throw new ProvenanceError('entry', 'inclusion proof is missing');
  return value.map((item) => Buffer.from(text(item, 'inclusion proof hash'), encoding));
}

/** Read the answer of the log's API for one index. */
export function parseLogResponse(json: unknown, logIndex: number): LogEntry {
  const entries = Object.values(object(json, 'log entry'));
  if (entries.length !== 1) throw new ProvenanceError('entry', 'expected exactly one log entry');
  const entry = object(entries[0], 'log entry');
  const verification = object(entry.verification, 'verification data');
  const proof = object(verification.inclusionProof, 'inclusion proof');
  if (count(entry.logIndex, 'log index') !== logIndex) {
    throw new ProvenanceError(
      'entry',
      `the log answered with another entry than ${String(logIndex)}`,
    );
  }
  return {
    body: Buffer.from(text(entry.body, 'entry body'), 'base64'),
    integratedTime: count(entry.integratedTime, 'integrated time'),
    logId: text(entry.logID, 'log id'),
    logIndex,
    signedEntryTimestamp: Buffer.from(
      text(verification.signedEntryTimestamp, 'signed entry timestamp'),
      'base64',
    ),
    proof: {
      index: count(proof.logIndex, 'inclusion proof index'),
      treeSize: count(proof.treeSize, 'inclusion proof tree size'),
      rootHash: Buffer.from(text(proof.rootHash, 'inclusion proof root'), 'hex'),
      hashes: hashes(proof.hashes, 'hex'),
      checkpoint: text(proof.checkpoint, 'checkpoint'),
    },
  };
}

/** Read the `tlogEntries` item of a Sigstore bundle. */
export function parseBundleLogEntry(json: unknown): LogEntry {
  const entry = object(json, 'log entry');
  const proof = object(entry.inclusionProof, 'inclusion proof');
  return {
    body: Buffer.from(text(entry.canonicalizedBody, 'entry body'), 'base64'),
    integratedTime: count(entry.integratedTime, 'integrated time'),
    logId: Buffer.from(text(object(entry.logId, 'log id').keyId, 'log id'), 'base64').toString(
      'hex',
    ),
    logIndex: count(entry.logIndex, 'log index'),
    signedEntryTimestamp: Buffer.from(
      text(
        object(entry.inclusionPromise, 'signed entry timestamp').signedEntryTimestamp,
        'signed entry timestamp',
      ),
      'base64',
    ),
    proof: {
      index: count(proof.logIndex, 'inclusion proof index'),
      treeSize: count(proof.treeSize, 'inclusion proof tree size'),
      rootHash: Buffer.from(text(proof.rootHash, 'inclusion proof root'), 'base64'),
      hashes: hashes(proof.hashes, 'base64'),
      checkpoint: text(object(proof.checkpoint, 'checkpoint').envelope, 'checkpoint'),
    },
  };
}

/** Fetch one entry by its global index. A missing entry or an unreachable log is a rejection. */
export async function fetchLogEntry(
  logIndex: number,
  fetcher: typeof fetch = fetch,
): Promise<LogEntry> {
  let json: unknown;
  try {
    const response = await fetcher(`${LOG_API}?logIndex=${String(logIndex)}`, {
      headers: { accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
    json = await response.json();
  } catch (error) {
    throw new ProvenanceError(
      'entry',
      `cannot read entry ${String(logIndex)} from the transparency log: ${(error as Error).message}`,
      { cause: error },
    );
  }
  return parseLogResponse(json, logIndex);
}

const sha256 = (...parts: readonly Uint8Array[]): Buffer => {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part);
  return hash.digest();
};
const LEAF = Buffer.from([0]);
const NODE = Buffer.from([1]);

/** The Merkle root that an inclusion proof leads to (RFC 6962 section 2.1.1). */
export function inclusionRoot(
  body: Buffer,
  index: number,
  treeSize: number,
  proof: readonly Buffer[],
): Buffer {
  if (index >= treeSize) throw new ProvenanceError('log', 'inclusion proof index out of range');
  let node = BigInt(index);
  let last = BigInt(treeSize) - 1n;
  let hash = sha256(LEAF, body);
  for (const sibling of proof) {
    if (sibling.length !== 32) throw new ProvenanceError('log', 'malformed inclusion proof');
    if (last === 0n) throw new ProvenanceError('log', 'inclusion proof is too long');
    if ((node & 1n) === 1n || node === last) {
      hash = sha256(NODE, sibling, hash);
      // A node without a right sibling moves up unchanged until it is a right child.
      while ((node & 1n) === 0n && node !== 0n) {
        node >>= 1n;
        last >>= 1n;
      }
    } else {
      hash = sha256(NODE, hash, sibling);
    }
    node >>= 1n;
    last >>= 1n;
  }
  if (last !== 0n) throw new ProvenanceError('log', 'inclusion proof is too short');
  return hash;
}

const EM_DASH = String.fromCodePoint(0x2014);

/** Verify the log's signature on a checkpoint and return the tree it commits to. */
function verifyCheckpoint(checkpoint: string, log: TrustedLog): { size: number; root: Buffer } {
  const split = checkpoint.indexOf('\n\n');
  if (split === -1) throw new ProvenanceError('log', 'malformed checkpoint');
  const note = checkpoint.slice(0, split + 1);
  const signed = checkpoint
    .slice(split + 2)
    .split('\n')
    .some((line) => {
      const [dash, name, value, ...extra] = line.split(' ');
      if (dash !== EM_DASH || name !== log.host || value === undefined || extra.length > 0) {
        return false;
      }
      // Four bytes that name the key, then the signature.
      const bytes = Buffer.from(value, 'base64');
      return (
        bytes.subarray(0, 4).toString('hex') === log.logId.slice(0, 8) &&
        verify('sha256', Buffer.from(note, 'utf8'), log.publicKey, bytes.subarray(4))
      );
    });
  if (!signed) throw new ProvenanceError('log', 'the checkpoint is not signed by the trusted log');
  const [origin, size, root] = note.split('\n');
  if (!(origin ?? '').startsWith(`${log.host} - `) || !/^[1-9]\d*$/.test(size ?? '')) {
    throw new ProvenanceError('log', 'malformed checkpoint');
  }
  return { size: Number(size), root: Buffer.from(root ?? '', 'base64') };
}

/** Prove that a trusted log recorded the entry. Returns the signing time the log attests. */
export function verifyLogEntry(entry: LogEntry, logs: readonly TrustedLog[]): Date {
  const time = new Date(entry.integratedTime * 1000);
  const log = logs.find((item) => item.logId === entry.logId && during(item.validFor, time));
  if (log === undefined) throw new ProvenanceError('log', `log ${entry.logId} is not trusted`);

  // The log signs the canonical JSON of these four members, in this (sorted) order.
  const promise = JSON.stringify({
    body: entry.body.toString('base64'),
    integratedTime: entry.integratedTime,
    logID: entry.logId,
    logIndex: entry.logIndex,
  });
  if (!verify('sha256', Buffer.from(promise), log.publicKey, entry.signedEntryTimestamp)) {
    throw new ProvenanceError('log', 'the signed entry timestamp is invalid');
  }

  const { index, treeSize, rootHash, hashes: siblings, checkpoint } = entry.proof;
  const tree = verifyCheckpoint(checkpoint, log);
  if (tree.size !== treeSize || !tree.root.equals(rootHash)) {
    throw new ProvenanceError('log', 'the inclusion proof and the checkpoint name different trees');
  }
  if (!inclusionRoot(entry.body, index, treeSize, siblings).equals(tree.root)) {
    throw new ProvenanceError('log', 'the inclusion proof does not lead to the checkpoint');
  }
  return time;
}
