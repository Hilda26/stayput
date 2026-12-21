import { h, explorer } from "../dom.js";
import * as market from "../market.js";
import { empty, headline, panel, short } from "../ui.js";

const contract = (label, id) => h("li", {},
  h("span", {}, label),
  h("a", { href: `https://stellar.expert/explorer/testnet/contract/${id}`, target: "_blank", rel: "noreferrer" }, short(id)));

export function records(app) {
  const { config } = market;
  const rows = market.records();
  return h("div", { class: "screen" },
    headline("Records", "Your transactions from this browser. A dry run means the network rejected it before it was sent."),
    panel("Contracts on Stellar testnet",
      h("ul", { class: "rows" },
        contract("Loan desk", config.desk),
        app.data?.account.open && contract("Your Stayput account", app.data.accountId),
        contract("Test fund company", config.testFund),
        contract("TBILL, the test fund", config.bill.contract),
        contract("USDC, Circle's testnet dollar", config.cash.contract))),
    panel("Your activity",
      rows.length
        ? h("ul", { class: "rows log" }, rows.map((r) => h("li", { class: r.ok ? "ok" : "no" },
          h("span", {}, r.label, r.note && h("small", {}, r.note)),
          r.hash
            ? h("a", { href: explorer(r.hash), target: "_blank", rel: "noreferrer" }, short(r.hash))
            : h("span", { class: "quiet" }, r.ok ? "" : "dry run"))))
        : empty("Nothing yet.")));
}
