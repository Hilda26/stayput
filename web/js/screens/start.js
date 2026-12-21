// What a new user still has to do before borrowing, one step at a time.
import { h } from "../dom.js";
import * as market from "../market.js";
import { button, panel } from "../ui.js";

export const isConnected = (app) => Boolean(app.data);

export const isReady = (app) =>
  Boolean(app.data?.account.open && app.data.account.admitted && app.data.wallet.admitted);

function steps(app) {
  const { data } = app;
  return [
    {
      title: "Connect your wallet",
      text: "Freighter (now called Varial), set to Testnet. It signs everything; the app never sees your key.",
      done: Boolean(data),
      label: "Connect wallet",
      run: () => app.connect(),
    },
    {
      title: "Get test XLM",
      text: "Pays the network fees. It comes free from Stellar's friendbot.",
      done: Boolean(data?.wallet.funded),
      label: "Get test XLM",
      run: () => app.run("Asking friendbot…", market.fundWallet),
    },
    {
      title: "Open your Stayput account",
      text: "A smart account that only your wallet controls. Your fund tokens live in it.",
      done: Boolean(data?.account.open),
      label: "Open my account",
      run: () => app.run("Creating your account…", market.openAccount),
    },
    {
      title: "Get test fund tokens",
      text: "The test fund admits your account and issues 1,000 TBILL into it.",
      done: Boolean(data?.account.admitted),
      label: "Get 1,000 TBILL",
      run: () => app.run("Joining the test fund…", market.getFundTokens),
    },
    {
      title: "Let your wallet receive the fund",
      text: "So tokens you move out of your account have somewhere to go. Your wallet asks you twice.",
      done: Boolean(data?.wallet.admitted),
      label: "Admit my wallet",
      run: () => app.run("Approve both requests in your wallet…", market.admitWallet),
    },
  ];
}

export function connectPrompt(app) {
  return panel("Connect your wallet",
    h("p", {}, "You need Freighter (now called Varial), set to Testnet. It signs everything; the app never sees your key."),
    button("Connect wallet", () => app.connect()));
}

export function checklist(app) {
  const list = steps(app);
  const next = list.findIndex((step) => !step.done);
  return h("ol", { class: "setup" },
    list.map((step, i) => h("li", { class: step.done ? "done" : i === next ? "now" : "" },
      h("span", {}, step.title),
      i === next && h("p", {}, step.text),
      i === next && button(step.label, step.run))));
}
