const CATALOG_URL = "https://gcore.jsdelivr.net/gh/gmshelf/ckv/ckv.json";
const CATALOG_ROOT = "https://gcore.jsdelivr.net/gh/gmshelf/ckv/";
const PAGE_SIZE = 60;
const enabledApps = new Set((document.body.dataset.appsUi ?? "").split(/\s+/).filter(Boolean));

const customCursor = document.querySelector("#custom-cursor");
if (
  customCursor &&
  window.matchMedia("(hover: hover) and (pointer: fine)").matches
) {
  document.body.classList.add("custom-cursor-active");
  let cursorTarget = null;

  function positionCursor(target, x, y) {
    if (target?.isConnected) {
      const bounds = target.getBoundingClientRect();
      customCursor.style.width = `${bounds.width}px`;
      customCursor.style.height = `${bounds.height}px`;
      customCursor.style.transform = `translate3d(${bounds.left}px, ${bounds.top}px, 0)`;
      return;
    }

    customCursor.style.width = "0";
    customCursor.style.height = "0";
    customCursor.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }

  document.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    cursorTarget =
      event.target instanceof Element
        ? event.target.closest("button, a, input[type='button'], input[type='submit'], [role='button']")
        : null;
    customCursor.classList.toggle("custom-cursor--expanded", Boolean(cursorTarget));
    customCursor.classList.add("custom-cursor--visible");
    positionCursor(cursorTarget, event.clientX, event.clientY);
  });

  document.addEventListener(
    "scroll",
    () => {
      if (cursorTarget?.isConnected) {
        positionCursor(cursorTarget, 0, 0);
      }
    },
    { capture: true, passive: true },
  );

  function hideCursor() {
    customCursor.classList.remove("custom-cursor--visible", "custom-cursor--expanded");
    cursorTarget = null;
  }

  document.addEventListener("pointerout", (event) => {
    if (event.relatedTarget === null) hideCursor();
  });
  window.addEventListener("blur", hideCursor);
}

function isAppUiEnabled(screen) {
  return enabledApps.has(screen === "game" ? "games" : screen);
}

const home = document.querySelector(".layout");
const browserScreen = document.querySelector("#browser-screen");
const browserAddress = document.querySelector("#address");
const gamesScreen = document.querySelector("#games-screen");
const gameSession = document.querySelector("#game-session");
const gameStatus = document.querySelector("#game-status");
const gameCount = document.querySelector("#game-count");
const gameGrid = document.querySelector("#game-grid");
const gameSearch = document.querySelector("#game-search");
const gameDiceButton = document.querySelector("#game-dice");
const gameRoulette = document.querySelector("#game-roulette");
const gameRouletteTitle = document.querySelector("#game-roulette-title");
const gameRouletteCover = document.querySelector("#game-roulette-cover");
const moreGamesButton = document.querySelector("#games-more");
const retryGamesButton = document.querySelector("#retry-games");

let games = [];
let catalogLoaded = false;
let catalogRequest = null;
let visibleGameCount = PAGE_SIZE;
let currentGame = null;
let gameRouletteInterval = null;
let gameRouletteTimeout = null;

function cancelGameRoulette() {
  window.clearInterval(gameRouletteInterval);
  window.clearTimeout(gameRouletteTimeout);
  gameRouletteInterval = null;
  gameRouletteTimeout = null;
  gameRoulette.hidden = true;
  gameRoulette.setAttribute("aria-hidden", "true");
  gameRoulette.classList.remove("is-picked");
  gameDiceButton.disabled = false;
}

function routeFromHash() {
  const route = window.location.hash.slice(1);
  if ((route === "browser" || route === "games") && isAppUiEnabled(route)) return route;
  if (route === "game" && currentGame && isAppUiEnabled(route)) return "game";
  return null;
}

function showScreen(screen) {
  if (screen && !isAppUiEnabled(screen)) screen = null;
  if (screen !== "games") cancelGameRoulette();
  home.hidden = Boolean(screen);
  browserScreen.hidden = screen !== "browser";
  gamesScreen.hidden = screen !== "games";
  gameSession.hidden = screen !== "game";

  if (screen !== "game") {
    window.dispatchEvent(new CustomEvent("saku:close-game"));
  }
  if (screen === "games") loadCatalog();
  if (screen === "browser") {
    window.requestAnimationFrame(() => browserAddress.focus({ preventScroll: true }));
  }
}

function navigate(screen, replace = false) {
  if (screen && !isAppUiEnabled(screen)) return;
  const destination = `${window.location.pathname}${window.location.search}${screen ? `#${screen}` : ""}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (current !== destination) {
    const method = replace ? "replaceState" : "pushState";
    window.history[method]({ screen }, "", destination);
  }
  showScreen(screen);
}

document.querySelectorAll("[data-open-view]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    if (!isAppUiEnabled(link.dataset.openView)) return;
    navigate(link.dataset.openView);
    if (link.dataset.browserUrl) {
      window.sakuPendingBrowserUrl = link.dataset.browserUrl;
      window.dispatchEvent(
        new CustomEvent("saku:open-browser", {
          detail: { url: link.dataset.browserUrl },
        }),
      );
    }
  });
});

document.querySelectorAll("[data-home]").forEach((button) => {
  button.addEventListener("click", () => navigate(null, true));
});

document.querySelector("[data-games]").addEventListener("click", () => navigate("games", true));
window.addEventListener("popstate", () => showScreen(routeFromHash()));

function catalogAsset(path, expectedFolder) {
  if (typeof path !== "string" || !path.startsWith(`/${expectedFolder}/`)) return null;
  const parts = path.slice(1).split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) return null;
  return CATALOG_ROOT + parts.map(encodeURIComponent).join("/");
}

function displayGameName(name) {
  return name
    .replace(/([a-z])([0-9])/gi, "$1 $2")
    .replace(/[._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function createGameCard(game) {
  const button = document.createElement("button");
  button.className = "game-card";
  button.type = "button";
  button.dataset.gameIndex = String(game.index);
  button.setAttribute("aria-label", `Play ${game.title}`);

  const coverWrap = document.createElement("span");
  coverWrap.className = "game-cover-wrap";
  const image = document.createElement("img");
  image.className = "game-cover";
  image.src = game.image;
  image.alt = "";
  image.loading = "lazy";
  image.decoding = "async";
  const fallback = document.createElement("span");
  fallback.className = "game-cover-fallback";
  fallback.textContent = "SAKU";
  fallback.hidden = true;
  image.addEventListener("error", () => {
    image.hidden = true;
    fallback.hidden = false;
  });
  const overlay = document.createElement("span");
  overlay.className = "game-play-overlay";
  overlay.textContent = "▶";
  overlay.setAttribute("aria-hidden", "true");
  coverWrap.append(image, fallback, overlay);

  const title = document.createElement("span");
  title.className = "game-title";
  title.textContent = game.title;
  button.append(coverWrap, title);
  return button;
}

function renderGames() {
  const search = gameSearch.value.trim().toLocaleLowerCase();
  const filteredGames = search
    ? games.filter((game) => game.title.toLocaleLowerCase().includes(search))
    : games;
  const page = filteredGames.slice(0, visibleGameCount);
  const fragment = document.createDocumentFragment();

  for (const game of page) fragment.append(createGameCard(game));
  gameGrid.replaceChildren(fragment);
  gameCount.textContent = search
    ? `${filteredGames.length} result${filteredGames.length === 1 ? "" : "s"}`
    : `${games.length} games`;
  moreGamesButton.hidden = page.length >= filteredGames.length;
  gameStatus.textContent = filteredGames.length === 0 && catalogLoaded
    ? "No games match that search."
    : "";
}

async function loadCatalog() {
  if (catalogLoaded || catalogRequest) return catalogRequest;
  gameStatus.textContent = "Loading games…";
  gameCount.textContent = "Connecting to catalog…";
  retryGamesButton.hidden = true;
  catalogRequest = (async () => {
    try {
      const response = await fetch(CATALOG_URL);
      if (!response.ok) throw new Error(`Catalog request failed (${response.status}).`);
      const payload = await response.json();
      if (!payload || !Array.isArray(payload.games)) {
        throw new Error("The catalog response did not contain a games list.");
      }

      games = payload.games.flatMap((item) => {
        if (!item || typeof item.name !== "string") return [];
        const url = catalogAsset(item.url, "ckv");
        const image = catalogAsset(item.img, "covers");
        if (!url || !image) return [];
        return [{ title: displayGameName(item.name), url, image }];
      });

      if (games.length === 0) throw new Error("The catalog did not contain any playable games.");
      games.forEach((game, index) => {
        game.index = index;
      });
      catalogLoaded = true;
      renderGames();
    } catch (error) {
      console.error("Unable to load the game catalog.", error);
      gameCount.textContent = "Catalog unavailable";
      gameStatus.textContent = `Couldn't load games: ${error.message}`;
      retryGamesButton.hidden = false;
    } finally {
      catalogRequest = null;
    }
  })();
  return catalogRequest;
}

function openGame(game) {
  if (!isAppUiEnabled("games")) return;
  currentGame = game;
  document.querySelector("#game-player-status").textContent = "";
  navigate("game");
  document.querySelector("#game-frame").title = game.title;
  const gameUrl = new URL(window.location.href);
  gameUrl.searchParams.set("url", game.url);
  gameUrl.hash = "browser";
  document.querySelector("#open-game-new-tab").href = gameUrl.href;
  window.dispatchEvent(new CustomEvent("saku:open-game", { detail: game }));
}

async function pickRandomGame() {
  if (!isAppUiEnabled("games") || gameDiceButton.disabled) return;
  gameDiceButton.disabled = true;
  await loadCatalog();

  if (games.length === 0) {
    gameStatus.textContent = "The game list is unavailable. Try again after the catalog loads.";
    gameDiceButton.disabled = false;
    return;
  }

  const selectedGame = games[Math.floor(Math.random() * games.length)];
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rollDuration = reducedMotion ? 300 : 2200;
  gameRoulette.hidden = false;
  gameRoulette.setAttribute("aria-hidden", "false");
  gameRoulette.classList.remove("is-picked");
  gameRouletteTitle.textContent = "Picking a game…";
  gameRouletteCover.removeAttribute("src");
  gameRoulette.focus();

  gameRouletteInterval = window.setInterval(() => {
    const preview = games[Math.floor(Math.random() * games.length)];
    gameRouletteTitle.textContent = preview.title;
  }, reducedMotion ? 160 : 90);

  gameRouletteTimeout = window.setTimeout(() => {
    window.clearInterval(gameRouletteInterval);
    gameRouletteInterval = null;
    gameRouletteTitle.textContent = selectedGame.title;
    gameRouletteCover.src = selectedGame.image;
    gameRoulette.classList.add("is-picked");
    gameRouletteTimeout = window.setTimeout(() => openGame(selectedGame), reducedMotion ? 350 : 900);
  }, rollDuration);
}

gameGrid.addEventListener("click", (event) => {
  const card = event.target.closest("[data-game-index]");
  if (!card) return;
  const game = games[Number(card.dataset.gameIndex)];
  if (game) openGame(game);
});

gameDiceButton.addEventListener("click", pickRandomGame);

gameSearch.addEventListener("input", () => {
  visibleGameCount = PAGE_SIZE;
  renderGames();
});

moreGamesButton.addEventListener("click", () => {
  visibleGameCount += PAGE_SIZE;
  renderGames();
});

retryGamesButton.addEventListener("click", () => {
  loadCatalog();
});

showScreen(routeFromHash());
