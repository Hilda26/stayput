// Routing, the shared 3D tray and the one place actions are run from.
import { h, explorer } from "./dom.js";
import * as market from "./market.js";
import { createVault } from "./vault.js";
import { breakit } from "./screens/breakit.js";
import { borrow } from "./screens/borrow.js";
import { buy } from "./screens/buy.js";
import { home } from "./screens/home.js";
import { lend } from "./screens/lend.js";
import { loans } from "./screens/loans.js";
import { manager } from "./screens/manager.js";
import { records } from "./screens/records.js";
import { isReady } from "./screens/start.js";

const SCREENS = {
  home: ["Home", home],
  borrow: ["Borrow", borrow],
  lend: ["Lend", lend],
  buy: ["Buy", buy],
  loans: ["My loans", loans],
  break: ["Break it", breakit],
  manager: ["Fund company", manager],
  records: ["Records", records],
};

const main = document.querySelector("main");
const nav = document.querySelector("nav");
const account = document.querySelector("#account");
const toast = document.querySelector("#toast");

let busy = false;
let timers = [];
let toastTimer;

function say(message, tone, result) {
  clearTimeout(toastTimer);
  toast.replaceChildren(h("span", {}, message));
  if (result?.hash) {
    toast.append(h("a", { href: explorer(result.hash), target: "_blank", rel: "noreferrer" }, "See transaction"));
  } else if (result && !result.ok && !result.onChain) {
    toast.append(h("span", { class: "quiet" }, "Nothing was sent."));
  }
  toast.className = `show ${tone}`;
  if (tone !== "wait") toastTimer = setTimeout(() => (toast.className = ""), 8000);
}

const hush = () => (toast.className = "");

/** A wallet's own message is worth showing; a network fault gets plain words. */
function explain(error) {
  console.error(error);
  if (error instanceof market.WalletError) return error.message;
  if (error?.message?.startsWith("Nobody on testnet")) return error.message;
  if (error?.message?.startsWith("Sent, but not confirmed")) {
    return "Sent, but the network has not confirmed it yet. Wait a minute and reload before trying again.";
  }
  return "Could not reach the test network. Try again.";
}

const app = {
  data: null,
  vault: createVault({ onTry: tryToken }),

  go(name) {
    location.hash = name;
  },

  /** Runs `fn` every second until the screen changes. */
  every(fn) {
    timers.push(setInterval(fn, 1000));
  },

  render() {
    timers.forEach(clearInterval);
    timers = [];
    const asked = location.hash.slice(1);
    const allowed = SCREENS[asked] && (asked !== "manager" || app.data?.manager);
    const name = allowed ? asked : "home";
    syncVault();
    main.replaceChildren(SCREENS[name][1](app));
    for (const link of nav.children) {
      link.hidden = link.hash === "#manager" && !app.data?.manager;
      link.toggleAttribute("aria-current", link.hash === `#${name}`);
    }
    renderAccount();
  },

  async refresh() {
    app.data = market.address() ? await market.snapshot() : null;
    app.render();
  },

  async connect({ ask = true, test = false } = {}) {
    try {
      if (!(await market.connect({ ask, test }))) return false;
      say("Reading the market…", "wait");
      await app.refresh();
      hush();
      return true;
    } catch (error) {
      say(explain(error), "bad");
      return false;
    }
  },

  /** Runs one action at a time and reports how it went. */
  async run(pending, action, { onResult = () => {} } = {}) {
    if (busy) {
      say("Wait for the last step to finish.", "wait");
      return null;
    }
    busy = true;
    document.body.classList.add("busy");
    // The test wallet signs by itself, so there is nothing to approve.
    say(market.isTestWallet() && /wallet/i.test(pending) ? "Sending to the test network…" : pending, "wait");
    try {
      const result = await action();
      say(result.message, result.ok ? "good" : "bad", result);
      onResult(result);
      // Leaves time for a sent ball to fly off before the tray is redrawn.
      await new Promise((done) => setTimeout(done, 700));
      await app.refresh();
      return result;
    } catch (error) {
      say(explain(error), "bad");
      return null;
    } finally {
      busy = false;
      document.body.classList.remove("busy");
    }
  },
};

async function tryToken({ locked }) {
  if (!isReady(app)) {
    say("Connect your wallet and get test tokens first. Then this is real.", "wait");
    return false;
  }
  // Answers as soon as the network does, so a refused ball springs straight back.
  return new Promise((answer) => {
    app.run(
      locked ? "Sign if your wallet asks. The network still decides." : "Approve the move in your wallet…",
      () => (locked ? market.grab(100) : market.takeOut(100)),
      { onResult: (result) => answer(result.ok) },
    ).then(() => answer(false));
  });
}

/** The tray shows what the account holds; before connecting, an illustration. */
function syncVault() {
  const held = app.data?.account;
  const total = held ? Math.min(10, Math.floor(held.bill / 100)) : 10;
  const locked = held ? Math.min(total, Math.floor(held.locked / 100)) : 0;
  app.vault.set({ total, locked });
}

function renderAccount() {
  if (!app.data) {
    account.replaceChildren(h("button", { class: "btn small", type: "button", onclick: () => app.connect() }, "Connect wallet"));
    return;
  }
  const id = app.data.me;
  account.replaceChildren(
    h("span", { class: "chip" }, `${market.isTestWallet() ? "Test wallet " : ""}${id.slice(0, 4)}…${id.slice(-4)} on testnet`),
    h("button", {
      class: "btn ghost small",
      type: "button",
      onclick: () => {
        market.disconnect();
        app.data = null;
        app.render();
      },
    }, "Disconnect"));
}

// Others use the same market, so each visit to a screen reads it again.
addEventListener("hashchange", async () => {
  app.render();
  if (!app.data || busy) return;
  try {
    await app.refresh();
  } catch (error) {
    say(explain(error), "bad");
  }
});

try {
  await market.loadConfig();
  nav.replaceChildren(...Object.entries(SCREENS).map(([key, [label]]) => h("a", { href: `#${key}` }, label)));
  app.render();
  if (market.wasConnected()) await app.connect({ ask: false });
} catch (error) {
  console.error(error);
  say(error.message, "bad");
}
