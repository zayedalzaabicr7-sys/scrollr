// For You ranking: most-watched + trending + a little of what you liked/watched. Pure functions.
import { videoKey } from "./links.js";

const DAY = 86400000;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (n) => Math.max(0, Math.min(1, n));

/** 0..1: how big the video is on its own (watch count, view velocity, freshness, trending flag). */
export function baseScore(video, now = Date.now()) {
  const published = Date.parse(video.published || "");
  const ageDays = published ? Math.max(0.25, (now - published) / DAY) : NaN;
  const views = Number(video.views) || 0;
  let popularity;
  let velocity;
  if (views > 0) {
    popularity = clamp01(Math.log10(views + 1) / 8.3);
    velocity = Number.isFinite(ageDays) ? clamp01(Math.log10(views / Math.max(ageDays, 1) + 1) / 7) : popularity * 0.6;
  } else {
    // Instagram does not expose watch counts: treat reels from big accounts as mid-high.
    popularity = 0.55;
    velocity = 0.45;
  }
  const recency = Number.isFinite(ageDays) ? Math.exp(-ageDays / 24) : 0.3;
  return 0.38 * popularity + 0.27 * velocity + 0.2 * recency + (video.trending ? 0.15 : 0);
}

export function tasteScore(video, taste) {
  const topics = taste?.topics || {};
  const accounts = taste?.accounts || {};
  const topicMax = Math.max(1, ...Object.values(topics));
  const accountMax = Math.max(1, ...Object.values(accounts));
  let t = 0;
  for (const topic of video.topics || []) t = Math.max(t, (topics[topic] || 0) / topicMax);
  const a = (accounts[`${video.account?.platform}:${video.account?.id}`] || 0) / accountMax;
  return 0.55 * t + 0.45 * a;
}

/**
 * Rank a pool. Options: taste (localStorage profile), seen (Set of keys), exclude (Set), seed,
 * mode "foryou" (taste + variety) or "trending" (pure most-watched), limit.
 */
export function rankPool(pool, { taste, seen, exclude, seed = 1, mode = "foryou", limit = 120, now = Date.now() } = {}) {
  const rand = mulberry32(seed);
  const strength = mode === "foryou" ? Math.min(1, (taste?.n || 0) / 8) : 0;
  const jitter = mode === "foryou" ? 0.2 : 0.04;
  const scored = [];
  for (const video of pool) {
    const key = videoKey(video);
    if (exclude?.has(key)) continue;
    let score = baseScore(video, now) + rand() * jitter;
    if (strength) score += 0.4 * strength * tasteScore(video, taste);
    if (seen?.has(key)) score -= 0.45;
    scored.push({ video, score });
  }
  scored.sort((a, b) => b.score - a.score);
  // Variety: never the same account twice within the last 6 picks.
  const out = [];
  const recent = [];
  let rest = scored;
  while (out.length < limit && rest.length) {
    let idx = rest.findIndex((item) => !recent.includes(item.video.account?.id || item.video.id));
    if (idx < 0) idx = 0;
    const [item] = rest.splice(idx, 1);
    out.push(item.video);
    recent.push(item.video.account?.id || item.video.id);
    if (recent.length > 6) recent.shift();
  }
  return out;
}

/** Blend ranked YouTube + Instagram: roughly one reel every 3-5 items. */
export function forYouPage(youtube, instagram, opts = {}) {
  const limit = opts.limit || 120;
  const igShare = Math.min(40, Math.round(limit * 0.22));
  const yt = rankPool(youtube, { ...opts, limit });
  const ig = rankPool(instagram, { ...opts, limit: igShare });
  const rand = mulberry32((opts.seed || 1) + 99);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < yt.length || j < ig.length) {
    const gap = 2 + Math.floor(rand() * 3);
    for (let n = 0; n < gap && i < yt.length; n += 1) out.push(yt[i++]);
    if (j < ig.length) out.push(ig[j++]);
  }
  return out.slice(0, limit);
}
