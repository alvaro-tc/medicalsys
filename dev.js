// Levanta backend (3000, con --watch) y Vite (5173, proxy /api → 3000). Ctrl+C detiene ambos.
import { spawn } from 'node:child_process';
const run = (name, args, cwd) => {
  const p = spawn('npm', args, { cwd, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const out = d => process.stdout.write(d.toString().replace(/^(?=.)/gm, `[${name}] `));
  p.stdout.on('data', out); p.stderr.on('data', out);
  return p;
};
const procs = [run('api', ['run', 'dev'], 'backend'), run('web', ['run', 'dev'], 'frontend')];
process.on('SIGINT', () => { procs.forEach(p => p.kill()); process.exit(); });
