import { h, duration, number } from "../dom.js";
import * as market from "../market.js";
import { button, choice, empty, field, figure, headline, panel } from "../ui.js";
import { PRINCIPAL, WEEK_LOAN } from "/shared/prices.mjs";
import { connectPrompt, isConnected } from "./start.js";
import { owed, tickets } from "./tickets.js";

const TERMS = [[7 * 86_400, "7 days"], [86_400, "1 day"], [3600, "1 hour"], [120, "2 minutes"]];

export function lend(app) {
  const top = headline("Lend", "Offer USDC against the fund. It waits in the loan desk until somebody borrows it, or you take it back.");
  if (!isConnected(app)) return h("div", { class: "screen" }, top, connectPrompt(app));

  const { data } = app;
  const principal = field("You lend", PRINCIPAL, { unit: "USDC" });
  const repayment = field("You get back", WEEK_LOAN.repayment, { unit: "USDC" });
  const term = choice("For", TERMS);

  const post = () => {
    const p = principal.read();
    const r = repayment.read();
    if (p === null || r === null) return;
    if (r < p) return repayment.fail("This must be at least what you lend.");
    if (p > data.wallet.cash) return principal.fail(`Your wallet has ${number(data.wallet.cash)} USDC.`);
    app.run("Putting your cash down…", () => market.postOffer(p, r, term.read()));
  };

  const mine = data.offers.filter((o) => o.mine);
  const funded = data.loans.filter((l) => l.lent);
  return h("div", { class: "screen" },
    top,
    owed(app),
    h("div", { class: "figures" }, figure(data.wallet.cash, "USDC in your wallet", "blue")),
    h("div", { class: "row" },
      button("Get 1,000 test USDC", () => app.run("Swapping test XLM for USDC…", () => market.getCash(1000)), "ghost")),
    h("div", { class: "split even" },
      panel("New offer", principal.element, repayment.element, term.element, button("Post offer", post)),
      panel("Your open offers",
        mine.length
          ? h("ul", { class: "rows" }, mine.map((o) => h("li", {},
            h("span", {}, `${number(o.principal)} USDC, back as ${number(o.repayment)} after ${duration(o.term)}`),
            button("Take back", () => app.run("Returning your cash…", () => market.cancelOffer(o.id)), "ghost"))))
          : empty("You have no open offers."))),
    funded.length > 0 && h("h2", {}, "Loans you funded"),
    funded.length > 0 && tickets(app, funded));
}
