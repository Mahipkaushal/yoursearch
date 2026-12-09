import { randomBytes } from 'node:crypto';
import { copyFile, open, rename } from 'node:fs/promises';

/** Windows reports a file held open by another process as one of these. */
const RETRYABLE = new Set(['EPERM', 'EBUSY', 'EACCES']);
/** Bounded exponential backoff, about 2 s in total (ARCHITECTURE section 6.6). */
export const RENAME_DELAYS_MS: readonly number[] = [20, 40, 80, 160, 320, 640, 800];

export const errorCode = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null ? (error as { code?: string }).code : undefined;

export const randomName = (): string => randomBytes(8).toString('hex');

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Write a file and flush it to disk before returning. */
export async function writeDurable(path: string, data: Uint8Array | string): Promise<void> {
  const handle = await open(path, 'w');
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Copy a file and flush the copy to disk. */
export async function copyDurable(from: string, to: string): Promise<void> {
  await copyFile(from, to);
  const handle = await open(to, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export type RenameFn = (from: string, to: string) => Promise<void>;

/**
 * Rename, retrying with bounded backoff while the target is locked (Windows `EPERM`,
 * `EBUSY`, `EACCES` from open handles, antivirus, or indexers). Other errors are thrown
 * immediately; the final retryable error is thrown after the last attempt.
 */
export async function renameWithRetry(
  from: string,
  to: string,
  renameFn: RenameFn = rename,
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await renameFn(from, to);
      return;
    } catch (error) {
      const delay = RENAME_DELAYS_MS[attempt];
      if (!RETRYABLE.has(errorCode(error) ?? '') || delay === undefined) throw error;
      await sleep(delay);
    }
  }
}

/** Flush a directory entry table (POSIX). Windows cannot fsync directories; skipped there. */
export async function syncDirectory(path: string): Promise<void> {
  if (process.platform === 'win32') return;
  const handle = await open(path, 'r');
  try {
    await handle.sync();
  } catch {
    // Some file systems do not support directory fsync; visibility is still atomic.
  } finally {
    await handle.close();
  }
}
