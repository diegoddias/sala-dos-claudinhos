// Sobe o servidor (com --watch) e o Vite juntos. Ctrl+C encerra os dois.
import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const procs = [
  spawn(process.execPath, ['--watch', 'server/index.ts'], { stdio: 'inherit' }),
  spawn(isWin ? 'npx.cmd' : 'npx', ['vite'], { stdio: 'inherit', shell: isWin }),
];
const stop = () => {
  for (const p of procs) p.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', (code) => code && stop());
console.log('[dev] sala em http://127.0.0.1:5177 (Vite) com a API em http://127.0.0.1:4777');
