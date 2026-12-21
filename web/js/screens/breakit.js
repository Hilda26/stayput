import { h, explorer } from "../dom.js";
import * as market from "../market.js";
import { button, empty, headline, panel } from "../ui.js";
import { checklist, isReady } from "./start.js";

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
          ? h("a", { href: explorer(result.hash), target: "_blank", rel: "noreferrer" }, "On chain")
          : h("span", { class: "quiet" }, "Caught in the network's dry run.")),
      !result && unavailable && h("p", { class: "quiet" }, "Needs a signature made before the loan opened. Sign one here next time, then borrow.")),
    !unavailable && button("Try it", () => app.run("Sign if your wallet asks. The network still decides.", async () => {
      const outcome = await market.attack(kind, app.data);
      results.set(kind, outcome);
      return outcome;
    }), "danger"));
}

/** Offered while nothing is locked: the signature the last attack needs. */
function signAhead(app) {
  return panel("Before you borrow",
    h("p", {}, app.data.held
      ? "You have signed a transfer of 500 tokens. Borrow, then come back and send it."
      : "Sign a transfer of 500 tokens now, while they are free. After you borrow, try to use it."),
    !app.data.held && app.data.account.bill >= 500 && button("Sign it now",
      () => app.run("Approve the signature in your wallet…", market.signAhead), "ghost"));
}

export function breakit(app) {
  const top = headline("Try to break it", "Your tokens are in your own account and your key signs for it. See what that signature can still do.");
  if (!isReady(app)) return h("div", { class: "screen" }, top, checklist(app));

  const locked = app.data.account.locked > 0;
  if (!locked) results.clear();
  return h("div", { class: "screen" },
    top,
    app.vault.element,
    locked
      ? panel("Other ways in", h("ul", { class: "attacks" }, ATTACKS.map((a) => attempt(app, a))))
      : empty("Nothing is locked, so there is nothing to break. Drag a ball now and it really moves to your wallet. Then borrow and try again.",
        button("Open a loan", () => app.go("borrow"))),
    !locked && signAhead(app));
}
