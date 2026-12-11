import { createPlayerPool } from "./player.js";
import { forYouPage, rankPool } from "./rank.js";
import { parseShareUrl, videoKey, isYouTubeId, isInstagramId } from "./links.js";
import {
  addedVideos,
  bumpTaste,
  getTaste,
  markSeen,
  seenSet,
  dismissInstall,
  hintSeen,
  installDismissed,
  isLiked,
  isMuted,
  isSaved,
  listLikes,
  listSaves,
  markHint,
  rememberVideo,
  setMuted,
  toggleLike,
  toggleSave,
} from "./store.js";

const ICONS = {
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  bookmark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M7 4.5h10a1 1 0 0 1 1 1V20l-6-3.2L6 20V5.5a1 1 0 0 1 1-1Z"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16.5 20 20.5"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M15 5 8 12l7 7"/></svg>',
  heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 19s-7-4.4-7-9a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 4.6-7 9-7 9Z"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 16V5M8 8.5 12 4.5 16 8.5"/><path d="M6 13.5V19a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-5.5"/></svg>',
  volume: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 10v4h3.2L12 18V6L7.2 10H4Z"/><path d="M16 9.5a4 4 0 0 1 0 5"/></svg>',
  mute: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 10v4h3.2L12 18V6L7.2 10H4Z"/><path d="m16 10 5 5M21 10l-5 5"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 14 6-6 6 6"/></svg>',
};

const feed = document.getElementById("feed");
const sheet = document.getElementById("sheet");
const pool = createPlayerPool();
const slidesByKey = new Map();
const failing = new Set();

const state = {
  tab: "foryou",
  topic: "all",
  youtube: [],
  instagram: [],
  ytError: false,
  scope: null,
  queue: [],
  rendered: 0,
  cycle: 0,
  skips: 0,
  seed: visitSeed(),
  shown: new Set(),
};

let activeKey = null;
let sheetOpen = false;
let ignorePop = false;
let toastTimer = 0;
let booted = false;

const TOPICS = ["all", "funny", "sports", "cars", "food", "gaming", "dubai", "tech", "science", "music", "arabic"];

function visitSeed() {
  try {
    const existing = sessionStorage.getItem("scrollr.seed");
    if (existing) return Number(existing) || 1;
    const seed = Math.floor(Math.random() * 1_000_000_000) + 1;
    sessionStorage.setItem("scrollr.seed", String(seed));
    return seed;
  } catch {
    return 20261210;
  }
}

function setAppHeight() {
  const height = window.visualViewport?.height || window.innerHeight;
  document.documentElement.style.setProperty("--app-h", `${Math.round(height)}px`);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, seed) {
  const rand = mulberry32(seed || 1);
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function dedupe(list) {
  const seen = new Set();
  const out = [];
  for (const video of list) {
    if (!video?.id || !video.platform) continue;
    const key = videoKey(video);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(video);
  }
  return out;
}

function matchesTopic(video, topic) {
  if (!topic || topic === "all") return true;
  return (video.topics || []).includes(topic);
}

function hue(text) {
  let hash = 0;
  for (const char of String(text || "Scrollr")) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  return hash % 360;
}

function thumb(video) {
  return video?.platform === "youtube" && isYouTubeId(video.id)
    ? `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`
    : "";
}

function compact(value) {
  const n = Number(value) || 0;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, "")}K`;
  return n ? String(n) : "";
}

function ago(iso) {
  const time = Date.parse(iso || "");
  if (!time) return "";
  const seconds = Math.max(0, (Date.now() - time) / 1000);
  if (seconds < 3600) return `${Math.max(1, Math.floor(seconds / 60))}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 86400 * 14) return `${Math.floor(seconds / 86400)}d`;
  if (seconds < 86400 * 63) return `${Math.floor(seconds / (86400 * 7))}w`;
  return new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function facts(video) {
  return [ago(video.published), video.views ? `${compact(video.views)} views` : ""].filter(Boolean).join(" · ");
}

function toast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2600);
}

function paintAvatar(el, name, seed) {
  const tone = hue(seed || name);
  el.style.background = `linear-gradient(145deg, hsl(${tone} 62% 66%), hsl(${(tone + 28) % 360} 42% 40%))`;
  el.textContent = (name || "?").trim().charAt(0).toUpperCase() || "?";
}

async function fetchJson(url) {
  const response = await fetch(url);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function currentSlides() {
  return [...feed.querySelectorAll(".slide[data-key]")];
}

function queueFor(seed) {
  if (state.scope?.videos) return dedupe(state.scope.videos);
  const added = addedVideos().filter((video) => matchesTopic(video, state.topic));
  const youtube = state.youtube.filter((video) => matchesTopic(video, state.topic));
  const instagram = state.instagram.filter((video) => matchesTopic(video, state.topic));
  if (state.tab === "youtube") {
    return dedupe([...added.filter((video) => video.platform === "youtube"), ...shuffle(youtube, seed)]);
  }
  if (state.tab === "instagram") {
    return dedupe([...added.filter((video) => video.platform === "instagram"), ...shuffle(instagram, seed + 1)]);
  }
  const mode = state.tab === "trending" ? "trending" : "foryou";
  const opts = { taste: getTaste(), seen: seenSet(), exclude: state.shown, seed, mode, limit: 90 };
  let page = mode === "trending" ? rankPool([...youtube, ...instagram], opts) : forYouPage(youtube, instagram, opts);
  if (!page.length && state.shown.size) {
    // Everything has been shown once: start the pile over so scrolling never ends.
    state.shown.clear();
    opts.exclude = state.shown;
    page = mode === "trending" ? rankPool([...youtube, ...instagram], opts) : forYouPage(youtube, instagram, opts);
  }
  for (const video of page) state.shown.add(videoKey(video));
  const lead = state.cycle === 0 && !state.scope ? added.filter((video) => mode === "foryou") : [];
  return dedupe([...lead, ...page]);
}

function paintChrome() {
  const muted = isMuted();
  for (const { slide } of slidesByKey.values()) {
    const active = slide.dataset.key === activeKey;
    const youtube = slide.dataset.platform === "youtube";
    const sound = slide.querySelector(".sound");
    const play = slide.querySelector(".play");
    const mute = slide.querySelector("[data-mute]");
        const blocked = Boolean(slide.dataset.yterr) || slide.classList.contains("is-failed");
        if (sound) sound.hidden = !(active && muted && youtube && !blocked);
        if (play) {
          const show = active && youtube && !blocked && !slide.classList.contains("is-playing") && slide.dataset.stalled === "1";
          play.hidden = !show;
        }
    if (mute) {
      mute.hidden = !youtube;
      mute.innerHTML = muted ? ICONS.mute : ICONS.volume;
      mute.setAttribute("aria-label", muted ? "Unmute" : "Mute");
    }
  }
}

function paintScope() {
  const bar = document.getElementById("scope");
  if (!state.scope) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  const label = state.scope.type === "account" ? state.scope.account?.name || "Account" : state.scope.label || "Queue";
  document.getElementById("scope-label").textContent = label;
}

function paintFilters() {
  document.querySelectorAll(".tabs button").forEach((button) => {
    button.setAttribute("aria-selected", String(button.dataset.tab === state.tab));
  });
  document.querySelectorAll(".chip").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.topic === state.topic));
  });
  paintScope();
}

function jobsFor(activeSlide) {
  const slides = currentSlides();
  const index = Math.max(0, slides.indexOf(activeSlide));
  return slides.slice(Math.max(0, index - 1), index + 3)
    .filter((slide) => slide.dataset.platform === "youtube" && !slide.classList.contains("is-failed"))
    .map((slide) => ({
      key: slide.dataset.key,
      videoId: slide.dataset.id,
      slot: slide.querySelector(".slot"),
      active: slide === activeSlide,
      onError: (key, detail) => {
        const slideForKey = slidesByKey.get(key)?.slide;
        if (!slideForKey || slideForKey.dataset.dropped === "1") return;
        const code = Number(detail);
        slideForKey.dataset.yterr = String(detail?.message || detail || "error");
        // 100/101/150 means the owner turned embedding off, or YouTube is showing its own
        // check inside the official player. Keep that player on screen and step forward once.
        if (code === 100 || code === 101 || code === 150) {
          if (slideForKey.dataset.key !== activeKey || state.skips >= 5) return;
          state.skips += 1;
          const slides = currentSlides();
          const index = slides.indexOf(slideForKey);
          const next = slides[index + 1];
          slideForKey.remove();
          slidesByKey.delete(slideForKey.dataset.key);
          pool.release(slideForKey.dataset.key);
          if (!next) return;
          activeKey = null;
          requestAnimationFrame(() => activate(next));
          return;
        }
        failSlide(slideForKey);
      },
      onState: (key, code) => {
        const found = slidesByKey.get(key)?.slide;
        if (!found) return;
        const playing = code === 1 || code === 3;
        found.classList.toggle("is-playing", playing);
        if (playing) {
          found.dataset.stalled = "0";
          state.skips = 0;
        }
        paintChrome();
      },
    }));
}

function syncInstagram(activeSlide) {
  const slides = currentSlides();
  const index = slides.indexOf(activeSlide);
  slides.forEach((slide, slideIndex) => {
    if (slide.dataset.platform !== "instagram") return;
    const iframe = slide.querySelector("iframe");
    if (!iframe) return;
    const near = slideIndex === index || slideIndex === index + 1;
    if (!near) {
      if (iframe.dataset.live === "1") {
        iframe.dataset.live = "0";
        iframe.dataset.loaded = "0";
        clearTimeout(iframe._timer);
        iframe.src = "about:blank";
      }
      return;
    }
    if (iframe.dataset.live !== "1") {
      iframe.dataset.live = "1";
      iframe.dataset.loaded = "0";
      iframe.src = iframe.dataset.src;
    }
    if (slideIndex === index && iframe.dataset.loaded !== "1") {
      clearTimeout(iframe._timer);
      iframe._timer = setTimeout(() => {
        if (iframe.dataset.loaded === "1") return;
        if (slide.dataset.key === activeKey) failSlide(slide);
      }, 12000);
    }
  });
}

function activate(slide) {
  if (!slide?.dataset?.key) return;
  const changed = slide.dataset.key !== activeKey;
  activeKey = slide.dataset.key;
  state.index = currentSlides().indexOf(slide);
  if (changed) {
    pool.sync(jobsFor(slide));
    syncInstagram(slide);
    const video = slidesByKey.get(activeKey)?.video;
    if (video) {
      const watching = slide.dataset.key;
      clearTimeout(state.dwell);
      state.dwell = setTimeout(() => {
        if (activeKey === watching) {
          markSeen(video);
          bumpTaste(video, 0.5);
        }
      }, 2500);
    }
    if (video && !sheetOpen) {
      const next = `#/watch/${video.platform}/${encodeURIComponent(video.id)}`;
      if (location.hash !== next) history.replaceState({ watch: video.id }, "", next);
    }
    if (slide.dataset.platform === "youtube") {
      clearTimeout(slide._stall);
      slide._stall = setTimeout(() => {
        if (slide.dataset.key === activeKey && !slide.classList.contains("is-playing")) {
          slide.dataset.stalled = "1";
          paintChrome();
        }
      }, 900);
    }
  }
  paintChrome();
  maybeExtend(state.index);
}

function appendSlides(count) {
  const target = Math.min(state.queue.length, state.rendered + count);
  while (state.rendered < target) {
    const video = state.queue[state.rendered];
    state.rendered += 1;
    feed.append(buildSlide(video));
  }
}

function maybeExtend(index) {
  const slides = currentSlides();
  if (!slides.length || index < slides.length - 4) return;
  if (state.rendered < state.queue.length) {
    appendSlides(6);
    return;
  }
  if (!state.queue.length || state.cycle > 400) return;
  state.cycle += 1;
  const more = queueFor(state.seed + state.cycle * 101);
  if (!more.length) return;
  state.queue.push(...more);
  appendSlides(6);
}

function renderFeed({ focusKey } = {}) {
  pool.destroyAll();
  slidesByKey.clear();
  activeKey = null;
  state.shown = new Set();
  state.queue = queueFor(state.seed + Math.floor(Math.random() * 1000));
  state.rendered = 0;
  state.cycle = 0;
  state.skips = 0;
  feed.replaceChildren();
  paintFilters();
  if (!state.queue.length) {
    showEmpty();
    return;
  }
  let focusAt = 0;
  if (focusKey) {
    const found = state.queue.findIndex((video) => videoKey(video) === focusKey);
    if (found >= 0) focusAt = found;
  }
  appendSlides(Math.max(8, focusAt + 2));
  const slide = currentSlides()[focusAt];
  requestAnimationFrame(() => {
    feed.scrollTop = focusAt * (feed.clientHeight || window.innerHeight);
    if (slide) activate(slide);
  });
}

function showSkeleton() {
  feed.replaceChildren();
  const slide = document.createElement("article");
  slide.className = "slide skeleton";
  const bar = document.createElement("div");
  bar.className = "sk wide";
  const bar2 = document.createElement("div");
  bar2.className = "sk";
  const label = document.createElement("p");
  label.textContent = "Gathering fresh videos";
  slide.append(bar, bar2, label);
  feed.append(slide);
}

function showEmpty() {
  const slide = document.createElement("article");
  slide.className = "slide empty";
  const title = document.createElement("h2");
  title.textContent = state.ytError && !state.instagram.length ? "The feeds didn't load" : "Nothing in this topic yet";
  const copy = document.createElement("p");
  copy.className = "help";
  copy.textContent = state.ytError
    ? "YouTube's public feeds didn't respond, and this filter has no Instagram videos. Try All, or add a link."
    : "Try another topic, or paste a YouTube or Instagram link.";
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Show everything";
  button.addEventListener("click", () => {
    state.topic = "all";
    state.scope = null;
    renderFeed();
  });
  slide.append(title, copy, button);
  feed.append(slide);
}

function failSlide(slide) {
  const key = slide?.dataset?.key;
  if (!key || failing.has(key)) return;
  failing.add(key);
  pool.release(key);
  const iframe = slide.querySelector("iframe");
  if (iframe) {
    iframe.dataset.live = "0";
    clearTimeout(iframe._timer);
    iframe.src = "about:blank";
  }
  const slides = currentSlides();
  const index = slides.indexOf(slide);
  const activeIndex = Math.max(0, slides.findIndex((item) => item.dataset.key === activeKey));
  if (index < activeIndex) return;
  if (state.skips >= 8 || index === slides.length - 1) {
    slide.classList.add("is-failed");
    slide.classList.remove("is-playing");
    const box = slide.querySelector(".failed");
    if (box) box.hidden = false;
    paintChrome();
    return;
  }
  state.skips += 1;
  const wasActive = key === activeKey;
  slide.remove();
  slidesByKey.delete(key);
  if (!wasActive) return;
  requestAnimationFrame(() => {
    const height = feed.clientHeight || window.innerHeight || 1;
    const next = currentSlides()[Math.round(feed.scrollTop / height)] || currentSlides()[0];
    activeKey = null;
    if (next) activate(next);
  });
}

function burst(x, y) {
  const el = document.createElement("div");
  el.className = "burst";
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.innerHTML = ICONS.heart;
  document.body.append(el);
  el.addEventListener("animationend", () => el.remove());
}

function like(video, slide) {
  const on = toggleLike(video);
  if (on) bumpTaste(video, 3);
  slide?.querySelector(".like")?.classList.toggle("lit", on);
  slide?.querySelector(".like")?.setAttribute("aria-pressed", String(on));
  if (on && navigator.vibrate) navigator.vibrate(10);
}

function save(video, slide) {
  const on = toggleSave(video);
  if (on) bumpTaste(video, 4);
  slide?.querySelector(".save")?.classList.toggle("lit", on);
  slide?.querySelector(".save")?.setAttribute("aria-pressed", String(on));
  toast(on ? "Saved on this device" : "Removed from saved");
}

function mute(muted) {
  setMuted(muted);
  pool.setMuted(muted);
  paintChrome();
}

async function share(video) {
  const url = video.watchUrl;
  try {
    if (navigator.share) {
      await navigator.share({ title: video.title || "Scrollr", text: video.account?.name || "Scrollr", url });
      return;
    }
  } catch (error) {
    if (error?.name === "AbortError") return;
  }
  try {
    await navigator.clipboard.writeText(url);
    toast("Link copied");
  } catch {
    toast(url);
  }
}

function openExternal(url) {
  if (url) window.open(url, "_blank", "noopener,noreferrer");
}

function bindGesture(hit, slide, video) {
  let startY = 0;
  let moved = false;
  let last = 0;
  let single = 0;
  hit.addEventListener("pointerdown", (event) => {
    startY = event.clientY;
    moved = false;
  });
  hit.addEventListener("pointermove", (event) => {
    if (Math.abs(event.clientY - startY) > 12) moved = true;
  });
  hit.addEventListener("pointerup", () => {
    if (moved) return;
    const now = Date.now();
    if (now - last < 280) {
      clearTimeout(single);
      last = 0;
      like(video, slide);
      return;
    }
    last = now;
    if (video.platform !== "youtube") return;
    single = setTimeout(() => mute(!isMuted()), 280);
  });
}

function bindDoubleBurst(hit) {
  let last = 0;
  let x = 0;
  let y = 0;
  hit.addEventListener("pointerup", (event) => {
    const now = Date.now();
    if (now - last < 280) burst(x, y);
    last = now;
    x = event.clientX;
    y = event.clientY;
  });
}

function buildSlide(video) {
  const key = `${video.platform}:${video.id}:${state.rendered}`;
  const slide = document.createElement("article");
  slide.className = "slide";
  slide.dataset.key = key;
  slide.dataset.platform = video.platform;
  slide.dataset.id = video.id;
  slide.dataset.aspect = video.aspect === "short" ? "short" : "wide";
  slide.dataset.stalled = "0";

  const stage = document.createElement("div");
  stage.className = "stage";
  const wash = document.createElement("div");
  wash.className = "wash";
  const image = thumb(video);
  if (image) {
    wash.style.backgroundImage = `url("${image}")`;
  } else {
    const tone = hue(video.account?.id || video.account?.name);
    wash.style.background = `linear-gradient(160deg, hsl(${tone} 45% 28%), #070708 68%)`;
    wash.style.filter = "none";
  }
  const frame = document.createElement("div");
  frame.className = "frame";
  const poster = document.createElement("div");
  poster.className = "poster";
  if (image) poster.style.backgroundImage = `url("${image}")`;
  const slot = document.createElement("div");
  slot.className = "slot";
  frame.append(poster, slot);

  if (video.platform === "instagram" && video.embedUrl) {
    const iframe = document.createElement("iframe");
    iframe.title = `${video.account?.name || "Instagram"} on Instagram`;
    iframe.dataset.src = video.embedUrl;
    iframe.allow = "autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share";
    iframe.setAttribute("allowfullscreen", "");
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    iframe.addEventListener("load", () => {
      if (iframe.dataset.live === "1" && iframe.src.includes(video.id)) iframe.dataset.loaded = "1";
    });
    iframe.addEventListener("error", () => {
      if (iframe.dataset.live === "1") failSlide(slide);
    });
    slot.append(iframe);
  }

  const hit = document.createElement("div");
  if (video.platform === "instagram") {
    hit.className = "hit hit-ig";
    for (let n = 0; n < 9; n += 1) {
      const cell = document.createElement("div");
      if (n === 4) cell.className = "hole";
      hit.append(cell);
    }
  } else {
    hit.className = "hit";
  }
  bindGesture(hit, slide, video);
  bindDoubleBurst(hit);

  const play = document.createElement("button");
  play.type = "button";
  play.className = "play";
  play.hidden = true;
  play.setAttribute("aria-label", "Play");
  play.innerHTML = ICONS.play;
  play.addEventListener("click", (event) => {
    event.stopPropagation();
    slide.dataset.stalled = "0";
    mute(false);
    pool.sync(jobsFor(slide));
  });

  const sound = document.createElement("button");
  sound.type = "button";
  sound.className = "sound";
  sound.hidden = true;
  sound.textContent = "Tap for sound";
  sound.addEventListener("click", (event) => {
    event.stopPropagation();
    mute(false);
    pool.sync(jobsFor(slide));
  });

  stage.append(wash, frame, hit, play, sound);

  const shade = document.createElement("div");
  shade.className = "shade";

  const rail = document.createElement("div");
  rail.className = "rail";
  const avatar = document.createElement("button");
  avatar.type = "button";
  avatar.className = "avatar";
  avatar.setAttribute("aria-label", `Open ${video.account?.name || "account"}`);
  paintAvatar(avatar, video.account?.name, video.account?.id);
  avatar.addEventListener("click", () => openAccount(video.account, video));

  const likeBtn = document.createElement("button");
  likeBtn.type = "button";
  likeBtn.className = "like";
  likeBtn.innerHTML = ICONS.heart;
  likeBtn.setAttribute("aria-label", "Like");
  likeBtn.setAttribute("aria-pressed", String(isLiked(video)));
  if (isLiked(video)) likeBtn.classList.add("lit");
  likeBtn.addEventListener("click", () => like(video, slide));

  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "save";
  saveBtn.innerHTML = ICONS.bookmark;
  saveBtn.setAttribute("aria-label", "Save");
  saveBtn.setAttribute("aria-pressed", String(isSaved(video)));
  if (isSaved(video)) saveBtn.classList.add("lit");
  saveBtn.addEventListener("click", () => save(video, slide));

  const shareBtn = document.createElement("button");
  shareBtn.type = "button";
  shareBtn.innerHTML = ICONS.share;
  shareBtn.setAttribute("aria-label", "Share");
  shareBtn.addEventListener("click", () => share(video));

  const muteBtn = document.createElement("button");
  muteBtn.type = "button";
  muteBtn.dataset.mute = "1";
  muteBtn.innerHTML = isMuted() ? ICONS.mute : ICONS.volume;
  muteBtn.addEventListener("click", () => mute(!isMuted()));
  rail.append(avatar, likeBtn, saveBtn, shareBtn, muteBtn);

  const meta = document.createElement("div");
  meta.className = "meta";
  const creator = document.createElement("button");
  creator.type = "button";
  creator.className = "creator";
  const name = document.createElement("span");
  name.textContent = video.account?.name || "Creator";
  const badge = document.createElement("span");
  badge.className = `badge ${video.platform}`;
  badge.textContent = video.platform === "instagram" ? "Instagram" : "YouTube";
  creator.append(name, badge);
  creator.addEventListener("click", () => openAccount(video.account, video));
  const caption = document.createElement("p");
  caption.className = "caption";
  caption.textContent = video.caption || video.title || "";
  const line = document.createElement("p");
  line.className = "facts";
  line.textContent = facts(video);
  meta.append(creator, caption, line);

  const failed = document.createElement("div");
  failed.className = "failed";
  failed.hidden = true;
  const failedCopy = document.createElement("p");
  failedCopy.textContent = "This embed didn't load.";
  const next = document.createElement("button");
  next.type = "button";
  next.textContent = "Next video";
  next.addEventListener("click", () => {
    const slides = currentSlides();
    const following = slides[slides.indexOf(slide) + 1];
    if (following) following.scrollIntoView({ block: "start" });
  });
  failed.append(failedCopy, next);

  slide.append(stage, shade, rail, meta, failed);
  slidesByKey.set(key, { slide, video });
  return slide;
}

function knownVideos() {
  return dedupe([...addedVideos(), ...state.youtube, ...state.instagram]);
}

function openAccount(account, fromVideo) {
  if (!account?.id && fromVideo?.watchUrl) {
    openExternal(fromVideo.watchUrl);
    return;
  }
  if (!account?.id) return;
  const panel = panelShell(account.name || "Account");
  const who = document.createElement("div");
  who.className = "who";
  const avatar = document.createElement("div");
  avatar.className = "avatar";
  paintAvatar(avatar, account.name, account.id);
  const info = document.createElement("div");
  const handle = document.createElement("p");
  handle.textContent = account.platform === "instagram" ? `@${account.id}` : "YouTube channel";
  const link = document.createElement("a");
  link.className = "out";
  link.href = account.url || (account.platform === "instagram"
    ? `https://www.instagram.com/${account.id}/`
    : `https://www.youtube.com/channel/${account.id}`);
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = account.platform === "instagram" ? "View on Instagram" : "View on YouTube";
  info.append(handle, link);
  who.append(avatar, info);
  const list = document.createElement("div");
  const status = document.createElement("p");
  status.className = "quiet";
  status.textContent = "Loading videos…";
  list.append(status);
  panel.append(who, list);
  showSheet(panel);

  const local = knownVideos().filter((video) => video.account?.id === account.id && video.platform === account.platform);
  const paint = (videos) => {
    list.replaceChildren();
    if (!videos.length) {
      const empty = document.createElement("p");
      empty.className = "quiet";
      empty.textContent = "No videos from this account are in Scrollr yet.";
      list.append(empty);
      return;
    }
    const ordered = [...videos].sort((a, b) => String(b.published || "").localeCompare(String(a.published || "")));
    for (const video of ordered) list.append(videoRow(video, () => playList(ordered, video, { type: "account", account, videos: ordered })));
  };
  paint(local);
  if (account.platform === "youtube" && /^UC[\w-]{22}$/.test(account.id)) {
    fetchJson(`/api/youtube/channel/${account.id}`)
      .then((data) => paint(dedupe([...(data.videos || []), ...local])))
      .catch(() => paint(local));
  }
}

function videoRow(video, onClick) {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "vrow";
  const thumbEl = document.createElement("div");
  thumbEl.className = "vthumb";
  const image = thumb(video);
  if (image) thumbEl.style.backgroundImage = `url("${image}")`;
  else paintAvatar(thumbEl, video.account?.name, video.id);
  const text = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = video.title || video.caption || "Video";
  const meta = document.createElement("em");
  meta.textContent = [video.platform === "instagram" ? "Instagram" : "YouTube", ago(video.published)].filter(Boolean).join(" · ");
  text.append(title, meta);
  row.append(thumbEl, text);
  row.addEventListener("click", onClick);
  return row;
}

function playList(videos, video, scope) {
  state.scope = { ...scope, videos };
  if (video.platform === "instagram") state.tab = "instagram";
  if (video.platform === "youtube") state.tab = "youtube";
  hideSheet(false);
  renderFeed({ focusKey: videoKey(video) });
}

function openLibrary() {
  const panel = panelShell("Library");
  const seg = document.createElement("div");
  seg.className = "seg";
  const list = document.createElement("div");
  const modes = [
    ["Saved", listSaves],
    ["Liked", listLikes],
  ];
  function paint(label, videos) {
    list.replaceChildren();
    if (!videos.length) {
      const empty = document.createElement("p");
      empty.className = "quiet";
      empty.textContent = label === "Saved" ? "Saved videos stay on this device." : "Double-tap a video to like it.";
      list.append(empty);
      return;
    }
    for (const video of videos) {
      list.append(videoRow(video, () => playList(videos, video, { type: "list", label, videos })));
    }
  }
  modes.forEach(([label, source], index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.setAttribute("aria-pressed", String(index === 0));
    button.addEventListener("click", () => {
      seg.querySelectorAll("button").forEach((item) => item.setAttribute("aria-pressed", "false"));
      button.setAttribute("aria-pressed", "true");
      paint(label, source());
    });
    seg.append(button);
  });
  panel.append(seg, list);
  paint("Saved", listSaves());
  showSheet(panel);
}

function openAdd() {
  const panel = panelShell("Add a link");
  const help = document.createElement("p");
  help.className = "help";
  help.textContent = "Paste a YouTube or Instagram link. Scrollr plays it with the official player and keeps it on this device. To add it for everyone, put the channel or reel in the content files.";
  const form = document.createElement("form");
  form.className = "add-form";
  const input = document.createElement("input");
  input.type = "url";
  input.required = true;
  input.placeholder = "https://www.youtube.com/shorts/…";
  input.setAttribute("aria-label", "Video link");
  input.enterKeyHint = "done";
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "text-btn";
  submit.textContent = "Add to my feed";
  form.append(input, submit);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const parsed = parseShareUrl(input.value);
    if (!parsed) {
      toast("Use a YouTube or Instagram link");
      return;
    }
    const video = parsed.platform === "youtube" ? youtubeFrom(parsed) : instagramFrom(parsed);
    const existing = knownVideos().find((item) => videoKey(item) === videoKey(video));
    if (existing) {
      hideSheet(false);
      renderFeed({ focusKey: videoKey(existing) });
      toast("Already in your feed");
      return;
    }
    submit.disabled = true;
    if (video.platform === "youtube") await enrichYouTube(video);
    rememberVideo(video);
    hideSheet(false);
    renderFeed({ focusKey: videoKey(video) });
    toast("Added to your feed");
  });
  panel.append(help, form);
  showSheet(panel);
  setTimeout(() => input.focus(), 50);
}

function youtubeFrom(parsed, extra = {}) {
  const aspect = parsed.aspect === "short" ? "short" : "wide";
  return {
    platform: "youtube",
    id: parsed.id,
    kind: aspect === "short" ? "short" : "video",
    title: extra.title || "YouTube",
    caption: extra.title || "YouTube",
    published: "",
    views: 0,
    aspect,
    topics: [],
    added: true,
    account: extra.account || {
      platform: "youtube",
      id: "",
      name: "YouTube",
      url: `https://www.youtube.com/watch?v=${parsed.id}`,
    },
    watchUrl: aspect === "short" ? `https://www.youtube.com/shorts/${parsed.id}` : `https://www.youtube.com/watch?v=${parsed.id}`,
  };
}

function instagramFrom(parsed) {
  const kind = parsed.kind === "p" ? "p" : "reel";
  const username = parsed.accountId || "";
  return {
    platform: "instagram",
    id: parsed.id,
    kind,
    title: username ? `@${username}` : "Instagram",
    caption: username ? `@${username}` : "Instagram",
    published: "",
    views: 0,
    aspect: "short",
    topics: [],
    added: true,
    account: {
      platform: "instagram",
      id: username,
      name: username || "Instagram",
      url: username ? `https://www.instagram.com/${username}/` : `https://www.instagram.com/${kind}/${parsed.id}/`,
    },
    watchUrl: `https://www.instagram.com/${kind}/${parsed.id}/`,
    embedUrl: `https://www.instagram.com/${kind}/${parsed.id}/embed`,
  };
}

async function enrichYouTube(video) {
  const data = await fetchJson(`/api/youtube/oembed/${video.id}`).catch(() => null);
  if (!data) return video;
  if (data.title) {
    video.title = data.title;
    video.caption = data.title;
  }
  video.account = {
    platform: "youtube",
    id: data.channelId || video.account?.id || "",
    name: data.authorName || video.account?.name || "YouTube",
    url: data.channelId
      ? `https://www.youtube.com/channel/${data.channelId}`
      : data.authorUrl || video.account?.url,
  };
  return video;
}

function localMatches(query) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const hits = [];
  for (const video of knownVideos()) {
    const hay = `${video.title || ""} ${video.caption || ""} ${video.account?.name || ""} ${(video.topics || []).join(" ")}`.toLowerCase();
    if (terms.every((term) => hay.includes(term))) hits.push(video);
  }
  return hits.sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 30);
}

function accountRow(channel) {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "vrow arow";
  const avatar = document.createElement("div");
  avatar.className = "vthumb avatar";
  paintAvatar(avatar, channel.name, channel.id);
  const info = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = channel.name;
  const meta = document.createElement("em");
  meta.textContent = ["YouTube channel", channel.subs].filter(Boolean).join(" · ");
  info.append(name, meta);
  row.append(avatar, info);
  row.addEventListener("click", () => {
    hideSheet(false);
    openAccount({ platform: "youtube", id: channel.id, name: channel.name, url: `https://www.youtube.com/channel/${channel.id}` });
  });
  return row;
}

function openSearch(initial = "") {
  const panel = panelShell("Search");
  const form = document.createElement("form");
  form.className = "search-form";
  const input = document.createElement("input");
  input.type = "search";
  input.placeholder = "Search YouTube, accounts, topics";
  input.setAttribute("aria-label", "Search");
  input.enterKeyHint = "search";
  input.autocomplete = "off";
  input.autocapitalize = "off";
  const submit = document.createElement("button");
  submit.className = "text-btn";
  submit.type = "submit";
  submit.textContent = "Search";
  const list = document.createElement("div");
  const chips = document.createElement("div");
  chips.className = "suggest";
  for (const term of ["funny", "football", "gaming", "supercars", "dubai", "satisfying", "iphone", "مقاطع مضحكة"]) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    chip.textContent = term;
    chip.addEventListener("click", () => {
      input.value = term;
      form.requestSubmit();
    });
    chips.append(chip);
  }
  form.append(input, submit);
  let token = 0;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const query = input.value.trim();
    if (!query) return;
    const mine = ++token;
    submit.disabled = true;
    input.blur();
    const local = localMatches(query);
    const paint = (videos, channels, note) => {
      list.replaceChildren();
      for (const channel of channels) list.append(accountRow(channel));
      for (const video of videos) {
        list.append(videoRow(video, () => playList(videos, video, { type: "list", label: `Search · ${query}`, videos })));
      }
      if (note) {
        const status = document.createElement("p");
        status.className = "quiet";
        status.textContent = note;
        list.append(status);
      }
    };
    paint(local, [], local.length ? "Searching YouTube for more…" : "Searching YouTube…");
    try {
      const data = await fetchJson(`/api/youtube/search?q=${encodeURIComponent(query)}`);
      if (mine !== token) return;
      const videos = dedupe([...(data.videos || []), ...local.filter((v) => !(data.videos || []).some((d) => d.id === v.id))]);
      paint(videos, data.channels || [], videos.length ? "" : "Nothing found. Try another word.");
    } catch {
      if (mine !== token) return;
      paint(local, [], local.length ? "YouTube search didn't respond, showing what's in Scrollr." : "Search didn't respond. Try again.");
    } finally {
      submit.disabled = false;
    }
  });
  panel.append(form, chips, list);
  showSheet(panel);
  if (initial) {
    input.value = initial;
    form.requestSubmit();
  } else {
    setTimeout(() => input.focus(), 50);
  }
}

function panelShell(title) {
  const panel = document.createElement("div");
  panel.className = "panel";
  const head = document.createElement("div");
  head.className = "panel-head";
  const back = document.createElement("button");
  back.type = "button";
  back.className = "back";
  back.setAttribute("aria-label", "Close");
  back.innerHTML = ICONS.back;
  back.addEventListener("click", () => hideSheet(false));
  const heading = document.createElement("h1");
  heading.textContent = title;
  head.append(back, heading);
  panel.append(head);
  return panel;
}

function showSheet(node) {
  sheet.replaceChildren(node);
  sheet.hidden = false;
  sheet.scrollTop = 0;
  sheetOpen = true;
  document.body.classList.add("sheet-open");
  pool.pauseAll();
  if (!history.state?.sheet) history.pushState({ sheet: 1 }, "");
}

function hideSheet(fromPop) {
  if (!sheetOpen && fromPop) return;
  sheetOpen = false;
  sheet.hidden = true;
  sheet.replaceChildren();
  document.body.classList.remove("sheet-open");
  const current = slidesByKey.get(activeKey)?.slide;
  if (current) {
    pool.sync(jobsFor(current));
    syncInstagram(current);
  }
  if (!fromPop && history.state?.sheet) {
    ignorePop = true;
    history.back();
  }
}

function readHash() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "watch" && (parts[1] === "youtube" || parts[1] === "instagram") && parts[2]) {
    return { type: "watch", platform: parts[1], id: parts[2] };
  }
  if (parts[0] === "account" && parts[2]) return { type: "account", platform: parts[1], id: parts[2] };
  if (parts[0] === "saved") return { type: "saved" };
  return null;
}

async function ensureWatch(deep) {
  const key = `${deep.platform}:${deep.id}`;
  if (knownVideos().some((video) => videoKey(video) === key)) return key;
  if (deep.platform === "youtube" && isYouTubeId(deep.id)) {
    const video = youtubeFrom({ id: deep.id, aspect: "wide" });
    await enrichYouTube(video);
    state.youtube.unshift(video);
    return videoKey(video);
  }
  if (deep.platform === "instagram" && isInstagramId(deep.id)) {
    const video = instagramFrom({ id: deep.id, kind: "reel", aspect: "short", accountId: "" });
    state.instagram.unshift(video);
    return videoKey(video);
  }
  return "";
}

function clearScope() {
  state.scope = null;
  renderFeed();
}

function dismissHint() {
  const hint = document.getElementById("hint");
  if (hint.hidden) return;
  hint.hidden = true;
  markHint();
}

let scrollTimer = 0;
function onScroll() {
  if (feed.scrollTop > 20) dismissHint();
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => {
    const slides = currentSlides();
    if (!slides.length) return;
    const height = feed.clientHeight || window.innerHeight;
    const index = Math.round(feed.scrollTop / height);
    const slide = slides[Math.max(0, Math.min(slides.length - 1, index))];
    if (slide) activate(slide);
  }, 90);
}

function scrollFeed(direction) {
  const height = feed.clientHeight || window.innerHeight;
  feed.scrollTo({ top: Math.max(0, feed.scrollTop + direction * height), behavior: "smooth" });
}

function setupInstall() {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone;
  const banner = document.getElementById("install");
  const hint = document.getElementById("hint");
  if (ios && !standalone && !installDismissed()) {
    banner.hidden = false;
    hint.hidden = true;
  }
  document.getElementById("install-dismiss").addEventListener("click", () => {
    banner.hidden = true;
    dismissInstall();
    if (!hintSeen()) hint.hidden = false;
  });
}

function wire() {
  document.getElementById("add").innerHTML = ICONS.plus;
  document.getElementById("library").innerHTML = ICONS.bookmark;
  document.getElementById("search").innerHTML = ICONS.search;
  document.getElementById("scope-back").innerHTML = ICONS.back;
  document.getElementById("hint").insertAdjacentHTML("afterbegin", ICONS.chevron);

  document.getElementById("home").addEventListener("click", () => {
    state.tab = "foryou";
    state.topic = "all";
    state.scope = null;
    renderFeed();
  });
  document.getElementById("add").addEventListener("click", openAdd);
  document.getElementById("library").addEventListener("click", openLibrary);
  document.getElementById("search").addEventListener("click", () => openSearch());
  document.getElementById("scope-back").addEventListener("click", clearScope);
  document.querySelectorAll(".tabs button").forEach((button) => {
    button.addEventListener("click", () => {
      state.tab = button.dataset.tab;
      state.scope = null;
      renderFeed();
    });
  });
  document.querySelectorAll(".chip").forEach((button) => {
    button.addEventListener("click", () => {
      state.topic = TOPICS.includes(button.dataset.topic) ? button.dataset.topic : "all";
      state.scope = null;
      renderFeed();
    });
  });
  feed.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("popstate", () => {
    if (ignorePop) {
      ignorePop = false;
      return;
    }
    if (sheetOpen) hideSheet(true);
  });
  window.addEventListener("keydown", (event) => {
    if (event.target.matches("input, textarea")) return;
    if (event.key === "ArrowDown" || event.key === "j") scrollFeed(1);
    if (event.key === "ArrowUp" || event.key === "k") scrollFeed(-1);
    if (event.key === "m") mute(!isMuted());
    const current = slidesByKey.get(activeKey);
    if (!current) return;
    if (event.key === "l") like(current.video, current.slide);
    if (event.key === "s" && !event.metaKey && !event.ctrlKey) save(current.video, current.slide);
  });
  window.addEventListener("orientationchange", () => setTimeout(setAppHeight, 250));
  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    const next = window.visualViewport?.height || window.innerHeight;
    const current = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--app-h")) || 0;
    if (Math.abs(next - current) < 80) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(setAppHeight, 120);
  });
  if (!hintSeen()) document.getElementById("hint").hidden = false;
  setupInstall();
  pool.setMuted(isMuted());
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
}

async function boot() {
  setAppHeight();
  showSkeleton();
  const configPromise = fetchJson("/api/config").catch(() => ({ youtubeSearch: false }));
  const instagramPromise = fetchJson("/api/instagram").catch(() => ({ posts: [] }));
  const youtubePromise = fetchJson("/api/youtube").catch((error) => {
    state.ytError = true;
    throw error;
  });
  const config = await configPromise;
  document.getElementById("search").hidden = config.youtubeSearch === false;
  const instagram = await instagramPromise;
  state.instagram = instagram.posts || [];
  let youtubeReady = false;
  const youtubeDone = youtubePromise
    .then((data) => {
      state.youtube = data.videos || [];
      state.ytError = !state.youtube.length;
    })
    .catch(() => {
      state.youtube = [];
      state.ytError = true;
    })
    .finally(() => {
      youtubeReady = true;
    });
  await Promise.race([youtubeDone, new Promise((resolve) => setTimeout(resolve, 1200))]);
  const deep = readHash();
  const focusKey = deep?.type === "watch" ? await ensureWatch(deep) : "";
  if (!booted) renderFeed({ focusKey });
  booted = true;
  if (!youtubeReady) {
    youtubeDone.then(async () => {
      if (feed.scrollTop < 24 && !sheetOpen) {
        const again = readHash();
        const nextFocus = again?.type === "watch" ? await ensureWatch(again) : focusKey;
        renderFeed({ focusKey: nextFocus });
      } else if (state.youtube.length) {
        toast("YouTube is in. Open the YouTube tab for the fresh set.");
      }
      if (state.ytError && state.instagram.length) toast("YouTube's feeds didn't respond. Instagram is still here.");
    });
  } else if (state.ytError && state.instagram.length) {
    toast("YouTube's feeds didn't respond. Instagram is still here.");
  }
  if (deep?.type === "account") {
    openAccount({
      platform: deep.platform,
      id: deep.id,
      name: deep.id,
      url: deep.platform === "instagram" ? `https://www.instagram.com/${deep.id}/` : `https://www.youtube.com/channel/${deep.id}`,
    });
  } else if (deep?.type === "saved") {
    openLibrary();
  }
}

wire();
boot();
