// Property Inspector of the Usage dial: chooses the account the dial shows.
// Plain script, no library: it registers with Stream Deck as documented
// (connectElgatoStreamDeckSocket), renders the list the plugin sends as text
// only, and sends the user's choice back. The plugin validates the choice
// and stores it in the dial's action settings.
// The "Paseo connection" section (connection.js) shares this page's one
// socket: connection_* messages go to it, usage_view stays here.
"use strict";

(function () {
  const select = document.getElementById("usage-account");
  const status = document.getElementById("status");
  const message = document.getElementById("message");
  // Without an answer the page leaves "Sending…" and shows the last list
  // the plugin confirmed, so a lost message is visible and can be retried.
  const ANSWER_TIMEOUT_MS = 5000;
  const NO_ANSWER = "No answer from the plugin; the account is not confirmed. Choose again.";
  const NOT_CONNECTED = "Not connected to Stream Deck; nothing was sent.";

  let socket = null;
  let action = "";
  // sendToPlugin must carry this page's own UUID (see workspace.js); views
  // from the plugin carry the action's context.
  let inspectorUuid = "";
  let actionContext = "";
  let lastView = null;
  let waiting = null;

  function send(payload) {
    if (socket === null || socket.readyState !== 1) return false;
    socket.send(JSON.stringify({ action, context: inspectorUuid, event: "sendToPlugin", payload }));
    return true;
  }

  function stopWaiting() {
    if (waiting !== null) clearTimeout(waiting);
    waiting = null;
  }

  const isText = (value) => typeof value === "string";

  function isView(view) {
    return (
      typeof view === "object" &&
      view !== null &&
      view.type === "usage_view" &&
      view.context === actionContext &&
      isText(view.selected) &&
      Array.isArray(view.options) &&
      view.options.length > 0 &&
      view.options.every(
        (entry) =>
          typeof entry === "object" && entry !== null && isText(entry.value) && isText(entry.label),
      ) &&
      view.options.some((entry) => entry.value === view.selected)
    );
  }

  function render(view, text) {
    if (!isView(view)) return;
    stopWaiting();
    lastView = view;
    const options = view.options.map((entry) => {
      const option = document.createElement("option");
      option.value = entry.value;
      option.textContent = entry.label;
      return option;
    });
    select.replaceChildren(...options);
    select.value = view.selected;
    select.disabled = false;
    status.textContent =
      view.options.length > 1
        ? "This dial shows only the chosen account."
        : "No account reports usage yet. Open this page again once the dial shows data.";
    message.textContent = text ?? "";
  }

  select.addEventListener("change", () => {
    if (!send({ type: "usage_choose", value: select.value })) {
      if (lastView !== null) render(lastView, NOT_CONNECTED);
      return;
    }
    select.disabled = true;
    message.textContent = "Sending…";
    stopWaiting();
    waiting = setTimeout(() => {
      waiting = null;
      if (lastView !== null) render(lastView, NO_ANSWER);
    }, ANSWER_TIMEOUT_MS);
  });

  window.connectElgatoStreamDeckSocket = (port, uuid, registerEvent, _info, actionInfo) => {
    if (!/^\d+$/.test(String(port))) return;
    inspectorUuid = String(uuid);
    actionContext = inspectorUuid;
    try {
      const parsed = JSON.parse(actionInfo);
      action = typeof parsed.action === "string" ? parsed.action : "";
      if (typeof parsed.context === "string") actionContext = parsed.context;
    } catch {
      action = "";
    }
    const host = window.PaseoConnection;
    const connection =
      host !== null && typeof host === "object" && typeof host.attach === "function"
        ? host.attach({ context: actionContext, send: (payload) => send(payload) })
        : null;
    socket = new WebSocket(`ws://127.0.0.1:${port}`);
    socket.onopen = () => {
      socket.send(JSON.stringify({ event: registerEvent, uuid }));
      send({ type: "usage_refresh" });
      if (connection !== null) connection.start();
    };
    socket.onmessage = (event) => {
      let data;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      if (data === null || typeof data !== "object" || data.event !== "sendToPropertyInspector") {
        return;
      }
      const payload = data.payload;
      const type = payload !== null && typeof payload === "object" ? payload.type : undefined;
      if (typeof type === "string" && type.startsWith("connection_")) {
        if (connection !== null) connection.receive(payload);
      } else {
        render(payload);
      }
    };
    socket.onclose = () => {
      if (connection !== null) connection.closed();
      stopWaiting();
      select.disabled = true;
      status.textContent = "Disconnected from Stream Deck.";
    };
  };
})();
