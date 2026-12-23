import { h } from "../dom.js";
import { button } from "../ui.js";
import { checklist, isReady } from "./start.js";

const PARTS = [
  ["A buyer puts cash down", "Before any loan, someone locks USDC as a standing bid for the fund tokens."],
  ["A lender puts cash down", "Someone else offers USDC against the same fund, with a fixed amount to repay."],
  ["You borrow and keep holding", "The tokens stay in your own account, locked. Repay and they are free again."],
];

const how = () => h("ol", { class: "parts" },
  PARTS.map(([title, text]) => h("li", {}, h("h3", {}, title), h("p", {}, text))));

export function home(app) {
  const start = isReady(app)
    ? h("div", { class: "row" },
      button("Borrow", () => app.go("borrow")),
      button("Try to break it", () => app.go("break"), "ghost"))
    : checklist(app);
  return h("div", { class: "screen" },
    h("div", { class: "hero" },
      h("h1", {}, "Borrow against it.", h("br"), "Keep holding it."),
      h("div", { class: "hero-side" },
        h("p", {}, "A regulated fund only lets approved holders own it, so you can't hand it to a lender. Stayput lends you USDC while your tokens stay locked in your own account."),
        start)),
    app.vault.element,
    h("p", { class: "quiet center" },
      isReady(app)
        ? "Each ball is $100 of the test fund (100 TBILL). Drag one to your wallet."
        : "Each ball is $100 of the test fund (100 TBILL)."),
    how(),
  );
}
