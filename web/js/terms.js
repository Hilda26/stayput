// The market's arithmetic, with no network or page in it, so it can be tested.
// Anybody can post on the desk, so the app never pairs an offer with a bid just
// because the pair is cheap.

const DAY = 86_400;
const STROOPS = 10_000_000;

// One TBILL of the test fund stands for $1. A bid paying less than this for each
// is never picked for a borrower.
export const LOWEST_PRICE = 0.9;
// Nor is an offer lending less than this, however cheap it is.
export const SMALLEST_LOAN = 100;

export const toStroops = (n) => BigInt(Math.round(n * STROOPS));
export const fromStroops = (n) => Number(n) / STROOPS;

/** How much of `owed` is not covered by `held`, to the last stroop. */
export const shortfall = (owed, held) => Math.max(0, Math.round((owed - held) * STROOPS) / STROOPS);

/** Whether the loan desk would accept this pair. */
export const fits = (offer, bid) =>
  bid.cash >= offer.repayment && bid.maxTerm >= offer.term && bid.fee < offer.principal;

// The bid pays a fair price for what it locks, and the loan is large enough to
// be worth locking that much for.
const sensible = (offer, bid) =>
  bid.cash >= bid.quantity * LOWEST_PRICE
  && offer.principal >= Math.max(SMALLEST_LOAN, bid.cash / 2);

export const receives = (offer, bid) => offer.principal - bid.fee;

/** What the borrower pays over what they receive: interest and the buyer's fee. */
export const costOf = (offer, bid) => offer.repayment - offer.principal + bid.fee;

export const yearlyRate = (offer, bid) =>
  (costOf(offer, bid) / receives(offer, bid)) * ((365 * DAY) / offer.term);

/** The bid to put behind an offer, for a borrower holding `held` tokens. */
export const bidFor = (offer, bids, held = Infinity) => bids
  .filter((b) => fits(offer, b) && sensible(offer, b) && b.quantity <= held)
  .sort((a, b) => a.fee - b.fee || a.quantity - b.quantity || b.cash - a.cash)[0];

/** For each loan length, the offer that costs the borrower least, longest first. */
export function choices(offers, bids, held = Infinity) {
  const best = new Map();
  for (const offer of offers) {
    const bid = bidFor(offer, bids, held);
    if (!bid) continue;
    const rate = yearlyRate(offer, bid);
    if (!best.has(offer.term) || rate < best.get(offer.term).rate) best.set(offer.term, { offer, rate });
  }
  return [...best.values()].map((b) => b.offer).sort((a, b) => b.term - a.term);
}

/** How many loans of one length the market can still make, each using its own bid. */
export function loansLeft(offers, bids, term) {
  const free = [...bids];
  let count = 0;
  for (const offer of offers) {
    const bid = offer.term === term && bidFor(offer, free);
    if (!bid) continue;
    free.splice(free.indexOf(bid), 1);
    count++;
  }
  return count;
}
