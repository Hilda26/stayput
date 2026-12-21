import { h, number } from "../dom.js";
import * as market from "../market.js";
import { button, empty, headline, panel } from "../ui.js";
import { connectPrompt, isConnected } from "./start.js";
import { owed, tickets } from "./tickets.js";

/** The fee means repaying takes more USDC than the loan paid out. */
function topUp(app, borrowed) {
  const { account, wallet } = app.data;
  const owed = borrowed.filter((l) => l.status === "open").reduce((sum, l) => sum + l.repayment, 0);
  const short = owed - account.cash - wallet.cash;
  if (short < 0.005) return null;
  return panel("You need a little more to repay",
    h("p", {}, `You hold ${number(account.cash + wallet.cash)} USDC and owe ${number(owed)}. `
      + "On testnet you can swap free test XLM for the rest."),
    button("Get 100 test USDC", () => app.run("Swapping test XLM for USDC…", () => market.getCash(100)), "ghost"));
}

export function loans(app) {
  const top = headline("My loans", "A loan can be repaid at any time. Once it is overdue, anyone can close it, and nobody can block that by refusing to receive.");
  if (!isConnected(app)) return h("div", { class: "screen" }, top, connectPrompt(app));

  const borrowed = app.data.loans.filter((l) => l.borrowed);
  return h("div", { class: "screen" },
    top,
    owed(app),
    topUp(app, borrowed),
    borrowed.length
      ? tickets(app, borrowed)
      : empty("You have no loans yet.", button("Borrow", () => app.go("borrow"))));
}
