// What a new user still has to do before borrowing, one step at a time or all
// at once.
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
    },
    {
      title: "Get test XLM",
      text: "Pays the network fees. It comes free from Stellar's friendbot.",
      done: Boolean(data?.wallet.funded),
      label: "Get test XLM",
      wait: "Asking friendbot…",
      act: market.fundWallet,
    },
    {
      title: "Open your Stayput account",
      text: "A smart account that only your wallet controls. Your fund tokens live in it.",
      done: Boolean(data?.account.open),
      label: "Open my account",
      wait: "Creating your account…",
      act: market.openAccount,
    },
    {
      title: "Get test fund tokens",
      text: "The test fund admits your account and issues 1,000 TBILL into it.",
      done: Boolean(data?.account.admitted),
      label: "Get 1,000 TBILL",
      wait: "Joining the test fund…",
      act: market.getFundTokens,
    },
    {
      title: "Let your wallet receive the fund",
      text: "So tokens you move out of your account have somewhere to go. Your wallet asks you twice.",
      done: Boolean(data?.wallet.admitted),
      label: "Admit my wallet",
      wait: "Approve both requests in your wallet…",
      act: market.admitWallet,
    },
  ];
}

/** Runs every step still to do, stopping at the first one that fails. */
function finishSetup(app) {
  const left = steps(app).filter((step) => step.act && !step.done);
  return app.run("Setting you up. This takes about half a minute…", async () => {
    for (const step of left) {
      const result = await step.act();
      if (!result.ok) return result;
    }
    return { ok: true, message: "You are ready to borrow." };
  });
}

/** One press: a throwaway wallet, funded and ready to borrow. */
export async function tryWithTestWallet(app) {
  if (await app.connect({ test: true })) await finishSetup(app);
}

const testButton = (app) => button("No wallet? Try with a test wallet", () => tryWithTestWallet(app), "ghost");

export function connectPrompt(app) {
  return panel("Connect your wallet",
    h("p", {}, "You need Freighter (now called Varial), set to Testnet. It signs everything; the app never sees your key. Or try it with a throwaway test wallet made in this browser."),
    h("div", { class: "row" },
      button("Connect wallet", () => app.connect()),
      testButton(app)));
}

export function checklist(app) {
  const list = steps(app);
  const next = list.findIndex((step) => !step.done);
  const actions = (step) => (step.act
    ? [button(step.label, () => app.run(step.wait, step.act)), button("Do all the setup", () => finishSetup(app), "ghost")]
    : [button(step.label, () => app.connect()), testButton(app)]);
  return h("ol", { class: "setup" },
    list.map((step, i) => h("li", { class: step.done ? "done" : i === next ? "now" : "" },
      h("span", {}, step.title),
      i === next && h("p", {}, step.text),
      i === next && h("div", { class: "row" }, actions(step)))));
}
