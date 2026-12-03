#!/usr/bin/env node
/**
 * `npm run test:sweeps`: runs the `*.sweep.test.ts` suites, which `npm test` leaves out because they
 * take minutes: the robustness envelope (every graphic at every size, latitude and resolution) and the
 * performance budget. Setting TG_SWEEPS here rather than in the npm script keeps it working in
 * PowerShell, cmd and POSIX shells alike.
 */
import {spawnSync} from 'node:child_process';

const r = spawnSync('npx', ['vitest', 'run', ...process.argv.slice(2)], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: {...process.env, TG_SWEEPS: '1', NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --max-old-space-size=6144`.trim()},
});
process.exit(r.status ?? 1);
