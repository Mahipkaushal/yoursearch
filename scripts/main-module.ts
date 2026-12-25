/**
 * Whether a script is the program being run, and not a module that a test imports.
 *
 * Node.js resolves symbolic links and junctions in the location of the main module, but not in
 * `process.argv[1]`. Comparing the two without resolving both made a script that was started
 * through a link do nothing and exit with 0, which for a check looks like success.
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function isMain(moduleUrl: string): boolean {
  const entry = process.argv[1];
  return (
    entry !== undefined &&
    realpathSync.native(entry) === realpathSync.native(fileURLToPath(moduleUrl))
  );
}
