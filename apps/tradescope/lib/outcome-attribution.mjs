/**
 * MKT-001: Event-window outcome attribution engine
 * Licensed split/dividend-adjusted equities/ETFs and eligible benchmarks, after-hours clocks, trading calendars, sector controls, confounders
 * Reports observed association, not unsupported causation
 */
'use strict';

const DAY_MS = 86_400_000;
const TRADING_HOURS = { open: '09:30', close: '16:00', timezone: 'America/New_York' };
const MAX_WINDOW_DAYS = 252;
const MIN_WINDOW_DAYS = 1;

const err = (message, status = 400) => Object.assign(new Error(message), { status });
const isoInstant = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value) && !Number.isNaN(Date.parse(value));
const isoDay = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const finiteNum = (value) => typeof value === 'number' && Number.isFinite(value);
const copy = (value) => structuredClone(value);

const SECTORS = Object.freeze([
  'Technology', 'Healthcare', 'Financials', 'Consumer Discretionary', 'Consumer Staples',
  'Industrials', 'Energy', 'Utilities', 'Materials', 'Real Estate', 'Communication Services'
]);

const CONFOUNDER_TYPES = Object.freeze([
  'earnings', 'macro', 'sector_move', 'dividend', 'split', 'index_rebalance', 'news', 'guidance'
]);

function validateSymbol(symbol) {
  if (!symbol || typeof symbol !== 'string' || !/^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol)) {
    throw err('Invalid symbol format');
  }
  return symbol;
}

function validateWindow(preDays, eventDays, postDays) {
  if (!Number.isInteger(preDays) || preDays < MIN_WINDOW_DAYS || preDays > MAX_WINDOW_DAYS) {
    throw err(`Pre-event window must be ${MIN_WINDOW_DAYS}-${MAX_WINDOW_DAYS} trading days`);
  }
  if (!Number.isInteger(eventDays) || eventDays < 1 || eventDays > 5) {
    throw err('Event window must be 1-5 trading days');
  }
  if (!Number.isInteger(postDays) || postDays < MIN_WINDOW_DAYS || postDays > MAX_WINDOW_DAYS) {
    throw err(`Post-event window must be ${MIN_WINDOW_DAYS}-${MAX_WINDOW_DAYS} trading days`);
  }
  if (preDays + eventDays + postDays > MAX_WINDOW_DAYS) {
    throw err(`Total window cannot exceed ${MAX_WINDOW_DAYS} trading days`);
  }
}

function tradingDayOffset(date, offset, calendar) {
  const target = new Date(date);
  let count = 0;
  const direction = offset > 0 ? 1 : -1;
  while (count < Math.abs(offset)) {
    target.setDate(target.getDate() + direction);
    const dayStr = target.toISOString().slice(0, 10);
    if (calendar.has(dayStr)) count++;
  }
  return target.toISOString().slice(0, 10);
}

function isAfterHours(instant) {
  if (!isoInstant(instant)) return false;
  const date = new Date(instant);
  const etHour = parseInt(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hour12: false }).format(date), 10);
  const etMinute = parseInt(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', minute: '2-digit' }).format(date), 10);
  const minutes = etHour * 60 + etMinute;
  return minutes < 9 * 60 + 30 || minutes >= 16 * 60;
}

function sessionForEvent(eventInstant, calendar) {
  if (!isoInstant(eventInstant)) throw err('Event timestamp must be ISO 8601 instant');
  const eventDate = new Date(eventInstant);
  const dayStr = eventDate.toISOString().slice(0, 10);
  if (calendar.has(dayStr)) {
    if (isAfterHours(eventInstant)) {
      return { session: dayStr, type: 'after_hours', referenceSession: tradingDayOffset(dayStr, -1, calendar) };
    }
    return { session: dayStr, type: 'regular', referenceSession: tradingDayOffset(dayStr, -1, calendar) };
  }
  const prev = tradingDayOffset(dayStr, -1, calendar);
  return { session: prev, type: 'non_trading', referenceSession: tradingDayOffset(prev, -1, calendar) };
}

function adjustForSplitsDividends(bars, adjustments) {
  if (!Array.isArray(bars) || !Array.isArray(adjustments)) return bars;
  const adjMap = new Map(adjustments.map(a => [a.date, a.factor]));
  return bars.map(bar => {
    const factor = adjMap.get(bar.date) || 1;
    return { ...bar, c: Number((bar.c * factor).toFixed(4)), adjusted: factor !== 1 };
  });
}

function computeReturns(bars, referenceDate, horizons) {
  const refBar = bars.find(b => b.date === referenceDate);
  if (!refBar) return null;
  const refClose = refBar.c;
  return horizons.map(h => {
    const targetDate = tradingDayOffset(referenceDate, h, new Set(bars.map(b => b.date)));
    const targetBar = bars.find(b => b.date === targetDate);
    if (!targetBar) return { horizon: h, status: 'pending', date: targetDate, returnPct: null };
    const ret = Number(((targetBar.c / refClose - 1) * 100).toFixed(4));
    return { horizon: h, status: 'observed', date: targetDate, returnPct: ret };
  });
}

function identifyConfounders(eventWindow, earningsCalendar, macroCalendar, sectorMoves, newsEvents) {
  const confounders = [];
  const { preStart, postEnd } = eventWindow;
  for (const earn of earningsCalendar) {
    if (earn.date >= preStart && earn.date <= postEnd) {
      confounders.push({ type: 'earnings', date: earn.date, symbol: earn.symbol, details: earn });
    }
  }
  for (const macro of macroCalendar) {
    if (macro.date >= preStart && macro.date <= postEnd) {
      confounders.push({ type: 'macro', date: macro.date, event: macro.event, details: macro });
    }
  }
  for (const move of sectorMoves) {
    if (move.date >= preStart && move.date <= postEnd) {
      confounders.push({ type: 'sector_move', date: move.date, sector: move.sector, returnPct: move.returnPct });
    }
  }
  for (const news of newsEvents) {
    if (news.date >= preStart && news.date <= postEnd) {
      confounders.push({ type: 'news', date: news.date, headline: news.headline, source: news.source });
    }
  }
  return confounders;
}

function sectorControlReturn(sectorBars, referenceDate, horizons) {
  if (!sectorBars || !Array.isArray(sectorBars)) return null;
  return computeReturns(sectorBars, referenceDate, horizons);
}

export function createOutcomeAttribution({ calendar, adjustments = [], sectorData = {}, earningsCalendar = [], macroCalendar = [], newsEvents = [] } = {}) {
  if (!calendar || !(calendar instanceof Set)) {
    throw err('Trading calendar (Set of ISO date strings) is required');
  }

  function defineWindow(eventInstant, { preDays = 20, eventDays = 1, postDays = 20 } = {}) {
    validateWindow(preDays, eventDays, postDays);
    const { session, type, referenceSession } = sessionForEvent(eventInstant, calendar);
    const preStart = tradingDayOffset(referenceSession, -preDays, calendar);
    const eventStart = referenceSession;
    const eventEnd = tradingDayOffset(referenceSession, eventDays - 1, calendar);
    const postStart = tradingDayOffset(referenceSession, eventDays, calendar);
    const postEnd = tradingDayOffset(referenceSession, eventDays + postDays - 1, calendar);
    return {
      eventInstant,
      eventSession: session,
      eventType: type,
      referenceSession,
      preWindow: { start: preStart, end: tradingDayOffset(referenceSession, -1, calendar), days: preDays },
      eventWindow: { start: eventStart, end: eventEnd, days: eventDays },
      postWindow: { start: postStart, end: postEnd, days: postDays },
      preStart,
      postEnd
    };
  }

  async function attributeOutcome(symbol, eventInstant, options = {}) {
    validateSymbol(symbol);
    const { preDays = 20, eventDays = 1, postDays = 20, horizons = [1, 5, 10, 20], benchmark = 'SPY', sector = null } = options;
    const window = defineWindow(eventInstant, { preDays, eventDays, postDays });
    const confounders = identifyConfounders(window, earningsCalendar, macroCalendar, sectorData.moves || [], newsEvents);
    const sectorControl = sector ? sectorControlReturn(sectorData.bars?.[sector], window.referenceSession, horizons) : null;
    return {
      symbol,
      eventInstant,
      window,
      benchmark,
      sector,
      referenceSession: window.referenceSession,
      confounders,
      sectorControl,
      limitations: [
        'This analysis reports observed statistical association within defined event windows.',
        'It does not establish causation, predictive power, or tradable signals.',
        'Confounders (earnings, macro, sector moves, news) may explain observed returns.',
        'Split/dividend adjustments use provider-reported factors; historical revisions are not reconstructed.',
        'After-hours events use the prior regular session close as reference.',
        'Benchmark and sector returns are single-venue (IEX) unless licensed data is configured.',
        'Results are descriptive research labels, not investment recommendations.'
      ],
      methodology: 'event-window-association-v1',
      computedAt: new Date().toISOString()
    };
  }

  function computeAssociation(stockBars, benchmarkBars, window, horizons) {
    const stockReturns = computeReturns(stockBars, window.referenceSession, horizons);
    const benchReturns = computeReturns(benchmarkBars, window.referenceSession, horizons);
    if (!stockReturns || !benchReturns) return null;
    return horizons.map((h, i) => ({
      horizon: h,
      stockReturnPct: stockReturns[i].returnPct,
      benchmarkReturnPct: benchReturns[i].returnPct,
      relativeReturnPct: stockReturns[i].returnPct !== null && benchReturns[i].returnPct !== null
        ? Number((stockReturns[i].returnPct - benchReturns[i].returnPct).toFixed(4))
        : null,
      status: stockReturns[i].status
    }));
  }

  return { defineWindow, attributeOutcome, computeAssociation, adjustForSplitsDividends, sessionForEvent, isAfterHours };
}

export const LIMITATIONS = Object.freeze([
  'Observed association ≠ causation. No causal claims are made or implied.',
  'Event windows are researcher-defined; different windows yield different associations.',
  'Confounders are identified from known calendars; unknown confounders are not captured.',
  'Split/dividend adjustments use current provider factors; historical adjustment vintages are not used.',
  'After-hours classification uses ET timezone; exchange-specific rules may differ.',
  'Single-venue (IEX) prices may not reflect consolidated tape or SIP.',
  'Sector classifications are static; historical sector membership changes are not modeled.',
  'This is a descriptive research tool, not a trading signal generator.'
]);