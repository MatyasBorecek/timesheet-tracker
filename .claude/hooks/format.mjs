// PostToolUse hook: format the file Claude just edited. Never blocks (always exits 0).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

let input = '';
process.stdin.on('data', (c) => (input += c));
process.stdin.on('end', () => {
  try {
    const data = JSON.parse(input || '{}');
    const file = data?.tool_input?.file_path;
    if (!file || !existsSync(file)) return;
    const norm = file.replace(/\\/g, '/');
    if (norm.includes('/generated/') || norm.endsWith('.g.dart')) return;
    const ext = path.extname(file);
    const opts = { stdio: 'ignore', timeout: 20000, shell: process.platform === 'win32' };
    if (ext === '.dart') {
      execFileSync('dart', ['format', file], opts);
    } else if (['.ts', '.html', '.scss', '.css', '.json'].includes(ext) && norm.includes('/apps/web/')) {
      const webRoot = norm.slice(0, norm.indexOf('/apps/web/') + '/apps/web/'.length);
      if (existsSync(path.join(webRoot, 'node_modules', '.bin'))) {
        execFileSync('npx', ['--no-install', 'prettier', '--write', file], { ...opts, cwd: webRoot });
      }
    }
  } catch {
    /* formatting is best-effort */
  }
  process.exit(0);
});
