// Draws LiferCompanion's screens on this computer (apps/relay/app/src/test/.../ScreensTest.kt: Robolectric and
// Roborazzi, test tools only) and puts the pictures in tests/.out/companion, to look at without a phone. Uses the
// same tools as npm run relay:build, setting them up first when they aren't there.
//
//   npm run relay:shots

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setUpRelayTools } from './relay-setup.mjs';
import { gradle, toolEnv } from './relay-build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'tests', '.out', 'companion');

await setUpRelayTools();
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
try {
  await gradle(['testDebugUnitTest', '--tests', 'app.liferos.relay.*', '--no-daemon', '--console=plain', `-Pshots=${OUT}`], toolEnv());
} catch (error) {
  console.error(`[relay:shots] ${error.message}`);
  process.exit(1);
}
const shots = fs.readdirSync(OUT).filter((f) => f.endsWith('.png'));
console.log(`[relay:shots] ${shots.length} pictures in ${OUT}`);
