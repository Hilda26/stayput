import { h, explorer } from "../dom.js";
import * as market from "../market.js";
import { button, empty, headline, panel } from "../ui.js";

const ATTACKS = [
  ["approve", "Let someone else spend them", "Give a stranger an allowance over 500 tokens."],
  ["burn", "Destroy them", "Burn 500 tokens with your own signature."],
  ["withdraw", "Take out more than is free", "Withdraw one token more than the lock allows."],
  ["twice", "Borrow on them twice", "Open a second loan on the same tokens."],
  ["old", "Use an old signature", "Send a transfer you signed before the loan existed."],
];

// Kept while the page is open, so results stay on screen after a refresh.
const results = new Map();

function attempt(app, [kind, title, text]) {
  const result = results.get(kind);
  const unavailable = kind === "old" && !app.data.held;
  return h("li", {},
    h("div", {}, h("h3", {}, title), h("p", {}, text),
      result && h("p", { class: result.ok ? "outcome through" : "outcome refused" },
        result.ok ? "It went through. " : "Refused. ",
        result.ok ? "" : `${result.message} `,
        result.hash
          ? h("a", { href: explorer(result.hash), target: "_blank", rel: "noreferrer" }, "Failed on chain")
          : h("span", { class: "quiet" }, "Caught in the network's dry run.")),
      !result && unavailable && h("p", { class: "quiet" }, "Needs a signature made before your loan opened. Repay, then borrow again.")),
    !unavailable && button("Try it", () => app.run("Asking the network…", async () => {
      const outcome = await market.attack(kind);
      results.set(kind, outcome);
      return outcome;
    }), "danger"));
}

export function breakit(app) {
  const { data, vault } = app;
  const locked = data.you.locked > 0;
  if (!locked) results.clear();
  return h("div", { class: "screen" },
    headline("Try to break it", "Your tokens are in your own account and your key signs for it. See what that signature can still do."),
    vault.element,
    locked
      ? panel("Other ways in", h("ul", { class: "attacks" }, ATTACKS.map((a) => attempt(app, a))))
      : empty("Nothing is locked, so there is nothing to break. Drag a ball now and it really leaves. Then borrow and try again.",
        button("Open a loan", () => app.go("borrow"))));
}
