import { h, duration, number } from "../dom.js";
import * as market from "../market.js";
import { button, choice, empty, field, figure, headline, panel } from "../ui.js";

const TERMS = [[86_400, "1 day"], [3600, "1 hour"]];

export function buy(app) {
  const { data } = app;
  const quantity = field("You will buy", 800, { unit: "TBILL" });
  const cash = field("For", 900, { unit: "USDC" });
  const fee = field("Your fee for waiting", 5, { min: 0, unit: "USDC" });
  const term = choice("Longest loan you will stand behind", TERMS);

  const post = () => {
    const [q, c, f] = [quantity.read(), cash.read(), fee.read()];
    if (q === null || c === null || f === null) return;
    if (c > data.buyer.cash) return cash.fail(`You only have ${number(data.buyer.cash)} USDC.`);
    app.run("Locking your cash…", () => market.postBid(BigInt(q), BigInt(c), BigInt(f), BigInt(term.read())));
  };

  const capped = data.buyer.capped;
  return h("div", { class: "screen" },
    headline("Buy", "You are the standing buyer here. Your cash is locked before any loan, which is why a default needs no auction and no price feed."),
    h("div", { class: "figures" },
      figure(data.buyer.cash, "USDC free", "blue"),
      figure(data.buyer.bill, "TBILL you have received")),
    h("div", { class: "split even" },
      panel("New standing bid", quantity.element, cash.element, fee.element, term.element, button("Lock cash and bid", post)),
      h("div", { class: "stack" },
        panel("Your open bids",
          data.bids.length
            ? h("ul", { class: "rows" }, data.bids.map((b) => h("li", {},
              h("span", {}, `${number(b.cash)} USDC for ${number(b.quantity)} TBILL, fee ${number(b.fee)}, up to ${duration(b.maxTerm)}`),
              button("Take back", () => app.run("Returning your cash…", () => market.cancelBid(b.id)), "ghost"))))
            : empty("No open bids.")),
        panel("Be a difficult buyer",
          h("p", {}, capped
            ? "You have capped your holding, so tokens cannot be delivered to you. A default still pays the lender and the borrower."
            : "Cap how much of the fund you can hold, then let a loan default. The others are still paid; your tokens wait for you."),
          button(capped ? "Lift the cap" : "Cap my holding", () =>
            app.run(capped ? "Lifting the cap…" : "Capping your holding…", () => market.setBuyerCapped(!capped)), "ghost")))));
}
