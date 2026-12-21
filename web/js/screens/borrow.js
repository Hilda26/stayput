import { h, duration, number } from "../dom.js";
import * as market from "../market.js";
import { button, empty, figure, headline, line, panel } from "../ui.js";
import { checklist, isReady } from "./start.js";

let chosen = null;

/** The first bid that can stand behind an offer. */
const bidFor = (offer, bids) =>
  bids.find((b) => b.cash >= offer.repayment && b.maxTerm >= offer.term && b.fee < offer.principal);

/** Offers a borrower can take now, without repeats of the same terms. */
function choices(data) {
  const seen = new Map();
  for (const offer of data.offers) {
    const key = `${offer.term}/${offer.principal}/${offer.repayment}`;
    if (!seen.has(key) && bidFor(offer, data.bids)) seen.set(key, offer);
  }
  return [...seen.values()].sort((a, b) => b.term - a.term);
}

function ticket(app) {
  const { data } = app;
  if (data.account.locked > 0) {
    return panel("Your tokens are locked",
      h("p", {}, "You have a loan open. Repay it to free the tokens, or try to get them out anyway."),
      h("div", { class: "row" },
        button("See my loan", () => app.go("loans")),
        button("Try to break it", () => app.go("break"), "ghost")));
  }
  const open = choices(data);
  if (!open.length) {
    return panel("No money on offer right now",
      empty("Each loan uses up one offer and one buyer's bid. You can post your own, or wait for more.",
        button("Lend", () => app.go("lend"), "ghost")));
  }
  const offer = open.find((o) => o.id === chosen) ?? open[0];
  const bid = bidFor(offer, data.bids);
  const gets = offer.principal - bid.fee;
  if (data.account.bill < bid.quantity) {
    return panel("Not enough fund tokens",
      h("p", {}, `This loan locks ${number(bid.quantity)} TBILL and your account holds ${number(data.account.bill)}.`));
  }
  return panel("Your loan",
    h("div", { class: "segments", role: "group", "aria-label": "Loan length" },
      open.map((o) => h("button", {
        type: "button",
        class: o.id === offer.id ? "on" : "",
        "aria-pressed": String(o.id === offer.id),
        onclick: () => { chosen = o.id; app.render(); },
      }, duration(o.term)))),
    line("You get", `${number(gets)} USDC`),
    line("Buyer's fee, already taken out", `${number(bid.fee)} USDC`),
    line("You repay", `${number(offer.repayment)} USDC`),
    line("Locked in your account", `${number(bid.quantity)} TBILL`),
    h("p", { class: "quiet" },
      `If you do not repay in ${duration(offer.term)}, the buyer pays ${number(bid.cash)} USDC for the tokens. `
      + `The lender gets ${number(offer.repayment)} and you get the other ${number(bid.cash - offer.repayment)}.`),
    button(`Take ${number(gets)} USDC`, () =>
      app.run("Approve both requests in your wallet…", () => market.borrow(offer.id, bid.id))));
}

function moves(app) {
  const { account, wallet } = app.data;
  const list = [
    account.cash > 0 && button(`Move ${number(account.cash)} USDC to my wallet`,
      () => app.run("Moving your USDC…", () => market.cashOut(account.cash)), "ghost"),
    wallet.bill > 0 && button(`Move ${number(wallet.bill)} TBILL into my account`,
      () => app.run("Moving your tokens…", () => market.moveIn(wallet.bill)), "ghost"),
  ].filter(Boolean);
  return list.length > 0 && h("div", { class: "row" }, list);
}

export function borrow(app) {
  if (!isReady(app)) {
    return h("div", { class: "screen" }, headline("Borrow", "A few steps before your first loan."), checklist(app));
  }
  const { account } = app.data;
  return h("div", { class: "screen" },
    headline("Borrow"),
    h("div", { class: "split" },
      h("div", { class: "stack" },
        app.vault.element,
        h("div", { class: "figures" },
          figure(account.cash, "USDC in your account", "blue"),
          figure(account.locked, "TBILL locked", "yellow"),
          figure(account.bill, "TBILL you hold")),
        moves(app)),
      ticket(app)));
}
