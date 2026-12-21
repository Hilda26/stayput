import { h, duration, number } from "../dom.js";
import * as market from "../market.js";
import { button, empty, figure, headline, line, panel } from "../ui.js";

let chosen = null;

/** The first bid that can stand behind an offer. */
const bidFor = (offer, bids) =>
  bids.find((b) => b.cash >= offer.repayment && b.maxTerm >= offer.term && b.fee < offer.principal);

function ticket(app) {
  const { data } = app;
  const open = data.offers.filter((o) => bidFor(o, data.bids));
  if (data.you.locked > 0) {
    return panel("Your tokens are locked",
      h("p", {}, "You have a loan open. Repay it to free the tokens, or try to get them out anyway."),
      h("div", { class: "row" },
        button("See my loan", () => app.go("loans")),
        button("Try to break it", () => app.go("break"), "ghost")));
  }
  if (!open.length) {
    return panel("No money on offer right now",
      empty("Each loan uses up one offer and one bid.",
        button("Bring a new lender and buyer", () => app.run("Putting cash down…", async () => {
          const offer = await market.postOffer(800n, 820n, 3600n);
          return offer.ok ? market.postBid(800n, 900n, market.FEE, 86_400n) : offer;
        }))));
  }
  const offer = open.find((o) => o.id === chosen) ?? open[0];
  const bid = bidFor(offer, data.bids);
  const gets = offer.principal - bid.fee;
  if (data.you.bill < bid.quantity) {
    return panel("Not enough fund tokens",
      empty(`This loan locks ${number(bid.quantity)} TBILL and you hold ${number(data.you.bill)}.`,
        button("Get test tokens", () => app.go("issuer"))));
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
      app.run("Opening your loan…", () => market.borrow(offer.id, bid.id))));
}

export function borrow(app) {
  const { data, vault } = app;
  return h("div", { class: "screen" },
    headline("Borrow"),
    h("div", { class: "split" },
      h("div", {},
        vault.element,
        h("div", { class: "figures" },
          figure(data.you.cash, "USDC in your account", "blue"),
          figure(data.you.locked, "TBILL locked", "yellow"),
          figure(data.you.bill, "TBILL you hold"))),
      ticket(app)));
}
