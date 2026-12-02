import { spawn, execSync } from 'node:child_process';

const SCRAPER_PORT = process.env.SCRAPER_PORT || '4100';

/**
 * A scraper left over from a previous run would keep serving stale code on
 * the same port, so the new one would silently exit. Clear the port first.
 */
try {
  const stale = execSync(`lsof -ti tcp:${SCRAPER_PORT}`, {
    stdio: ['ignore', 'pipe', 'ignore'],
  })
    .toString()
    .trim();
  if (stale) {
    for (const pid of stale.split(/\s+/)) {
      try {
        process.kill(Number(pid), 'SIGTERM');
      } catch {
        // already gone
      }
    }
  }
} catch {
  // nothing listening, which is the normal case
}

const scraper = spawn('bun', ['run', 'server/scraper.ts'], {
  stdio: 'inherit',
  env: { ...process.env, SCRAPER_PORT },
});

const expo = spawn(
  'npx',
  ['expo', 'start', '--port', '4000', '--host', 'lan'],
  {
    stdio: 'inherit',
    env: { ...process.env, EXPO_NO_TELEMETRY: '1' },
  },
);

const shutdown = () => {
  scraper.kill();
  expo.kill();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
expo.on('exit', (code) => {
  scraper.kill();
  process.exit(code ?? 0);
});
