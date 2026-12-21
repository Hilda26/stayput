// Pieces the screens share.
import { h, number } from "./dom.js";

export const headline = (title, lead) =>
  h("header", { class: "headline" }, h("h1", {}, title), lead && h("p", {}, lead));

export const button = (label, onclick, kind = "primary") =>
  h("button", { class: `btn ${kind}`, type: "button", onclick }, label);

export const figure = (value, label, tone = "") =>
  h("div", { class: `figure ${tone}` }, h("strong", {}, number(value)), h("span", {}, label));

export const panel = (title, ...children) =>
  h("section", { class: "panel" }, title && h("h2", {}, title), ...children);

export const line = (label, value) => h("div", { class: "line" }, h("span", {}, label), h("strong", {}, value));

export const short = (id) => `${id.slice(0, 4)}…${id.slice(-4)}`;

/** A labelled number input; `read()` returns the number, or null with a message shown. */
export function field(label, value, { min = 1, unit = "" } = {}) {
  const input = h("input", { type: "number", value, min, step: "0.01", inputmode: "decimal" });
  const error = h("small", { class: "error" });
  input.addEventListener("input", () => (error.textContent = ""));
  return {
    element: h("label", { class: "field" }, h("span", {}, unit ? `${label} (${unit})` : label), input, error),
    read() {
      const n = Number(input.value);
      if (input.value !== "" && n >= min && Math.round(n * 100) / 100 === n) return n;
      error.textContent = `Enter ${min} or more, with at most two decimals.`;
      return null;
    },
    fail: (message) => (error.textContent = message),
  };
}

export function choice(label, options) {
  const select = h("select", {}, options.map(([value, text]) => h("option", { value }, text)));
  return {
    element: h("label", { class: "field" }, h("span", {}, label), select),
    read: () => Number(select.value),
  };
}

export const empty = (text, action) => h("div", { class: "empty" }, h("p", {}, text), action);

const SVG = "http://www.w3.org/2000/svg";
function svg(tag, attributes) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}

/** A rosette drawn from a hash, so no two loan tickets look alike. */
export function seal(hash) {
  const bytes = (hash.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
  const root = svg("svg", { viewBox: "-50 -50 100 100", class: "seal", role: "img" });
  root.setAttribute("aria-label", "Seal of this loan");
  const colors = ["#2f7cf6", "#f5b81f", "#ffffff"];
  colors.forEach((color, ring) => {
    const petals = 5 + (bytes[ring] % 11);
    const depth = 0.08 + (bytes[ring + 3] % 30) / 200;
    const radius = 44 - ring * 11;
    const turn = (bytes[ring + 6] / 255) * Math.PI;
    for (let copy = 0; copy < 3; copy++) {
      const points = [];
      for (let i = 0; i <= 240; i++) {
        const a = (i / 240) * Math.PI * 2;
        const r = radius * (1 - depth + depth * Math.cos(petals * a + turn + copy * 1.4));
        points.push(`${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`);
      }
      root.append(svg("polyline", {
        points: points.join(" "), fill: "none", stroke: color, "stroke-width": 0.55, opacity: 0.85,
      }));
    }
  });
  root.append(svg("circle", { r: 7, fill: colors[bytes[9] % 2] }));
  return root;
}
