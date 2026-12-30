// Compiles LiferCompanion's Kotlin (apps/relay) without building the app: a quick check while changing it. Uses the
// same tools as npm run relay:build, setting them up first when they aren't there.
//
//   node scripts/relay-compile.mjs

import { setUpRelayTools } from './relay-setup.mjs';
import { gradle, toolEnv } from './relay-build.mjs';

await setUpRelayTools();
try {
  await gradle(['compileDebugKotlin', '--no-daemon', '--console=plain'], toolEnv());
  console.log('[relay:compile] compiled');
} catch (error) {
  console.error(`[relay:compile] ${error.message}`);
  process.exit(1);
}
