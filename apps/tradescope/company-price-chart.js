/* Observed daily OHLC history for the selected Company Research issuer. */
(() => {
  'use strict';
  const symbolSelect = document.getElementById('researchSymbol');
  const periodSelect = document.getElementById('companyPricePeriod');
  const companyTab = document.getElementById('researchTabCompany');
  const requestedTab = new URLSearchParams(location.search).get('researchTab');
  const status = document.getElementById('companyPriceStatus');
  const sourceLine = document.getElementById('companyPriceSource');
  const svg = document.getElementById('companyPriceSvg');
  if (!symbolSelect || !periodSelect || !status || !sourceLine || !svg) return;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  let requestId = 0;
  let controller = null;
  let active = false;
  const node = (name, attrs = {}, parent = svg) => {
    const element = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
    parent.append(element);
    return element;
  };
  const setChartHidden = hidden => {
    if (hidden) svg.setAttribute('hidden', '');
    else svg.removeAttribute('hidden');
  };
  const validBar = bar => bar && typeof bar.time === 'string' &&
    Number.isFinite(Date.parse(bar.time)) &&
    ['open', 'high', 'low', 'close'].every(key => typeof bar[key] === 'number' && Number.isFinite(bar[key]) && bar[key] > 0) &&
    bar.low <= Math.min(bar.open, bar.close) && bar.high >= Math.max(bar.open, bar.close) && bar.low <= bar.high;
  const formatPrice = value => new Intl.NumberFormat(undefined, {maximumFractionDigits: 2}).format(value);

  function draw(data) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const bars = data.bars.filter(validBar);
    if (!bars.length) {
      setChartHidden(true);
      status.textContent = 'No observed completed daily bars are available for this issuer and period.';
      sourceLine.textContent = data.source === 'ALPACA_IEX'
        ? 'Source: ALPACA_IEX · no bars returned'
        : 'Source unavailable: response did not identify ALPACA_IEX history.';
      return;
    }

    const width = 960, height = 340, left = 74, right = 18, top = 18, bottom = 40;
    const plotWidth = width - left - right, plotHeight = height - top - bottom;
    const low = Math.min(...bars.map(bar => bar.low)), high = Math.max(...bars.map(bar => bar.high));
    const padding = (high - low || high * 0.02) * 0.08;
    const min = Math.max(0, low - padding), max = high + padding;
    const y = value => top + (max - value) / (max - min || 1) * plotHeight;
    const step = plotWidth / bars.length, bodyWidth = Math.max(1, Math.min(12, step * 0.66));
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `${data.symbol} observed daily OHLC candles through ${data.asOf}`);
    for (let index = 0; index <= 4; index++) {
      const value = min + (max - min) * index / 4;
      const lineY = y(value);
      node('line', {x1: left, x2: width - right, y1: lineY, y2: lineY, class: 'company-price-grid'});
      const label = node('text', {x: left - 10, y: lineY + 4, 'text-anchor': 'end', class: 'company-price-axis'});
      label.textContent = formatPrice(value);
    }
    bars.forEach((bar, index) => {
      const center = left + (index + 0.5) * step;
      const rising = bar.close >= bar.open;
      const group = node('g', {class: rising ? 'company-price-candle is-up' : 'company-price-candle is-down'});
      node('line', {x1: center, x2: center, y1: y(bar.high), y2: y(bar.low)}, group);
      const bodyTop = Math.min(y(bar.open), y(bar.close));
      node('rect', {x: center - bodyWidth / 2, y: bodyTop, width: bodyWidth,
        height: Math.max(1, Math.abs(y(bar.open) - y(bar.close)))}, group);
      const title = node('title', {}, group);
      title.textContent = `${bar.time} · O ${formatPrice(bar.open)} · H ${formatPrice(bar.high)} · L ${formatPrice(bar.low)} · C ${formatPrice(bar.close)}`;
    });
    for (const index of [...new Set([0, Math.floor((bars.length - 1) / 2), bars.length - 1])]) {
      const label = node('text', {x: left + (index + 0.5) * step, y: height - 12,
        'text-anchor': index === 0 ? 'start' : index === bars.length - 1 ? 'end' : 'middle',
        class: 'company-price-axis'});
      label.textContent = bars[index].time;
    }
    setChartHidden(false);
    status.textContent = `${bars.length} observed completed daily bars · latest ${bars[bars.length - 1].time}`;
    sourceLine.textContent = `Source: ${data.source} · Alpaca IEX · ${data.coverage || 'venue-limited'} · split-adjusted · completed daily bars only`;
  }

  async function load() {
    if (!active) return;
    const id = ++requestId;
    controller?.abort();
    controller = new AbortController();
    const symbol = symbolSelect.value;
    const sessions = periodSelect.value;
    setChartHidden(true);
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    sourceLine.textContent = 'Source: requesting observed history…';
    status.textContent = `Loading ${sessions} sessions of ${symbol} daily history…`;
    if (!/^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol) || !['20', '60', '120', '250'].includes(sessions)) {
      status.textContent = 'History unavailable: choose a supported issuer and period.';
      sourceLine.textContent = 'Source unavailable.';
      return;
    }
    try {
      const response = await fetch(`/api/chart/daily?symbol=${encodeURIComponent(symbol)}&sessions=${sessions}`, {
        headers: {Accept: 'application/json'}, signal: controller.signal
      });
      const data = await response.json();
      if (id !== requestId) return;
      if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : `History request failed (${response.status}).`);
      if (data?.schemaVersion !== 1 || data.symbol !== symbol || data.source !== 'ALPACA_IEX' ||
          data.interval !== '1Day' || !Array.isArray(data.bars)) {
        status.textContent = 'History unavailable: the response did not contain verified daily IEX bars.';
        sourceLine.textContent = 'Source unavailable or unrecognized.';
        return;
      }
      draw(data);
    } catch (error) {
      if (id !== requestId || error?.name === 'AbortError') return;
      status.textContent = `History unavailable: ${error?.message || 'market history request failed'}`;
      sourceLine.textContent = 'Source unavailable: ALPACA_IEX daily history could not be loaded.';
    }
  }

  function setActive(next) {
    if (active === next) return;
    active = next;
    if (active) {
      load();
      return;
    }
    requestId++;
    controller?.abort();
    setChartHidden(true);
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    status.textContent = 'Open Company Research to load observed daily history.';
    sourceLine.textContent = 'Source not yet requested.';
  }

  symbolSelect.addEventListener('change', load);
  periodSelect.addEventListener('change', load);
  window.addEventListener('tradescope:research-symbol', event => {
    if (typeof event.detail?.symbol !== 'string' || symbolSelect.value === event.detail.symbol) return;
    symbolSelect.value = event.detail.symbol;
    load();
  });
  document.addEventListener('tradescope:workspace', event => {
    setActive(event.detail?.view === 'research' && event.detail?.nav === 'research' &&
      (!requestedTab || requestedTab === 'company') &&
      companyTab?.getAttribute('aria-selected') !== 'false');
  });
  document.addEventListener('tradescope:research-tab', event => {
    setActive(document.documentElement.dataset.workspace === 'research' && event.detail?.tab === 'company');
  });
  document.querySelectorAll('[data-research-tab]').forEach(button => button.addEventListener('click', () => {
    setActive(document.documentElement.dataset.workspace === 'research' && button.dataset.researchTab === 'company');
  }));
  if (document.documentElement.dataset.workspace === 'research' &&
      (!requestedTab || requestedTab === 'company') &&
      companyTab?.getAttribute('aria-selected') !== 'false') setActive(true);
})();
