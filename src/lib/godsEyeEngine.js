import { createStandaloneCatalog } from '../../core/gods-eye-view/src/standalone/catalog.js';
import { createStandalonePlaceSearch } from '../../core/gods-eye-view/src/standalone/placeSearch.js';
import { CITY_POIS } from '../../core/gods-eye-view/src/locations.js';
import { createCoordinateGeocoder } from '../../core/gods-eye-view/src/search/coordinateGeocoder.js';
import { createPresetGeocoder } from '../../core/gods-eye-view/src/search/presetGeocoder.js';
import { createGoogleGeocoder } from '../../core/gods-eye-view/src/search/google.js';
import { createPhotonGeocoder } from '../../core/gods-eye-view/src/keylessGeocoder.js';
import { createApplication } from '../../core/gods-eye-view/src/app/application.js';
import { createStandaloneScene } from '../../core/gods-eye-view/src/standalone/scene.js';
import { createStandaloneControls } from '../../core/gods-eye-view/src/standalone/controls.js';
import { createStandaloneData } from '../../core/gods-eye-view/src/standalone/data.js';
import { createStandaloneTools } from '../../core/gods-eye-view/src/standalone/tools.js';

export { releaseCameraVerbs } from '../../core/gods-eye-view/src/cameraVerbs.js';

/**
 * Composes the real God's Eye View application in-process — the same real
 * scene/controls/data/tools factories `core/gods-eye-view/src/standalone/application.js`
 * uses for the standalone page, minus its permanent `constructed` one-shot
 * guard (that guard assumes one page load = one lifetime; LiferOS mounts and
 * unmounts this each time the Intelligence wing is opened/left, so ownership
 * has to be re-acquirable). Everything else — the actual Cesium scene, real
 * data layers, real controls and tools — is the identical upstream code.
 */
export function createLiferOSGevApplication({
  googleApiKey,
  cesiumToken,
  geospatial = {},
  voice = {},
  allowQaRegistration = false,
} = {}) {
  const loadingScreen = document.getElementById('loading-screen');
  const loaderStatus = loadingScreen?.querySelector('.loader-status');
  if (!loadingScreen || !loaderStatus) {
    throw new Error('createLiferOSGevApplication: expected #loading-screen/.loader-status in the DOM — mount the gev-shell-html virtual module first.');
  }
  let placeSearch;
  let catalog;
  return createApplication({
    createScene: async (context) => {
      placeSearch = createStandalonePlaceSearch({
        presets: CITY_POIS,
        ...geospatial,
        // Places: coordinates and Odin's own city names first, then LiferOS's own route (Google with the key kept
        // on the server, else OpenStreetMap), and Photon last: its free server can take longer than the 12 seconds
        // a search gets, which used to end every search as "Location not found".
        providers: {
          geocode: [
            createCoordinateGeocoder(),
            createPresetGeocoder({ presets: CITY_POIS }),
            createGoogleGeocoder({
              request(query, { bias, signal }) {
                const params = new URLSearchParams({ q: query });
                if (bias) params.set('bounds', bias);
                return fetch(`/api/geocode?${params}`, { signal });
              },
            }),
            createPhotonGeocoder({ fetchImpl: (...args) => fetch(...args) }),
          ],
          ...geospatial.providers,
        },
        resolveApiKey: () => googleApiKey,
        signal: context.signal,
      });
      const scene = await createStandaloneScene({
        ...context,
        googleApiKey,
        cesiumToken,
        loaderStatus,
      });
      catalog = createStandaloneCatalog({
        nepalBoundaryResolver: (signal) =>
          scene.operations.annotationResolver.resolveRegionRingForQuery('Nepal', signal, placeSearch),
        signal: context.signal,
        surface: scene.operations.surface,
      });
      return scene;
    },
    createControls: (context) =>
      createStandaloneControls({ ...context, loaderStatus, placeSearch, catalog }),
    createData: (context) =>
      createStandaloneData({ ...context, allowQaRegistration, catalog }),
    createTools: (context) =>
      createStandaloneTools({ ...context, loadingScreen, placeSearch, voice }),
  });
}
