/** The check that the pinned Sigstore trusted root is still the current one. */
import { createHash, createPublicKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  assertTrustedRootCurrent,
  TRUSTED_ROOT_FILE,
  TUF_ROOT_FILE,
} from '../provenance/trusted-root.ts';
import { canonicalJson, currentTargetDigest } from '../provenance/tuf.ts';
import { metadataFile, TestKey, TestRepository, type Fields } from './helpers/tuf.ts';

const target = Buffer.from('the pinned trusted root');
const NOW = new Date('2027-01-01T00:00:00Z');

/** The message of the rejection, or 'accepted', after a change to a correct repository. */
async function outcome(change: (repository: TestRepository) => void, now = NOW): Promise<string> {
  const repository = new TestRepository(target);
  change(repository);
  try {
    await assertTrustedRootCurrent(repository.fetch, now, target, repository.root);
    return 'accepted';
  } catch (error) {
    expect(error).toMatchObject({ code: 'trust' });
    return (error as Error).message;
  }
}
const nothing = (): void => undefined;

describe("Sigstore's own metadata, recorded on 2026-12-25", () => {
  const files = JSON.parse(
    readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'tuf', 'sigstore-2026-12-25.json'),
      'utf8',
    ),
  ) as Record<string, string>;
  const recorded: typeof fetch = (url) => {
    const text = files[(url as string).replace('https://tuf-repo-cdn.sigstore.dev/', '')];
    return Promise.resolve(new Response(text ?? '', { status: text === undefined ? 404 : 200 }));
  };
  const then = new Date('2026-12-25T12:00:00Z');

  it('names the pinned trusted root, starting from the pinned metadata root', async () => {
    await expect(assertTrustedRootCurrent(recorded, then)).resolves.toBeUndefined();
    const pinned = readFileSync(TRUSTED_ROOT_FILE);
    await expect(
      currentTargetDigest('trusted_root.json', readFileSync(TUF_ROOT_FILE, 'utf8'), recorded, then),
    ).resolves.toBe(createHash('sha256').update(pinned).digest('hex'));
  });

  it('follows the real update from root 15 to root 16', async () => {
    expect(files['16.root.json']).toBe(readFileSync(TUF_ROOT_FILE, 'utf8'));
    const old = files['15.root.json'] ?? '';
    // Root 15 has expired since; only the newest root must be current.
    expect((JSON.parse(old) as { signed: Fields }).signed.expires).toBe('2026-11-20T13:58:18Z');
    await expect(assertTrustedRootCurrent(recorded, then, undefined, old)).resolves.toBeUndefined();
  });

  it('is rejected a week later, when the timestamp has expired', async () => {
    await expect(
      assertTrustedRootCurrent(recorded, new Date('2027-01-02T00:00:00Z')),
    ).rejects.toThrow(/timestamp expired at 2027-01-01T13:19:44Z/);
  });

  it('is rejected after any change to what was signed', async () => {
    for (const [file, from, to, role] of [
      ['timestamp.json', '2027-01-01T', '2037-01-01T', 'timestamp'],
      ['166.snapshot.json', '2036-10-04T', '2037-10-04T', 'snapshot'],
      ['14.targets.json', '6494e21e', '00000000', 'targets'],
    ] as const) {
      const text = files[file] ?? '';
      expect(text).toContain(from);
      const changed: typeof fetch = (url) =>
        (url as string).endsWith(`/${file}`)
          ? Promise.resolve(new Response(text.replace(from, to)))
          : recorded(url);
      await expect(assertTrustedRootCurrent(changed, then), file).rejects.toThrow(
        new RegExp(`${role}: 0 valid signatures`),
      );
    }
  });
});

describe('the pinned trusted root', () => {
  it('is accepted while the repository names it', async () => {
    expect(await outcome(nothing)).toBe('accepted');
  });

  it('is rejected when the repository names another one', async () => {
    const message = await outcome((repository) => {
      repository.serve('targets', '3.targets.json', {
        version: 3,
        targets: { 'trusted_root.json': { hashes: { sha256: 'ab'.repeat(32) } } },
      });
    });
    expect(message).toMatch(/^trust: Sigstore now serves another trusted root \(abab/);
  });

  it('is rejected when the repository cannot answer', async () => {
    const { root } = new TestRepository(target);
    const answers: Array<() => Promise<Response>> = [
      () => Promise.reject(new TypeError('fetch failed')),
      () => Promise.resolve(new Response('', { status: 500 })),
      () => Promise.resolve(new Response('', { status: 404 })),
      () => Promise.resolve(new Response('<html>')),
      () => Promise.resolve(Response.json({ signed: {} })),
    ];
    for (const answer of answers) {
      await expect(assertTrustedRootCurrent(answer, NOW, target, root)).rejects.toMatchObject({
        code: 'trust',
      });
    }
  });
});

describe('the repository', () => {
  it('may lack a newer metadata root, but must be able to say so', async () => {
    // Any other answer than "not found" could hide a root that revokes a key.
    const { fetch: answer, root, files } = new TestRepository(target);
    const failing =
      (file: string, status: number): typeof fetch =>
      (url) =>
        (url as string).endsWith(`/${file}`)
          ? Promise.resolve(new Response(files[file] ?? '', { status }))
          : answer(url);
    const check = (fetcher: typeof fetch): Promise<void> =>
      assertTrustedRootCurrent(fetcher, NOW, target, root);
    await expect(check(failing('2.root.json', 404))).resolves.toBeUndefined();
    for (const status of [403, 500, 503]) {
      const message = new RegExp(`2\\.root\\.json: HTTP ${String(status)}`);
      await expect(check(failing('2.root.json', status))).rejects.toThrow(message);
    }
    for (const file of Object.keys(files)) {
      await expect(check(failing(file, 404)), file).rejects.toThrow(/not found/);
      await expect(check(failing(file, 500)), file).rejects.toThrow(/HTTP 500/);
    }
  });

  it('must start from a pinned root that signed itself', async () => {
    const repository = new TestRepository(target);
    const unsigned = metadataFile(repository.rootFields(1), repository.rootKeys.slice(0, 1));
    const check = assertTrustedRootCurrent(repository.fetch, NOW, target, unsigned);
    await expect(check).rejects.toThrow(/root: 1 valid signatures, 2 needed/);
  });
});

describe('repository metadata', () => {
  const timestamp: Fields = { version: 9, meta: { 'snapshot.json': { version: 7 } } };
  const snapshot: Fields = { version: 7, meta: { 'targets.json': { version: 3 } } };

  it('is rejected when it has expired or has no readable date', async () => {
    const past = '2026-12-31T23:59:59Z';
    expect(
      await outcome((r) => {
        r.serve('timestamp', 'timestamp.json', { ...timestamp, expires: past });
      }),
    ).toMatch(/timestamp expired/);
    expect(
      await outcome((r) => {
        r.serve('snapshot', '7.snapshot.json', { ...snapshot, expires: past });
      }),
    ).toMatch(/snapshot expired/);
    expect(
      await outcome((r) => {
        r.serve('targets', '3.targets.json', { version: 3, targets: {}, expires: past });
      }),
    ).toMatch(/targets expired/);
    expect(
      await outcome((r) => {
        r.files['2.root.json'] = metadataFile({ ...r.rootFields(2), expires: past }, r.rootKeys);
      }),
    ).toMatch(/root expired/);
    for (const expires of [
      null,
      'never',
      '2100-13-01T00:00:00Z',
      '2100-02-30T00:00:00Z',
      '2100-01-01T24:00:00Z',
      '2100-01-01',
      4102444800,
      '2027-01-01T00:00:00Z', // exactly now
    ]) {
      const message = await outcome((r) => {
        r.serve('timestamp', 'timestamp.json', { ...timestamp, expires });
      });
      expect(message, String(expires)).toMatch(/timestamp expired/);
    }
  });

  it('is rejected in another version of the specification', async () => {
    for (const spec_version of [undefined, '2.0', '10.0']) {
      const message = await outcome((r) => {
        r.serve('timestamp', 'timestamp.json', {
          ...timestamp,
          spec_version: spec_version ?? null,
        });
      });
      expect(message).toMatch(/unsupported specification version/);
    }
  });

  it('is rejected without a signature by a key of its role', async () => {
    const stranger = new TestKey();
    const roles = [
      ['timestamp', 'timestamp.json', timestamp],
      ['snapshot', '7.snapshot.json', snapshot],
      ['targets', '3.targets.json', { version: 3, targets: {} }],
    ] as const;
    for (const [role, file, fields] of roles) {
      const needed = new RegExp(`${role}: 0 valid signatures, 1 needed`);
      const signedBy = (keys: (r: TestRepository) => readonly TestKey[]): Promise<string> =>
        outcome((r) => {
          r.serve(role, file, fields, keys(r));
        });
      expect(await signedBy(() => []), 'unsigned').toMatch(needed);
      expect(await signedBy(() => [stranger]), 'an unknown key').toMatch(needed);
      expect(await signedBy((r) => r.rootKeys), 'keys of another role').toMatch(needed);
      const forged = await outcome((r) => {
        // The right key id over another key's signature.
        const signed = { _type: role, spec_version: '1.0', ...fields };
        const file_ = JSON.parse(metadataFile(signed, [stranger])) as {
          signatures: Array<{ keyid: string }>;
        };
        for (const signature of file_.signatures) signature.keyid = r.onlineKey.id;
        r.files[file] = JSON.stringify(file_);
      });
      expect(forged).toMatch(needed);
    }
  });

  it('must be the file and the version that its parent names', async () => {
    expect(
      await outcome((r) => {
        r.serve('snapshot', '7.snapshot.json', { ...snapshot, version: 6 });
      }),
    ).toMatch(/7\.snapshot\.json has version 6/);
    // A correctly signed file of another role, which the same key signs.
    expect(
      await outcome((r) => {
        r.files['timestamp.json'] = r.files['7.snapshot.json'] ?? '';
      }),
    ).toMatch(/the timestamp file has type snapshot/);
    const withDigest = (sha256: (text: string) => string) => (r: TestRepository) => {
      const text = r.files['7.snapshot.json'] ?? '';
      const hashes = { sha256: sha256(text) };
      r.serve('timestamp', 'timestamp.json', {
        ...timestamp,
        meta: { 'snapshot.json': { version: 7, hashes } },
      });
    };
    const digest = (text: string): string => createHash('sha256').update(text).digest('hex');
    expect(await outcome(withDigest(digest))).toBe('accepted');
    expect(await outcome(withDigest(() => 'ab'.repeat(32)))).toMatch(/has another digest/);
    expect(
      await outcome((r) => {
        r.serve('targets', '3.targets.json', { version: 3, targets: {} });
      }),
    ).toMatch(/trusted_root\.json is not an object/);
  });

  it('must have versions that are whole numbers, and a digest', async () => {
    for (const version of ['9', 0, -1, 1.5, 2 ** 53, null]) {
      const message = await outcome((r) => {
        r.files['timestamp.json'] = JSON.stringify({
          signed: { _type: 'timestamp', spec_version: '1.0', version },
          signatures: [],
        });
      });
      expect(message, String(version)).toMatch(/the version of timestamp is not a positive/);
    }
    expect(
      await outcome((r) => {
        r.serve('targets', '3.targets.json', {
          version: 3,
          targets: { 'trusted_root.json': { hashes: { sha512: 'ab' } } },
        });
      }),
    ).toMatch(/no SHA-256 for trusted_root\.json/);
  });
});

describe('updates of the metadata root', () => {
  const next = [new TestKey(), new TestKey(), new TestKey()];

  it('are followed when the old and the new keys signed them', async () => {
    const online = new TestKey();
    const message = await outcome((r) => {
      const fields = r.rootFields(2, next, online);
      r.files['2.root.json'] = metadataFile(fields, [...r.rootKeys, ...next]);
      const third = { ...r.rootFields(3, next, online) };
      r.files['3.root.json'] = metadataFile(third, next);
      r.serve('timestamp', 'timestamp.json', timestampOf(r), [online]);
      r.serve('snapshot', '7.snapshot.json', snapshotOf(r), [online]);
      r.serve('targets', '3.targets.json', targetsOf(r), [online]);
    });
    expect(message).toBe('accepted');
    // After the update the replaced key no longer counts.
    const revoked = await outcome((r) => {
      const fields = r.rootFields(2, next, online);
      r.files['2.root.json'] = metadataFile(fields, [...r.rootKeys, ...next]);
    });
    expect(revoked).toMatch(/timestamp: 0 valid signatures/);
  });

  it('are rejected without a threshold of the old keys and of the new ones', async () => {
    const update = (keys: (r: TestRepository) => readonly TestKey[]): Promise<string> =>
      outcome((r) => {
        r.files['2.root.json'] = metadataFile(r.rootFields(2, next), keys(r));
      });
    expect(await update((r) => [...r.rootKeys.slice(0, 2), ...next.slice(0, 2)])).toBe('accepted');
    const few = /root: 1 valid signatures, 2 needed/;
    expect(await update((r) => [...r.rootKeys.slice(0, 1), ...next])).toMatch(few);
    expect(await update((r) => [...r.rootKeys, ...next.slice(0, 1)])).toMatch(few);
    expect(await update(() => next)).toMatch(/root: 0 valid signatures/);
  });

  it('count each key once', async () => {
    const same = await outcome((r) => {
      const [key] = r.rootKeys;
      if (key === undefined) throw new Error('no key');
      r.files['2.root.json'] = metadataFile(r.rootFields(2), [key, key]);
    });
    expect(same).toMatch(/root: 1 valid signatures, 2 needed/);
    // One key under two ids.
    const alias = await outcome((r) => {
      const [key] = r.rootKeys;
      if (key === undefined) throw new Error('no key');
      const twin = Object.assign(Object.create(TestKey.prototype) as TestKey, key, { id: 'twin' });
      const fields = r.rootFields(2, [key, twin]);
      r.files['2.root.json'] = metadataFile(fields, [...r.rootKeys, twin]);
    });
    expect(alias).toMatch(/root: 1 valid signatures, 2 needed/);
    // One key in two encodings: the compressed point is another text for the same key.
    const compressed = await outcome((r) => {
      const [key] = r.rootKeys;
      if (key === undefined) throw new Error('no key');
      const der = createPublicKey(key.json.keyval.public).export({ format: 'der', type: 'spki' });
      const point = Buffer.concat([
        Buffer.from('3039301306072a8648ce3d020106082a8648ce3d030107032200', 'hex'),
        Buffer.from([2 + (der.readUInt8(der.length - 1) & 1)]),
        der.subarray(der.length - 64, der.length - 32),
      ]);
      const pem = `-----BEGIN PUBLIC KEY-----\n${point.toString('base64')}\n-----END PUBLIC KEY-----\n`;
      const twin = Object.assign(Object.create(TestKey.prototype) as TestKey, key, {
        id: 'twin',
        json: { ...key.json, keyval: { public: pem } },
      });
      const fields = r.rootFields(2, [key, twin]);
      r.files['2.root.json'] = metadataFile(fields, [...r.rootKeys, twin]);
    });
    expect(compressed).toMatch(/root: 1 valid signatures, 2 needed/);
  });

  it('are rejected with another version, a threshold of zero, or without an end', async () => {
    expect(
      await outcome((r) => {
        r.files['2.root.json'] = metadataFile(r.rootFields(3), r.rootKeys);
      }),
    ).toMatch(/root 2 is another one/);
    expect(
      await outcome((r) => {
        const fields = r.rootFields(2) as { roles: Record<string, Fields> };
        fields.roles.timestamp = { keyids: [], threshold: 0 };
        r.files['2.root.json'] = metadataFile(fields, r.rootKeys);
      }),
    ).toMatch(/threshold of timestamp is not a positive integer/);
    expect(
      await outcome((r) => {
        for (let version = 2; version < 40; version++) {
          r.files[`${String(version)}.root.json`] = metadataFile(r.rootFields(version), r.rootKeys);
        }
      }),
    ).toMatch(/too many root updates/);
  });

  it('accept no key with another signature scheme, and none that is only named', async () => {
    const online = new TestKey();
    const withKeys = (change: (keys: Record<string, unknown>) => void): Promise<string> =>
      outcome((r) => {
        const fields = r.rootFields(2, r.rootKeys, online) as { keys: Record<string, unknown> };
        change(fields.keys);
        r.files['2.root.json'] = metadataFile(fields, r.rootKeys);
        r.serve('timestamp', 'timestamp.json', timestampOf(r), [online]);
      });
    const none = /timestamp: 0 valid signatures/;
    expect(
      await withKeys((keys) => (keys[online.id] = { ...online.json, scheme: 'ed25519' })),
    ).toMatch(none);
    expect(await withKeys((keys) => Reflect.deleteProperty(keys, online.id))).toMatch(none);
  });

  it('accept no key of another kind', async () => {
    const other = new TestKey('P-384');
    const message = await outcome((r) => {
      r.files['2.root.json'] = metadataFile(r.rootFields(2, r.rootKeys, other), r.rootKeys);
      r.serve('timestamp', 'timestamp.json', timestampOf(r), [other]);
    });
    expect(message).toMatch(/timestamp: 0 valid signatures/);
  });

  const fieldsOf = (r: TestRepository, file: string): Fields =>
    (JSON.parse(r.files[file] ?? '') as { signed: Fields }).signed;
  const timestampOf = (r: TestRepository): Fields => fieldsOf(r, 'timestamp.json');
  const snapshotOf = (r: TestRepository): Fields => fieldsOf(r, '7.snapshot.json');
  const targetsOf = (r: TestRepository): Fields => fieldsOf(r, '3.targets.json');
});

describe('canonical JSON', () => {
  it('sorts keys and escapes only quotes and backslashes', () => {
    expect(canonicalJson({ b: [1, true, null], a: { d: 'x\ny', c: '"\\' } })).toBe(
      '{"a":{"c":"\\"\\\\","d":"x\ny"},"b":[1,true,null]}',
    );
    for (const value of [1.5, undefined, Number.NaN]) {
      expect(() => canonicalJson({ value })).toThrow(/not an object/);
    }
  });
});
