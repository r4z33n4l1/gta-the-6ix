// the hidden text readouts exact keeps on the world canvas (pose, ticks, speed...),
// found once and re-found only after exact replaces them.
//
// exact writes a text view as element.textContent = value, which swaps the
// element's text node. under the hud's :has() rules (exact's and the city's)
// chrome then recalculates the style of the whole canvas subtree: about 1.3 ms
// a write at full speed, and the pose readout changes every frame. writing the
// existing text node's data gives the same text without the recalculation.
const native = Object.getOwnPropertyDescriptor(Node.prototype, "textContent");

export function writeInPlace(element) {
  if (!element || Object.hasOwn(element, "textContent")) return element;
  Object.defineProperty(element, "textContent", {
    configurable: true,
    get() {
      return native.get.call(this);
    },
    set(value) {
      const node = this.firstChild;
      const text = value == null ? "" : String(value);
      // an empty readout keeps exact's own write, so :empty still matches it.
      if (text && node && node === this.lastChild && node.nodeType === Node.TEXT_NODE) {
        if (node.data !== text) node.data = text;
      } else native.set.call(this, value);
    },
  });
  return element;
}

export function readouts(world) {
  const found = new Map();
  const element = (id) => {
    let e = found.get(id);
    if (!e?.isConnected) {
      e = writeInPlace(world.querySelector(`[data-testid=${id}]`));
      if (e) found.set(id, e);
    }
    return e;
  };
  return {
    element,
    text: (id) => element(id)?.textContent,
  };
}
