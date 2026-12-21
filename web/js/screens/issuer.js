import { h, number } from "../dom.js";
import * as market from "../market.js";
import { button, headline, panel, short } from "../ui.js";

function person(app, account) {
  const { id, name, bill, locked, approved } = account;
  return panel(name === "You" ? "Your account" : `${name}'s account`,
    h("p", { class: "quiet" }, short(id)),
    h("p", {}, `${number(bill)} TBILL held, ${number(locked)} locked. ${approved ? "Approved." : "Frozen."}`),
    h("div", { class: "row" },
      button(approved ? "Freeze" : "Unfreeze", () =>
        app.run(approved ? "Freezing…" : "Unfreezing…", () => market.setApproved(id, !approved)), "ghost"),
      bill >= 500 && button("Take back 500", () => app.run("Clawing back…", () => market.clawback(id, 500)), "danger"),
      button("Issue 500", () => app.run("Issuing…", () => market.issue(id, 500)), "ghost")));
}

export function issuer(app) {
  const { data } = app;
  return h("div", { class: "screen" },
    headline("Fund company", "Test only. A regulated fund can freeze an account or take tokens back, and a loan has to survive both."),
    h("div", { class: "split even" },
      person(app, data.you),
      data.neighbour
        ? person(app, data.neighbour)
        : panel("A second borrower",
          h("p", {}, "Add a neighbour with their own loan, then take back their tokens. Only their lender is affected."),
          button("Add a neighbour", () => app.run("Opening a neighbour's loan, about 30 seconds…", market.addNeighbour)))));
}
