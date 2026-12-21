// The example loan has to be worth taking for all three people in it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BID, COLLATERAL, DAY, DAY_LOAN, PRINCIPAL, WEEK_LOAN } from "../shared/prices.mjs";

const yearly = (gain, on, term) => (gain / on) * ((365 * DAY) / term);
const worth = COLLATERAL; // one TBILL stands for $1

for (const [name, loan] of Object.entries({ "one week": WEEK_LOAN, "one day": DAY_LOAN })) {
  test(`${name}: the lender is covered before lending`, () => {
    assert.ok(BID >= loan.repayment);
  });

  test(`${name}: repaying beats walking away`, () => {
    const keptByRepaying = worth - loan.repayment;
    const surplusOnDefault = BID - loan.repayment;
    assert.ok(keptByRepaying > surplusOnDefault);
  });

  test(`${name}: lender and buyer earn something ordinary`, () => {
    for (const rate of [
      yearly(loan.repayment - PRINCIPAL, PRINCIPAL, loan.term),
      yearly(loan.fee, BID, loan.term),
    ]) assert.ok(rate > 0.03 && rate < 0.08, `${(rate * 100).toFixed(1)}% a year`);
  });
}

test("the buyer pays less than the tokens are worth", () => {
  assert.ok(BID < worth);
});
