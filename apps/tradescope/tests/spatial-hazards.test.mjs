import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {
  HAZARD_TYPES,
  SOURCES,
  INTENSITY_SCALES,
  createShakeMapIngestion,
  createFirePerimeterIngestion,
  createNoaaLayerIngestion,
  createOfficialAreaIngestion,
  createTemporalPolygonIntersectionEngine,
  createSpatialHazardRegistry,
  validatePolygon,
  validateIntensityRing,
  validateTemporalWindow,
  validateSite,
  geometryIntersects,
  pointInPolygon,
  pointInMultiPolygon
} from '../lib/spatial-hazards.mjs';

const NOW = Date.parse('2026-11-12T18:00:00Z');
const iso = value => new Date(value).toISOString();

const SQUARE_POLYGON = {
  type: 'Polygon',
  coordinates: [[
    [-122.5, 37.5],
    [-122.0, 37.5],
    [-122.0, 38.0],
    [-122.5, 38.0],
    [-122.5, 37.5]
  ]]
};

const MULTI_POLYGON = {
  type: 'MultiPolygon',
  coordinates: [[
    [[-122.5, 37.5], [-122.0, 37.5], [-122.0, 38.0], [-122.5, 38.0], [-122.5, 37.5]]
  ], [
    [[-121.5, 37.5], [-121.0, 37.5], [-121.0, 38.0], [-121.5, 38.0], [-121.5, 37.5]]
  ]]
};

const TEST_SITE = {
  id: 'site-1',
  name: 'Test Facility',
  location: {latitude: 37.7, longitude: -122.2},
  verified: true,
  sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1'
};

const TEST_SITE_OUTSIDE = {
  id: 'site-2',
  name: 'Outside Facility',
  location: {latitude: 39.0, longitude: -120.0},
  verified: true,
  sourceCitation: 'SEC_FILING:0001234567-26-000002:exhibit-10.1'
};

async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), 'spatial-hazards-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const filename = join(directory, 'hazards.json');
  return {filename, now: () => new Date(NOW)};
}

test('validatePolygon accepts valid Polygon', () => {
  assert.doesNotThrow(() => validatePolygon(SQUARE_POLYGON));
});

test('validatePolygon accepts valid MultiPolygon', () => {
  assert.doesNotThrow(() => validatePolygon(MULTI_POLYGON));
});

test('validatePolygon rejects invalid geometry type', () => {
  assert.throws(() => validatePolygon({type: 'Point', coordinates: [0, 0]}), {message: /Geometry must be Polygon or MultiPolygon/});
});

test('validatePolygon rejects unclosed ring', () => {
  const bad = {type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1]]]};
  assert.throws(() => validatePolygon(bad), {message: /Polygon ring must be closed/});
});

test('validatePolygon rejects invalid coordinates', () => {
  const bad = {type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [200, 1], [0, 0]]]};
  assert.throws(() => validatePolygon(bad), {message: /Invalid coordinate/});
});

test('validateIntensityRing accepts valid ring', () => {
  const ring = {value: 6, scale: 'MMI', geometry: SQUARE_POLYGON};
  const result = validateIntensityRing(ring);
  assert.equal(result.value, 6);
  assert.equal(result.scale, 'MMI');
});

test('validateIntensityRing rejects invalid scale', () => {
  const ring = {value: 6, scale: 'INVALID', geometry: SQUARE_POLYGON};
  assert.throws(() => validateIntensityRing(ring), {message: /valid scale/});
});

test('validateIntensityRing rejects out of range value', () => {
  const ring = {value: 15, scale: 'MMI', geometry: SQUARE_POLYGON};
  assert.throws(() => validateIntensityRing(ring), {message: /value \(0-12\)/});
});

test('validateTemporalWindow accepts valid window', () => {
  const window = {start: '2026-11-10T00:00:00Z', end: '2026-11-12T00:00:00Z'};
  const result = validateTemporalWindow(window);
  assert.equal(result.start, '2026-11-10T00:00:00Z');
  assert.equal(result.end, '2026-11-12T00:00:00Z');
});

test('validateTemporalWindow rejects end before start', () => {
  const window = {start: '2026-11-12T00:00:00Z', end: '2026-11-10T00:00:00Z'};
  assert.throws(() => validateTemporalWindow(window), {message: /end must be after start/});
});

test('validateSite accepts valid site', () => {
  const result = validateSite(TEST_SITE);
  assert.equal(result.id, 'site-1');
  assert.equal(result.name, 'Test Facility');
  assert.equal(result.verified, true);
});

test('validateSite rejects unverified site without citation', () => {
  const site = {...TEST_SITE, verified: false, sourceCitation: ''};
  assert.throws(() => validateSite(site), {message: /source citation/});
});

test('validateSite rejects invalid coordinates', () => {
  const site = {...TEST_SITE, location: {latitude: 100, longitude: -122.2}};
  assert.throws(() => validateSite(site), {message: /valid latitude/});
});

test('pointInPolygon detects point inside polygon', () => {
  const point = [-122.2, 37.7];
  assert.equal(pointInPolygon(point, SQUARE_POLYGON.coordinates[0]), true);
});

test('pointInPolygon detects point outside polygon', () => {
  const point = [-120.0, 39.0];
  assert.equal(pointInPolygon(point, SQUARE_POLYGON.coordinates[0]), false);
});

test('pointInMultiPolygon detects point in first polygon', () => {
  const point = [-122.2, 37.7];
  assert.equal(pointInMultiPolygon(point, MULTI_POLYGON.coordinates), true);
});

test('pointInMultiPolygon detects point in second polygon', () => {
  const point = [-121.2, 37.7];
  assert.equal(pointInMultiPolygon(point, MULTI_POLYGON.coordinates), true);
});

test('pointInMultiPolygon detects point outside all polygons', () => {
  const point = [-120.0, 39.0];
  assert.equal(pointInMultiPolygon(point, MULTI_POLYGON.coordinates), false);
});

test('geometryIntersects detects Polygon-Polygon intersection', () => {
  const poly1 = {type: 'Polygon', coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]]};
  const poly2 = {type: 'Polygon', coordinates: [[[1, 1], [3, 1], [3, 3], [1, 3], [1, 1]]]};
  assert.equal(geometryIntersects(poly1, poly2), true);
});

test('geometryIntersects detects no intersection', () => {
  const poly1 = {type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]};
  const poly2 = {type: 'Polygon', coordinates: [[[2, 2], [3, 2], [3, 3], [2, 3], [2, 2]]]};
  assert.equal(geometryIntersects(poly1, poly2), false);
});

test('geometryIntersects detects MultiPolygon-Polygon intersection', () => {
  const multi = {type: 'MultiPolygon', coordinates: [[[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]]]};
  const poly = {type: 'Polygon', coordinates: [[[1, 1], [3, 1], [3, 3], [1, 3], [1, 1]]]};
  assert.equal(geometryIntersects(multi, poly), true);
});

test('createTemporalPolygonIntersectionEngine calculates exposure score', () => {
  const engine = createTemporalPolygonIntersectionEngine({now: () => new Date(NOW)});
  assert.equal(engine.calculateExposureScore(8, 'MMI', 'SHAKEMAP'), 'SEVERE');
  assert.equal(engine.calculateExposureScore(6, 'MMI', 'SHAKEMAP'), 'HIGH');
  assert.equal(engine.calculateExposureScore(4, 'MMI', 'SHAKEMAP'), 'MODERATE');
  assert.equal(engine.calculateExposureScore(2, 'MMI', 'SHAKEMAP'), 'LOW');
  assert.equal(engine.calculateExposureScore(1, 'MMI', 'SHAKEMAP'), 'MINIMAL');
  assert.equal(engine.calculateExposureScore(null, 'MMI', 'SHAKEMAP'), 'UNAVAILABLE');
});

test('createTemporalPolygonIntersectionEngine normalizes intensity', () => {
  const engine = createTemporalPolygonIntersectionEngine({now: () => new Date(NOW)});
  assert.equal(engine.normalizeIntensity(6, 'MMI'), 6);
  assert.equal(engine.normalizeIntensity(0.5, 'PGA'), 50);
  assert.equal(engine.normalizeIntensity(10, 'WIND_SPEED'), 0.6666666666666666);
  assert.equal(engine.normalizeIntensity(null, 'MMI'), null);
});

test('createTemporalPolygonIntersectionEngine intersects hazard with site', () => {
  const engine = createTemporalPolygonIntersectionEngine({now: () => new Date(NOW)});
  const hazard = {
    source: SOURCES.USGS_SHAKEMAP,
    eventId: 'usgs:test',
    hazardType: HAZARD_TYPES.SHAKEMAP,
    polygons: [{intensity: 7, scale: 'MMI', geometry: SQUARE_POLYGON}],
    fetchedAt: iso(NOW)
  };
  const result = engine.intersectHazardWithSite(hazard, TEST_SITE, null);
  assert.ok(result);
  assert.equal(result.siteId, 'site-1');
  assert.equal(result.exposureScore, 'HIGH');
  assert.equal(result.intensity, 7);
});

test('createTemporalPolygonIntersectionEngine returns null for site outside hazard', () => {
  const engine = createTemporalPolygonIntersectionEngine({now: () => new Date(NOW)});
  const hazard = {
    source: SOURCES.USGS_SHAKEMAP,
    eventId: 'usgs:test',
    hazardType: HAZARD_TYPES.SHAKEMAP,
    polygons: [{intensity: 7, scale: 'MMI', geometry: SQUARE_POLYGON}],
    fetchedAt: iso(NOW)
  };
  const result = engine.intersectHazardWithSite(hazard, TEST_SITE_OUTSIDE, null);
  assert.equal(result, null);
});

test('createTemporalPolygonIntersectionEngine respects temporal window', () => {
  const engine = createTemporalPolygonIntersectionEngine({now: () => new Date(NOW)});
  const hazard = {
    source: SOURCES.USGS_SHAKEMAP,
    eventId: 'usgs:test',
    hazardType: HAZARD_TYPES.SHAKEMAP,
    polygons: [{intensity: 7, scale: 'MMI', geometry: SQUARE_POLYGON}],
    fetchedAt: iso(NOW),
    validFrom: '2026-11-15T00:00:00Z'
  };
  const result = engine.intersectHazardWithSite(hazard, TEST_SITE, '2026-11-12T00:00:00Z');
  assert.equal(result, null);
});

test('createTemporalPolygonIntersectionEngine intersects multiple hazards with sites', () => {
  const engine = createTemporalPolygonIntersectionEngine({now: () => new Date(NOW)});
  const hazards = [
    {source: SOURCES.USGS_SHAKEMAP, eventId: 'usgs:1', hazardType: HAZARD_TYPES.SHAKEMAP, polygons: [{intensity: 7, scale: 'MMI', geometry: SQUARE_POLYGON}], fetchedAt: iso(NOW)},
    {source: SOURCES.NIFC_FIRE, fireId: 'fire:1', hazardType: HAZARD_TYPES.FIRE_PERIMETER, perimeters: [{geometry: SQUARE_POLYGON}], intensityRings: [{value: 5, scale: 'FIRE_INTENSITY', geometry: SQUARE_POLYGON}], fetchedAt: iso(NOW)}
  ];
  const sites = [TEST_SITE, TEST_SITE_OUTSIDE];
  const results = engine.intersectHazardsWithSites(hazards, sites, null);
  assert.equal(results.length, 2);
  assert.equal(results[0].exposureScore, 'HIGH');
  assert.equal(results[1].exposureScore, 'MODERATE');
});

test('createSpatialHazardRegistry records and retrieves hazards', async t => {
  const {filename, now} = await setup(t);
  const registry = createSpatialHazardRegistry({filename, now, maxHazards: 10, maxSites: 10});
  const hazard = {
    type: HAZARD_TYPES.SHAKEMAP,
    source: SOURCES.USGS_SHAKEMAP,
    eventId: 'usgs:test',
    polygons: [{intensity: 6, scale: 'MMI', geometry: SQUARE_POLYGON}],
    fetchedAt: iso(NOW)
  };
  const added = await registry.addHazard(hazard);
  assert.equal(added.status, 'RECORDED');
  const listed = await registry.listHazards();
  assert.equal(listed.total, 1);
  assert.equal(listed.hazards[0].hazard.type, HAZARD_TYPES.SHAKEMAP);
});

test('createSpatialHazardRegistry records and retrieves sites', async t => {
  const {filename, now} = await setup(t);
  const registry = createSpatialHazardRegistry({filename, now, maxHazards: 10, maxSites: 10});
  const added = await registry.addSite(TEST_SITE);
  assert.equal(added.status, 'RECORDED');
  const listed = await registry.listSites();
  assert.equal(listed.total, 1);
  assert.equal(listed.sites[0].site.id, 'site-1');
});

test('createSpatialHazardRegistry rejects duplicate site', async t => {
  const {filename, now} = await setup(t);
  const registry = createSpatialHazardRegistry({filename, now, maxHazards: 10, maxSites: 10});
  await registry.addSite(TEST_SITE);
  const added = await registry.addSite(TEST_SITE);
  assert.equal(added.status, 'ALREADY_EXISTS');
});

test('createSpatialHazardRegistry enforces capacity', async t => {
  const {filename, now} = await setup(t);
  const registry = createSpatialHazardRegistry({filename, now, maxHazards: 2, maxSites: 2});
  await registry.addHazard({type: HAZARD_TYPES.SHAKEMAP, source: SOURCES.USGS_SHAKEMAP, eventId: 'usgs:1', polygons: [{intensity: 6, scale: 'MMI', geometry: SQUARE_POLYGON}], fetchedAt: iso(NOW)});
  await registry.addHazard({type: HAZARD_TYPES.SHAKEMAP, source: SOURCES.USGS_SHAKEMAP, eventId: 'usgs:2', polygons: [{intensity: 6, scale: 'MMI', geometry: SQUARE_POLYGON}], fetchedAt: iso(NOW)});
  await assert.rejects(registry.addHazard({type: HAZARD_TYPES.SHAKEMAP, source: SOURCES.USGS_SHAKEMAP, eventId: 'usgs:3', polygons: [{intensity: 6, scale: 'MMI', geometry: SQUARE_POLYGON}], fetchedAt: iso(NOW)}), {message: /capacity reached/});
});

test('createSpatialHazardService analyzes hazards and sites', async t => {
  const {filename, now} = await setup(t);
  const registry = createSpatialHazardRegistry({filename, now, maxHazards: 10, maxSites: 10});
  const engine = createTemporalPolygonIntersectionEngine({now});
  const service = await import('../lib/spatial-hazards.mjs');
  const spatialService = service.createSpatialHazardService({registry, engine, now});
  await registry.addHazard({type: HAZARD_TYPES.SHAKEMAP, source: SOURCES.USGS_SHAKEMAP, eventId: 'usgs:test', polygons: [{intensity: 7, scale: 'MMI', geometry: SQUARE_POLYGON}], fetchedAt: iso(NOW)});
  await registry.addSite(TEST_SITE);
  const results = await spatialService.analyze({asOf: null});
  assert.equal(results.length, 1);
  assert.equal(results[0].siteId, 'site-1');
  assert.equal(results[0].exposureScore, 'HIGH');
});

test('createSpatialHazardService requires registry', async t => {
  const engine = createTemporalPolygonIntersectionEngine({now: () => new Date(NOW)});
  const service = await import('../lib/spatial-hazards.mjs');
  const spatialService = service.createSpatialHazardService({engine, now: () => new Date(NOW)});
  await assert.rejects(spatialService.analyze({}), {message: /Registry not configured/});
});

test('HAZARD_TYPES constants are correct', () => {
  assert.equal(HAZARD_TYPES.SHAKEMAP, 'SHAKEMAP');
  assert.equal(HAZARD_TYPES.FIRE_PERIMETER, 'FIRE_PERIMETER');
  assert.equal(HAZARD_TYPES.FIRE_INTENSITY, 'FIRE_INTENSITY');
  assert.equal(HAZARD_TYPES.FLOOD, 'FLOOD');
  assert.equal(HAZARD_TYPES.WIND, 'WIND');
  assert.equal(HAZARD_TYPES.TRACK, 'TRACK');
  assert.equal(HAZARD_TYPES.OFFICIAL_AREA, 'OFFICIAL_AREA');
});

test('SOURCES constants are correct', () => {
  assert.equal(SOURCES.USGS_SHAKEMAP, 'USGS_SHAKEMAP');
  assert.equal(SOURCES.NIFC_FIRE, 'NIFC_FIRE');
  assert.equal(SOURCES.MTBS_FIRE, 'MTBS_FIRE');
  assert.equal(SOURCES.NOAA_FLOOD, 'NOAA_FLOOD');
  assert.equal(SOURCES.NOAA_WIND, 'NOAA_WIND');
  assert.equal(SOURCES.NOAA_TRACK, 'NOAA_TRACK');
  assert.equal(SOURCES.FEMA_OFFICIAL, 'FEMA_OFFICIAL');
});

test('INTENSITY_SCALES constants are correct', () => {
  assert.equal(INTENSITY_SCALES.MMI, 'MMI');
  assert.equal(INTENSITY_SCALES.PGA, 'PGA');
  assert.equal(INTENSITY_SCALES.PGV, 'PGV');
  assert.equal(INTENSITY_SCALES.FIRE_INTENSITY, 'FIRE_INTENSITY');
  assert.equal(INTENSITY_SCALES.FLOOD_DEPTH, 'FLOOD_DEPTH');
  assert.equal(INTENSITY_SCALES.WIND_SPEED, 'WIND_SPEED');
});