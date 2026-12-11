import { defaultConfigDev } from "@mercuryworkshop/scramjet";
import { Controller } from "@mercuryworkshop/scramjet-controller";
import EpoxyTransport from "@mercuryworkshop/epoxy-transport";

const assetRoot = "/main/scramjet-assets";
const wispUrl = "wss://wisp.mercurywork.shop/";
const controllerConfig = {
  scramjetPath: `${assetRoot}/scramjet/scramjet.js`,
  injectPath: `${assetRoot}/controller/controller.inject.js`,
  wasmPath: `${assetRoot}/scramjet/scramjet.wasm`,
};
const browserShell = document.querySelector(".browser-shell");
const browserForm = document.querySelector("#addressForm");
const addressInput = document.querySelector("#address");
const browserFrameElement = document.querySelector("#browser");
const gameFrameElement = document.querySelector("#game-frame");
const status = document.querySelector("#status");
const consoleButton = document.querySelector("#browser-console-open");
const rouletteMessage = document.querySelector("#roulette-message");
const enabledApps = new Set((document.body.dataset.appsUi ?? "").split(/\s+/).filter(Boolean));
let browserFrame;
let gameFrame;
let pendingUrl = window.sakuPendingBrowserUrl ?? null;
let pendingNavigation = null;
window.sakuPendingBrowserUrl = null;
let rouletteMessages = [];
let previousRouletteIndex = -1;
let browserIsFullscreen = false;
let erudaLoadPromise;
let erudaInitialized = false;

function setStatus(message) {
  status.textContent = message;
}

async function openErudaConsole() {
  try {
    if (!window.eruda) {
      erudaLoadPromise ??= new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://cdn.jsdelivr.net/npm/eruda@3.4.3/eruda.min.js";
        script.onload = () => {
          if (window.eruda) resolve(window.eruda);
          else reject(new Error("Eruda loaded without exposing its console."));
        };
        script.onerror = () => reject(new Error("Could not load Eruda from jsDelivr."));
        document.head.append(script);
      });
    }

    const eruda = window.eruda ?? await erudaLoadPromise;
    if (!erudaInitialized) {
      eruda.init({ tool: ["console"] });
      erudaInitialized = true;
    }
    eruda.show();
  } catch (error) {
    erudaLoadPromise = null;
    setStatus(error instanceof Error ? error.message : "Eruda console is unavailable.");
  }
}

function showRouletteMessage() {
  if (rouletteMessages.length === 0) return;
  const choices = rouletteMessages
    .map((_, index) => index)
    .filter((index) => rouletteMessages.length === 1 || index !== previousRouletteIndex);
  const nextIndex = choices[Math.floor(Math.random() * choices.length)];
  previousRouletteIndex = nextIndex;
  rouletteMessage.textContent = rouletteMessages[nextIndex];
}

async function loadRoulette() {
  try {
    const response = await fetch("./roulette.json");
    if (!response.ok) throw new Error(`roulette.json request failed (${response.status}).`);
    const messages = await response.json();
    if (
      !Array.isArray(messages) ||
      messages.length < 2 ||
      messages.some((message) => typeof message !== "string" || !message.trim())
    ) {
      throw new Error("roulette.json must contain at least two text messages.");
    }
    rouletteMessages = messages.map((message) => message.trim());
    showRouletteMessage();
    window.setInterval(showRouletteMessage, 6000);
  } catch (error) {
    rouletteMessage.textContent = "Rotating messages are unavailable.";
  }
}

function isPrivateIPv4(host) {
  const octets = host.split(".").map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
  const [first, second] = octets;
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 198 && (second === 18 || second === 19)) ||
    first >= 224
  );
}

function isPrivateHost(host) {
  const normalized = host.toLowerCase().replace(/\.$/, "");
  if (
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local") ||
    normalized.endsWith(".internal") ||
    normalized.endsWith(".test") ||
    normalized === "[::1]" ||
    normalized.startsWith("[fc") ||
    normalized.startsWith("[fd") ||
    normalized.startsWith("[fe80:")
  ) {
    return true;
  }
  return isPrivateIPv4(normalized);
}

function normalizeAddress(value) {
  const input = value.trim();
  if (!input) return null;
  if (
    !/^[a-z][a-z\d+.-]*:/i.test(input) &&
    (!input.includes(".") || /\s/.test(input))
  ) {
    const search = new URL("https://search.brave.com/search");
    search.searchParams.set("q", input);
    return search.href;
  }

  const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(input) ? input : `https://${input}`);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TypeError("Only public HTTP and HTTPS websites are supported.");
  }
  if (url.username || url.password) {
    throw new TypeError("URLs containing usernames or passwords are not supported.");
  }
  if (isPrivateHost(url.hostname)) {
    throw new TypeError("Local and private network addresses are not available in Saku Browser.");
  }
  return url.href;
}

function waitForController(registration) {
  if (navigator.serviceWorker.controller) {
    return Promise.resolve(navigator.serviceWorker.controller);
  }

  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      navigator.serviceWorker.removeEventListener("controllerchange", onChange);
      if (registration.active) resolve(registration.active);
      else reject(new Error("Scramjet service worker did not activate."));
    }, 10000);

    function onChange() {
      window.clearTimeout(timeout);
      navigator.serviceWorker.removeEventListener("controllerchange", onChange);
      if (navigator.serviceWorker.controller) resolve(navigator.serviceWorker.controller);
      else reject(new Error("Scramjet service worker became unavailable."));
    }

    navigator.serviceWorker.addEventListener("controllerchange", onChange, { once: true });
  });
}

function openUrl(frame, input, displayInput = input) {
  try {
    const url = normalizeAddress(input);
    if (!url) {
      setStatus("Enter a website or a search query.");
      return;
    }
    addressInput.value = displayInput;
    if (!frame) {
      pendingNavigation = { input, displayInput };
      setStatus("Browser is starting. Your page will open when it is ready.");
      return;
    }
    browserShell.classList.remove("browser-home");
    frame.go(url);
    setStatus("Loading page.");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "The address is invalid.");
  }
}

async function start() {
  if (!("serviceWorker" in navigator)) {
    throw new Error("Scramjet requires service worker support. Use HTTPS or localhost.");
  }

  const registration = await navigator.serviceWorker.register("/scramjet-sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const serviceworker = await waitForController(registration);
  const transport = new EpoxyTransport({ wisp: wispUrl });
  const request = transport.request.bind(transport);
  transport.request = async (remote, method, body, headers, signal) => {
    const response = await request(remote, method, body, headers, signal);
    const path = remote.pathname.toLowerCase();
    const isCatalogDocument =
      remote.hostname === "gcore.jsdelivr.net" &&
      path.startsWith("/gh/gmshelf/ckv/ckv/") &&
      path.endsWith(".html");
    const isCatalogScript =
      remote.hostname === "gcore.jsdelivr.net" &&
      path.startsWith("/gh/gmshelf/ckv/") &&
      (path.endsWith(".js") || path.endsWith(".mjs"));

    if (isCatalogDocument || isCatalogScript) {
      const replacementType = isCatalogDocument
        ? "text/html; charset=utf-8"
        : "application/javascript; charset=utf-8";
      response.headers = response.headers.map(([name, value]) =>
        name.toLowerCase() === "content-type" && value.toLowerCase().startsWith("text/plain")
          ? [name, replacementType]
          : [name, value],
      );
    }

    return response;
  };
  const controller = new Controller({
    serviceworker,
    transport,
    config: controllerConfig,
    scramjetConfig: defaultConfigDev,
  });
  await controller.wait();

  if (enabledApps.has("browser")) browserFrame = controller.createFrame(browserFrameElement);
  if (enabledApps.has("games")) gameFrame = controller.createFrame(gameFrameElement);
  if (enabledApps.has("browser")) setStatus("Ready.");

  const initialUrl = new URLSearchParams(location.search).get("url");
  const queuedNavigation = pendingNavigation;
  pendingNavigation = null;
  const requestedUrl = queuedNavigation?.input ?? pendingUrl ?? initialUrl;
  pendingUrl = null;
  if (browserFrame && requestedUrl) {
    openUrl(browserFrame, requestedUrl, queuedNavigation?.displayInput ?? requestedUrl);
  }
}

browserForm.addEventListener("submit", (event) => {
  event.preventDefault();
  openUrl(browserFrame, addressInput.value);
});

document.querySelector("#back").addEventListener("click", () => browserFrame?.back());
document.querySelector("#reload").addEventListener("click", () => browserFrame?.reload());
consoleButton.addEventListener("click", openErudaConsole);

document.querySelector("#browser-fullscreen").addEventListener("click", async () => {
  try {
    await browserShell.requestFullscreen();
  } catch (error) {
    setStatus(`Fullscreen unavailable: ${error.message}`);
  }
});

document.addEventListener("fullscreenchange", () => {
  const isFullscreen = document.fullscreenElement === browserShell;
  if (isFullscreen === browserIsFullscreen) return;
  browserIsFullscreen = isFullscreen;
  setStatus(isFullscreen ? "Fullscreen mode." : "Fullscreen closed.");
});

window.addEventListener("saku:open-browser", (event) => {
  const { url } = event.detail ?? {};
  window.sakuPendingBrowserUrl = null;
  if (typeof url !== "string") {
    setStatus("The requested browser address is invalid.");
    return;
  }
  if (!browserFrame) {
    pendingUrl = url;
    setStatus("Browser is still starting.");
    return;
  }
  openUrl(browserFrame, url);
});

document.querySelector("#game-fullscreen").addEventListener("click", async () => {
  try {
    await gameFrameElement.requestFullscreen();
    document.querySelector("#game-player-status").textContent = "";
  } catch (error) {
    document.querySelector("#game-player-status").textContent = `Fullscreen unavailable: ${error.message}`;
  }
});

browserFrameElement.addEventListener("load", () => {
  if (!browserShell.classList.contains("browser-home")) setStatus("Page loaded.");
});

gameFrameElement.addEventListener("load", () => {
  if (!gameSessionIsHidden()) {
    document.querySelector("#game-player-status").textContent = "";
  }
});

function gameSessionIsHidden() {
  return document.querySelector("#game-session").hidden;
}

document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "l") {
    event.preventDefault();
    addressInput.focus();
    addressInput.select();
  }
});

window.addEventListener("saku:open-game", (event) => {
  if (!gameFrame) {
    document.querySelector("#game-player-status").textContent = "Game browser is still starting.";
    return;
  }
  const { url, title } = event.detail;
  try {
    const safeUrl = normalizeAddress(url);
    document.querySelector("#active-game-title").textContent = title;
    document.querySelector("#game-player-status").textContent = "Loading game…";
    gameFrame.go(safeUrl);
  } catch (error) {
    document.querySelector("#game-player-status").textContent = error.message;
  }
});

window.addEventListener("saku:close-game", () => {
  gameFrame?.go("about:blank");
});

if (enabledApps.has("browser") || enabledApps.has("games")) {
  if (enabledApps.has("browser")) loadRoulette();
  start().catch((error) => {
    console.error("Could not start Saku Browser.", error);
    const message = error instanceof Error ? error.message : "Scramjet could not start.";
    if (enabledApps.has("browser")) setStatus(message);
  });
}
