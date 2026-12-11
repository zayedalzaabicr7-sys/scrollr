import { parseYouTubeFeed } from "./rss.js";
import { scrapeSearch, FILTERS } from "./ytsearch.js";

const CHANNEL_RE = /^UC[\w-]{22}$/;
export const SHORTS_PER_CHANNEL = 8;
export const WIDE_PER_CHANNEL = 4;

async function fetchText(url, attempt = 0) {
  const response = await fetch(url, {
    headers: { "User-Agent": "Scrollr/2.0", Accept: "application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8" },
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 404) return null;
  if (response.status === 429 && attempt < 1) {
    await new Promise((resolve) => setTimeout(resolve, 800));
    return fetchText(url, attempt + 1);
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

export function toYouTubeVideo(entry, channel) {
  const aspect = entry.aspect === "short" ? "short" : "wide";
  return {
    platform: "youtube",
    id: entry.id,
    title: entry.title || channel.name,
    caption: entry.title || channel.name,
    published: entry.published || "",
    views: entry.views || 0,
    aspect,
    topics: channel.topics || [],
    account: {
      platform: "youtube",
      id: channel.id,
      name: entry.author || channel.name,
      url: `https://www.youtube.com/channel/${channel.id}`,
    },
    watchUrl: aspect === "short" ? `https://www.youtube.com/shorts/${entry.id}` : `https://www.youtube.com/watch?v=${entry.id}`,
  };
}

export async function loadChannel(channel, { shorts = SHORTS_PER_CHANNEL, wide = WIDE_PER_CHANNEL } = {}) {
  const tail = channel.id.slice(2);
  const [shortsXml, longXml] = await Promise.all([
    fetchText(`https://www.youtube.com/feeds/videos.xml?playlist_id=UUSH${tail}`).catch(() => null),
    fetchText(`https://www.youtube.com/feeds/videos.xml?playlist_id=UULF${tail}`).catch(() => null),
  ]);
  let entries = [];
  if (shortsXml) entries.push(...parseYouTubeFeed(shortsXml, "short"));
  if (longXml) entries.push(...parseYouTubeFeed(longXml, "wide"));
  if (!entries.length) {
    const fallback = await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${channel.id}`).catch(() => null);
    if (fallback) entries = parseYouTubeFeed(fallback, "wide");
    else if (!shortsXml && !longXml) throw new Error(`No feed for ${channel.id}`);
  }
  const seen = new Set();
  const videos = [];
  for (const entry of entries) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    videos.push(toYouTubeVideo(entry, channel));
  }
  return [
    ...videos.filter((v) => v.aspect === "short").slice(0, shorts),
    ...videos.filter((v) => v.aspect === "wide").slice(0, wide),
  ];
}

export async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor++;
      try {
        out[index] = { ok: true, value: await fn(items[index]) };
      } catch (error) {
        out[index] = { ok: false, error };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export const TRENDING_QUERIES = [
  ["funny shorts", "funny"], ["viral shorts", "funny"], ["football goals", "sports"], ["nba highlights", "sports"],
  ["ufc knockout", "sports"], ["gaming shorts", "gaming"], ["minecraft", "gaming"], ["supercars", "cars"],
  ["car review", "cars"], ["street food", "food"], ["cooking shorts", "food"], ["dubai", "dubai"],
  ["iphone", "tech"], ["gadgets", "tech"], ["science experiments", "science"], ["satisfying", "science"],
  ["new music video", "music"], ["rap", "music"], ["مقاطع مضحكة", "arabic"], ["اغاني عربية", "arabic"], ["ترند", "arabic"],
];

/** Most-watched-this-week pool pulled from YouTube's public results (best effort). */
export async function loadTrending() {
  const jobs = [];
  for (const [q, topic] of TRENDING_QUERIES) {
    jobs.push({ q, topic, sp: FILTERS.topWeek });
    jobs.push({ q: `${q} #shorts`, topic, sp: FILTERS.topWeek });
  }
  const results = await mapPool(jobs, 4, (job) => scrapeSearch(job.q, job.sp));
  const seen = new Set();
  const out = [];
  results.forEach((res, i) => {
    if (!res?.ok) return;
    for (const v of res.value.videos.slice(0, 10)) {
      if (seen.has(v.id)) continue;
      seen.add(v.id);
      out.push({ ...v, topics: [jobs[i].topic], trending: true });
    }
  });
  return out;
}

export async function buildYouTubeCatalog(channels, { trending = true, concurrency = 8, previous } = {}) {
  const list = channels.filter((c) => CHANNEL_RE.test(c.id));
  const results = await mapPool(list, concurrency, (c) => loadChannel(c));
  const videos = [];
  const seen = new Set();
  let failed = 0;
  results.forEach((result, i) => {
    let vids = result?.ok ? result.value : null;
    if (!vids) {
      failed += 1;
      vids = (previous?.videos || []).filter((v) => v.account?.id === list[i].id && !v.trending);
    }
    for (const v of vids) {
      if (seen.has(v.id)) continue;
      seen.add(v.id);
      videos.push(v);
    }
  });
  let trendingCount = 0;
  if (trending) {
    let pool = [];
    try {
      pool = await loadTrending();
    } catch {
      /* best effort */
    }
    if (!pool.length) pool = (previous?.videos || []).filter((v) => v.trending);
    for (const v of pool) {
      if (seen.has(v.id)) continue;
      seen.add(v.id);
      videos.push(v);
      trendingCount += 1;
    }
  }
  return { videos, channels: list.length, failed, trending: trendingCount, fetchedAt: new Date().toISOString() };
}
