/**
 * The part of a TUF client (The Update Framework, specification 1.0) that answers one question:
 * which digest does Sigstore's repository give for a file today?
 *
 * Trust starts at the pinned `tuf-root.json`. Newer root files are followed one version at a
 * time, each signed by a threshold of the keys before it and of its own. The timestamp,
 * snapshot, and targets files must be signed by the roles the root names, and none may have
 * expired. So whoever controls the download server, but not Sigstore's keys, can only withhold
 * an update until the signed timestamp expires, which is about a week.
 *
 * Limits: no state is kept between runs, so an older file that has not expired yet cannot be
 * recognized; and delegated targets are not supported.
 */
import { createHash, createPublicKey, verify, type KeyObject } from 'node:crypto';

const REPOSITORY = 'https://tuf-repo-cdn.sigstore.dev';
/** More root versions than this in one update mean that the pinned one is far out of date. */
const MAX_ROOT_UPDATES = 32;

type Json = Readonly<Record<string, unknown>>;
type Role = 'root' | 'timestamp' | 'snapshot' | 'targets';

interface Metadata {
  readonly signed: Json;
  readonly signatures: readonly Json[];
}

function object(value: unknown, name: string): Json {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${name} is not an object`);
  }
  return value as Json;
}
function list(value: unknown, name: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error(`${name} is not a list`);
  return value;
}
function positive(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} is not a positive integer`);
  }
  return value;
}

/** Canonical JSON as TUF signs it: sorted keys, no space, and only `"` and `\` escaped. */
export function canonicalJson(value: unknown): string {
  if (typeof value === 'string') return `"${value.replace(/["\\]/g, '\\$&')}"`;
  if (value === null || typeof value === 'boolean' || Number.isSafeInteger(value)) {
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const members = object(value, 'metadata value');
  const text = Object.keys(members)
    .sort()
    .map((key) => `${canonicalJson(key)}:${canonicalJson(members[key])}`);
  return `{${text.join(',')}}`;
}

/** Parse a metadata file of the given role. Its signatures are not checked here. */
function parseMetadata(text: string, role: Role): Metadata {
  const file = object(JSON.parse(text), `${role} file`);
  const signed = object(file.signed, `${role} metadata`);
  if (signed._type !== role) throw new Error(`the ${role} file has type ${String(signed._type)}`);
  if (typeof signed.spec_version !== 'string' || !signed.spec_version.startsWith('1.')) {
    throw new Error(`the ${role} file has an unsupported specification version`);
  }
  positive(signed.version, `the version of ${role}`);
  const signatures = list(file.signatures, `signatures of ${role}`);
  return { signed, signatures: signatures.map((item) => object(item, 'signature')) };
}

/** The only key type that Sigstore's repository uses: ECDSA on P-256 with SHA-256. */
function publicKey(value: unknown): KeyObject | undefined {
  const { scheme, keyval } = object(value, 'key');
  const pem = object(keyval, 'key value').public;
  if (scheme !== 'ecdsa-sha2-nistp256' || typeof pem !== 'string') return undefined;
  const key = createPublicKey(pem);
  return key.asymmetricKeyDetails?.namedCurve === 'prime256v1' ? key : undefined;
}

/** Require signatures by a threshold of the different keys that `root` gives to `role`. */
function verifySignatures(metadata: Metadata, root: Metadata, role: Role): void {
  const { keyids, threshold } = object(
    object(root.signed.roles, 'roles of the root')[role],
    `role ${role}`,
  );
  const allowed = list(keyids, `keys of ${role}`);
  const needed = positive(threshold, `threshold of ${role}`);
  const keys = object(root.signed.keys, 'keys of the root');
  const bytes = Buffer.from(canonicalJson(metadata.signed), 'utf8');
  // Counted by the point on the curve, not by id: a key listed twice is still one signer.
  const signers = new Set<string>();
  for (const { keyid, sig } of metadata.signatures) {
    if (typeof keyid !== 'string' || typeof sig !== 'string' || !allowed.includes(keyid)) continue;
    const key = Object.hasOwn(keys, keyid) ? publicKey(keys[keyid]) : undefined;
    if (key !== undefined && verify('sha256', bytes, key, Buffer.from(sig, 'hex'))) {
      const { x, y } = key.export({ format: 'jwk' });
      signers.add(`${String(x)} ${String(y)}`);
    }
  }
  if (signers.size < needed) {
    throw new Error(`${role}: ${String(signers.size)} valid signatures, ${String(needed)} needed`);
  }
}

function verifyNotExpired({ signed }: Metadata, role: Role, now: Date): void {
  const text = signed.expires;
  const expires = new Date(typeof text === 'string' ? text : Number.NaN);
  // Whole seconds in UTC. A date that cannot be read or does not exist counts as expired.
  const exists =
    !Number.isNaN(expires.getTime()) && expires.toISOString().replace('.000Z', 'Z') === text;
  if (!exists || expires <= now) throw new Error(`${role} expired at ${String(text)}`);
}

/** The SHA-256 that the repository gives for `target`, after verifying all of its metadata. */
export async function currentTargetDigest(
  target: string,
  pinnedRoot: string,
  fetcher: typeof fetch = fetch,
  now: Date = new Date(),
): Promise<string> {
  /** The text of a file, or undefined when the repository does not have it. */
  const read = async (file: string): Promise<string | undefined> => {
    const response = await fetcher(`${REPOSITORY}/${file}`, {
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`${file}: HTTP ${String(response.status)}`);
    return response.text();
  };

  let root = parseMetadata(pinnedRoot, 'root');
  verifySignatures(root, root, 'root');
  for (let updates = 0; ; updates++) {
    const version = positive(root.signed.version, 'the version of root') + 1;
    const text = await read(`${String(version)}.root.json`);
    if (text === undefined) break;
    if (updates === MAX_ROOT_UPDATES) throw new Error('too many root updates');
    const next = parseMetadata(text, 'root');
    if (next.signed.version !== version) throw new Error(`root ${String(version)} is another one`);
    verifySignatures(next, root, 'root');
    verifySignatures(next, next, 'root');
    root = next;
  }
  verifyNotExpired(root, 'root', now);

  /** Read the file of `role`; `parent` names its version, and its digest when it has one. */
  const load = async (role: Role, parent?: Metadata): Promise<Metadata> => {
    let name = `${role}.json`;
    let sha256: unknown;
    let version: number | undefined;
    if (parent !== undefined) {
      const meta = object(object(parent.signed.meta, 'meta')[name], `meta of ${name}`);
      version = positive(meta.version, `the version of ${name}`);
      if (meta.hashes !== undefined) sha256 = object(meta.hashes, 'hashes').sha256;
      name = `${String(version)}.${name}`;
    }
    const text = await read(name);
    if (text === undefined) throw new Error(`${name}: not found`);
    if (sha256 !== undefined && createHash('sha256').update(text).digest('hex') !== sha256) {
      throw new Error(`${name} has another digest than the repository recorded`);
    }
    const metadata = parseMetadata(text, role);
    if (version !== undefined && metadata.signed.version !== version) {
      throw new Error(`${name} has version ${String(metadata.signed.version)}`);
    }
    verifySignatures(metadata, root, role);
    verifyNotExpired(metadata, role, now);
    return metadata;
  };
  const timestamp = await load('timestamp');
  const snapshot = await load('snapshot', timestamp);
  const targets = await load('targets', snapshot);
  const entry = object(object(targets.signed.targets, 'targets')[target], target);
  const digest = object(entry.hashes, `hashes of ${target}`).sha256;
  if (typeof digest !== 'string') throw new Error(`no SHA-256 for ${target}`);
  return digest;
}
