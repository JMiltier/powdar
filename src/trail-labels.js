// The names people orient by on the bigger resorts' trail maps, tied to a lift so they land exactly
// (scripts/trails.mjs places them; lifts run bottom to top by their elevations): base villages at the
// bottom of the lifts that leave them, mountain areas and lodges at the top of the lifts that reach them.
// [name, 'bottom' | 'top', lift (as OpenStreetMap names it)]. Base villages show as villages, the rest
// as areas. Check against the resort's own trail map when adding; leave out what isn't sure.
export const TRAIL_LABELS = {
  keystone: [
    ['River Run', 'bottom', 'River Run Gondola'], ['Mountain House', 'bottom', 'Peru Express'],
    ['Summit House', 'top', 'Summit Express'], ['North Peak', 'top', 'Santiago Express'],
    ['The Outback', 'top', 'Outback Express'], ['Bergman Bowl', 'top', 'Bergman Express'],
  ],
  vail: [
    ['Vail Village', 'bottom', 'Gondola One'], ['Lionshead', 'bottom', 'Eagle Bahn Gondola'],
    ['Golden Peak', 'bottom', 'Riva Bahn Express Lift'], ['Cascade Village', 'bottom', 'Cascade Village Lift'],
    ['Mid-Vail', 'top', 'Gondola One'], ["Eagle's Nest", 'top', 'Eagle Bahn Gondola'],
    ['Blue Sky Basin', 'top', "Pete's Express Lift"], ['Back Bowls', 'top', 'High Noon Express Lift'],
  ],
  'beaver-creek': [
    ['Beaver Creek Village', 'bottom', 'Centennial Express Lift'], ['Bachelor Gulch', 'bottom', 'Bachelor Gulch Express Lift'],
    ['Arrowhead', 'bottom', 'Arrow Bahn Express Lift'], ['Riverfront Village', 'bottom', 'Riverfront Express Gondola'],
    ['Spruce Saddle', 'top', 'Centennial Express Lift'], ['Grouse Mountain', 'top', 'Grouse Mountain Express Lift'],
    ['Birds of Prey', 'top', 'Birds of Prey Express Lift'],
  ],
  breckenridge: [
    ['Peak 8 Base', 'bottom', 'Colorado SuperChair'], ['Peak 9 Base', 'bottom', 'QuickSilver SuperChair'],
    ['Beaver Run', 'bottom', 'Beaver Run SuperChair'], ['Peak 7 Base', 'bottom', 'Independence SuperChair'],
    ['Imperial', 'top', 'Imperial SuperChair'],
  ],
  'copper-mountain': [
    ['Center Village', 'bottom', 'American Eagle'], ['East Village', 'bottom', 'Super Bee'],
    ['Solitude Station', 'top', 'American Eagle'],
  ],
  'winter-park': [
    ['Winter Park Base', 'bottom', 'The Gondola'], ['Mary Jane', 'bottom', 'Super Gauge Express'],
    ['Sunspot', 'top', 'The Gondola'], ['Parsenn Bowl', 'top', 'Panoramic Express'], ['Vasquez Ridge', 'top', 'Wild Spur Express'],
  ],
  steamboat: [
    ['Gondola Square', 'bottom', 'Steamboat Gondola'], ['Thunderhead', 'top', 'Steamboat Gondola'],
  ],
  'arapahoe-basin': [
    ['Base Area', 'bottom', 'Black Mountain Express'], ['Black Mountain Lodge', 'top', 'Black Mountain Express'],
    ['Montezuma Bowl', 'top', 'Zuma Lift'], ['The Beavers', 'top', 'Beavers'], ['Pallavicini', 'top', 'Pallavicini Lift'],
  ],
  'crested-butte': [
    ['Mountaineer Square', 'bottom', 'Silver Queen Express Lift'], ['Paradise Bowl', 'top', 'Paradise Express Lift'],
  ],
  telluride: [
    ['San Sophia Station', 'top', 'Gondola Line 1'], ['Revelation Bowl', 'top', 'Revelation Lift'], ['Prospect Bowl', 'top', 'Prospect Express'],
  ],
  'aspen-mountain': [['Sundeck', 'top', 'Silver Queen']],
  snowmass: [
    ['Two Creeks', 'bottom', 'Two Creeks'], ['Elk Camp', 'top', 'Elk Camp'], ['Big Burn', 'top', 'Big Burn'],
  ],
  'aspen-highlands': [['Loge Peak', 'top', 'Loge Peak']],
  'park-city': [
    ['Mountain Village', 'bottom', 'Payday Hi-Speed Six-Pack'], ['Canyons Village', 'bottom', 'Red Pine Gondola'],
    ['Old Town', 'bottom', 'Town Lift'], ['Red Pine Lodge', 'top', 'Red Pine Gondola'], ['Summit House', 'top', 'Bonanza Hi-Speed Six-Pack'],
  ],
  'deer-valley': [
    ['Snow Park', 'bottom', 'Carpenter Express'], ['East Village', 'bottom', 'Jordanelle Express Gondola'],
    ['Silver Lake', 'top', 'Carpenter Express'], ['Empire Canyon', 'top', 'Empire Express'],
  ],
  snowbird: [
    ['Snowbird Center', 'bottom', 'Aerial Tram'], ['Hidden Peak', 'top', 'Aerial Tram'], ['Mineral Basin', 'bottom', 'Mineral Basin'],
  ],
  alta: [['Albion Base', 'bottom', 'Sunnyside'], ['Wildcat Base', 'bottom', 'Wildcat']],
  solitude: [['Moonbeam Base', 'bottom', 'Moonbeam Express'], ['Honeycomb Canyon', 'bottom', 'Honeycomb Return']],
  palisades: [
    ['The Village', 'bottom', 'Aerial Tram'], ['High Camp', 'top', 'Aerial Tram'], ['Gold Coast', 'top', 'Gold Coast Express'],
  ],
  northstar: [
    ['Northstar Village', 'bottom', 'Big Springs Express Gondola'], ['Mid-Mountain', 'top', 'Big Springs Express Gondola'],
    ['Mt. Pluto', 'top', 'Vista Express'], ['Lookout Mountain', 'top', 'Lookout Link'], ['Backside', 'top', 'Backside Express'],
  ],
  heavenly: [
    ['Heavenly Village', 'bottom', 'Heavenly Gondola'], ['California Lodge', 'bottom', 'Gunbarrel Express'],
    ['Stagecoach Lodge', 'bottom', 'Stagecoach Express'], ['Boulder Lodge', 'bottom', 'Boulder'], ['Sky Deck', 'top', 'Sky Express'],
  ],
  'mammoth-mountain': [
    ['Main Lodge', 'bottom', 'Broadway Express'], ['Canyon Lodge', 'bottom', 'Canyon Express'], ['Eagle Lodge', 'bottom', 'Eagle Express'],
    ['The Village', 'bottom', 'Village Gondola'], ['McCoy Station', 'top', 'Panorama Gondola Lower'], ['Summit', 'top', 'Panorama Gondola Upper'],
  ],
  purgatory: [['Purgatory Village', 'bottom', 'Purgatory Village Express #1']],
};
