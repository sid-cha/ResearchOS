import {quoteState} from './mbo-liquidity.mjs';

const amountPattern = /^(0|[1-9][0-9]{0,18})$/;

export function createMboLedger({initialCashTicks, initialPosition = 0, initialBasisTicks = '0'}) {
 if (typeof initialCashTicks !== 'string' || !amountPattern.test(initialCashTicks) ||
     typeof initialBasisTicks !== 'string' || !amountPattern.test(initialBasisTicks) ||
     !Number.isSafeInteger(initialPosition) || initialPosition < 0 || initialPosition > 1000000 ||
     (initialPosition === 0 && initialBasisTicks !== '0')) {
  throw new Error('Supply decimal starting cash and cost basis and a nonnegative whole starting position');
 }
 let cash = BigInt(initialCashTicks);
 let position = initialPosition;
 let realized = 0n;
 const lots = initialPosition ? [{quantity:initialPosition,cost:BigInt(initialBasisTicks)}] : [];

 function canFill(quantity, cashChange) {
  return cash + cashChange >= 0n && position + quantity >= 0;
 }

 function tryFill(quantity, cashChange) {
  if (!canFill(quantity, cashChange)) return false;
  cash += cashChange;
  position += quantity;
  if (quantity > 0) lots.push({quantity,cost:-cashChange});
  if (quantity < 0) {
   let remaining = -quantity;
   realized += cashChange;
   while (remaining > 0) {
    const lot = lots[0];
    const sold = Math.min(remaining, lot.quantity);
    const basis = lot.cost * BigInt(sold) / BigInt(lot.quantity);
    realized -= basis;
    lot.cost -= basis;
    lot.quantity -= sold;
    remaining -= sold;
    if (lot.quantity === 0) lots.shift();
   }
  }
  return true;
 }

 function balances() {
  return {cashTicks:String(cash), position, realizedPnlTicks:String(realized)};
 }

 function mark(markPriceTicks) {
  const basis = lots.reduce((total, lot) => total + lot.cost, 0n);
  const markedPosition = position === 0 || markPriceTicks !== null ? BigInt(position) * BigInt(markPriceTicks ?? 0) : null;
  const unrealized = markedPosition === null ? null : markedPosition - basis;
  return {
   ...balances(), markPriceTicks,
   equityTicks:markedPosition === null ? null : String(cash + markedPosition),
   unrealizedPnlTicks:unrealized === null ? null : String(unrealized),
   pnlTicks:unrealized === null ? null : String(realized + unrealized)
  };
 }

 return {canFill, tryFill, balances, mark};
}

export function mboBidMark(book) {
 return book.status === 'ready' && quoteState(book) !== 'crossed' ? book.bids[0]?.priceTicks ?? null : null;
}
