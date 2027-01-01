import assert from "node:assert/strict";
import { test } from "node:test";
import { bidFor, choices, costOf, fits, loansLeft, receives, shortfall, toStroops } from "../web/js/terms.js";

const DAY = 86_400;
const offer = (over = {}) => ({ id: 1, principal: 720, repayment: 720.83, term: 7 * DAY, ...over });
const bid = (over = {}) => ({ id: 1, quantity: 800, cash: 760, fee: 0.75, maxTerm: 7 * DAY, ...over });

test("the desk needs enough cash, a long enough commitment and a smaller fee", () => {
  assert.ok(fits(offer(), bid()));
  assert.ok(!fits(offer(), bid({ cash: 720 })));
  assert.ok(!fits(offer(), bid({ maxTerm: DAY })));
  assert.ok(!fits(offer(), bid({ fee: 720 })));
});

test("the cheapest bid backs the loan", () => {
  const bids = [bid({ id: 1, fee: 2 }), bid({ id: 2, fee: 0.5 }), bid({ id: 3 })];
  assert.equal(bidFor(offer(), bids).id, 2);
});

test("a free bid that pays too little for the tokens is never picked", () => {
  const lowball = bid({ id: 2, fee: 0, quantity: 1000, cash: 721 });
  assert.equal(bidFor(offer(), [lowball, bid()]).id, 1);
  assert.equal(bidFor(offer(), [lowball]), undefined);
});

test("a bid for more tokens than the borrower holds is passed over", () => {
  const huge = bid({ id: 2, fee: 0, quantity: 5000, cash: 4750 });
  assert.equal(bidFor(offer({ principal: 4000, repayment: 4005 }), [huge], 1000), undefined);
});

test("a token offer cannot push a real loan off the screen", () => {
  const tiny = offer({ id: 2, principal: 2, repayment: 2 });
  assert.deepEqual(choices([tiny, offer()], [bid()]).map((o) => o.id), [1]);
});

test("nor can a tiny offer with a tiny bid of its own", () => {
  const tiny = offer({ id: 2, principal: 1, repayment: 1 });
  const own = bid({ id: 2, quantity: 1, cash: 1, fee: 0 });
  assert.deepEqual(choices([tiny, offer()], [own, bid()]).map((o) => o.id), [1]);
});

test("one choice per loan length, the cheapest, longest first", () => {
  const offers = [
    offer({ id: 1, repayment: 725 }),
    offer({ id: 2 }),
    offer({ id: 3, term: DAY, repayment: 720.12 }),
  ];
  assert.deepEqual(choices(offers, [bid()]).map((o) => o.id), [2, 3]);
});

test("cost counts the interest and the buyer's fee", () => {
  assert.equal(receives(offer(), bid()), 719.25);
  assert.equal(toStroops(costOf(offer(), bid())), 15_800_000n);
});

test("money keeps all seven decimal places", () => {
  assert.equal(toStroops(720.83), 7_208_300_000n);
  assert.equal(shortfall(720.83, 719.25), 1.58);
  assert.equal(shortfall(1.0000001, 1), 0.0000001);
  assert.equal(shortfall(5, 9), 0);
});

test("each loan left needs a bid of its own", () => {
  const offers = [offer(), offer({ id: 2 }), offer({ id: 3 }), offer({ id: 4, term: DAY })];
  assert.equal(loansLeft(offers, [bid(), bid({ id: 2 })], 7 * DAY), 2);
  assert.equal(loansLeft(offers, [bid()], DAY), 1);
  assert.equal(loansLeft(offers, [], 7 * DAY), 0);
});
