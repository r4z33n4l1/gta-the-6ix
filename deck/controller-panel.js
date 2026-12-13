import { place } from "./location.js";
import { canPairPhone } from "./phone-origins.js";
import { hosted } from "./hosted.js";

const gamepadIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5h8c3 0 4 2 5 5l1.5 7a2.6 2.6 0 0 1-4.4 2L15 16H9l-3.1 3a2.6 2.6 0 0 1-4.4-2L3 10c1-3 2-5 5-5Z"/><path d="M5.5 10.5h5M8 8v5m7-1.5h.1M18 9h.1"/></svg>`;
const layout = [
  ["Left stick", "Steer or walk", "Bank and pitch"],
  ["Right stick", "Look around", "Look around"],
  ["RT / R2", "Accelerate", "More power"],
  ["LT / L2", "Brake or reverse", "Less power"],
  ["A / Cross", "Handbrake", "Landing gear"],
  ["B / Circle", "Start flight", "Hold to land or brake"],
  ["Y / Triangle", "Get in or out", "Return to street"],
  ["X / Square", "Landmark view", "Airport view"],
  ["LB / L1", "Look back", "Look back"],
  ["RB / R1", "Change view", "Change view"],
  place.regional ? ["D-pad ← / →", "Prop / jet", "Prop / jet"] : ["D-pad ← / →", "YTZ / YYZ", "YTZ / YYZ"],
  ["D-pad ↑ / ↓", "Down to restart", "Approach / reset"],
  ["View / Share", "Map", "Flight chart"],
  ["Menu / Options", "Events", "Fast-forward"],
  ["Stick clicks", "L · Transit   R · HUD", "L · 1× speed   R · HUD"],
];

export function controllerPanel(view, { signal, focus, onFrame, release }) {
  const open = document.createElement("button");
  open.type = "button";
  open.className = "connect-pad";
  open.ariaLabel = "Controllers";
  open.title = "Connect phone or gamepad (K)";
  open.innerHTML = gamepadIcon + "<span>Controllers</span>";
  view.querySelector(".tools").prepend(open);
  const dialog = document.createElement("dialog");
  dialog.className = "controller-panel";
  if (hosted) dialog.classList.add("hosted");
  dialog.setAttribute("aria-labelledby", "controller-title");
  dialog.innerHTML = `
    <header><h2 id="controller-title">Controllers</h2>
      <button type="button" class="close-panel" aria-label="Close controllers" autofocus>×</button></header>
    <nav aria-label="Controller type">
      <button type="button" class="phone-tab">Connect phone</button>
      <button type="button" class="pad-tab">Gamepad</button>
    </nav>
    <section class="phone-pair">
      <div class="pair-status" role="status"></div>
      <div class="pair-info" hidden>
        <img alt="Scan to pair this phone" width="192" height="192">
        <div><h3>Scan with your camera</h3>
          <p>${hosted ? "Open the link on your phone. No signup or shared Wi-Fi needed." : "Join this Mac’s Wi-Fi. Keep this window open until your phone connects."}</p>
          <p>${hosted ? "Or sign in at" : "Or open"} <b class="pair-address"></b> ${hosted ? "and enter this code" : "on your phone and enter"}</p>
          <strong class="pair-code"></strong>
        </div>
      </div>
      <button class="pair-retry" type="button" hidden>New code</button>
      <footer>${hosted ? "Only share your pairing code with your own phone." : "Use a trusted Wi-Fi network. One phone can play at a time."}</footer>
    </section>
    <section class="pad-guide" hidden>
      <p class="pad-status" role="status"></p>
      <table><thead><tr><th>Control</th><th>Street</th><th>Flight</th></tr></thead>
      <tbody>${layout.map((row) => "<tr>" + row.map((cell) => "<td>" + cell + "</td>").join("") + "</tr>").join("")}</tbody></table>
      <footer>Pull back to climb. In menus, use the D-pad to move, A to choose and B to go back.</footer>
    </section>`;
  document.body.append(dialog);
  const find = (selector) => dialog.querySelector(selector);
  const phoneTab = find(".phone-tab"),
    padTab = find(".pad-tab");
  if (place.phone === false) find("nav").hidden = true;
  const status = find(".pair-status"),
    info = find(".pair-info"),
    retry = find(".pair-retry");
  let socket,
    connected = false,
    name = "",
    timer;
  function refresh() {
    open.toggleAttribute("data-active", !!name || connected);
    open.lastElementChild.textContent = connected ? "Phone" : name ? "Gamepad" : "Controllers";
    open.title = place.phone === false ? "Gamepad controls (K)" :
      connected ? "Phone connected (K)" : "Connect phone or gamepad (K)";
    find(".pad-status").textContent =
      name || "Pair your controller with this Mac, then press any button to wake it.";
    phoneTab.textContent = connected ? "Phone connected" : "Connect phone";
  }
  function reset() {
    clearInterval(timer);
    info.hidden = retry.hidden = true;
    find("img").removeAttribute("src");
    find(".pair-code").textContent = "";
    status.textContent = "";
  }
  function stop(message = "") {
    reset();
    const previous = socket;
    socket = null;
    previous?.close();
    if (connected) release();
    connected = false;
    refresh();
    if (message) {
      status.textContent = message;
      retry.hidden = false;
      retry.textContent = "New code";
    }
  }
  function invite() {
    stop();
    if (!hosted && !canPairPhone(location.origin)) {
      stop("Open the game on your Mac with the city launcher. Phone pairing only works in the local game.");
      retry.hidden = true;
      return;
    }
    status.textContent = "Creating your code…";
    const ws = new WebSocket(hosted ? location.origin.replace(/^http/, "ws") + "/host" : "ws://127.0.0.1:8768/host");
    socket = ws;
    ws.onopen = () => ws.send('{"type":"invite"}');
    ws.onclose = () => {
      if (socket === ws) {
        stop(hosted
          ? "Phone connection lost. Try again or reload the game to renew your access."
          : "Can’t reach the phone service. Reopen the city launcher on your Mac, then try again.");
        retry.textContent = "Try again";
      }
    };
    ws.onmessage = ({ data }) => {
      if (socket !== ws) return;
      const msg = JSON.parse(data);
      switch (msg.type) {
        case "invite": {
          info.hidden = false;
          find("img").src = msg.qr;
          const address = find(".pair-address");
          if (hosted) {
            const url = new URL(msg.url);
            address.replaceChildren(url.origin, document.createElement("wbr"), url.pathname);
          } else address.textContent = msg.url;
          find(".phone-pair footer").textContent = msg.url.startsWith("https:")
            ? "Keep the game in front on your Mac. Enable tilt in the phone’s controls."
            : "Touch controls work on trusted Wi-Fi. Tilt needs HTTPS.";
          find(".pair-code").textContent = msg.code.slice(0, 3) + " " + msg.code.slice(3);
          const count = () => {
            const left = Math.max(0, Math.ceil((msg.expires - Date.now()) / 1000));
            status.textContent =
              "Code expires in " + Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
          };
          count();
          timer = setInterval(count, 500);
          break;
        }
        case "connected":
          reset();
          connected = true;
          refresh();
          dialog.close();
          break;
        case "input":
          if (connected) onFrame(msg.frame);
          break;
        case "expired":
          stop("Code expired. Create a fresh one to pair your phone.");
          break;
        case "disconnected":
          stop("Phone disconnected.");
          break;
        case "error":
          stop(msg.message);
      }
    };
  }
  function show(phone) {
    phoneTab.ariaPressed = String(phone);
    padTab.ariaPressed = String(!phone);
    find(".phone-pair").hidden = !phone;
    find(".pad-guide").hidden = phone;
    if (!phone) {
      if (!connected) stop();
    } else if (connected) {
      status.textContent = "Your phone is controlling this game.";
      retry.hidden = false;
      retry.textContent = "Disconnect phone";
    } else invite();
  }
  function toggle() {
    if (dialog.open) return dialog.close();
    dialog.showModal();
    show(place.phone !== false && (connected || !name));
  }
  refresh();
  retry.onclick = () => (connected ? stop("Phone disconnected.") : invite());
  open.onclick = toggle;
  padTab.onclick = () => show(false);
  phoneTab.onclick = () => {
    if (connected || !socket) show(true);
  };
  find(".close-panel").onclick = () => dialog.close();
  dialog.onclick = (event) => {
    if (event.target === dialog && !dialog.matches(":hover")) dialog.close();
  };
  dialog.onclose = () => {
    if (!connected) stop();
    focus();
  };
  window.addEventListener("pagehide", () => stop(), { signal });
  signal.addEventListener("abort", () => {
    stop();
    dialog.remove();
  });
  return {
    toggle,
    get open() {
      return dialog.open;
    },
    get connected() {
      return connected;
    },
    gamepad(id) {
      if (id === name) return;
      name = id;
      refresh();
    },
    send(state) {
      if (connected && socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 4096) {
        socket.send(JSON.stringify({ type: "state", state }));
      }
    },
  };
}
