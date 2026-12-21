import { h, duration, number } from "../dom.js";
import * as market from "../market.js";
import { button, choice, empty, field, figure, headline, panel } from "../ui.js";
import { LOWEST_PRICE } from "../terms.js";
import { BID, COLLATERAL, WEEK_LOAN } from "/shared/prices.mjs";
import { connectPrompt, isConnected } from "./start.js";
import { owed, tickets } from "./tickets.js";

const TERMS = [[7 * 86_400, "7 days"], [86_400, "1 day"], [3600, "1 hour"]];

function bidForm(app) {
  const { data } = app;
  if (!data.wallet.admitted) {
    return panel("First, be admitted to the fund",
      h("p", {}, "A buyer must be allowed to hold the tokens before bidding for them. Your wallet will ask you to approve."),
      button("Admit my wallet", () => app.run("Joining the test fund…", market.admitWallet)));
  }
  const quantity = field("You will buy", COLLATERAL, { unit: "TBILL" });
  const cash = field("For", BID, { unit: "USDC" });
  const fee = field("Your fee for waiting", WEEK_LOAN.fee, { min: 0, unit: "USDC" });
  const term = choice("Longest loan you will stand behind", TERMS);

  const post = () => {
    const [q, c, f] = [quantity.read(), cash.read(), fee.read()];
    if (q === null || c === null || f === null) return;
    if (c < q * LOWEST_PRICE) {
      return cash.fail(`Borrowers are only matched with bids of ${LOWEST_PRICE} USDC or more per TBILL.`);
    }
    if (c > data.wallet.cash) return cash.fail(`Your wallet has ${number(data.wallet.cash)} USDC.`);
    app.run("Locking your cash…", () => market.postBid(q, c, f, term.read()));
  };
  return panel("New standing bid",
    quantity.element, cash.element, fee.element, term.element, button("Lock cash and bid", post));
}

export function buy(app) {
  const top = headline("Buy", "Stand ready to buy the fund if a loan is not repaid. Your cash is locked first, so a default needs no auction and no price feed.");
  if (!isConnected(app)) return h("div", { class: "screen" }, top, connectPrompt(app));

  const { data } = app;
  const mine = data.bids.filter((b) => b.mine);
  const backed = data.loans.filter((l) => l.backed);
  return h("div", { class: "screen" },
    top,
    owed(app),
    h("div", { class: "figures" },
      figure(data.wallet.cash, "USDC in your wallet", "blue"),
      figure(data.wallet.bill, "TBILL in your wallet")),
    h("div", { class: "row" },
      button("Get 1,000 test USDC", () => app.run("Swapping test XLM for USDC…", () => market.getCash(1000)), "ghost")),
    h("div", { class: "split even" },
      bidForm(app),
      panel("Your open bids",
        mine.length
          ? h("ul", { class: "rows" }, mine.map((b) => h("li", {},
            h("span", {}, `${number(b.cash)} USDC for ${number(b.quantity)} TBILL, fee ${number(b.fee)}, up to ${duration(b.maxTerm)}`),
            button("Take back", () => app.run("Returning your cash…", () => market.cancelBid(b.id)), "ghost"))))
          : empty("You have no open bids."))),
    backed.length > 0 && h("h2", {}, "Loans you stand behind"),
    backed.length > 0 && tickets(app, backed));
}
