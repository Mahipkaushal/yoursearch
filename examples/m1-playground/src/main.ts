/**
 * YourSearch M1 playground: an interactive terminal prompt over @yoursearch/core.
 *
 *   pnpm playground            interactive prompt
 *   pnpm playground --demo     run the sample inputs and exit
 *   pnpm playground --no-color plain output (also NO_COLOR=1, or any pipe)
 *
 * Uses only the public API of @yoursearch/core. Type /help at the prompt.
 */
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';

import { sampleDocuments } from './corpus.ts';
import { loadPlayground } from './load.ts';
import { createSession } from './session.ts';

const { values } = parseArgs({
  options: {
    demo: { type: 'boolean', default: false },
    'no-color': { type: 'boolean', default: false },
  },
});

const session = createSession(loadPlayground(sampleDocuments, { filters: ['type', 'tags'] }), {
  color:
    process.stdout.isTTY &&
    !values['no-color'] &&
    process.env.NO_COLOR === undefined &&
    process.env.TERM !== 'dumb',
});

// Exit quietly when the reader goes away (for example `pnpm playground --demo | head`).
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(0);
  throw error;
});

console.log(session.banner());

if (values.demo) {
  console.log(`\n${await session.demo()}`);
} else {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  rl.on('SIGINT', () => {
    rl.close();
  });
  rl.setPrompt(session.prompt());
  rl.prompt();
  // Lines are handled one at a time, so piped input (a file of queries) works too.
  for await (const line of rl) {
    const output = await session.run(line);
    if (output === null) break;
    if (output.length > 0) console.log(`${output}\n`);
    rl.setPrompt(session.prompt());
    rl.prompt();
  }
  rl.close();
  console.log('Bye.');
}
