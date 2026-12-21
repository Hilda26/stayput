// Shown only to the wallet that manages the test fund.
import { h } from "../dom.js";
import * as market from "../market.js";
import { button, field, headline, panel } from "../ui.js";

export function manager(app) {
  const input = h("input", { type: "text", placeholder: "G… or C… address", spellcheck: "false" });
  const amount = field("Amount to take back", 100, { unit: "TBILL" });
  const error = h("small", { class: "error" });
  const who = () => {
    const value = input.value.trim();
    if (/^[GC][A-Z2-7]{55}$/.test(value)) return value;
    error.textContent = "Enter a Stellar address.";
    return null;
  };
  const act = (label, fn) => () => {
    const address = who();
    if (address) app.run(label, () => fn(address));
  };

  return h("div", { class: "screen" },
    headline("Fund company", "A regulated fund can freeze an account or take tokens back. A loan has to survive both."),
    panel("An account",
      h("label", { class: "field" }, h("span", {}, "Address"), input, error),
      amount.element,
      h("div", { class: "row" },
        button("Freeze", act("Freezing…", (a) => market.setFrozen(a, true)), "ghost"),
        button("Unfreeze", act("Unfreezing…", (a) => market.setFrozen(a, false)), "ghost"),
        button("Take back", () => {
          const n = amount.read();
          if (n !== null) act("Taking tokens back…", (a) => market.clawback(a, n))();
        }, "danger"))));
}
