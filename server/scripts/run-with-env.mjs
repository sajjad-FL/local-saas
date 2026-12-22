// Dev helper for .claude/launch.json: run a command with extra environment variables, e.g.
//   node server/scripts/run-with-env.mjs MONGO_URL=mongodb://127.0.0.1:27017/test PORT=4100 -- npm --prefix server run dev
// Variables set here win over the ones in .env files (dotenv never overwrites what is already set).
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
const split = args.indexOf('--');
if (split < 1 || split === args.length - 1) {
  console.error('usage: run-with-env.mjs NAME=value ... -- command args...');
  process.exit(2);
}
const env = { ...process.env };
for (const pair of args.slice(0, split)) {
  const i = pair.indexOf('=');
  if (i > 0) env[pair.slice(0, i)] = pair.slice(i + 1);
}
const [cmd, ...rest] = args.slice(split + 1);
const child = spawn(cmd, rest, { env, stdio: 'inherit', shell: process.platform === 'win32' });
child.on('exit', (code, signal) => process.exit(signal ? 1 : code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
