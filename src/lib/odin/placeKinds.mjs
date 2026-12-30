// What "find a place from clues" can look for, by everyday name, as OpenStreetMap tags (Overpass filters). Plain
// JavaScript, shared by the page (findPlaces.ts) and the AI-app tool (connector/tools/odin.mjs). Each kind is ONE
// filter on purpose: Odin's Overpass proxy only accepts a set built by a statement it can see is bounded, and a union
// of several statements hides that.

// Each kind carries a `group` (so the picker can show them in sections) and a few
// `keywords` (extra words the picker's search matches, beyond the label and the
// OSM tag in `filter`), so typing "water", "rail", "worship" or "power" finds the
// right kinds without the person knowing OpenStreetMap's own words.
export const PLACE_KINDS = [
  // Places of worship
  { id: 'church', label: 'a church', group: 'Places of worship', keywords: 'christian chapel cathedral', filter: '["amenity"="place_of_worship"]["religion"="christian"]' },
  { id: 'mosque', label: 'a mosque', group: 'Places of worship', keywords: 'muslim islam', filter: '["amenity"="place_of_worship"]["religion"="muslim"]' },
  { id: 'synagogue', label: 'a synagogue', group: 'Places of worship', keywords: 'jewish judaism', filter: '["amenity"="place_of_worship"]["religion"="jewish"]' },
  { id: 'temple', label: 'a temple', group: 'Places of worship', keywords: 'buddhist hindu shinto sikh taoist', filter: '["amenity"="place_of_worship"]["religion"~"^(buddhist|hindu|shinto|sikh|taoist)$"]' },
  { id: 'cemetery', label: 'a cemetery', group: 'Places of worship', keywords: 'graveyard graves burial', filter: '["landuse"="cemetery"]' },
  // Everyday places
  { id: 'school', label: 'a school', group: 'Everyday places', keywords: 'kindergarten education', filter: '["amenity"~"^(school|kindergarten)$"]' },
  { id: 'university', label: 'a university or college', group: 'Everyday places', keywords: 'education campus', filter: '["amenity"~"^(university|college)$"]' },
  { id: 'hospital', label: 'a hospital', group: 'Everyday places', keywords: 'medical emergency', filter: '["amenity"="hospital"]' },
  { id: 'pharmacy', label: 'a pharmacy', group: 'Everyday places', keywords: 'chemist drugstore', filter: '["amenity"="pharmacy"]' },
  { id: 'police', label: 'a police station', group: 'Everyday places', keywords: 'law', filter: '["amenity"="police"]' },
  { id: 'fire_station', label: 'a fire station', group: 'Everyday places', keywords: 'fire brigade', filter: '["amenity"="fire_station"]' },
  { id: 'post_office', label: 'a post office', group: 'Everyday places', keywords: 'mail', filter: '["amenity"="post_office"]' },
  { id: 'bank', label: 'a bank', group: 'Everyday places', keywords: 'atm money', filter: '["amenity"="bank"]' },
  { id: 'library', label: 'a library', group: 'Everyday places', keywords: 'books', filter: '["amenity"="library"]' },
  { id: 'fuel', label: 'a petrol station', group: 'Everyday places', keywords: 'gas fuel diesel', filter: '["amenity"="fuel"]' },
  { id: 'charging', label: 'a charging station', group: 'Everyday places', keywords: 'ev electric car', filter: '["amenity"="charging_station"]' },
  { id: 'parking', label: 'a car park', group: 'Everyday places', keywords: 'parking', filter: '["amenity"="parking"]' },
  { id: 'supermarket', label: 'a supermarket', group: 'Everyday places', keywords: 'shop grocery store', filter: '["shop"="supermarket"]' },
  { id: 'restaurant', label: 'a restaurant', group: 'Everyday places', keywords: 'food dining', filter: '["amenity"="restaurant"]' },
  { id: 'cafe', label: 'a café', group: 'Everyday places', keywords: 'coffee', filter: '["amenity"="cafe"]' },
  { id: 'bar', label: 'a bar or pub', group: 'Everyday places', keywords: 'drink beer', filter: '["amenity"~"^(bar|pub)$"]' },
  { id: 'hotel', label: 'a hotel', group: 'Everyday places', keywords: 'accommodation stay', filter: '["tourism"="hotel"]' },
  { id: 'cinema', label: 'a cinema', group: 'Everyday places', keywords: 'movie theatre', filter: '["amenity"="cinema"]' },
  { id: 'museum', label: 'a museum', group: 'Everyday places', keywords: 'gallery exhibit', filter: '["tourism"="museum"]' },
  { id: 'camera', label: 'a surveillance camera', group: 'Everyday places', keywords: 'cctv surveillance security', filter: '["man_made"="surveillance"]' },
  // Landmarks and structures
  { id: 'tower', label: 'a tower', group: 'Landmarks and structures', keywords: 'structure', filter: '["man_made"="tower"]' },
  { id: 'water_tower', label: 'a water tower', group: 'Landmarks and structures', keywords: 'water', filter: '["man_made"="water_tower"]' },
  { id: 'chimney', label: 'a chimney', group: 'Landmarks and structures', keywords: 'smokestack factory', filter: '["man_made"="chimney"]' },
  { id: 'lighthouse', label: 'a lighthouse', group: 'Landmarks and structures', keywords: 'coast beacon', filter: '["man_made"="lighthouse"]' },
  { id: 'windmill', label: 'a windmill', group: 'Landmarks and structures', keywords: 'mill', filter: '["man_made"="windmill"]' },
  { id: 'wind_turbine', label: 'a wind turbine', group: 'Landmarks and structures', keywords: 'power energy renewable', filter: '["generator:source"="wind"]' },
  { id: 'bridge', label: 'a bridge', group: 'Landmarks and structures', keywords: 'crossing', filter: '["man_made"="bridge"]' },
  { id: 'monument', label: 'a monument or memorial', group: 'Landmarks and structures', keywords: 'historic statue', filter: '["historic"~"^(monument|memorial)$"]' },
  { id: 'castle', label: 'a castle', group: 'Landmarks and structures', keywords: 'historic fort palace', filter: '["historic"="castle"]' },
  { id: 'ruins', label: 'ruins', group: 'Landmarks and structures', keywords: 'historic ancient', filter: '["historic"="ruins"]' },
  { id: 'artwork', label: 'a piece of public art', group: 'Landmarks and structures', keywords: 'statue sculpture mural', filter: '["tourism"="artwork"]' },
  { id: 'viewpoint', label: 'a viewpoint', group: 'Landmarks and structures', keywords: 'lookout vista', filter: '["tourism"="viewpoint"]' },
  { id: 'substation', label: 'an electrical substation', group: 'Landmarks and structures', keywords: 'power grid electricity', filter: '["power"="substation"]' },
  { id: 'power_plant', label: 'a power plant', group: 'Landmarks and structures', keywords: 'power energy station generator', filter: '["power"="plant"]' },
  { id: 'solar_farm', label: 'a solar farm', group: 'Landmarks and structures', keywords: 'power energy renewable photovoltaic', filter: '["plant:source"="solar"]' },
  { id: 'comms_tower', label: 'a communications mast', group: 'Landmarks and structures', keywords: 'antenna radio mobile cell tower mast', filter: '["man_made"="mast"]' },
  // Transport
  { id: 'train_station', label: 'a train station', group: 'Transport', keywords: 'rail railway', filter: '["railway"="station"]' },
  { id: 'bus_stop', label: 'a bus stop', group: 'Transport', keywords: 'bus', filter: '["highway"="bus_stop"]' },
  { id: 'airport', label: 'an airport', group: 'Transport', keywords: 'airfield aerodrome plane runway', filter: '["aeroway"="aerodrome"]' },
  { id: 'helipad', label: 'a helipad', group: 'Transport', keywords: 'helicopter heliport', filter: '["aeroway"="helipad"]' },
  { id: 'marina', label: 'a marina or harbour', group: 'Transport', keywords: 'boats port dock', filter: '["leisure"="marina"]' },
  { id: 'roundabout', label: 'a roundabout', group: 'Transport', keywords: 'junction road', filter: '["junction"="roundabout"]' },
  { id: 'level_crossing', label: 'a level crossing', group: 'Transport', keywords: 'rail railway road', filter: '["railway"="level_crossing"]' },
  { id: 'railway', label: 'a railway line', group: 'Transport', keywords: 'rail train track', filter: '["railway"="rail"]' },
  { id: 'tram', label: 'a tram line', group: 'Transport', keywords: 'rail streetcar', filter: '["railway"="tram"]' },
  { id: 'motorway', label: 'a motorway', group: 'Transport', keywords: 'highway freeway road', filter: '["highway"="motorway"]' },
  // Water and land
  { id: 'river', label: 'a river', group: 'Water and land', keywords: 'water waterway', filter: '["waterway"="river"]' },
  { id: 'stream', label: 'a stream', group: 'Water and land', keywords: 'water waterway brook', filter: '["waterway"="stream"]' },
  { id: 'canal', label: 'a canal', group: 'Water and land', keywords: 'water waterway', filter: '["waterway"="canal"]' },
  { id: 'lake', label: 'a lake or pond', group: 'Water and land', keywords: 'water reservoir', filter: '["natural"="water"]' },
  { id: 'beach', label: 'a beach', group: 'Water and land', keywords: 'coast sand sea', filter: '["natural"="beach"]' },
  { id: 'forest', label: 'a wood', group: 'Water and land', keywords: 'forest trees woodland', filter: '["natural"="wood"]' },
  { id: 'park', label: 'a park', group: 'Water and land', keywords: 'green garden', filter: '["leisure"="park"]' },
  { id: 'playground', label: 'a playground', group: 'Water and land', keywords: 'children play', filter: '["leisure"="playground"]' },
  { id: 'stadium', label: 'a stadium', group: 'Water and land', keywords: 'sport arena', filter: '["leisure"="stadium"]' },
  { id: 'pitch', label: 'a sports pitch', group: 'Water and land', keywords: 'sport football field court', filter: '["leisure"="pitch"]' },
  { id: 'pool', label: 'a swimming pool', group: 'Water and land', keywords: 'swim water', filter: '["leisure"="swimming_pool"]' },
  { id: 'golf', label: 'a golf course', group: 'Water and land', keywords: 'sport', filter: '["leisure"="golf_course"]' },
  { id: 'campsite', label: 'a camp site', group: 'Water and land', keywords: 'camping tent caravan', filter: '["tourism"="camp_site"]' },
  { id: 'industrial', label: 'an industrial area', group: 'Water and land', keywords: 'factory warehouse works', filter: '["landuse"="industrial"]' },
  { id: 'military', label: 'a military area', group: 'Water and land', keywords: 'army base defence barracks', filter: '["landuse"="military"]' },
];

export const PLACE_KIND_IDS = PLACE_KINDS.map((k) => k.id);
