// LiferOS's server parts, in the order they handle requests: the same list for `npm run dev` (vite.config.ts) and the
// desktop app's own server (desktop/server.mjs). Each is a Vite plugin whose configureServer adds request handlers,
// starts a service, or both. Order matters: the network guard is first, so a request from any other device (the home
// network, a café's Wi-Fi, Tailscale) reaches nothing else unless it's LiferCompanion's.

import { localProviderPlugins } from '../core/gods-eye-view/server/providers/local.js';
import { paperclipPlugin } from './paperclip.mjs';
import { activepiecesPlugin } from './activepieces.mjs';
import { askTheBusiness, odinAnalysisPlugin } from './odinAnalysis.mjs';
import { jobSourcesPlugin } from './jobSources.mjs';
import { careerCoachPlugin } from './careerCoach.mjs';
import { mailRelayPlugin } from './mailRelay.mjs';
import { folderPickerPlugin } from './folderPicker.mjs';
import { mailjetRelayPlugin } from './mailjetRelay.mjs';
import { socialRelayPlugin } from './socialRelay.mjs';
import { googleRelayPlugin } from './googleRelay.mjs';
import { osintRelayPlugin } from './osintRelay.mjs';
import { forecastingPlugin } from './forecasting.mjs';
import { whatsappPlugin } from './whatsapp.mjs';
import { activityPlugin } from './activity.mjs';
import { networkGuardPlugin, relayPlugin } from './relay.mjs';
import { connectorPlugin } from './connector.mjs';
import { partsPlugin } from './parts.mjs';
import { modelsPlugin } from './models.mjs';
import { calendarPlugin } from './calendar.mjs';

/**
 * `odinKeysDir`: where Odin's key setup keeps its keys (the desktop app: ~/.liferos/odin; unset: Odin's own folder,
 * as in development).
 */
export function serverPlugins({ odinKeysDir } = {}) {
  return {
    guard: networkGuardPlugin(),
    parts: [
      ...localProviderPlugins({ analysis: { ask: askTheBusiness() }, keysDir: odinKeysDir }),
      odinAnalysisPlugin(),
      jobSourcesPlugin(),
      mailRelayPlugin(),
      mailjetRelayPlugin(),
      socialRelayPlugin(),
      googleRelayPlugin(),
      osintRelayPlugin(),
      forecastingPlugin(),
      whatsappPlugin(),
      relayPlugin(),
      activityPlugin(),
      connectorPlugin(),
      folderPickerPlugin(),
      careerCoachPlugin(),
      paperclipPlugin(),
      activepiecesPlugin(),
      partsPlugin(),
      modelsPlugin(),
      calendarPlugin(),
    ],
  };
}
