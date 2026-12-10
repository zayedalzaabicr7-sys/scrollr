import { videoKey } from "./links.js";

const LIKES = "scrollr.likes";
const SAVES = "scrollr.saves";
const ADDED = "scrollr.added";
const MUTED = "scrollr.muted";
const HINT = "scrollr.hint";
const INSTALL = "scrollr.install";

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Private mode and full storage still leave the session usable. */
  }
}

function snapshot(video) {
  return {
    platform: video.platform,
    id: video.id,
    kind: video.kind || "",
    title: video.title || "",
    caption: video.caption || video.title || "",
    published: video.published || "",
    views: video.views || 0,
    aspect: video.aspect || "wide",
    topics: video.topics || [],
    account: video.account || null,
    watchUrl: video.watchUrl || "",
    embedUrl: video.embedUrl || "",
    added: Boolean(video.added),
  };
}

function toggle(storageKey, video) {
  const all = read(storageKey, {});
  const key = videoKey(video);
  if (all[key]) delete all[key];
  else all[key] = { ...snapshot(video), savedAt: Date.now() };
  write(storageKey, all);
  return Boolean(all[key]);
}

function byRecent(map) {
  return Object.values(map).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
}

export function isLiked(video) {
  return Boolean(read(LIKES, {})[videoKey(video)]);
}

export function isSaved(video) {
  return Boolean(read(SAVES, {})[videoKey(video)]);
}

export function toggleLike(video) {
  return toggle(LIKES, video);
}

export function toggleSave(video) {
  return toggle(SAVES, video);
}

export function listLikes() {
  return byRecent(read(LIKES, {}));
}

export function listSaves() {
  return byRecent(read(SAVES, {}));
}

export function addedVideos() {
  return Object.values(read(ADDED, {}));
}

export function rememberVideo(video) {
  const all = read(ADDED, {});
  const key = videoKey(video);
  const existed = Boolean(all[key]);
  all[key] = { ...snapshot({ ...video, added: true }), savedAt: Date.now() };
  write(ADDED, all);
  return existed;
}

export function isMuted() {
  return read(MUTED, true) !== false;
}

export function setMuted(muted) {
  write(MUTED, Boolean(muted));
}

export function hintSeen() {
  return read(HINT, false) === true;
}

export function markHint() {
  write(HINT, true);
}

export function installDismissed() {
  return read(INSTALL, false) === true;
}

export function dismissInstall() {
  write(INSTALL, true);
}
