/** A miniature TUF repository for tests, whose files can be forged one at a time. */
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';

import { canonicalJson } from '../../provenance/tuf.ts';

type Role = 'root' | 'timestamp' | 'snapshot' | 'targets';
export type Fields = Record<string, unknown>;

export class TestKey {
  readonly privateKey: KeyObject;
  readonly json: { keytype: string; scheme: string; keyval: { public: string } };
  readonly id: string;
  constructor(curve = 'P-256') {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: curve });
    const pem = publicKey.export({ format: 'pem', type: 'spki' }) as string;
    this.privateKey = privateKey;
    this.json = { keytype: 'ecdsa', scheme: 'ecdsa-sha2-nistp256', keyval: { public: pem } };
    this.id = createHash('sha256').update(pem).digest('hex');
  }
}

/** A metadata file, signed by `keys`. */
export function metadataFile(signed: Fields, keys: readonly TestKey[]): string {
  const signatures = keys.map((key) => ({
    keyid: key.id,
    sig: sign('sha256', Buffer.from(canonicalJson(signed)), key.privateKey).toString('hex'),
  }));
  return JSON.stringify({ signed, signatures });
}

export class TestRepository {
  /** Three root keys, of which two must sign, and one key for the other roles. */
  readonly rootKeys: readonly TestKey[] = [new TestKey(), new TestKey(), new TestKey()];
  readonly onlineKey: TestKey = new TestKey();
  readonly root: string;
  /** What the repository serves, by file name. */
  readonly files: Record<string, string> = {};

  constructor(target: Uint8Array) {
    this.root = metadataFile(this.rootFields(1), this.rootKeys);
    const sha256 = createHash('sha256').update(target).digest('hex');
    this.serve('targets', '3.targets.json', {
      version: 3,
      targets: { 'trusted_root.json': { hashes: { sha256 }, length: target.length } },
    });
    this.serve('snapshot', '7.snapshot.json', {
      version: 7,
      meta: { 'targets.json': { version: 3 } },
    });
    this.serve('timestamp', 'timestamp.json', {
      version: 9,
      meta: { 'snapshot.json': { version: 7 } },
    });
  }

  rootFields(version: number, rootKeys = this.rootKeys, onlineKey = this.onlineKey): Fields {
    const online = { keyids: [onlineKey.id], threshold: 1 };
    return {
      _type: 'root',
      spec_version: '1.0',
      version,
      expires: '2100-01-01T00:00:00Z',
      keys: Object.fromEntries([...rootKeys, onlineKey].map((key) => [key.id, key.json])),
      roles: {
        root: { keyids: rootKeys.map((key) => key.id), threshold: 2 },
        timestamp: online,
        snapshot: online,
        targets: online,
      },
    };
  }

  /** Serve a file, by default correctly signed and not expired. */
  serve(role: Role, file: string, fields: Fields, keys: readonly TestKey[] = [this.onlineKey]) {
    this.files[file] = metadataFile(
      { _type: role, spec_version: '1.0', expires: '2100-01-01T00:00:00Z', ...fields },
      keys,
    );
  }

  readonly fetch: typeof fetch = (url) => {
    const text = this.files[(url as string).split('/').at(-1) ?? ''];
    return Promise.resolve(new Response(text ?? '', { status: text === undefined ? 404 : 200 }));
  };
}
