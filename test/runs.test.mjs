import test from 'node:test';
import assert from 'node:assert/strict';
import { LIFT_SOURCES, summarizeLifts } from '../src/lifts.js';

test('open runs from MtnPowder and Powdr feeds: name, difficulty, groomed, area', () => {
  const feed = { MountainAreas: [{ Name: 'Front Side', Trails: [
    { Name: 'High Noon', StatusEnglish: 'open', TrailIcon: 'BlueSquare', Grooming: 'Yes' },
    { Name: 'Pallavicini', StatusEnglish: 'closed', TrailIcon: 'DoubleBlackDiamond', Grooming: 'No' },
  ] }] };
  const runs = LIFT_SOURCES['arapahoe-basin'].runs.parse(feed);
  assert.deepEqual(runs, [{ name: 'High Noon', level: 'blue', groomed: true, area: 'Front Side' }, { name: 'Pallavicini', level: 'double', area: 'Front Side', open: false }]);
  // The open ones listed; every run's advanced or expert level kept, open or not, for the trail map.
  const s = summarizeLifts([{ name: 'Lenawee', status: 'open' }], null, null, runs);
  assert.deepEqual(s.runList, [runs[0]]);
  assert.deepEqual(s.levels, { black: [], double: ['Pallavicini'] });
  const rows = [
    { name: 'Rhapsody', status: 'open', season: 'winter', type: 'alpine_trail', difficulty: 'more_difficult', groom_status: 'groomed', sector: { name: 'Center' } },
    { name: 'Bike Path', status: 'open', season: 'summer', type: 'mountain_bike_trail' },
    { name: 'Woodward', status: 'open', season: 'winter', type: 'terrain_park_trail', groom_status: 'not_groomed' },
  ];
  assert.deepEqual(LIFT_SOURCES['copper-mountain'].runs.parse(rows), [
    { name: 'Rhapsody', level: 'blue', groomed: true, area: 'Center' },
    { name: 'Woodward', level: 'park' },
  ]);
});

test('Mountain Capital Partners pages (Purgatory, Brian Head): lifts and every trail, open or not (Purgatory, Dec 1, 2026)', () => {
  // (Before, Purgatory had only Colorado Ski Country's counts, and its trail map looked all open.)
  const html = `<ul class="m-lifts-list m-mt-50">
    <li class="m-lift-status-open"><div><img alt="6 Person" /></div><div><h3 class="m-h-s m-margin-bottom m-lift-header">Purgatory Express #1</h3><div class=""></div></div>
      <div><div class="has-m-h-small-font-size">Hours: 9am-4pm</div></div><div><div class="has-m-h-small-font-size m-status m-margin-bottom m-status-open">Open</div></div></li>
    <li class="m-lift-status-closed"><div></div><div><h3 class="m-h-s m-margin-bottom m-lift-header">Wildflower, Chair 1 </h3></div>
      <div><div class="has-m-h-small-font-size m-status m-margin-bottom m-status-closed">Closed</div></div></li></ul>
    <ul class="m-mt-60 m-lifts-and-trails"><li class="m-accordion"><div class="m-lifts-and-trails-header"><div><h3 class="m-h-s m-margin-bottom m-lift-header" role="button">Frontside</h3>Access via Purgatory Express #1</div></div>
      <ul class="m-mt-20"><li class="m-filter-target m-filter-value-closed m-filter-value-not-groomed m-filter-status m-filter-value-green"><div class="m-lifts-and-trails-header"><div><h4 class="m-status">Lower Pandemonium</h4></div></div></li>
      <li class="m-filter-target m-filter-value-open m-filter-value-groomed m-filter-status m-filter-value-double-black"><div class="m-lifts-and-trails-header"><div><h4 class="m-status">666 (formerly No Mercy)</h4></div></div></li></ul></li></ul>`;
  const src = LIFT_SOURCES.purgatory;
  assert.deepEqual(src.parse(html), [{ name: 'Purgatory Express', status: 'open', hours: '9am–4pm' }, { name: 'Wildflower', status: 'closed', hours: null }]);
  assert.deepEqual(src.runs.parse(html), [
    { name: 'Lower Pandemonium', level: 'green', area: 'Frontside', open: false },
    { name: '666 (formerly No Mercy)', level: 'double', groomed: true, area: 'Frontside' },
  ]);
});

test('Aspen Snowmass runs from its grooming report: open or not, groomed, difficulty', () => {
  const feed = { areas: [{ name: 'Alpine Springs', trails: [
    { name: 'Coffee Pot (Lower)', isOpen: false, isGroomed: false, difficulty: 'intermediate' },
    { name: 'Ridge Run', isOpen: true, isGroomed: true, difficulty: 'beginner' },
    { name: 'Hanging Valley Wall', isOpen: false, difficulty: 'extreme' },
  ] }] };
  assert.deepEqual(LIFT_SOURCES.snowmass.runs.parse(feed), [
    { name: 'Coffee Pot (Lower)', level: 'blue', area: 'Alpine Springs', open: false },
    { name: 'Ridge Run', level: 'green', groomed: true, area: 'Alpine Springs' },
    { name: 'Hanging Valley Wall', level: 'double', area: 'Alpine Springs', open: false },
  ]);
});
