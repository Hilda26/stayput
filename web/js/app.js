// Routing, the shared 3D tray and the one place actions are run from.
import { h, explorer } from "./dom.js";
import * as market from "./market.js";
import { createVault } from "./vault.js";
import { breakit } from "./screens/breakit.js";
import { borrow } from "./screens/borrow.js";
import { buy } from "./screens/buy.js";
import { home } from "./screens/home.js";
import { issuer } from "./screens/issuer.js";
import { lend } from "./screens/lend.js";
import { loans } from "./screens/loans.js";
import { records } from "./screens/records.js";

const SCREENS = {
  home: ["Home", home],
  borrow: ["Borrow", borrow],
  lend: ["Lend", lend],
  buy: ["Buy", buy],
  loans: ["My loans", loans],
  break: ["Break it", breakit],
  issuer: ["Fund company", issuer],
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
  } else if (result && !result.ok) {
    toast.append(h("span", { class: "quiet" }, "Caught in the dry run."));
  }
  toast.className = `show ${tone}`;
  if (tone !== "wait") toastTimer = setTimeout(() => (toast.className = ""), 7000);
}

const app = {
  data: null,
  setup: { step: null, error: "" },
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
    const name = app.data && SCREENS[asked] ? asked : "home";
    syncVault();
    main.replaceChildren(SCREENS[name][1](app));
    nav.hidden = !app.data;
    for (const link of nav.children) {
      link.toggleAttribute("aria-current", link.hash === `#${name}`);
    }
    renderAccount();
  },

  async refresh() {
    app.data = market.ready() ? await market.snapshot() : null;
    app.render();
  },

  /** Runs one action at a time and reports how it went. */
  async run(pending, action, { onResult = () => {} } = {}) {
    if (busy) {
      say("Wait for the last step to finish.", "wait");
      return null;
    }
    busy = true;
    document.body.classList.add("busy");
    say(pending, "wait");
    try {
      const result = await action();
      say(result.message, result.ok ? "good" : "bad", result);
      onResult(result);
      // Leaves time for a sent ball to fly off before the tray is redrawn.
      await new Promise((done) => setTimeout(done, 700));
      await app.refresh();
      return result;
    } catch (error) {
      console.error(error);
      say("Could not reach the test network. Try again.", "bad");
      return null;
    } finally {
      busy = false;
      document.body.classList.remove("busy");
    }
  },

  async start() {
    if (app.setup.step !== null) return;
    app.setup = { step: 0, error: "" };
    app.render();
    try {
      await market.setUp((step) => {
        app.setup.step = step;
        app.render();
      });
      await app.refresh();
      say("Your test market is ready.", "good");
      app.setup = { step: null, error: "" };
    } catch (error) {
      console.error(error);
      market.forget();
      app.setup = { step: null, error: "Setting up stopped partway. The test network may be busy. Try again." };
      app.render();
    }
  },
};

async function tryToken({ locked }) {
  if (!app.data) {
    say("Create your test market first, then this is real.", "wait");
    return false;
  }
  // Answers as soon as the network does, so a refused ball springs straight back.
  return new Promise((answer) => {
    app.run(
      "Asking the network…",
      () => (locked ? market.grabTokens(100) : market.sendTokens(100)),
      { onResult: (result) => answer(result.ok) },
    ).then(() => answer(false));
  });
}

function syncVault() {
  const you = app.data?.you;
  const total = you ? Math.min(10, Math.floor(you.bill / 100)) : 10;
  const locked = you ? Math.min(total, Math.floor(you.locked / 100)) : 0;
  app.vault.set({ total, locked });
}

let armed = false;
function renderAccount() {
  if (!app.data) return account.replaceChildren();
  const id = app.data.you.id;
  account.replaceChildren(
    h("span", { class: "chip" }, `Demo account ${id.slice(0, 4)}…${id.slice(-4)}`),
    h("button", {
      class: "btn ghost small",
      type: "button",
      onclick: (event) => {
        if (!armed) {
          armed = true;
          event.target.textContent = "Click again to erase";
          setTimeout(() => { armed = false; event.target.textContent = "Start over"; }, 4000);
          return;
        }
        market.forget();
        location.hash = "";
        location.reload();
      },
    }, "Start over"));
}

nav.replaceChildren(...Object.entries(SCREENS).map(([key, [label]]) => h("a", { href: `#${key}` }, label)));
addEventListener("hashchange", () => app.render());

app.render();
if (market.ready()) {
  say("Reading your market…", "wait");
  app.refresh()
    .then(() => (toast.className = ""))
    .catch((error) => {
      console.error(error);
      say("Could not reach the test network. Reload to try again.", "bad");
    });
}
