import { h, duration, number } from "../dom.js";
import * as market from "../market.js";
import { button, choice, empty, field, figure, headline, panel } from "../ui.js";

const TERMS = [[3600, "1 hour"], [60, "60 seconds, to see a default"], [86_400, "1 day"]];

export function lend(app) {
  const { data } = app;
  const principal = field("You lend", 800, { unit: "USDC" });
  const repayment = field("You get back", 820, { unit: "USDC" });
  const term = choice("For", TERMS);

  const post = () => {
    const p = principal.read();
    const r = repayment.read();
    if (p === null || r === null) return;
    if (r < p) return repayment.fail("This must be at least what you lend.");
    if (p > data.lender.cash) return principal.fail(`You only have ${number(data.lender.cash)} USDC.`);
    app.run("Putting your cash down…", () => market.postOffer(BigInt(p), BigInt(r), BigInt(term.read())));
  };

  return h("div", { class: "screen" },
    headline("Lend", "You are the lender here. Your cash waits in the desk until somebody borrows it, or you take it back."),
    h("div", { class: "figures" }, figure(data.lender.cash, "USDC you have not offered", "blue")),
    h("div", { class: "split even" },
      panel("New offer", principal.element, repayment.element, term.element, button("Post offer", post)),
      panel("Your open offers",
        data.offers.length
          ? h("ul", { class: "rows" }, data.offers.map((o) => h("li", {},
            h("span", {}, `${number(o.principal)} USDC, back as ${number(o.repayment)} after ${duration(o.term)}`),
            button("Take back", () => app.run("Returning your cash…", () => market.cancelOffer(o.id)), "ghost"))))
          : empty("No open offers. Post one on the left."))));
}
