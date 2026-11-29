/**
 * EXP-004: Spatial hazard footprints
 * Ingest USGS ShakeMap, actual fire perimeters/intensity, NOAA flood/wind/track layers, official areas
 * Temporal polygon intersections with verified sites; distance-to-epicenter is insufficient
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const copy = value => structuredClone(value);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const plain = (value, max = 200) => typeof value === 'string' ? value.slice(0, max * 4).replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : null;
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value ? value : null;
const instant = value => typeof value === 'string' && !Number.isNaN(Date.parse(value)) && value.length < 40 ? value : null;
const boundedNumber = (value, min, max) => finite(value) && value >= min && value <= max ? value : null;
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

const HAZARD_TYPES = Object.freeze({
  SHAKEMAP: 'SHAKEMAP',
  FIRE_PERIMETER: 'FIRE_PERIMETER',
  FIRE_INTENSITY: 'FIRE_INTENSITY',
  FLOOD: 'FLOOD',
  WIND: 'WIND',
  TRACK: 'TRACK',
  OFFICIAL_AREA: 'OFFICIAL_AREA'
});

const SOURCES = Object.freeze({
  USGS_SHAKEMAP: 'USGS_SHAKEMAP',
  NIFC_FIRE: 'NIFC_FIRE',
  MTBS_FIRE: 'MTBS_FIRE',
  NOAA_FLOOD: 'NOAA_FLOOD',
  NOAA_WIND: 'NOAA_WIND',
  NOAA_TRACK: 'NOAA_TRACK',
  FEMA_OFFICIAL: 'FEMA_OFFICIAL'
});

const INTENSITY_SCALES = Object.freeze({
  MMI: 'MMI',
  PGA: 'PGA',
  PGV: 'PGV',
  FIRE_INTENSITY: 'FIRE_INTENSITY',
  FLOOD_DEPTH: 'FLOOD_DEPTH',
  WIND_SPEED: 'WIND_SPEED'
});

const POLYGON_ID = /^[A-Za-z][A-Za-z0-9._-]{1,63}$/;
const SITE_ID = /^[A-Za-z][A-Za-z0-9._-]{1,63}$/;

function validatePolygon(geometry) {
  if (!object(geometry) || geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') {
    throw fail('Geometry must be Polygon or MultiPolygon');
  }
  if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length === 0) {
    throw fail('Polygon coordinates required');
  }
  const rings = geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat();
  for (const ring of rings) {
    if (!Array.isArray(ring) || ring.length < 4) throw fail('Polygon ring must have at least 4 coordinates');
    for (const coord of ring) {
      if (!Array.isArray(coord) || coord.length < 2 || !finite(coord[0]) || !finite(coord[1]) ||
          coord[0] < -180 || coord[0] > 180 || coord[1] < -90 || coord[1] > 90) {
        throw fail('Invalid coordinate in polygon');
      }
    }
    const first = ring[0], last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) throw fail('Polygon ring must be closed');
  }
  return true;
}

function validateIntensityRing(ring) {
  if (!object(ring)) throw fail('Intensity ring must be an object');
  const value = boundedNumber(ring.value, 0, 12);
  const scale = plain(ring.scale, 20);
  if (value === null || !scale || !Object.values(INTENSITY_SCALES).includes(scale)) {
    throw fail('Intensity ring requires value (0-12) and valid scale');
  }
  validatePolygon(ring.geometry);
  return {value, scale, geometry: ring.geometry};
}

function validateTemporalWindow(window) {
  if (!object(window)) throw fail('Temporal window must be an object');
  const start = instant(window.start);
  const end = window.end ? instant(window.end) : null;
  if (!start) throw fail('Temporal window requires start instant');
  if (end && Date.parse(end) < Date.parse(start)) throw fail('Temporal window end must be after start');
  return {start, end};
}

function validateSite(site) {
  if (!object(site)) throw fail('Site must be an object');
  const id = site.id;
  if (!id || !SITE_ID.test(id)) throw fail('Site requires valid id');
  const name = plain(site.name, 120);
  if (!name) throw fail('Site requires name');
  const location = site.location;
  if (!object(location) || !finite(location.latitude) || !finite(location.longitude) ||
      location.latitude < -90 || location.latitude > 90 || location.longitude < -180 || location.longitude > 180) {
    throw fail('Site requires valid latitude/longitude');
  }
  const verified = site.verified === true;
  const sourceCitation = plain(site.sourceCitation, 200);
  if (!sourceCitation) throw fail('Verified site requires source citation');
  return {id, name, location: {latitude: location.latitude, longitude: location.longitude}, verified, sourceCitation};
}

function pointInPolygon(point, polygon) {
  const [lon, lat] = point;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const intersect = ((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInMultiPolygon(point, multiPolygon) {
  for (const polygon of multiPolygon) {
    if (pointInPolygon(point, polygon[0])) {
      let inHole = false;
      for (let h = 1; h < polygon.length; h++) {
        if (pointInPolygon(point, polygon[h])) { inHole = true; break; }
      }
      if (!inHole) return true;
    }
  }
  return false;
}

function polygonIntersectsPolygon(poly1, poly2) {
  const rings1 = poly1.type === 'Polygon' ? [poly1.coordinates[0]] : poly1.coordinates.map(r => r[0]);
  const rings2 = poly2.type === 'Polygon' ? [poly2.coordinates[0]] : poly2.coordinates.map(r => r[0]);
  for (const ring1 of rings1) {
    for (const ring2 of rings2) {
      for (const point of ring1) {
        if (pointInPolygon(point, ring2)) return true;
      }
      for (const point of ring2) {
        if (pointInPolygon(point, ring1)) return true;
      }
    }
  }
  return false;
}

function multiPolygonIntersectsMultiPolygon(mp1, mp2) {
  for (const poly1 of mp1.coordinates) {
    for (const poly2 of mp2.coordinates) {
      if (polygonIntersectsPolygon({type: 'Polygon', coordinates: poly1}, {type: 'Polygon', coordinates: poly2})) {
        return true;
      }
    }
  }
  return false;
}

function geometryIntersects(geom1, geom2) {
  if (geom1.type === 'Polygon' && geom2.type === 'Polygon') {
    return polygonIntersectsPolygon(geom1, geom2);
  }
  if (geom1.type === 'MultiPolygon' && geom2.type === 'MultiPolygon') {
    return multiPolygonIntersectsMultiPolygon(geom1, geom2);
  }
  if (geom1.type === 'Polygon' && geom2.type === 'MultiPolygon') {
    return multiPolygonIntersectsMultiPolygon({type: 'MultiPolygon', coordinates: [geom1.coordinates]}, geom2);
  }
  if (geom1.type === 'MultiPolygon' && geom2.type === 'Polygon') {
    return multiPolygonIntersectsMultiPolygon(geom1, {type: 'MultiPolygon', coordinates: [geom2.coordinates]});
  }
  return false;
}

function createShakeMapIngestion({fetchImpl = fetch, now = () => new Date(), timeoutMs = 30000} = {}) {
  const cache = new Map();
  const USGS_SHAKEMAP_BASE = 'https://earthquake.usgs.gov/earthquakes/shakemap';

  async function fetchShakeMap(eventId) {
    const url = `${USGS_SHAKEMAP_BASE}/${eventId}/download/cont_mi.json`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {method: 'GET', headers: {Accept: 'application/geo+json,application/json'}, signal: controller.signal});
      if (!response.ok) throw fail(`USGS ShakeMap unavailable: ${response.status}`, response.status === 429 ? 429 : 502);
      const data = await response.json();
      return normalizeShakeMap(data, eventId);
    } catch (e) {
      if (e.name === 'AbortError') throw fail('USGS ShakeMap request timed out', 504);
      if (e.status) throw e;
      throw fail('USGS ShakeMap currently unavailable', 502);
    } finally { clearTimeout(timer); }
  }

  function normalizeShakeMap(raw, eventId) {
    if (!object(raw) || raw.type !== 'FeatureCollection' || !Array.isArray(raw.features)) {
      throw fail('Invalid ShakeMap GeoJSON structure', 502);
    }
    const polygons = [];
    for (const feature of raw.features) {
      if (feature.type !== 'Feature' || !feature.geometry || !feature.properties) continue;
      const intensity = feature.properties.MMI || feature.properties.PGA || feature.properties.PGV;
      if (intensity === undefined) continue;
      const scale = feature.properties.MMI !== undefined ? 'MMI' : feature.properties.PGA !== undefined ? 'PGA' : 'PGV';
      validatePolygon(feature.geometry);
      polygons.push({
        intensity: boundedNumber(intensity, 0, 12),
        scale,
        geometry: feature.geometry,
        gridSpacing: feature.properties.grid_spacing,
        eventId
      });
    }
    return {
      source: SOURCES.USGS_SHAKEMAP,
      eventId,
      fetchedAt: now().toISOString(),
      polygons,
      limitations: ['ShakeMap is a modeled ground motion estimate, not measured site damage.', 'Grid spacing varies; interpolation uncertainty not quantified.']
    };
  }

  return {fetchShakeMap, normalizeShakeMap};
}

function createFirePerimeterIngestion({fetchImpl = fetch, now = () => new Date(), timeoutMs = 30000} = {}) {
  const cache = new Map();
  const NIFC_BASE = 'https://services.nifc.gov/arcgis/rest/services';

  async function fetchFirePerimeter(fireId, source = 'NIFC') {
    let url;
    if (source === 'NIFC') {
      url = `${NIFC_BASE}/Wildfire/FeatureServer/0/query?where=FIRE_ID%20%3D%20'${fireId}'&outFields=*&f=geojson`;
    } else if (source === 'MTBS') {
      url = `https://mtbs.gov/arcgis/rest/services/MTBS/FeatureServer/0/query?where=EVENT_ID%20%3D%20'${fireId}'&outFields=*&f=geojson`;
    } else {
      throw fail('Unsupported fire source');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {method: 'GET', headers: {Accept: 'application/geo+json,application/json'}, signal: controller.signal});
      if (!response.ok) throw fail(`Fire perimeter unavailable: ${response.status}`, response.status === 429 ? 429 : 502);
      const data = await response.json();
      return normalizeFirePerimeter(data, fireId, source);
    } catch (e) {
      if (e.name === 'AbortError') throw fail('Fire perimeter request timed out', 504);
      if (e.status) throw e;
      throw fail('Fire perimeter currently unavailable', 502);
    } finally { clearTimeout(timer); }
  }

  function normalizeFirePerimeter(raw, fireId, source) {
    if (!object(raw) || raw.type !== 'FeatureCollection' || !Array.isArray(raw.features)) {
      throw fail('Invalid fire perimeter GeoJSON structure', 502);
    }
    const perimeters = [];
    const intensityRings = [];
    for (const feature of raw.features) {
      if (feature.type !== 'Feature' || !feature.geometry || !feature.properties) continue;
      validatePolygon(feature.geometry);
      const props = feature.properties;
      const perimeter = {
        fireId,
        source: source === 'NIFC' ? SOURCES.NIFC_FIRE : SOURCES.MTBS_FIRE,
        geometry: feature.geometry,
        discoveredAt: instant(props.DISCOVERY_DATE || props.DISCOVERYDATETIME || props.Ig_Date),
        containedAt: instant(props.CONTAINMENT_DATE || props.CONTAINMENTDATETIME),
        acres: boundedNumber(props.GIS_ACRES || props.ACRES, 0, 10000000),
        cause: plain(props.CAUSE || props.FIRE_CAUSE, 80),
        name: plain(props.FIRE_NAME || props.INCIDENT_NAME, 120)
      };
      perimeters.push(perimeter);

      if (props.BURN_SEVERITY || props.DNBR || props.RBR) {
        const intensityValue = boundedNumber(props.BURN_SEVERITY || props.DNBR || props.RBR, 0, 12);
        if (intensityValue !== null) {
          intensityRings.push({
            fireId,
            value: intensityValue,
            scale: 'FIRE_INTENSITY',
            geometry: feature.geometry
          });
        }
      }
    }
    return {
      source: source === 'NIFC' ? SOURCES.NIFC_FIRE : SOURCES.MTBS_FIRE,
      fireId,
      fetchedAt: now().toISOString(),
      perimeters,
      intensityRings,
      limitations: ['Fire perimeters represent mapped extent, not real-time progression.', 'Intensity derived from satellite indices, not ground validation.']
    };
  }

  return {fetchFirePerimeter, normalizeFirePerimeter};
}

function createNoaaLayerIngestion({fetchImpl = fetch, now = () => new Date(), timeoutMs = 30000} = {}) {
  const cache = new Map();

  async function fetchFloodLayer(layerId) {
    const url = `https://services.nws.noaa.gov/arcgis/rest/services/${layerId}/FeatureServer/0/query?where=1%3D1&outFields=*&f=geojson`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {method: 'GET', headers: {Accept: 'application/geo+json,application/json'}, signal: controller.signal});
      if (!response.ok) throw fail(`NOAA flood layer unavailable: ${response.status}`, response.status === 429 ? 429 : 502);
      const data = await response.json();
      return normalizeNoaaLayer(data, layerId, HAZARD_TYPES.FLOOD);
    } catch (e) {
      if (e.name === 'AbortError') throw fail('NOAA flood layer request timed out', 504);
      if (e.status) throw e;
      throw fail('NOAA flood layer currently unavailable', 502);
    } finally { clearTimeout(timer); }
  }

  async function fetchWindLayer(layerId) {
    const url = `https://services.nws.noaa.gov/arcgis/rest/services/${layerId}/FeatureServer/0/query?where=1%3D1&outFields=*&f=geojson`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {method: 'GET', headers: {Accept: 'application/geo+json,application/json'}, signal: controller.signal});
      if (!response.ok) throw fail(`NOAA wind layer unavailable: ${response.status}`, response.status === 429 ? 429 : 502);
      const data = await response.json();
      return normalizeNoaaLayer(data, layerId, HAZARD_TYPES.WIND);
    } catch (e) {
      if (e.name === 'AbortError') throw fail('NOAA wind layer request timed out', 504);
      if (e.status) throw e;
      throw fail('NOAA wind layer currently unavailable', 502);
    } finally { clearTimeout(timer); }
  }

  async function fetchTrackLayer(stormId) {
    const url = `https://services.nws.noaa.gov/arcgis/rest/services/NHC/${stormId}/FeatureServer/0/query?where=1%3D1&outFields=*&f=geojson`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {method: 'GET', headers: {Accept: 'application/geo+json,application/json'}, signal: controller.signal});
      if (!response.ok) throw fail(`NOAA track layer unavailable: ${response.status}`, response.status === 429 ? 429 : 502);
      const data = await response.json();
      return normalizeNoaaLayer(data, stormId, HAZARD_TYPES.TRACK);
    } catch (e) {
      if (e.name === 'AbortError') throw fail('NOAA track layer request timed out', 504);
      if (e.status) throw e;
      throw fail('NOAA track layer currently unavailable', 502);
    } finally { clearTimeout(timer); }
  }

  function normalizeNoaaLayer(raw, layerId, hazardType) {
    if (!object(raw) || raw.type !== 'FeatureCollection' || !Array.isArray(raw.features)) {
      throw fail('Invalid NOAA layer GeoJSON structure', 502);
    }
    const polygons = [];
    for (const feature of raw.features) {
      if (feature.type !== 'Feature' || !feature.geometry || !feature.properties) continue;
      validatePolygon(feature.geometry);
      const props = feature.properties;
      const intensity = boundedNumber(props.DEPTH || props.WIND_SPEED || props.MAXWIND || props.CATEGORY, 0, 200);
      const scale = hazardType === HAZARD_TYPES.FLOOD ? 'FLOOD_DEPTH' : 'WIND_SPEED';
      polygons.push({
        layerId,
        hazardType,
        geometry: feature.geometry,
        intensity,
        scale,
        validFrom: instant(props.VALID_FROM || props.ISSUE_TIME || props.START_TIME),
        validTo: instant(props.VALID_TO || props.EXPIRE_TIME || props.END_TIME),
        properties: copy(props)
      });
    }
    return {
      source: hazardType === HAZARD_TYPES.FLOOD ? SOURCES.NOAA_FLOOD : hazardType === HAZARD_TYPES.WIND ? SOURCES.NOAA_WIND : SOURCES.NOAA_TRACK,
      layerId,
      hazardType,
      fetchedAt: now().toISOString(),
      polygons,
      limitations: ['NOAA layers are forecast/advisory products, not observed impact.', 'Temporal validity windows must be respected for intersection analysis.']
    };
  }

  return {fetchFloodLayer, fetchWindLayer, fetchTrackLayer, normalizeNoaaLayer};
}

function createOfficialAreaIngestion({fetchImpl = fetch, now = () => new Date(), timeoutMs = 30000} = {}) {
  async function fetchFemaArea(areaId) {
    const url = `https://services.fema.gov/arcgis/rest/services/${areaId}/FeatureServer/0/query?where=1%3D1&outFields=*&f=geojson`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {method: 'GET', headers: {Accept: 'application/geo+json,application/json'}, signal: controller.signal});
      if (!response.ok) throw fail(`FEMA official area unavailable: ${response.status}`, response.status === 429 ? 429 : 502);
      const data = await response.json();
      return normalizeOfficialArea(data, areaId);
    } catch (e) {
      if (e.name === 'AbortError') throw fail('FEMA official area request timed out', 504);
      if (e.status) throw e;
      throw fail('FEMA official area currently unavailable', 502);
    } finally { clearTimeout(timer); }
  }

  function normalizeOfficialArea(raw, areaId) {
    if (!object(raw) || raw.type !== 'FeatureCollection' || !Array.isArray(raw.features)) {
      throw fail('Invalid FEMA area GeoJSON structure', 502);
    }
    const areas = [];
    for (const feature of raw.features) {
      if (feature.type !== 'Feature' || !feature.geometry || !feature.properties) continue;
      validatePolygon(feature.geometry);
      areas.push({
        areaId,
        geometry: feature.geometry,
        properties: copy(feature.properties),
        source: SOURCES.FEMA_OFFICIAL
      });
    }
    return {
      source: SOURCES.FEMA_OFFICIAL,
      areaId,
      fetchedAt: now().toISOString(),
      areas,
      limitations: ['Official areas are regulatory/administrative boundaries, not hazard footprints.']
    };
  }

  return {fetchFemaArea, normalizeOfficialArea};
}

function createTemporalPolygonIntersectionEngine({now = () => new Date()} = {}) {
  function intersectHazardWithSite(hazard, site, asOf) {
    const hazardTime = hazard.validFrom ? hazard.validFrom : hazard.fetchedAt;
    const hazardEnd = hazard.validTo || null;
    if (asOf && Date.parse(asOf) < Date.parse(hazardTime)) return null;
    if (hazardEnd && asOf && Date.parse(asOf) > Date.parse(hazardEnd)) return null;

    const sitePoint = [site.location.longitude, site.location.latitude];
    let intersects = false;
    let intensity = null;
    let scale = null;

    if (hazard.geometry) {
      if (hazard.geometry.type === 'Polygon' || hazard.geometry.type === 'MultiPolygon') {
        intersects = geometryIntersects(hazard.geometry, {type: 'Polygon', coordinates: [[sitePoint, sitePoint, sitePoint, sitePoint]]});
      }
    } else if (hazard.polygons) {
      for (const poly of hazard.polygons) {
        if (geometryIntersects(poly.geometry, {type: 'Polygon', coordinates: [[sitePoint, sitePoint, sitePoint, sitePoint]]})) {
          intersects = true;
          intensity = poly.intensity ?? poly.value;
          scale = poly.scale;
          break;
        }
      }
    } else if (hazard.perimeters) {
      for (const perimeter of hazard.perimeters) {
        if (geometryIntersects(perimeter.geometry, {type: 'Polygon', coordinates: [[sitePoint, sitePoint, sitePoint, sitePoint]]})) {
          intersects = true;
          break;
        }
      }
      for (const ring of hazard.intensityRings || []) {
        if (geometryIntersects(ring.geometry, {type: 'Polygon', coordinates: [[sitePoint, sitePoint, sitePoint, sitePoint]]})) {
          intensity = ring.value;
          scale = ring.scale;
          break;
        }
      }
    } else if (hazard.areas) {
      for (const area of hazard.areas) {
        if (geometryIntersects(area.geometry, {type: 'Polygon', coordinates: [[sitePoint, sitePoint, sitePoint, sitePoint]]})) {
          intersects = true;
          break;
        }
      }
    }

    if (!intersects) return null;

    return {
      siteId: site.id,
      siteName: site.name,
      hazardId: hazard.eventId || hazard.fireId || hazard.layerId || hazard.areaId,
      hazardType: hazard.hazardType || (hazard.source === SOURCES.USGS_SHAKEMAP ? HAZARD_TYPES.SHAKEMAP :
        hazard.source === SOURCES.NIFC_FIRE || hazard.source === SOURCES.MTBS_FIRE ? HAZARD_TYPES.FIRE_PERIMETER :
        hazard.source === SOURCES.NOAA_FLOOD ? HAZARD_TYPES.FLOOD :
        hazard.source === SOURCES.NOAA_WIND ? HAZARD_TYPES.WIND :
        hazard.source === SOURCES.NOAA_TRACK ? HAZARD_TYPES.TRACK :
        HAZARD_TYPES.OFFICIAL_AREA),
      source: hazard.source,
      intersectedAt: now().toISOString(),
      intensity,
      scale,
      temporalOverlap: {hazardStart: hazardTime, hazardEnd, asOf},
      exposureScore: calculateExposureScore(intensity, scale, hazard.hazardType)
    };
  }

  function calculateExposureScore(intensity, scale, hazardType) {
    if (intensity === null || intensity === undefined) return 'UNAVAILABLE';
    const normalized = normalizeIntensity(intensity, scale);
    if (normalized === null) return 'UNAVAILABLE';
    if (normalized >= 8) return 'SEVERE';
    if (normalized >= 6) return 'HIGH';
    if (normalized >= 4) return 'MODERATE';
    if (normalized >= 2) return 'LOW';
    return 'MINIMAL';
  }

  function normalizeIntensity(value, scale) {
    if (value === null || value === undefined) return null;
    switch (scale) {
      case 'MMI': return Math.min(12, Math.max(0, value));
      case 'PGA': return Math.min(12, Math.max(0, value * 100));
      case 'PGV': return Math.min(12, Math.max(0, value * 10));
      case 'FIRE_INTENSITY': return Math.min(12, Math.max(0, value));
      case 'FLOOD_DEPTH': return Math.min(12, Math.max(0, value / 0.5));
      case 'WIND_SPEED': return Math.min(12, Math.max(0, value / 15));
      default: return null;
    }
  }

  function intersectHazardsWithSites(hazards, sites, asOf) {
    const results = [];
    for (const hazard of hazards) {
      for (const site of sites) {
        const intersection = intersectHazardWithSite(hazard, site, asOf);
        if (intersection) results.push(intersection);
      }
    }
    return results.sort((a, b) => {
      const scoreOrder = {SEVERE: 5, HIGH: 4, MODERATE: 3, LOW: 2, MINIMAL: 1, UNAVAILABLE: 0};
      return (scoreOrder[b.exposureScore] || 0) - (scoreOrder[a.exposureScore] || 0);
    });
  }

  return {intersectHazardWithSite, intersectHazardsWithSites, calculateExposureScore, normalizeIntensity};
}

function createSpatialHazardRegistry({filename, now = () => new Date(), maxHazards = 500, maxSites = 1000} = {}) {
  if (typeof filename !== 'string' || !path.isAbsolute(filename)) throw new TypeError('Absolute local registry path required');
  let serial = Promise.resolve();
  const work = fn => { const t = serial.then(fn); serial = t.catch(() => {}); return t; };

  async function read() {
    let x;
    try { x = JSON.parse(await fs.readFile(filename, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return {version: 1, revision: 0, hazards: [], sites: []}; throw fail('Local spatial hazard registry unreadable', 409); }
    if (x?.version !== 1 || !Number.isSafeInteger(x.revision) || x.revision < 0 ||
        !Array.isArray(x.hazards) || x.hazards.length > maxHazards ||
        !Array.isArray(x.sites) || x.sites.length > maxSites) {
      throw fail('Local spatial hazard registry schema or capacity mismatch', 409);
    }
    return x;
  }

  async function listHazards() {
    return work(async () => { const db = await read(); return {version: db.version, revision: db.revision, hazards: db.hazards.map(copy), total: db.hazards.length}; });
  }

  async function listSites() {
    return work(async () => { const db = await read(); return {version: db.version, revision: db.revision, sites: db.sites.map(copy), total: db.sites.length}; });
  }

  async function addHazard(input) {
    const hazard = normalizeHazard(input, {now});
    return work(async () => {
      const db = await read();
      if (db.hazards.length >= maxHazards) throw fail('Spatial hazard registry capacity reached', 409);
      const id = 'hazard-' + randomUUID();
      const item = {id, createdAt: now().toISOString(), evidenceHash: sha(hazard), hazard};
      db.hazards.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function addSite(input) {
    const site = validateSite(input);
    return work(async () => {
      const db = await read();
      if (db.sites.length >= maxSites) throw fail('Site registry capacity reached', 409);
      if (db.sites.some(s => s.id === site.id)) return {status: 'ALREADY_EXISTS', id: site.id, revision: db.revision};
      const item = {id: site.id, createdAt: now().toISOString(), evidenceHash: sha(site), site};
      db.sites.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  return {listHazards, listSites, addHazard, addSite};
}

function normalizeHazard(input, {now} = {}) {
  if (!object(input)) throw fail('Hazard must be an object');
  const type = plain(input.type, 30);
  if (!type || !Object.values(HAZARD_TYPES).includes(type)) throw fail('Hazard requires valid type');
  const source = plain(input.source, 30);
  if (!source || !Object.values(SOURCES).includes(source)) throw fail('Hazard requires valid source');
  const eventId = plain(input.eventId, 60);
  const fireId = plain(input.fireId, 60);
  const layerId = plain(input.layerId, 60);
  const areaId = plain(input.areaId, 60);
  if (!eventId && !fireId && !layerId && !areaId) throw fail('Hazard requires eventId, fireId, layerId, or areaId');
  const geometry = input.geometry;
  const polygons = input.polygons;
  const perimeters = input.perimeters;
  const intensityRings = input.intensityRings;
  const areas = input.areas;
  if (!geometry && !polygons && !perimeters && !areas) throw fail('Hazard requires geometry, polygons, perimeters, or areas');
  if (geometry) validatePolygon(geometry);
  if (polygons) for (const p of polygons) { validatePolygon(p.geometry); if (p.intensity !== undefined) boundedNumber(p.intensity, 0, 12); }
  if (perimeters) for (const p of perimeters) validatePolygon(p.geometry);
  if (intensityRings) for (const r of intensityRings) validateIntensityRing(r);
  if (areas) for (const a of areas) validatePolygon(a.geometry);
  const temporalWindow = input.temporalWindow ? validateTemporalWindow(input.temporalWindow) : null;
  return {type, source, eventId, fireId, layerId, areaId, geometry, polygons, perimeters, intensityRings, areas, temporalWindow, fetchedAt: now().toISOString()};
}

export function createSpatialHazardService({
  shakemap = createShakeMapIngestion(),
  fire = createFirePerimeterIngestion(),
  noaa = createNoaaLayerIngestion(),
  official = createOfficialAreaIngestion(),
  engine = createTemporalPolygonIntersectionEngine(),
  registry = null,
  now = () => new Date()
} = {}) {
  return {
    shakemap,
    fire,
    noaa,
    official,
    engine,
    registry,
    async analyze({hazardIds, siteIds, asOf = null} = {}) {
      if (!registry) throw fail('Registry not configured', 403);
      const hazardsData = await registry.listHazards();
      const sitesData = await registry.listSites();
      const hazards = hazardIds ? hazardsData.hazards.filter(h => hazardIds.includes(h.id)).map(h => h.hazard) : hazardsData.hazards.map(h => h.hazard);
      const sites = siteIds ? sitesData.sites.filter(s => siteIds.includes(s.id)).map(s => s.site) : sitesData.sites.map(s => s.site);
      return engine.intersectHazardsWithSites(hazards, sites, asOf);
    }
  };
}

export {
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
};