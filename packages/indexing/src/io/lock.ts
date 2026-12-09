import { mkdir, open, readFile, stat, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';

import { errorCode } from './fsx.ts';

/** An unreadable lock younger than this is assumed to belong to a build that is starting. */
const FRESH_UNREADABLE_LOCK_MS = 10_000;

export class BuildLockedError extends Error {
  readonly code = 'BUILD_LOCKED';
}

export interface BuildLock {
  /** True when a stale lock from a process that no longer runs was taken over. */
  readonly tookOver: { readonly pid: number } | undefined;
  release(): Promise<void>;
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to someone else.
    return errorCode(error) === 'EPERM';
  }
}

/**
 * Acquire `.yoursearch/build.lock` exclusively (ARCHITECTURE section 6.6, step 1). The file
 * records the process id. A lock held by a running process makes this build fail fast; a
 * lock whose process is gone is taken over.
 */
export async function acquireLock(path: string): Promise<BuildLock> {
  await mkdir(dirname(path), { recursive: true });
  let tookOver: { pid: number } | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const handle = await open(path, 'wx');
      try {
        await handle.writeFile(
          `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })}\n`,
        );
      } finally {
        await handle.close();
      }
      let released = false;
      return {
        tookOver,
        async release() {
          if (released) return;
          released = true;
          await unlink(path).catch(() => undefined);
        },
      };
    } catch (error) {
      if (errorCode(error) !== 'EEXIST') throw error;
    }
    let pid: number | undefined;
    try {
      const recorded = JSON.parse(await readFile(path, 'utf8')) as { pid?: unknown };
      if (typeof recorded.pid === 'number') pid = recorded.pid;
    } catch {
      // Unreadable: possibly being written right now by a build that just started.
      const age = await stat(path).then(
        (s) => Date.now() - s.mtimeMs,
        () => Infinity,
      );
      if (age < FRESH_UNREADABLE_LOCK_MS) {
        throw new BuildLockedError(`another build is starting for this project (${path})`);
      }
    }
    if (pid !== undefined && isRunning(pid)) {
      throw new BuildLockedError(
        `another build (process ${pid}) is running for this project; wait for it to finish, or delete ${path} if it is stale`,
      );
    }
    tookOver = { pid: pid ?? -1 };
    await unlink(path).catch(() => undefined);
  }
  throw new BuildLockedError(`could not acquire ${path}; another build started at the same time`);
}
