// dhaka hud: a quiet bilingual credit line that names the surveyed district and
// keeps the openstreetmap attribution visible. styling lives in dhaka.css.
export const district = {
  from: { en: "Gulshan 1 Circle", bn: "গুলশান ১ গোলচত্বর" },
  to: { en: "Banani Road 11", bn: "বনানী রোড ১১" },
};
export const credit = "© OpenStreetMap contributors";
// shop and restaurant names also come from overture maps places (cdla permissive 2.0).
export const placesCredit = { text: "Places: Overture Maps", href: "https://docs.overturemaps.org/attribution/" };
const osm = 'a[href="https://www.openstreetmap.org/copyright"]';

// returns a cleanup function. safe to call before or after the road view exists.
export function setupHud(world) {
  if (!world?.querySelector) return () => {};
  world.dataset.edition = "dhaka";
  let watcher = null;
  let line = null;

  function attach() {
    const link = world.querySelector(`.road-view > ${osm}`);
    if (!link) return false;
    const doc = world.ownerDocument;
    line = doc.createElement("p");
    line.className = "dhaka-credit";
    const extent = doc.createElement("span");
    extent.className = "dhaka-extent";
    extent.append(quiet(doc, "Map area: "), part(doc, district.from), ...arrow(doc), part(doc, district.to));
    // stores.js writes the nearest mapped businesses here as the player drives.
    const nearby = doc.createElement("span");
    nearby.className = "dhaka-nearby";
    const places = doc.createElement("a");
    places.className = "dhaka-places-credit";
    places.setAttribute("href", placesCredit.href);
    places.setAttribute("target", "_blank");
    places.setAttribute("rel", "noopener");
    places.textContent = placesCredit.text;
    link.before(line);
    line.append(nearby, extent, link, places);
    // the standard credit text stays exactly as osm asks for it.
    link.textContent = credit;
    return true;
  }

  if (!attach()) {
    watcher = new MutationObserver(() => {
      if (attach()) {
        watcher.disconnect();
        watcher = null;
      }
    });
    watcher.observe(world, { childList: true, subtree: true });
  }

  return () => {
    watcher?.disconnect();
    const link = line?.querySelector(osm);
    if (link && line.parentNode) line.replaceWith(link);
    delete world.dataset.edition;
  };
}

function part(doc, { en, bn }) {
  const span = doc.createElement("span");
  span.className = "dhaka-place";
  const latin = doc.createElement("span");
  latin.textContent = en;
  const bangla = doc.createElement("span");
  bangla.lang = "bn";
  bangla.className = "dhaka-bn";
  bangla.setAttribute("aria-hidden", "true");
  bangla.textContent = bn;
  span.append(latin, bangla);
  return span;
}

function arrow(doc) {
  const span = doc.createElement("span");
  span.className = "dhaka-arrow";
  span.setAttribute("aria-hidden", "true");
  span.textContent = "→";
  return [span, quiet(doc, " to ")];
}

// read by screen readers, not drawn.
function quiet(doc, text) {
  const span = doc.createElement("span");
  span.className = "dhaka-sr";
  span.textContent = text;
  return span;
}
