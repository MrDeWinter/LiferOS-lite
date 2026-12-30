// Odin's tools (area `odin`, see ../areas.mjs): live data from Odin's own routes (they work whether or not the globe
// is open, and Odin's keys stay in its server), and the globe on the person's screen through the same actions Odin's
// voice assistant uses (core/gods-eye-view: its schemas and wording, so both stay in step). Same rules as crm.mjs:
// `needs` are all required.

import { GEV_REALTIME_TOOLS } from '../../../../core/gods-eye-view/server/providers/openai/tools.js';
import { PLACE_KINDS } from '../../odin/placeKinds.mjs';

const read = { readOnlyHint: true, openWorldHint: true };
const steer = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const text = (description) => ({ type: 'string', description });

/** Where to look: a place by name, or a point. */
const where = {
  place: text('A place by name (a city, region, country, landmark or address).'),
  latitude: { type: 'number', minimum: -90, maximum: 90 },
  longitude: { type: 'number', minimum: -180, maximum: 180 },
};
const radiusKm = (fallback, max) => ({ type: 'number', minimum: 1, maximum: max, description: `How far around it, in km (${fallback} when left out).` });
const limit = (fallback, max) => ({ type: 'integer', minimum: 1, maximum: max, description: `At most this many (${fallback} when left out).` });
const currency = text('A currency to show prices in, e.g. EUR (the person’s own when left out).');

export const ODIN_DATA_TOOLS = [
  {
    name: 'odin_find_place',
    title: 'Find a place',
    description: 'Finds a place by name: its full name, kind and coordinates.',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj({ query: text('The place: a city, region, country, landmark or address.') }, ['query']),
  },
  {
    name: 'odin_place_brief',
    title: 'Weather and news at a place',
    description: 'The weather at a place right now (temperature, feels like, wind, clouds, rain, visibility) and its latest local news headlines.',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj(where),
  },
  {
    name: 'odin_flights',
    title: 'Flights',
    description:
      'Aircraft in the air around a place right now (nearest first: callsign, country, altitude, speed, heading, climbing or descending), or one flight anywhere by its callsign, with its route (from and to) when known. Live from the OpenSky Network.',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj({ ...where, radiusKm: radiusKm(100, 1000), callsign: text('One flight by callsign, e.g. SAS4421.'), limit: limit(25, 100) }),
  },
  {
    name: 'odin_ships',
    title: 'Ships',
    description: 'Ships reporting their position (AIS) around a place right now, nearest first: name, kind, speed, course, destination, when last seen. Or ships by name.',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj({ ...where, radiusKm: radiusKm(50, 1000), name: text('Ships whose name has these words.'), limit: limit(25, 100) }),
  },
  {
    name: 'odin_fires',
    title: 'Fires',
    description: 'Active fires seen from satellites (NASA FIRMS, the last day) around a place: how many, and the strongest ones with when they were seen.',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj({ ...where, radiusKm: radiusKm(100, 2000), limit: limit(20, 100) }),
  },
  {
    name: 'odin_world_events',
    title: 'World events',
    description:
      'Events in the world’s news (GDELT) over the last 15 minutes up to 7 days: what kind (protests, arrests, fighting, aid, talks…), who, where, and how much it was reported, with a source. Around a place, in a country, or everywhere.',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj({ ...where, radiusKm: radiusKm(200, 5000), country: text('Only events in this country (its name).'), kind: text('Only this kind, e.g. protests.'), range: { type: 'string', enum: ['15m', '1h', '6h', '24h', '3d', '7d'], description: 'How far back (24h when left out).' }, limit: limit(25, 100) }),
  },
  {
    name: 'odin_conflict_events',
    title: 'Conflict events',
    description: 'Recorded armed conflict events (UCDP; about a month behind today): when, where, who against whom, and how many died. In a country or around a place.',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj({ ...where, radiusKm: radiusKm(200, 5000), country: text('Only events in this country.'), months: { type: 'integer', enum: [1, 3, 6], description: 'How many months back (1 when left out).' }, limit: limit(25, 100) }),
  },
  {
    name: 'odin_launches',
    title: 'Rocket launches',
    description: 'Rocket launches, the next ones first: mission, rocket, who launches it, where from, when, and its status.',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj({ limit: limit(10, 25) }),
  },
  {
    name: 'odin_satellites',
    title: 'Satellites overhead',
    description:
      'Satellites above a place right now (where to look and how high they fly), from CelesTrak’s groups: stations (the ISS and others), visual (the brightest), gps-ops, glonass, galileo or geo. With a satellite named (e.g. ISS), where it is over the Earth and when it next passes over the place.',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj({ ...where, group: { type: 'string', enum: ['stations', 'visual', 'gps-ops', 'glonass', 'galileo', 'geo'] }, satellite: text('One satellite by name or NORAD number, e.g. ISS.'), minElevationDeg: { type: 'number', minimum: 0, maximum: 80 }, limit: limit(20, 100) }),
  },
  {
    name: 'odin_markets',
    title: 'Markets',
    description: 'Finds stocks, funds, indexes, currencies and crypto by name (query), or gives prices now (symbols): price, change today and this month, the day’s and the year’s range.',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj({ query: text('What to look for, e.g. Equinor.'), symbols: { type: 'array', items: { type: 'string' }, description: 'Symbols, e.g. ["EQNR", "AAPL"].' }, currency }),
  },
  {
    name: 'odin_market_chart',
    title: 'Price history',
    description: 'How a symbol’s price went over a time: where it started and ended, its low and high, and points along the way.',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj({ symbol: text('The symbol, e.g. EQNR.'), range: { type: 'string', enum: ['1d', '5d', '1mo', '6mo', '1y', '5y'], description: '1mo when left out.' }, currency }, ['symbol']),
  },
  {
    name: 'odin_market_forecast',
    title: 'Price forecast',
    description:
      'A forecast of a symbol’s price for the coming days (TimesFM, Google’s forecasting model, running on this computer), with how sure it is. The first one after a while starts the forecaster, which takes a minute or two: if the answer says LiferOS is still working on it, ask again shortly.',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj({ symbol: text('The symbol, e.g. EQNR.'), days: { type: 'integer', minimum: 5, maximum: 90, description: '30 when left out.' }, currency }, ['symbol']),
  },
  {
    name: 'odin_economy',
    title: 'A country’s economy',
    description: 'A country’s latest economic figures from the World Bank (inflation, growth, unemployment and more), each with its year.',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj({ country: text('The country, by name or its three-letter code.') }, ['country']),
  },
  {
    name: 'odin_leaders',
    title: 'Who leads a country',
    description: 'Who currently leads a country (head of state and of government), their office and since when (Wikidata).',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj({ country: text('The country, by name or its three-letter code.') }, ['country']),
  },
  {
    name: 'odin_company',
    title: 'A company',
    description: 'What a company is, from the encyclopedia: a summary, where it’s based, and its stock symbol when it’s listed.',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj({ name: text('The company’s name.') }, ['name']),
  },
  {
    name: 'odin_place_history',
    title: 'A place’s history',
    description: 'The history around a place: a summary of the town and of its country’s history, and historical events nearby (battles, treaties, disasters…) with their years.',
    needs: ['data.read'],
    annotations: read,
    inputSchema: obj({ ...where, radiusKm: radiusKm(50, 300), limit: limit(20, 60) }),
  },
];

/** What agents may do with the globe, by Odin's own action names: everything its own voice assistant could. */
const GLOBE_ACTIONS = [
  'fly_to_location',
  'zoom_to_globe',
  'adjust_camera_zoom',
  'move_camera',
  'fly_route',
  'set_layer_visibility',
  'show_data_layers_menu',
  'set_panel_open',
  'set_context_mode',
  'select_nearest_aircraft',
  'track_entity',
  'stop_tracking',
  'frame_overhead',
  'annotate_map',
  'clear_annotations',
  'set_visual_style',
  'set_map_stack',
  'set_hud',
  'set_detection',
  'set_post_processing',
  'control_scene',
  'control_cctv',
  'control_radio',
  'control_cockpit',
];
/** Questions answered from what the globe has loaded. */
const GLOBE_READS = ['get_current_view_state', 'get_entity_context', 'analyst_query', 'next_iss_pass'];
const ON_THE_GLOBE = ' (On the globe in LiferOS’s Odin, open on the person’s screen: odin_open opens it.)';
const titleOf = (name) => name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export const ODIN_GLOBE_TOOLS = [
  {
    name: 'odin_open',
    title: 'Open Odin',
    description: 'Opens Odin, the globe, on the person’s screen in LiferOS, so the globe tools can show them things. It takes a few seconds to load.',
    needs: ['globe.edit'],
    annotations: steer,
    inputSchema: obj({}),
  },
  ...GEV_REALTIME_TOOLS.filter((t) => GLOBE_ACTIONS.includes(t.name) || GLOBE_READS.includes(t.name)).map((t) => ({
    name: `odin_${t.name}`,
    title: titleOf(t.name),
    description: `${t.description ?? ''}${ON_THE_GLOBE}`,
    needs: GLOBE_READS.includes(t.name) ? ['data.read'] : ['globe.edit'],
    annotations: GLOBE_READS.includes(t.name) ? { readOnlyHint: true } : steer,
    inputSchema: t.parameters,
    globeAction: t.name,
  })),
];

/** Odin's own actions a step of odin_show may name (with the actions' own arguments), and LiferOS's steps. */
export const ODIN_STEP_ACTIONS = [...GLOBE_ACTIONS, ...GLOBE_READS];
export const LIFEROS_STEP_ACTIONS = ['layer', 'market', 'close_market', 'story', 'close_story', 'scene_capture', 'scene_play', 'scene_next', 'scene_stop', 'scene_list', 'scene_delete', 'clear_all'];

/** Several things on the globe in one call (src/lib/odin/globeActions.ts runs them). */
export const ODIN_SHOW_TOOL = {
  name: 'odin_show',
  title: 'Show it on the globe (several steps in one call)',
  description: [
    'Shows things on the globe in LiferOS’s Odin, on the person’s screen, in ONE call: steps run in order, each { "do": <step>, …its arguments }, and each says what happened (ok, or why not; stillRunning when it carries on by itself, like a camera flight). Prefer this to separate globe calls: a whole picture (fly, layers, marks, story) is one call.',
    'LiferOS steps:',
    '• layer {id, on?, filters?} — any layer on (or on:false off). Ids: flights, military, ais-live-vessels (ships), satellites, earthquakes, local-firms (fires), rocket-launches, traffic, transit, cctv, radio, world-events (news events, GDELT), armed-conflict (UCDP), markets, economy, political-leaders, companies, historical-borders, place-history, military-installations, local-datacenters, local-dams, telegeography-submarine-cables. filters for world-events: {search: "words", timeFrame: 15m|1h|6h|24h|3d|7d, categories: ["Protest", …]}; for armed-conflict: {months: 1|3|6, kind: all|state|nonstate|onesided, minDeaths, search: "country, group or place"}; for historical-borders: {year} (negative for BC; the nearest year with a map).',
    '• market {query or symbol, currency?} — opens the market analysis view on it (price, chart, forecast, outlook) in the person’s currency unless asked otherwise. close_market closes it.',
    '• story {title, text, find?, days?, images?, news?} — a card beside the globe with the explanation, pictures and news. find: "words" fills in pictures (Wikipedia, Wikimedia Commons) and news from the last `days` (GDELT) by itself; or give images [{url, caption, credit, page}] and news [{title, url, source, date}]. close_story closes it.',
    '• scene_capture {scene, shot?, story?, summary?, holdSec?} — saves the view as it is now (camera, layers, look, the marks on the map, and the story) as the next shot of a scene, made when new; the person replays it from the Scenes panel. Build a scene by showing each part (fly, mark, story) and capturing it. scene_play {scene} plays one (each shot shows its marks and story, and Odin’s voice reads the story when it’s on); scene_next, scene_stop, scene_list, scene_delete {scene}.',
    '• clear_all — clears marks, the story card and the market view.',
    'Odin steps (its own voice assistant’s actions, same arguments as the odin_<name> tools): fly_to_location {query|latitude,longitude, viewMode?, rangeM?}, zoom_to_globe, adjust_camera_zoom {direction, amount}, move_camera {motion, direction?, speed?}, annotate_map {annotations:[{type: pin|highlight|area|arrow|route|label, target or latitude/longitude, label, color?, points? (route: 2–12 stops), mode? (walking|driving|cycling), toTarget? (arrow)}], flyTo?}, clear_annotations, fly_route {label?, speed?} (the camera drives a drawn route from start to finish), track_entity {query} (follow a flight by callsign, a ship or a satellite; its layer must be on), stop_tracking, select_nearest_aircraft, frame_overhead {target}, set_panel_open {panelId, open}, show_data_layers_menu {layerId}, set_context_mode {mode}, set_visual_style {style}, set_map_stack {stack}, set_hud, set_detection, control_cctv, control_radio, control_cockpit, control_scene, get_current_view_state, get_entity_context, analyst_query.',
  ].join('\n'),
  needs: ['globe.edit'],
  annotations: steer,
  inputSchema: obj(
    {
      steps: {
        type: 'array',
        minItems: 1,
        maxItems: 24,
        description: 'In order. Each: { "do": <step>, …that step’s arguments }.',
        items: {
          type: 'object',
          properties: { do: { type: 'string', enum: [...LIFEROS_STEP_ACTIONS, ...ODIN_STEP_ACTIONS] } },
          required: ['do'],
          additionalProperties: true,
        },
      },
    },
    ['steps'],
  ),
};

/** Pictures and news about something (src/lib/odin/media.ts). */
export const ODIN_MEDIA_TOOL = {
  name: 'odin_media',
  title: 'Pictures and news about something',
  description: 'Pictures (Wikipedia, Wikimedia Commons, with credits) and recent news (GDELT: titles, sources, dates and each article’s picture) about a person, place, company or event, for a story card (odin_show’s story step takes them, or finds them itself with find).',
  needs: ['data.read'],
  annotations: read,
  inputSchema: obj({ query: text('What to find pictures and news about, e.g. "Valletta Malta" or "Taj Mahal".'), days: { type: 'integer', minimum: 1, maximum: 30, description: 'News from this many days back (3 when left out).' } }, ['query']),
};

/** Find places from clues, OpenStreetMap's way (src/lib/odin/findPlaces.ts): the kinds are placeKinds.mjs. */
export const ODIN_FIND_PLACES_TOOL = {
  name: 'odin_find_places',
  title: 'Find a place from clues',
  description: `Finds places from clues, as geolocation investigators do with Overpass Turbo and OpenStreetMap: a kind of place that is within some distance of other things, around a place or a point ("a church within 150 m of a river and 300 m of a railway, near Aarhus"). target, and each clue's what, is one of ${PLACE_KINDS.map((k) => k.id).join(', ')}, or one OpenStreetMap tag like amenity=bench. Answers up to 40 places, named ones first and then the nearest, with coordinates; odin_show pins them on the globe.`,
  needs: ['data.read'],
  annotations: read,
  inputSchema: obj(
    {
      ...where,
      radiusKm: radiusKm(5, 25),
      target: text('What to find: a kind from the list, or one OpenStreetMap tag like amenity=bench.'),
      name: text('Part of its name, if known.'),
      near: {
        type: 'array',
        maxItems: 4,
        description: 'Clues: things it is close to.',
        items: obj({ what: text('A kind from the list, or one OpenStreetMap tag.'), withinM: { type: 'integer', minimum: 5, maximum: 2000, description: 'How close, in metres.' } }, ['what', 'withinM']),
      },
      limit: limit(25, 40),
    },
    ['target'],
  ),
};

/** A dossier on a place or thing from public reference sources (src/lib/osint/relay.mjs: Wikipedia, Wikidata, OSM). */
export const ODIN_DOSSIER_TOOL = {
  name: 'odin_dossier',
  title: 'Dossier on a place or thing',
  description:
    'A short dossier on a place, landmark, organisation or thing from public reference sources: Wikipedia (a summary), Wikidata (plain facts — what it is, country, when, population, official site) and OpenStreetMap (its full name, kind and postal address). Give a name, or a point (latitude and longitude) to describe what is there. Keyless and public; says where each part came from.',
  needs: ['data.read'],
  annotations: read,
  inputSchema: obj({
    query: text('The place or thing by name, e.g. "Aarhus Domkirke" or "Taj Mahal".'),
    latitude: { type: 'number', minimum: -90, maximum: 90, description: 'Instead of a name: the point to describe.' },
    longitude: { type: 'number', minimum: -180, maximum: 180 },
  }),
};

export const ODIN_TOOLS = [...ODIN_DATA_TOOLS, ...ODIN_GLOBE_TOOLS, ODIN_SHOW_TOOL, ODIN_MEDIA_TOOL, ODIN_FIND_PLACES_TOOL, ODIN_DOSSIER_TOOL];
