const MAX_ORDER_QUANTITY = 1_000_000;
const MAX_PRICE_TICKS = 1_000_000_000;
const BPS_DENOMINATOR = 10_000n;

const LIMITATIONS = Object.freeze([
  'One snapshot sweep against displayed depth at the selected event.',
  'Fees are rounded up once on total filled notional to a whole tick.',
  'The model excludes hidden liquidity, passive queue position, latency, market impact and routing.'
]);

function invalidOrder(message) {
  return Object.assign(new Error(message), {status: 400});
}

export function normalizeMboOrder(order) {
  if (!order || typeof order !== 'object' || Array.isArray(order)) {
    throw invalidOrder('Provide a simulated order.');
  }

  const {side, quantity, limitPriceTicks = null, feeBps = 0, timeInForce} = order;
  if (side !== 'buy' && side !== 'sell') {
    throw invalidOrder('Choose a buy or sell order.');
  }
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_ORDER_QUANTITY) {
    throw invalidOrder('Choose a whole order quantity from 1 to 1,000,000.');
  }
  if (limitPriceTicks !== null && (!Number.isSafeInteger(limitPriceTicks)
      || limitPriceTicks < 1 || limitPriceTicks > MAX_PRICE_TICKS)) {
    throw invalidOrder('Choose a whole limit price from 1 to 1,000,000,000 ticks.');
  }
  if (!Number.isSafeInteger(feeBps) || feeBps < 0 || feeBps > Number(BPS_DENOMINATOR)) {
    throw invalidOrder('Choose a whole fee from 0 to 10,000 basis points.');
  }

  if (timeInForce !== undefined && timeInForce !== 'IOC' && timeInForce !== 'FOK') {
    throw invalidOrder('Choose IOC or FOK time in force.');
  }
  return {side, quantity, limitPriceTicks, feeBps, ...(timeInForce ? {timeInForce} : {})};
}

export function mboFeeTicks(notional, feeBps) {
  const numerator = BigInt(notional) * BigInt(feeBps);
  return Number((numerator + BPS_DENOMINATOR - 1n) / BPS_DENOMINATOR);
}

export function simulateMboSweep(book, order) {
  const normalized = normalizeMboOrder(order);
  const {side, quantity, limitPriceTicks, feeBps, timeInForce} = normalized;
  const ready = book.status === 'ready';
  const buying = side === 'buy';
  const levels = ready ? (buying ? book.asks : book.bids) : [];
  const fills = [];
  let unfilledQuantity = quantity;
  let totalNotionalTicks = 0;
  let unfilledReason = ready ? 'displayed-liquidity' : 'book-unavailable';

  for (const level of levels) {
    const {priceTicks} = level;
    if (limitPriceTicks !== null && (buying ? priceTicks > limitPriceTicks : priceTicks < limitPriceTicks)) {
      unfilledReason = 'limit-price';
      break;
    }

    const fillQuantity = Math.min(unfilledQuantity, level.quantity);
    fills.push({priceTicks, quantity: fillQuantity});
    totalNotionalTicks += fillQuantity * priceTicks;
    unfilledQuantity -= fillQuantity;
    if (unfilledQuantity === 0) break;
  }

  if (ready && timeInForce === 'FOK' && unfilledQuantity > 0) {
    fills.length = 0;
    totalNotionalTicks = 0;
    unfilledQuantity = quantity;
    unfilledReason = 'fill-or-kill-insufficient-depth';
  }
  const filledQuantity = quantity - unfilledQuantity;
  const feeTicks = mboFeeTicks(totalNotionalTicks, feeBps);
  let status = 'book-unavailable';
  if (ready) {
    status = 'unfilled';
    if (unfilledQuantity === 0) status = 'filled';
    else if (filledQuantity > 0) status = 'partially-filled';
  }

  return {
    kind: 'hypothetical-mbo-sweep',
    status,
    snapshot: {sequence: book.sequence, eventTimeNs: book.eventTimeNs},
    order: normalized,
    fills,
    filledQuantity,
    unfilledQuantity,
    unfilledReason: unfilledQuantity === 0 ? null : unfilledReason,
    totalNotionalTicks,
    feeTicks,
    limitations: LIMITATIONS
  };
}
