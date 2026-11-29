import test from 'node:test';
import assert from 'node:assert/strict';
import {createOutcomeAttribution, LIMITATIONS} from '../lib/outcome-attribution.mjs';

const calendar = new Set([
  '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06',
  '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13'
]);

const stockBars = [
  {date: '2026-11-03', c: 100}, {date: '2026-11-04', c: 101},
  {date: '2026-11-05', c: 103}, {date: '2026-11-06', c: 104},
  {date: '2026-11-09', c: 105}, {date: '2026-11-10', c: 106},
  {date: '2026-11-11', c: 107}, {date: '2026-11-12', c: 108}, {date: '2026-11-13', c: 109}
];

const benchBars = [
  {date: '2026-11-03', c: 400}, {date: '2026-11-04', c: 401},
  {date: '2026-11-05', c: 402}, {date: '2026-11-06', c: 402.5},
  {date: '2026-11-09', c: 403}, {date: '2026-11-10', c: 403.5},
  {date: '2026-11-11', c: 404}, {date: '2026-11-12', c: 404.5}, {date: '2026-11-13', c: 405}
];

const earningsCal = [{date: '2026-11-05', symbol: 'NVDA', eps: 1.2}];
const macroCal = [{date: '2026-11-04', event: 'CPI', value: 3.2}];
const sectorMoves = [{date: '2026-11-05', sector: 'Technology', returnPct: 1.5}];
const newsEvents = [{date: '2026-11-05', headline: 'Tech rally', source: 'Reuters'}];

test('event window definition with pre/event/post periods', () => {
  const attr = createOutcomeAttribution({calendar});
  const window = attr.defineWindow('2026-11-05T15:00:00Z', {preDays: 5, eventDays: 1, postDays: 5});
  assert.equal(window.preWindow.days, 5);
  assert.equal(window.eventWindow.days, 1);
  assert.equal(window.postWindow.days, 5);
  assert.equal(window.referenceSession, '2026-11-04');
  assert.equal(window.preStart, '2026-10-29');
  assert.equal(window.postEnd, '2026-11-12');
});

test('after-hours event uses prior session as reference', () => {
  const attr = createOutcomeAttribution({calendar});
  const window = attr.defineWindow('2026-11-05T21:30:00Z', {preDays: 5, eventDays: 1, postDays: 5});
  assert.equal(window.eventType, 'after_hours');
  assert.equal(window.referenceSession, '2026-11-05');
});

test('non-trading day event uses previous trading session', () => {
  const attr = createOutcomeAttribution({calendar});
  const window = attr.defineWindow('2026-11-07T10:00:00Z', {preDays: 5, eventDays: 1, postDays: 5});
  assert.equal(window.eventType, 'non_trading');
  assert.equal(window.referenceSession, '2026-11-06');
});

test('window validation rejects invalid day counts', () => {
  const attr = createOutcomeAttribution({calendar});
  assert.throws(() => attr.defineWindow('2026-11-05T15:00:00Z', {preDays: 0}), /Pre-event window must be/);
  assert.throws(() => attr.defineWindow('2026-11-05T15:00:00Z', {preDays: 300}), /cannot exceed/);
  assert.throws(() => attr.defineWindow('2026-11-05T15:00:00Z', {eventDays: 0}), /Event window must be 1-5/);
  assert.throws(() => attr.defineWindow('2026-11-05T15:00:00Z', {postDays: 0}), /Post-event window must be/);
});

test('split/dividend adjustment applies factors', () => {
  const attr = createOutcomeAttribution({calendar});
  const bars = [{date: '2026-11-05', c: 100}, {date: '2026-11-06', c: 50}];
  const adjustments = [{date: '2026-11-06', factor: 2}];
  const adjusted = attr.adjustForSplitsDividends(bars, adjustments);
  assert.equal(adjusted[1].c, 100);
  assert.equal(adjusted[1].adjusted, true);
});

test('confounder identification finds earnings, macro, sector, news', () => {
  const attr = createOutcomeAttribution({
    calendar,
    earningsCalendar: earningsCal,
    macroCalendar: macroCal,
    sectorData: {moves: sectorMoves},
    newsEvents
  });
  const window = attr.defineWindow('2026-11-05T15:00:00Z', {preDays: 2, eventDays: 1, postDays: 2});
  const confounders = attr.identifyConfounders(window, earningsCal, macroCal, sectorMoves, newsEvents);
  assert.equal(confounders.length, 4);
  assert(confounders.some(c => c.type === 'earnings'));
  assert(confounders.some(c => c.type === 'macro'));
  assert(confounders.some(c => c.type === 'sector_move'));
  assert(confounders.some(c => c.type === 'news'));
});

test('sector control returns benchmark-style returns', () => {
  const sectorBars = [
    {date: '2026-11-03', c: 200}, {date: '2026-11-04', c: 201},
    {date: '2026-11-05', c: 203}, {date: '2026-11-06', c: 204}
  ];
  const attr = createOutcomeAttribution({calendar, sectorData: {bars: {Technology: sectorBars}}});
  const control = attr.sectorControlReturn(sectorBars, '2026-11-04', [1, 2]);
  assert.equal(control.length, 2);
  assert.equal(control[0].horizon, 1);
  assert.equal(control[0].returnPct, Number(((203/201-1)*100).toFixed(4)));
});

test('computeAssociation returns relative returns with explicit not-causation labeling', () => {
  const attr = createOutcomeAttribution({calendar});
  const window = attr.defineWindow('2026-11-05T15:00:00Z', {preDays: 2, eventDays: 1, postDays: 5});
  const assoc = attr.computeAssociation(stockBars, benchBars, window, [1, 5]);
  assert.equal(assoc.length, 2);
  assert.equal(assoc[0].horizon, 1);
  assert.equal(assoc[0].stockReturnPct, Number(((103/101-1)*100).toFixed(4)));
  assert.equal(assoc[0].benchmarkReturnPct, Number(((402/401-1)*100).toFixed(4)));
  assert.equal(assoc[0].relativeReturnPct, Number((assoc[0].stockReturnPct - assoc[0].benchmarkReturnPct).toFixed(4)));
});

test('attributeOutcome returns full attribution with limitations', async () => {
  const attr = createOutcomeAttribution({
    calendar,
    earningsCalendar: earningsCal,
    macroCalendar: macroCal,
    sectorData: {moves: sectorMoves, bars: {Technology: stockBars}},
    newsEvents
  });
  const result = await attr.attributeOutcome('NVDA', '2026-11-05T15:00:00Z', {
    preDays: 2, eventDays: 1, postDays: 5, horizons: [1, 5], benchmark: 'SPY', sector: 'Technology'
  });
  assert.equal(result.symbol, 'NVDA');
  assert.equal(result.eventInstant, '2026-11-05T15:00:00Z');
  assert.equal(result.benchmark, 'SPY');
  assert.equal(result.sector, 'Technology');
  assert(result.confounders.length >= 3);
  assert(result.sectorControl);
  assert(result.limitations.some(l => /association.*causation/i.test(l)));
  assert(result.limitations.some(l => /not.*trading signal/i.test(l)));
  assert.equal(result.methodology, 'event-window-association-v1');
});

test('invalid symbol rejected', () => {
  const attr = createOutcomeAttribution({calendar});
  assert.throws(() => attr.attributeOutcome('invalid', '2026-11-05T15:00:00Z'), /Invalid symbol/);
  assert.throws(() => attr.attributeOutcome('nvda', '2026-11-05T15:00:00Z'), /Invalid symbol/);
});

test('invalid timestamp rejected', () => {
  const attr = createOutcomeAttribution({calendar});
  assert.throws(() => attr.attributeOutcome('NVDA', '2026-11-05'), /ISO 8601/);
  assert.throws(() => attr.attributeOutcome('NVDA', 'not-a-date'), /ISO 8601/);
});

test('limitations array contains required disclaimers', () => {
  assert(LIMITATIONS.some(l => /association.*causation/i.test(l)));
  assert(LIMITATIONS.some(l => /confounders/i.test(l)));
  assert(LIMITATIONS.some(l => /split.*dividend/i.test(l)));
  assert(LIMITATIONS.some(l => /after-hours/i.test(l)));
  assert(LIMITATIONS.some(l => /single-venue/i.test(l)));
  assert(LIMITATIONS.some(l => /descriptive research/i.test(l)));
});

test('sessionForEvent and isAfterHours helpers work correctly', () => {
  const attr = createOutcomeAttribution({calendar});
  assert.equal(attr.isAfterHours('2026-11-05T14:00:00Z'), false);
  assert.equal(attr.isAfterHours('2026-11-05T21:30:00Z'), true);
  assert.equal(attr.isAfterHours('2026-11-05T04:00:00Z'), true);
  const session = attr.sessionForEvent('2026-11-05T15:00:00Z', calendar);
  assert.equal(session.session, '2026-11-05');
  assert.equal(session.type, 'regular');
  assert.equal(session.referenceSession, '2026-11-04');
});