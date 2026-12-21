/** Creates an element. Text children are always inserted as text, never HTML. */
export function h(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith("on")) element.addEventListener(name.slice(2), value);
    else element.setAttribute(name, value === true ? "" : value);
  }
  element.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return element;
}

export const number = (n) => n.toLocaleString("en-US");

export const duration = (seconds) => {
  if (seconds >= 86_400) return `${Math.round(seconds / 86_400)} day`;
  if (seconds >= 3600) return `${Math.round(seconds / 3600)} hour`;
  return `${seconds} seconds`;
};

export const explorer = (hash) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
