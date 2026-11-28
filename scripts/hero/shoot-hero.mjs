#!/usr/bin/env node
/**
 * Rebuilds the README clip: the scenario, the captured frames, and the encoded files.
 *
 *   npm run build        # the scenario reads a helper from dist/
 *   npm start            # in another terminal
 *   npm run shoot-hero
 *
 * Needs Python with Pillow, and ffmpeg, on the PATH. Takes about fifteen minutes.
 * Rerun it when the graphic styling or the scenario changes.
 */
import {execFileSync} from 'child_process';

const run = (cmd, args) => execFileSync(cmd, args, {stdio: 'inherit'});
run(process.execPath, ['scripts/hero/scenario.mjs']);
run(process.execPath, ['scripts/hero/film.mjs']);
run(process.platform === 'win32' ? 'python' : 'python3', ['scripts/hero/compose.py']);
