import { defaultConfigDev } from "@mercuryworkshop/scramjet";
import { Controller } from "@mercuryworkshop/scramjet-controller";
import EpoxyTransport from "@mercuryworkshop/epoxy-transport";

const assetRoot = "/main/scramjet-assets";
const wispUrl = "wss://wisp.mercurywork.shop/";
const discordUrl = "https://discord.com/app";
const discordOrigin = new URL(discordUrl).origin;
const controllerConfig = {
  scramjetPath: `${assetRoot}/scramjet/scramjet.js`,
  injectPath: `${assetRoot}/controller/controller.inject.js`,
  wasmPath: `${assetRoot}/scramjet/scramjet.wasm`,
};
const browserShell = document.querySelector(".browser-shell");
const browserForm = document.querySelector("#addressForm");
const addressInput = document.querySelector("#address");
const browserFrameElement = document.querySelector("#browser");
const discordFrameElement = document.querySelector("#discord-browser");
const gameFrameElement = document.querySelector("#game-frame");
const status = document.querySelector("#status");
const discordStatus = document.querySelector("#discord-status");
const discordError = document.querySelector("#discord-error");
const consoleOutput = document.querySelector("#browser-console-output");
const rouletteMessage = document.querySelector("#roulette-message");
const enabledApps = new Set((document.body.dataset.appsUi ?? "").split(/\s+/).filter(Boolean));
let browserFrame;
let discordFrame;
let gameFrame;
let pendingUrl = window.sakuPendingBrowserUrl ?? null;
let pendingDiscordUrl = window.sakuPendingDiscordUrl ?? null;
window.sakuPendingBrowserUrl = null;
window.sakuPendingDiscordUrl = null;
let rouletteMessages = [];
let previousRouletteIndex = -1;
let browserIsFullscreen = false;

function addConsoleEntry(level, message) {
  const entry = document.createElement("div");
  entry.className = `browser-console-entry browser-console-entry--${level}`;
  const now = new Date();
  const time = document.createElement("time");
  time.dateTime = now.toISOString();
  time.textContent = new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(now);
  const text = document.createElement("span");
  text.textContent = String(message);
  entry.append(time, text);
  consoleOutput.append(entry);
  while (consoleOutput.childElementCount > 100) {
    consoleOutput.firstElementChild.remove();
  }
  consoleOutput.scrollTop = consoleOutput.scrollHeight;
}

function setStatus(message, level = "info") {
  status.textContent = message;
  addConsoleEntry(level, message);
}

function setDiscordStatus(message, level = "info") {
  discordStatus.textContent = message;
  discordError.textContent = level === "error" ? message : "";
  discordError.hidden = level !== "error";
  addConsoleEntry(level, message);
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
    addConsoleEntry("error", error instanceof Error ? error.message : "Could not load roulette.json.");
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
      setStatus("Enter a website or a search query.", "warn");
      return;
    }
    if (!frame) {
      setStatus("Browser is still starting.", "warn");
      return;
    }
    addressInput.value = displayInput;
    browserShell.classList.remove("browser-home");
    frame.go(url);
    setStatus("Loading page.");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "The address is invalid.", "error");
  }
}

function openDiscord(input) {
  try {
    const url = normalizeAddress(input);
    if (!url) throw new TypeError("Enter a Discord address.");
    if (!discordFrame) {
      pendingDiscordUrl = url;
      setDiscordStatus("Starting Discord.", "warn");
      return;
    }
    discordFrame.go(url);
    setDiscordStatus("Loading Discord.");
  } catch (error) {
    setDiscordStatus(error instanceof Error ? error.message : "The Discord address is invalid.", "error");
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
    if (
      remote.origin === discordOrigin &&
      method === "GET" &&
      (path === "/app" || path === "/app/") &&
      response.status >= 400
    ) {
      setDiscordStatus(
        `Discord returned HTTP ${response.status}. Check the connection and try again.`,
        "error",
      );
    }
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
  if (enabledApps.has("discord")) discordFrame = controller.createFrame(discordFrameElement);
  if (enabledApps.has("games")) gameFrame = controller.createFrame(gameFrameElement);
  if (enabledApps.has("browser")) setStatus("Ready.");
  if (enabledApps.has("discord")) setDiscordStatus("Ready.");

  const initialUrl = new URLSearchParams(location.search).get("url");
  const requestedUrl = pendingUrl ?? initialUrl;
  pendingUrl = null;
  if (browserFrame && requestedUrl) openUrl(browserFrame, requestedUrl);
  const requestedDiscordUrl =
    location.hash === "#discord" ? pendingDiscordUrl ?? discordUrl : null;
  pendingDiscordUrl = null;
  if (discordFrame && requestedDiscordUrl) openDiscord(requestedDiscordUrl);
}

browserForm.addEventListener("submit", (event) => {
  event.preventDefault();
  openUrl(browserFrame, addressInput.value);
});

document.querySelector("#back").addEventListener("click", () => browserFrame?.back());
document.querySelector("#reload").addEventListener("click", () => browserFrame?.reload());
document.querySelector("#browser-console-clear").addEventListener("click", () => {
  consoleOutput.replaceChildren();
});

document.querySelector("#browser-fullscreen").addEventListener("click", async () => {
  try {
    await browserShell.requestFullscreen();
  } catch (error) {
    setStatus(`Fullscreen unavailable: ${error.message}`, "error");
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
    setStatus("The requested browser address is invalid.", "error");
    return;
  }
  if (!browserFrame) {
    pendingUrl = url;
    setStatus("Browser is still starting.", "warn");
    return;
  }
  openUrl(browserFrame, url);
});

window.addEventListener("saku:open-discord", (event) => {
  const { url } = event.detail ?? {};
  window.sakuPendingDiscordUrl = null;
  if (typeof url !== "string") {
    setDiscordStatus("The Discord address is invalid.", "error");
    return;
  }
  openDiscord(url);
});

window.addEventListener("saku:close-discord", () => {
  pendingDiscordUrl = null;
  window.sakuPendingDiscordUrl = null;
  discordFrame?.go("about:blank");
  discordError.hidden = true;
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

window.addEventListener("error", (event) => {
  addConsoleEntry("error", event.message || "JavaScript error.");
});

window.addEventListener("unhandledrejection", (event) => {
  const message = event.reason instanceof Error ? event.reason.message : String(event.reason);
  addConsoleEntry("error", message);
});

addConsoleEntry("info", "Read-only diagnostics ready. Code execution is disabled.");
if (enabledApps.has("browser") || enabledApps.has("discord") || enabledApps.has("games")) {
  if (enabledApps.has("browser")) loadRoulette();
  start().catch((error) => {
    console.error("Could not start Saku Browser.", error);
    const message = error instanceof Error ? error.message : "Scramjet could not start.";
    if (enabledApps.has("browser")) setStatus(message, "error");
    if (enabledApps.has("discord") && location.hash === "#discord") {
      setDiscordStatus(message, "error");
    }
  });
}
