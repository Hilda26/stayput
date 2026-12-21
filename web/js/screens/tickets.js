// A loan as a ticket. Borrower, lender and buyer see the same one, with the
// actions that are theirs.
import { hash } from "@stellar/stellar-sdk";
import { h, explorer, number } from "../dom.js";
import * as market from "../market.js";
import { button, line, panel, seal } from "../ui.js";

const clock = (due) => {
  const left = Math.max(0, Math.round(due - Date.now() / 1000));
  const minutes = Math.floor(left / 60);
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)} d ${Math.floor((minutes % 1440) / 60)} h left`;
  if (minutes >= 60) return `${Math.floor(minutes / 60)} h ${minutes % 60} min left`;
  return `${minutes}:${String(left % 60).padStart(2, "0")} left`;
};

// Ledger time can trail the wall clock by a few seconds.
const overdue = (loan) => Date.now() / 1000 > loan.due + 6;

// The same loan always gets the same seal, on any device.
const fingerprint = (id) =>
  Array.from(hash(`${market.config.desk}:${id}`), (b) => b.toString(16).padStart(2, "0")).join("");

const role = (loan) => (loan.borrowed ? "You borrowed" : loan.lent ? "You lent" : "You are the buyer");

function ticket(app, loan) {
  const actions = h("div", { class: "row" });
  const when = h("strong", {});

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
    actions.replaceChildren(...[
      loan.borrowed && button(`Repay ${number(loan.repayment)} USDC`,
        () => app.run("Repaying…", () => market.repay(loan))),
      late && button("Settle now", () => app.run("Selling to the standing buyer…", () => market.settle(loan.id)), "danger"),
    ].filter(Boolean));
  };
  update();
  if (loan.status === "open") app.every(update);
  if (loan.status === "awaiting delivery") {
    actions.append(button("Deliver to the buyer", () => app.run("Delivering…", () => market.collect(loan.id))));
  }

  return h("li", { class: `ticket ${loan.status === "open" ? "live" : ""}` },
    h("div", { class: "stub" }, seal(fingerprint(loan.id)), h("span", {}, `Loan ${loan.id}`)),
    h("div", { class: "body" },
      h("h2", {}, role(loan)),
      line(loan.status === "open" ? "Time" : "Status", when),
      line("To repay", `${number(loan.repayment)} USDC`),
      line("Backed by", `${number(loan.quantity)} TBILL`),
      line("Buyer's cash waiting", loan.status === "open" ? `${number(loan.cash)} USDC` : "paid out"),
      actions,
      loan.tx && h("a", { href: explorer(loan.tx), target: "_blank", rel: "noreferrer" }, "Opening transaction")));
}

export const tickets = (app, list) => h("ul", { class: "tickets" }, list.map((loan) => ticket(app, loan)));

/** Shown only when the desk is holding cash it could not deliver. */
export const owed = (app) => app.data.owed.map((o) => panel("The desk is holding cash for you",
  h("p", {}, `${number(o.amount)} USDC could not be delivered at the time.`),
  button("Collect it", () => app.run("Collecting…", () => market.claim(o.who)))));
