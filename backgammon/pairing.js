import { joinLink, readOffer } from "./join-link.mjs?v=1";

const unsupported = () => Object.assign(new Error("Camera scanning is not available here."), { name: "NotSupportedError" });
const canScan = () => !!(navigator.mediaDevices?.getUserMedia && window.jsQR);

function h(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function button(label, className, onclick) {
  const node = h("button", "pairing-btn " + className, label);
  node.type = "button";
  node.onclick = onclick;
  return node;
}

function cameraMessage(error) {
  switch (error?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Camera access was denied. Allow the camera for this site in Settings, or paste the code instead.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No camera was found. Paste the code instead.";
    case "NotSupportedError":
      return "Camera scanning is not available here. Paste the code instead.";
    default:
      return "The camera could not start. Try again, or paste the code instead.";
  }
}

const errorText = error => error?.message || String(error || "") || "Something went wrong. Try again.";

function scan(view, onCode, onError) {
  let stopped = false;
  let stream;
  let frame = 0;
  let last = 0;
  const video = h("video");
  video.setAttribute("playsinline", "");
  video.muted = true;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });

  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    stream?.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    video.remove();
  };

  const tick = now => {
    if (stopped) return;
    frame = requestAnimationFrame(tick);
    if (now - last < 120 || video.readyState < 2 || !video.videoWidth) return;
    const ratio = Math.min(1, 1024 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * ratio);
    canvas.height = Math.round(video.videoHeight * ratio);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const code = window.jsQR(pixels.data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" });
    last = performance.now();
    if (code?.data) {
      stop();
      onCode(code.data);
    }
  };

  (async () => {
    try {
      if (!canScan()) throw unsupported();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" } },
      });
      if (stopped) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      video.srcObject = stream;
      view.append(video);
      await video.play();
      if (!stopped) frame = requestAnimationFrame(tick);
    } catch (error) {
      if (stopped) return;
      stop();
      onError(error);
    }
  })();

  return stop;
}

async function copyText(text, area) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    area.select();
    area.setSelectionRange(0, text.length);
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    }
  }
}

function qrView(text) {
  const box = h("div", "pairing-qr");
  try {
    const qr = window.qrcode(0, "L");
    qr.addData(text);
    qr.make();
    box.innerHTML = qr.createSvgTag({ scalable: true });
    box.setAttribute("role", "img");
    box.setAttribute("aria-label", "QR code");
  } catch {
    box.classList.add("failed");
    box.textContent = "This code is too large for a QR code. Copy the text instead.";
  }
  return box;
}

/**
 * Opens a modal dialog that pairs this device with another one by exchanging
 * an offer and a reply as QR codes or text.
 *
 * Call `host()` to get the offer text, `join(offerText)` to get the reply text,
 * and `accept(replyText)` to finish pairing as the host. Calls to these functions
 * and to `cancel()` run one at a time, in order. `cancel()` discards the pending
 * peer. It runs when the user goes back or closes the dialog before pairing
 * finishes, and when `host()` or `join()` fails.
 *
 * @param {{
 *   host: (reservedChars: number) => Promise<string>,
 *   join: (offer: string) => Promise<string>,
 *   accept: (reply: string) => Promise<void>,
 *   cancel: () => (void | Promise<void>),
 * }} handlers
 * @returns {() => void} dismiss. Closes the dialog and stops the camera without
 *   calling `cancel()`. Call it once the connection opens or has been torn down.
 */
export function openPairing({ host, join, accept, cancel }, invite = null) {
  let closed = false;
  let pending = false;
  let screen = 0;
  let queue = Promise.resolve();
  let stopScan = () => {};

  const dialog = h("dialog", "pairing");
  const title = h("h2");
  title.id = "pairing-title";
  dialog.setAttribute("aria-labelledby", title.id);
  const body = h("div", "pairing-body");
  const close = button("\u00d7", "pairing-close", () => finish(false));
  close.setAttribute("aria-label", "Close");
  dialog.append(close, title, body);

  const run = (fn, arg) => {
    const result = queue.then(() => fn(arg));
    queue = result.catch(() => {});
    return result;
  };

  const dropPeer = () => {
    if (!pending) return;
    pending = false;
    run(cancel).catch(() => {});
  };

  const live = token => !closed && token === screen;

  function begin() {
    stopScan();
    stopScan = () => {};
    return ++screen;
  }

  function render(heading, ...nodes) {
    title.textContent = heading;
    body.replaceChildren(...nodes);
    dialog.scrollTop = 0;
  }

  function show(heading, ...nodes) {
    const token = begin();
    render(heading, ...nodes);
    return token;
  }

  function back() {
    dropPeer();
    chooseScreen();
  }

  function finish(connected) {
    if (closed) return;
    closed = true;
    screen++;
    stopScan();
    if (connected) pending = false;
    dropPeer();
    if (dialog.open) dialog.close();
    dialog.remove();
  }

  function codePane(heading, hint, text, link = false) {
    const area = h("textarea", "pairing-text");
    area.readOnly = true;
    area.rows = 3;
    area.value = text;
    area.setAttribute("aria-label", link ? "Join link" : "Code as text");
    const note = h("p", "pairing-note");
    note.setAttribute("role", "status");
    const copy = button(link ? "Copy join link" : "Copy text", "", async () => {
      note.textContent = await copyText(text, area) ? "Copied." : "Copy failed. Select the text and copy it by hand.";
    });
    return h("section", "pairing-pane", h("h3", "", heading), h("p", "", hint), qrView(text), area, copy, note);
  }

  function inputPane(token, heading, hint, submitLabel, submit) {
    const view = h("div", "pairing-camera");
    view.hidden = true;
    const area = h("textarea", "pairing-text");
    area.rows = 3;
    area.placeholder = "Paste the code here";
    area.setAttribute("aria-label", "Pasted code");
    area.autocapitalize = "off";
    area.autocomplete = "off";
    area.spellcheck = false;
    const note = h("p", "pairing-note");
    note.setAttribute("role", "alert");

    let scanning = false;
    let submitting = false;
    const scanButton = button("Scan with camera", "", () => (scanning ? stopCamera() : startCamera()));
    const send = button(submitLabel, "primary", () => submitText(area.value));

    function stopCamera() {
      stopScan();
      stopScan = () => {};
      scanning = false;
      view.hidden = true;
      scanButton.textContent = "Scan with camera";
    }

    function startCamera() {
      note.textContent = "";
      scanning = true;
      view.hidden = false;
      scanButton.textContent = "Stop camera";
      stopScan();
      stopScan = scan(view, submitText, error => {
        if (!live(token)) return;
        stopCamera();
        note.textContent = cameraMessage(error);
      });
    }

    async function submitText(text) {
      text = text.trim();
      if (submitting) return;
      stopCamera();
      if (!text) {
        note.textContent = "Scan or paste a code first.";
        return;
      }
      submitting = true;
      send.disabled = scanButton.disabled = true;
      note.textContent = "";
      try {
        await submit(text);
      } catch (error) {
        if (!live(token)) return;
        note.textContent = errorText(error);
        submitting = false;
        send.disabled = scanButton.disabled = false;
      }
    }

    const pane = h("section", "pairing-pane", h("h3", "", heading), h("p", "", hint));
    if (canScan()) pane.append(scanButton, view);
    else pane.append(h("p", "pairing-note", cameraMessage(unsupported())));
    pane.append(area, send, note);
    return pane;
  }

  function status(text) {
    const note = h("p", "pairing-note", text);
    note.setAttribute("role", "status");
    return note;
  }

  function chooseScreen() {
    show(
      "Pair devices",
      h("p", "", "Host as Blue and show the join QR to the other player on the same Wi-Fi. They can open it with their phone’s camera. Your tabletop board stays separate."),
      h("div", "pairing-actions",
        button("Host a game", "primary", hostScreen),
        button("Join a game", "", joinScreen)),
    );
  }

  function failScreen(heading, error, retry) {
    show(
      heading,
      h("p", "pairing-note", errorText(error)),
      h("div", "pairing-actions", button("Try again", "primary", retry), button("Back", "", back)),
    );
  }

  async function hostScreen(cameraAccess = false) {
    const wait = show("Host a game", status("Preparing code\u2026"), h("div", "pairing-actions", button("Back", "", back)));
    pending = true;
    let offer, camera;
    try {
      if (cameraAccess === true) {
        camera = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        if (!live(wait)) return;
      }
      offer = await run(host, joinLink(location.href, "").length);
    } catch (error) {
      if (!live(wait)) return;
      dropPeer();
      if (error?.message === "no host candidates" && canScan()) {
        show("Local network unavailable", h("p", "", "Some browsers need camera permission before they can find a local connection. Allow the camera to prepare your code, then scan the other device’s reply."),
          h("div", "pairing-actions", button("Allow camera and retry", "primary", () => hostScreen(true)), button("Back", "", back)));
      } else {
        failScreen("Host a game", error, hostScreen);
      }
      return;
    } finally {
      camera?.getTracks().forEach(track => track.stop());
    }
    if (!live(wait)) return;
    const token = begin();
    const reply = inputPane(
      token,
      "2. Scan their reply",
      "Scan the code shown on the other device, or paste its text.",
      "Connect",
      async text => {
        await run(accept, text);
        if (!live(token)) return;
        show("Connecting", status("Connecting\u2026 Keep both devices open."), h("div", "pairing-actions", button("Cancel", "", back)));
      },
    );
    render(
      "Host a game",
      h("div", "pairing-panes",
        codePane("1. Invite the other player", "On the same Wi-Fi, scan with your phone’s camera to open the join link, or send the link directly.", joinLink(location.href, offer), true),
        reply),
      h("div", "pairing-actions", button("Back", "", back)),
    );
  }

  async function prepareReply(text, cameraAccess = false) {
    const token = show("Join a game", status("Preparing your reply…"), button("Back", "", back));
    let camera;
    try {
      const offer = readOffer(text, location.href);
      if (cameraAccess) {
        camera = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        if (!live(token)) return;
      }
      pending = true;
      const reply = await run(join, offer);
      if (!live(token)) return;
      show("Join a game",
        codePane("Show this code to the host", "Scan this reply inside the game on the host device.", reply),
        status("Waiting for the host…"), button("Back", "", back));
    } catch (error) {
      if (!live(token)) return;
      dropPeer();
      if (error?.message === "no host candidates" && canScan()) {
        show("Local network unavailable", h("p", "", "Allow camera access so your browser can find a connection on this Wi-Fi."),
          button("Allow camera and retry", "primary", () => prepareReply(text, true)), button("Back", "", back));
      } else {
        failScreen("Could not join game", error, joinScreen);
      }
    } finally {
      camera?.getTracks().forEach(track => track.stop());
    }
  }

  function joinScreen() {
    const token = begin();
    const offerPane = inputPane(token, "Scan the host’s code", "Scan the host’s invitation or paste the join link.", "Continue", prepareReply);
    render("Join a game", offerPane, h("div", "pairing-actions", button("Back", "", back)));
  }

  dialog.addEventListener("close", () => finish(false));
  document.body.append(dialog);
  if (invite !== null) {
    show("Join Wi-Fi game?", h("p", "", "Join as Violet on the host’s Wi-Fi, then show your reply code to the host."),
      h("div", "pairing-actions", button("Join game", "primary", () => prepareReply(invite)), button("Cancel", "", () => finish(false))));
  } else {
    chooseScreen();
  }
  dialog.showModal();

  return () => finish(true);
}
