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
const chatScreen = document.querySelector("#chat-screen");
const musicScreen = document.querySelector("#music-screen");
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
const musicStatus = document.querySelector("#music-status");
const trackList = document.querySelector("#track-list");
const audioPlayer = document.querySelector("#audio-player");
const musicPlayButton = document.querySelector("#music-play");
const trackProgress = document.querySelector("#track-progress");
const trackCurrentTime = document.querySelector("#track-current-time");
const trackDuration = document.querySelector("#track-duration");
const musicVolume = document.querySelector("#music-volume");
const musicSearch = document.querySelector("#music-search");
const importedFiles = document.querySelector("#music-files");
const musicPlayer = document.querySelector(".media-player");
const chatForm = document.querySelector("#chat-form");
const chatInput = document.querySelector("#chat-input");
const chatMessages = document.querySelector("#chat-messages");

let games = [];
let catalogLoaded = false;
let catalogRequest = null;
let visibleGameCount = PAGE_SIZE;
let currentGame = null;
let gameRouletteInterval = null;
let gameRouletteTimeout = null;
let tracks = [];
let currentTrackIndex = -1;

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
  if ((route === "browser" || route === "chat" || route === "music" || route === "games") && isAppUiEnabled(route)) return route;
  if (route === "game" && currentGame && isAppUiEnabled(route)) return "game";
  return null;
}

function showScreen(screen) {
  if (screen && !isAppUiEnabled(screen)) screen = null;
  if (screen !== "games") cancelGameRoulette();
  home.hidden = Boolean(screen);
  browserScreen.hidden = screen !== "browser";
  chatScreen.hidden = screen !== "chat";
  musicScreen.hidden = screen !== "music";
  gamesScreen.hidden = screen !== "games";
  gameSession.hidden = screen !== "game";

  if (screen !== "game") {
    window.dispatchEvent(new CustomEvent("saku:close-game"));
  }
  if (screen === "games") loadCatalog();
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

chatForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const message = chatInput.value.trim();
  if (!message) return;

  const item = document.createElement("li");
  item.className = "chat-message";
  const metadata = document.createElement("div");
  metadata.className = "chat-message-metadata";
  const author = document.createElement("span");
  author.className = "chat-message-author";
  author.textContent = "You";
  const sentAt = new Date();
  const time = document.createElement("time");
  time.dateTime = sentAt.toISOString();
  time.textContent = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(sentAt);
  const content = document.createElement("p");
  content.className = "chat-message-content";
  content.textContent = message;
  metadata.append(author, time);
  item.append(metadata, content);
  chatMessages.append(item);
  chatInput.value = "";
  chatMessages.scrollTop = chatMessages.scrollHeight;
});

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

function trackTitle(fileName) {
  return fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() || fileName;
}

function formatTrackTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);
  return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
}

function updatePlaybackControls() {
  const duration = Number.isFinite(audioPlayer.duration) ? audioPlayer.duration : 0;
  const currentTime = Number.isFinite(audioPlayer.currentTime) ? audioPlayer.currentTime : 0;
  trackProgress.value = String(duration ? Math.round((currentTime / duration) * 1000) : 0);
  trackProgress.disabled = duration === 0;
  trackCurrentTime.textContent = formatTrackTime(currentTime);
  trackDuration.textContent = formatTrackTime(duration);
  musicPlayButton.textContent = audioPlayer.paused ? "▶" : "Ⅱ";
  musicPlayButton.setAttribute("aria-label", audioPlayer.paused ? "Play" : "Pause");
}

function renderTracks() {
  const search = musicSearch.value.trim().toLocaleLowerCase();
  const visibleTracks = tracks
    .map((track, index) => ({ track, index }))
    .filter(({ track }) => `${track.title} ${track.file.name}`.toLocaleLowerCase().includes(search));
  const fragment = document.createDocumentFragment();

  for (const { track, index } of visibleTracks) {
    const button = document.createElement("button");
    button.className = "track-item";
    button.type = "button";
    button.dataset.trackIndex = String(index);
    button.setAttribute("aria-current", String(index === currentTrackIndex));

    const number = document.createElement("span");
    number.className = "track-index";
    number.textContent = index === currentTrackIndex && !audioPlayer.paused ? "♫" : String(index + 1);
    const copy = document.createElement("span");
    copy.className = "track-copy";
    const title = document.createElement("span");
    title.className = "track-title";
    title.textContent = track.title;
    const fileName = document.createElement("span");
    fileName.className = "track-file";
    fileName.textContent = track.file.name;
    copy.append(title, fileName);
    button.append(number, copy);
    fragment.append(button);
  }

  trackList.replaceChildren(fragment);
  document.querySelector("#track-position").textContent =
    `${tracks.length} track${tracks.length === 1 ? "" : "s"}`;
  document.querySelector("#music-clear").hidden = tracks.length === 0;
  if (search && visibleTracks.length === 0) {
    musicStatus.textContent = "No tracks match that search.";
  } else if (tracks.length === 0) {
    musicStatus.textContent = "Add audio files from your device to get started.";
  } else {
    musicStatus.textContent = `${tracks.length} local track${tracks.length === 1 ? "" : "s"} in your library.`;
  }
}

function selectTrack(index, autoplay = true) {
  const track = tracks[index];
  if (!track) return;
  currentTrackIndex = index;
  audioPlayer.src = track.url;
  audioPlayer.load();
  document.querySelector("#now-playing-title").textContent = track.title;
  document.querySelector("#now-playing-subtitle").textContent = track.file.name;
  renderTracks();
  updatePlaybackControls();
  if (autoplay) {
    audioPlayer.play().catch((error) => {
      console.error("Unable to play the selected audio file.", error);
      musicStatus.textContent = `Couldn't play ${track.file.name}: ${error.message}`;
      updatePlaybackControls();
    });
  }
}

function addAudioFiles(fileList) {
  const acceptedExtensions = /\.(mp3|m4a|ogg|oga|wav|flac|opus|aac|wma)$/i;
  let added = 0;
  let rejected = 0;

  for (const file of fileList) {
    if (!file.type.startsWith("audio/") && !acceptedExtensions.test(file.name)) {
      rejected += 1;
      continue;
    }
    const duplicate = tracks.some(
      (track) =>
        track.file.name === file.name &&
        track.file.size === file.size &&
        track.file.lastModified === file.lastModified,
    );
    if (duplicate) continue;

    tracks.push({
      file,
      title: trackTitle(file.name),
      url: URL.createObjectURL(file),
    });
    added += 1;
  }

  if (currentTrackIndex === -1 && tracks.length > 0) selectTrack(0, false);
  renderTracks();
  if (added > 0) musicStatus.textContent = `Added ${added} track${added === 1 ? "" : "s"} to your local library.`;
  if (rejected > 0) musicStatus.textContent += ` Skipped ${rejected} unsupported file${rejected === 1 ? "" : "s"}.`;
}

document.querySelector("#music-import").addEventListener("click", () => importedFiles.click());
importedFiles.addEventListener("change", () => {
  addAudioFiles(importedFiles.files);
  importedFiles.value = "";
});

trackList.addEventListener("click", (event) => {
  const item = event.target.closest("[data-track-index]");
  if (item) selectTrack(Number(item.dataset.trackIndex));
});

musicSearch.addEventListener("input", renderTracks);
musicPlayButton.addEventListener("click", () => {
  if (currentTrackIndex === -1) {
    importedFiles.click();
    return;
  }
  if (audioPlayer.paused) {
    audioPlayer.play().catch((error) => {
      console.error("Unable to play the selected audio file.", error);
      musicStatus.textContent = error.message;
      updatePlaybackControls();
    });
  } else {
    audioPlayer.pause();
  }
});
trackProgress.addEventListener("input", () => {
  if (Number.isFinite(audioPlayer.duration)) {
    audioPlayer.currentTime = (audioPlayer.duration * Number(trackProgress.value)) / 1000;
  }
});
musicVolume.addEventListener("input", () => {
  audioPlayer.volume = Number(musicVolume.value);
});

document.querySelector("#music-clear").addEventListener("click", () => {
  audioPlayer.pause();
  audioPlayer.removeAttribute("src");
  audioPlayer.load();
  for (const track of tracks) URL.revokeObjectURL(track.url);
  tracks = [];
  currentTrackIndex = -1;
  document.querySelector("#now-playing-title").textContent = "Nothing playing";
  document.querySelector("#now-playing-subtitle").textContent = "Import a song to begin";
  musicPlayer.classList.remove("is-playing");
  renderTracks();
  updatePlaybackControls();
});

audioPlayer.addEventListener("play", () => {
  musicPlayer.classList.add("is-playing");
  updatePlaybackControls();
  renderTracks();
});
audioPlayer.addEventListener("pause", () => {
  musicPlayer.classList.remove("is-playing");
  updatePlaybackControls();
  renderTracks();
});
audioPlayer.addEventListener("loadedmetadata", updatePlaybackControls);
audioPlayer.addEventListener("timeupdate", updatePlaybackControls);
audioPlayer.addEventListener("ended", () => {
  updatePlaybackControls();
  if (currentTrackIndex + 1 < tracks.length) selectTrack(currentTrackIndex + 1);
});
document.querySelector("#track-previous").addEventListener("click", () => {
  if (currentTrackIndex > 0) selectTrack(currentTrackIndex - 1);
});
document.querySelector("#track-next").addEventListener("click", () => {
  if (currentTrackIndex + 1 < tracks.length) selectTrack(currentTrackIndex + 1);
});

const dropTarget = document.querySelector(".media-library");
dropTarget.addEventListener("dragover", (event) => {
  event.preventDefault();
});
dropTarget.addEventListener("drop", (event) => {
  event.preventDefault();
  addAudioFiles(event.dataTransfer.files);
});

document.querySelectorAll("[data-fullscreen]").forEach((button) => {
  button.addEventListener("click", async () => {
    const target = document.getElementById(button.dataset.fullscreen);
    if (!target.requestFullscreen) {
      musicStatus.textContent = "Fullscreen is not supported by this browser.";
      return;
    }
    try {
      await target.requestFullscreen();
      musicStatus.textContent = "";
    } catch (error) {
      musicStatus.textContent = `Couldn't enter fullscreen: ${error.message}`;
    }
  });
});

showScreen(routeFromHash());
