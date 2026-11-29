import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../company-price-chart.js', import.meta.url), 'utf8');
const markup = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(setImmediate); };
const bar = (time, open, high, low, close) => ({time, open, high, low, close, volume: 100});
const data = (symbol, bars) => ({
  schemaVersion: 1, symbol, mode: 'HISTORICAL_COMPLETED_DAILY_BARS',
  source: 'ALPACA_IEX', coverage: 'single-venue', interval: '1Day',
  asOf: bars.at(-1)?.time || null, bars
});
const ok = body => ({ok: true, status: 200, json: async () => body});
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return {promise, resolve};
};

class Element {
  constructor(name = '') {
    this.name = name;
    this.value = '';
    this.textContent = '';
    this.hidden = false;
    this.attributes = {};
    this.children = [];
    this.listeners = new Map();
  }
  get firstChild() { return this.children[0] || null; }
  append(child) { this.children.push(child); }
  removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
  setAttribute(name, value) {
    this.attributes[name] = value;
    if (name === 'hidden') this.hidden = true;
  }
  removeAttribute(name) {
    delete this.attributes[name];
    if (name === 'hidden') this.hidden = false;
  }
  getAttribute(name) { return this.attributes[name] ?? null; }
  addEventListener(name, callback) {
    if (!this.listeners.has(name)) this.listeners.set(name, []);
    this.listeners.get(name).push(callback);
  }
  async fire(name, event = {}) {
    await Promise.all((this.listeners.get(name) || []).map(callback => callback(event)));
  }
}
function harness(fetchImpl, search = '') {
  const ids = ['researchSymbol', 'companyPricePeriod', 'companyPriceStatus', 'companyPriceSource', 'companyPriceSvg'];
  const elements = new Map(ids.map(id => [id, new Element(id)]));
  elements.get('researchSymbol').value = 'AAPL';
  elements.get('companyPricePeriod').value = '60';
  elements.get('companyPriceSvg').setAttribute('hidden', '');
  const companyTab = new Element('researchTabCompany');
  companyTab.attributes['aria-selected'] = 'true';
  companyTab.dataset = {researchTab: 'company'};
  const documentListeners = new Map();
  const windowListeners = new Map();
  const document = {
    getElementById: id => elements.get(id) || null,
    createElementNS: (namespace, name) => new Element(name),
    documentElement: {dataset: {workspace: 'monitor'}},
    querySelectorAll: selector => selector === '[data-research-tab]' ? [companyTab] : [],
    addEventListener(name, callback) {
      if (!documentListeners.has(name)) documentListeners.set(name, []);
      documentListeners.get(name).push(callback);
    }
  };
  const window = {addEventListener(name, callback) {
    if (!windowListeners.has(name)) windowListeners.set(name, []);
    windowListeners.get(name).push(callback);
  }};
  const requests = [];
  const context = vm.createContext({document, window, location: {search}, URLSearchParams, AbortController, Intl, Date,
    fetch: (url, options) => { requests.push({url, options}); return fetchImpl(url, options); }});
  vm.runInContext(source, context, {filename: 'company-price-chart.js'});
  return {elements, requests, emit: (name, event) => {
    for (const callback of windowListeners.get(name) || []) callback(event);
    for (const callback of documentListeners.get(name) || []) callback(event);
  }, activate: async () => {
    document.documentElement.dataset.workspace = 'research';
    await Promise.all((documentListeners.get('tradescope:workspace') || []).map(callback =>
      callback({detail: {view: 'research', nav: 'research'}})));
  }};
}

test('Company Research renders only returned completed OHLC bars with source attribution', async () => {
  const h = harness(async () => ok(data('AAPL', [
    bar('2026-11-10', 100, 105, 98, 103),
    bar('2026-11-11', 103, 107, 101, 102)
  ])));
  await h.activate();
  await settle();
  assert.equal(h.requests[0].url, '/api/chart/daily?symbol=AAPL&sessions=60');
  assert.equal(h.elements.get('companyPriceSvg').hidden, false);
  assert.equal(h.elements.get('companyPriceSvg').getAttribute('hidden'), null);
  assert.match(h.elements.get('companyPriceStatus').textContent, /2 observed completed daily bars/);
  assert.match(h.elements.get('companyPriceSource').textContent, /ALPACA_IEX.*single-venue/);
  const labels = [];
  const collect = item => { if (item.textContent) labels.push(item.textContent); item.children.forEach(collect); };
  collect(h.elements.get('companyPriceSvg'));
  assert(labels.some(text => text.includes('O 100')));
  assert(labels.some(text => text.includes('H 107')));
  assert(labels.some(text => text.includes('C 102')));
  assert.match(markup, /id="companyPricePeriod"/);
  assert.match(markup, /id="companyPriceSvg"/);
  assert.match(markup, /company-price-chart\.js/);
});

test('period changes request supported session windows and empty history stays explicitly unavailable', async () => {
  const h = harness(async () => ok(data('AAPL', [])));
  await h.activate();
  await settle();
  h.elements.get('companyPricePeriod').value = '250';
  await h.elements.get('companyPricePeriod').fire('change');
  assert.equal(h.requests[1].url, '/api/chart/daily?symbol=AAPL&sessions=250');
  assert.match(h.elements.get('companyPriceStatus').textContent, /No observed completed daily bars/);
  assert.match(h.elements.get('companyPriceSource').textContent, /ALPACA_IEX.*no bars returned/);
  assert.equal(h.elements.get('companyPriceSvg').hidden, true);
  assert.equal(h.elements.get('companyPriceSvg').getAttribute('hidden'), '');
});

test('late prior-symbol responses are ignored after the existing issuer selection changes', async () => {
  const pending = [];
  const h = harness(() => {
    const request = deferred();
    pending.push(request);
    return request.promise;
  });
  await h.activate();
  h.emit('tradescope:research-symbol', {detail: {symbol: 'NVDA'}});
  assert.equal(h.requests[1].url, '/api/chart/daily?symbol=NVDA&sessions=60');
  pending[0].resolve(ok(data('AAPL', [bar('2026-11-10', 10, 12, 9, 11)])));
  await settle();
  assert.match(h.elements.get('companyPriceStatus').textContent, /Loading 60 sessions of NVDA/);
  pending[1].resolve(ok(data('NVDA', [bar('2026-11-11', 20, 23, 19, 22)])));
  await settle();
  assert.match(h.elements.get('companyPriceSvg').attributes['aria-label'], /^NVDA/);
  assert.match(h.elements.get('companyPriceStatus').textContent, /2026-11-11/);
});

test('hub-directed research tab changes stop hidden chart requests and only reactivate for Company Research', async () => {
  const pending = [];
  const h = harness(() => {
    const request = deferred();
    pending.push(request);
    return request.promise;
  });
  await h.activate();
  h.emit('tradescope:research-tab', {detail: {tab: 'crisis'}});
  assert.equal(h.requests[0].options.signal.aborted, true);
  h.emit('tradescope:research-tab', {detail: {tab: 'company'}});
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[1].url, '/api/chart/daily?symbol=AAPL&sessions=60');
});

test('direct Crisis & Climate route does not fetch hidden company history', async () => {
  const h = harness(async () => { throw new Error('hidden chart must not fetch'); },
    '?embed=1&workspace=research&researchTab=crisis');
  await h.activate();
  assert.equal(h.requests.length, 0);
});

test('market history request failures identify unavailable source instead of fabricating candles', async () => {
  const h = harness(async () => ({ok: false, status: 503,
    json: async () => ({error: 'Long-history source is not configured.'})}));
  await h.activate();
  await settle();
  assert.match(h.elements.get('companyPriceStatus').textContent, /History unavailable: Long-history source is not configured/);
  assert.match(h.elements.get('companyPriceSource').textContent, /Source unavailable: ALPACA_IEX/);
  assert.equal(h.elements.get('companyPriceSvg').children.length, 0);
});
