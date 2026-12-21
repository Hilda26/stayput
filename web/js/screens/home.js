import { h } from "../dom.js";
import { SETUP_STEPS } from "../market.js";
import { button } from "../ui.js";

const PARTS = [
  ["A buyer puts cash down", "Before any loan, someone locks real USDC as a standing bid for your fund tokens."],
  ["A lender puts cash down", "Someone else offers USDC against the same fund, with a fixed amount to repay."],
  ["You borrow and keep holding", "The tokens stay in your own account, locked. Repay and they are free again."],
];

const how = () => h("ol", { class: "parts" },
  PARTS.map(([title, text]) => h("li", {}, h("h3", {}, title), h("p", {}, text))));

function setupPanel({ setup, start }) {
  if (setup.step === null) {
    return h("div", { class: "cta" },
      button("Create my test market", start),
      h("p", { class: "quiet" }, "About a minute. Test money only, no wallet needed."),
      setup.error && h("p", { class: "error", role: "alert" }, setup.error));
  }
  return h("ol", { class: "setup", "aria-live": "polite" },
    SETUP_STEPS.map((text, i) => h("li", {
      class: i < setup.step ? "done" : i === setup.step ? "now" : "",
    }, text)));
}

export function home(app) {
  const { data, vault } = app;
  const start = data
    ? h("div", { class: "cta row" },
      button("Borrow", () => app.go("borrow")),
      button("Try to break it", () => app.go("break"), "ghost"))
    : setupPanel(app);
  return h("div", { class: "screen" },
    h("div", { class: "hero" },
      h("h1", {}, "Borrow against it.", h("br"), "Keep holding it."),
      h("div", { class: "hero-side" },
        h("p", {}, "Get USDC against a tokenized fund without handing it to anyone. Your tokens stay in your own account and stay put until you repay."),
        start)),
    vault.element,
    h("p", { class: "quiet center" }, data ? "Each ball is 100 fund tokens. Drag one to someone else." : "Each ball is 100 fund tokens."),
    how(),
  );
}
