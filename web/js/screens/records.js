import { h, explorer } from "../dom.js";
import * as market from "../market.js";
import { empty, headline, panel, short } from "../ui.js";

const contract = (label, id) => h("li", {},
  h("span", {}, label),
  h("a", { href: `https://stellar.expert/explorer/testnet/contract/${id}`, target: "_blank", rel: "noreferrer" }, short(id)));

export function records() {
  const ids = market.ids();
  const rows = market.records();
  return h("div", { class: "screen" },
    headline("Records", "Everything you did, with its transaction. A dry run means the network rejected it before it was sent."),
    panel("Your contracts on Stellar testnet",
      h("ul", { class: "rows" },
        contract("Loan desk", ids.desk),
        contract("Your account", ids.account),
        contract("Test fund (TBILL)", ids.bill),
        contract("Test USDC", ids.cash))),
    panel("Activity",
      rows.length
        ? h("ul", { class: "rows log" }, rows.map((r) => h("li", { class: r.ok ? "ok" : "no" },
          h("span", {}, r.label, r.note && h("small", {}, r.note)),
          r.hash
            ? h("a", { href: explorer(r.hash), target: "_blank", rel: "noreferrer" }, short(r.hash))
            : h("span", { class: "quiet" }, "dry run"))))
        : empty("Nothing yet.")));
}
