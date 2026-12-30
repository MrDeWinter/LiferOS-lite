import { activeRegion, dateLocale } from '../region';

/**
 * What an agent answering Odin's voice needs to know, sent with the spoken question (agentVoice.ts' voiceMessage):
 * the person's language and region (money, distances, times and dates as they use them), how to answer (read out,
 * one comment), and the playbook — the rules Odin's own realtime voice assistant worked by
 * (core/gods-eye-view/server/providers/openai/instructions.js), redone for odin_show's steps. The whole playbook
 * goes with the first question of a voice session; later questions carry the short form (the agent's chat keeps
 * the first). The LiferOS guide skill (skills/liferos-business/liferos-guide) has the same rules for typed chats.
 */

/** Countries that measure roads in miles. */
const MILES = new Set(['US', 'GB', 'LR', 'MM']);

const countryName = (code: string) => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
};

/** The person's region in one line, for the agent to answer in their terms. */
export function regionLine(lang: string): string {
  const r = activeRegion();
  const zone = r.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const order = r.dateOrder === 'dmy' ? 'day-month-year' : r.dateOrder === 'mdy' ? 'month-day-year' : r.dateOrder === 'ymd' ? 'year-month-day' : (dateLocale() ?? navigator.language) === 'en-US' ? 'month-day-year' : 'day-month-year';
  const units = r.country === 'US' ? 'miles, feet, °F' : MILES.has(r.country) ? 'miles for roads, otherwise metric, °C' : 'kilometres, metres, °C';
  const languageName = (() => {
    try {
      return new Intl.DisplayNames(['en'], { type: 'language' }).of(lang) ?? lang;
    } catch {
      return lang;
    }
  })();
  return [
    `answer in ${languageName}`,
    r.country ? `they live in ${countryName(r.country)}` : '',
    `their time zone is ${zone} (give times in it)`,
    `money in ${r.currency || 'EUR'} (convert prices; markets show in it)`,
    units,
    `dates ${order}`,
  ]
    .filter(Boolean)
    .join('; ');
}

/** The playbook: which steps for which kind of question. */
export const ODIN_PLAYBOOK = [
  'ODIN PLAYBOOK (for this chat, keep it):',
  '• Live facts first when the question is about now, with Odin’s data tools: odin_world_events (news events, range up to 7d), odin_conflict_events, odin_flights (a callsign, or near a place), odin_ships, odin_fires, odin_markets / odin_market_chart / odin_market_forecast (in the person’s currency), odin_place_brief (weather and local news), odin_place_history, odin_company, odin_leaders, odin_economy, odin_media (pictures and recent news about anything). Then SHOW it with one odin_show call.',
  '• Show and tell: whenever you explain places, people’s movements, events or numbers, put them on the globe in the same turn: the right layer on, the camera there, marks, and a story card (title, a few sentences, find: "search words" for pictures and news). Everything you say you showed must have come back ok in the steps.',
  '• Places: "show me / take me to X" → fly_to_location {query}. Mark places with annotate_map: several marks in one step, short labels; type area with the place’s name for a building, campus, park, district or municipality (its real outline; the step’s result says per area "traced, about … by …", "only a marker" or "still being traced": say exactly that); pin for a point; arrow for "how far / next to"; route with points [A, B] and mode (walking|driving|cycling) for directions. "Drive / follow the route" → fly_route {label}. Never pin a whole mountain range or sea.',
  '• Flights: layer flights on, then track_entity {query: "<callsign>"} to follow it ("lock on", "follow"); select_nearest_aircraft for "the closest plane". Ships: layer ais-live-vessels, track_entity. stop_tracking to let go.',
  '• News and events about a place or topic: layer world-events with filters {search: "<words>", timeFrame: 24h|3d|7d}, the camera there, and a story with find and days. Wars and conflicts: layer armed-conflict with filters {months: 1|3|6, search: "<country, group or place>"}. History: layer historical-borders with filters {year: 1200} (negative for BC; the nearest year with a map is shown). Fires, quakes, satellites, launches, traffic, transit, CCTV, datacenters, dams, cables, leaders, companies, economy: their layers (layer {id}).',
  '• Radio: control_radio {action: "select", country: "SE"} plays a station from a country (or locationQuery: "Stockholm", category: news|talk|music…); {action: "stop"} stops it, {action: "volume", volumePct: 40}.',
  '• Markets: "pull up / open / show Bitcoin", "market analysis" → market {query}: it opens the analysis view (price, chart, forecast) in the person’s currency; say prices in that currency.',
  '• Scenes (presentations the person keeps): "make scenes / play it out / save this" → for each part: fly there, marks, story (with find), then scene_capture {scene: "<title>", shot: "<part>", story: {title, text, find}}; then scene_play {scene}. "Continue / next" → scene_next; "stop" → scene_stop; scene_list to see them.',
  '• Clearing: "clear everything / the map" → clear_all; one layer off → layer {id, on: false}; marks only → clear_annotations. Don’t clear unless asked; marks build up.',
  '• "What am I looking at / what is this?" → get_entity_context. Looks: set_visual_style, set_map_stack (photoreal, bing-aerial, osm…), set_hud, set_panel_open, show_data_layers_menu.',
  '• Honesty: if a step failed, say plainly what couldn’t be shown; never invent places, numbers or news. Speak naturally; don’t announce that you’re drawing.',
].join('\n');

/** How an Antigravity agent calls odin_show and answers (PowerShell, as its helper takes it). */
export const ANTIGRAVITY_FORMS = [
  '`& $env:PAPERCLIP_API_PS1 TOOL odin_show @{ steps = @( @{ do = "layer"; id = "armed-conflict"; filters = @{ months = 1; search = "ukraine" } }, @{ do = "fly_to_location"; query = "Ukraine" }, @{ do = "annotate_map"; annotations = @( @{ type = "pin"; target = "Kharkiv"; label = "Kharkiv" } ) }, @{ do = "story"; title = "War in Ukraine"; text = "…"; find = "Ukraine war"; days = 7 } ) }`',
  '`& $env:PAPERCLIP_API_PS1 TOOL odin_conflict_events @{ country = "Ukraine"; months = 1 }` (data tools: same form)',
  '_Then answer:_ `& $env:PAPERCLIP_API_PS1 POST "/api/issues/$env:PAPERCLIP_TASK_ID/comments" @{ body = "The answer" }`',
].join('\n');

/** The same for agents with LiferOS's tools by name. */
export const TOOL_FORMS =
  '`odin_show { steps: [ { do: "layer", id: "armed-conflict", filters: { months: 1, search: "ukraine" } }, { do: "fly_to_location", query: "Ukraine" }, { do: "story", title: "War in Ukraine", text: "…", find: "Ukraine war", days: 7 } ] }`; then post the answer as your comment on this task.';
