import { h, explorer, number } from "../dom.js";
import * as market from "../market.js";
import { button, empty, headline, line, seal } from "../ui.js";

const clock = (due) => {
  const left = Math.max(0, Math.round(due - Date.now() / 1000));
  const minutes = Math.floor(left / 60);
  return minutes >= 60
    ? `${Math.floor(minutes / 60)} h ${minutes % 60} min left`
    : `${minutes}:${String(left % 60).padStart(2, "0")} left`;
};

// Ledger time can trail the wall clock by a few seconds.
const overdue = (loan) => Date.now() / 1000 > loan.due + 6;

function ticket(app, loan) {
  const actions = h("div", { class: "row" });
  const when = h("strong", {}, "");

  const update = () => {
    if (loan.status !== "open") {
      when.textContent = loan.status;
      return;
    }
    const late = overdue(loan);
    when.textContent = late ? "overdue" : clock(loan.due);
    const key = late ? "late" : "open";
    if (actions.dataset.key === key) return;
    actions.dataset.key = key;
    actions.replaceChildren(
      button(`Repay ${number(loan.repayment)} USDC`, () => app.run("Repaying…", () => market.repay(loan))),
      ...(late
        ? [button("Settle as anyone", () => app.run("Selling to the standing buyer…", () => market.settle(loan.id)), "danger")]
        : []));
  };
  update();
  if (loan.status === "open") app.every(update);
  if (loan.status === "awaiting delivery") {
    actions.append(button("Deliver to the buyer", () => app.run("Delivering…", () => market.collect(loan.id))));
  }

  return h("li", { class: `ticket ${loan.status === "open" ? "live" : ""}` },
    h("div", { class: "stub" },
      loan.tx && seal(loan.tx),
      h("span", {}, `Loan ${loan.id}`)),
    h("div", { class: "body" },
      h("h2", {}, loan.who === "You" ? "Your loan" : `${loan.who}'s loan`),
      line(loan.status === "open" ? "Time" : "Status", when),
      line("To repay", `${number(loan.repayment)} USDC`),
      line("Backed by", `${number(loan.quantity)} TBILL`),
      line("Buyer's cash waiting", loan.status === "open" ? `${number(loan.cash)} USDC` : "paid out"),
      actions,
      loan.tx && h("a", { href: explorer(loan.tx), target: "_blank", rel: "noreferrer" }, "Opening transaction")));
}

export function loans(app) {
  const { data } = app;
  return h("div", { class: "screen" },
    headline("My loans", "A loan can be repaid at any time. Once it is overdue, anyone can close it, and nobody can block that by refusing to receive."),
    data.loans.length
      ? h("ul", { class: "tickets" }, data.loans.map((loan) => ticket(app, loan)))
      : empty("You have no loans yet.", button("Borrow", () => app.go("borrow"))));
}
