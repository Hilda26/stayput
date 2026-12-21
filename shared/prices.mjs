// The example loan the market is seeded with, and what the forms start on. These
// are not market data. One TBILL stands for $1 of the test fund, so 800 are worth
// $800: the buyer bids 95% of that and the lender lends 90%. Over a year the
// lender earns about 6% and the buyer about 5% on the cash they lock.
export const DAY = 86_400;

export const COLLATERAL = 800;
export const BID = 760;
export const PRINCIPAL = 720;

export const WEEK_LOAN = { term: 7 * DAY, repayment: 720.83, fee: 0.75 };
export const DAY_LOAN = { term: DAY, repayment: 720.12, fee: 0.1 };
