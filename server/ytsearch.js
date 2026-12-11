// Key-free YouTube search: reads the public results page (ytInitialData). Falls back to Piped/Invidious.
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const VIDEO_RE = /^[\w-]{11}$/;
const CHANNEL_RE = /^UC[\w-]{22}$/;

export const FILTERS = {
  videos: "EgIQAQ%3D%3D",
  channels: "EgIQAg%3D%3D",
  shortsLength: "EgIYAQ%3D%3D",
  topWeek: "CAMSBAgDEAE%3D",
  topMonth: "CAMSBAgEEAE%3D",
  topToday: "CAMSBAgCEAE%3D",
};

const UNITS = { s: 1, m: 60, h: 3600, d: 86400, w: 604800, mo: 2592000, y: 31536000 };

export function parseAgo(text) {
  const m = String(text || "").toLowerCase().match(/(\d+)\s*(second|sec|minute|min|hour|hr|day|week|month|year|s|m|h|d|w|mo|y)s?\b/);
  if (!m) return "";
  const n = Number(m[1]);
  const u = m[2];
  const key = u.startsWith("sec") || u === "s" ? "s" : u.startsWith("min") || u === "m" ? "m" : u.startsWith("h") ? "h" : u.startsWith("d") ? "d" : u.startsWith("w") ? "w" : u.startsWith("mo") ? "mo" : "y";
  return new Date(Date.now() - n * UNITS[key] * 1000).toISOString();
}

export function parseViews(text) {
  const t = String(text || "").replace(/,/g, "").toLowerCase();
  const m = t.match(/([\d.]+)\s*([kmb])?\s*(views|view|watching)?/);
  if (!m || !/view|watching/.test(t)) return 0;
  const n = parseFloat(m[1]);
  const mult = m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : m[2] === "b" ? 1e9 : 1;
  return Math.round(n * mult);
}

export function parseSeconds(text) {
  const parts = String(text || "").split(":").map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return 0;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function textOf(node) {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (node.simpleText) return node.simpleText;
  if (Array.isArray(node.runs)) return node.runs.map((r) => r.text).join("");
  if (node.content) return node.content;
  return "";
}

export function extractInitialData(html) {
  const marker = "ytInitialData = ";
  const start = html.indexOf(marker);
  if (start < 0) return null;
  const from = start + marker.length;
  const end = html.indexOf(";</script>", from);
  if (end < 0) return null;
  try {
    return JSON.parse(html.slice(from, end));
  } catch {
    return null;
  }
}

function collect(node, found) {
  if (Array.isArray(node)) {
    for (const item of node) collect(item, found);
    return;
  }
  if (!node || typeof node !== "object") return;
  for (const [key, value] of Object.entries(node)) {
    if (key === "videoRenderer" || key === "reelItemRenderer" || key === "shortsLockupViewModel" || key === "channelRenderer") {
      found.push([key, value]);
    } else {
      collect(value, found);
    }
  }
}

export function parseResults(data) {
  const found = [];
  collect(data, found);
  const videos = [];
  const channels = [];
  const seen = new Set();
  for (const [kind, v] of found) {
    if (kind === "channelRenderer") {
      const id = v.channelId;
      if (!CHANNEL_RE.test(id || "") || seen.has(id)) continue;
      seen.add(id);
      channels.push({
        id,
        name: textOf(v.title),
        subs: textOf(v.videoCountText) || textOf(v.subscriberCountText),
      });
      continue;
    }
    let id = "";
    let title = "";
    let views = 0;
    let published = "";
    let seconds = 0;
    let author = "";
    let channelId = "";
    let isShort = false;
    if (kind === "videoRenderer") {
      id = v.videoId;
      title = textOf(v.title);
      views = parseViews(textOf(v.viewCountText) || textOf(v.shortViewCountText));
      published = parseAgo(textOf(v.publishedTimeText));
      seconds = parseSeconds(textOf(v.lengthText));
      const run = v.ownerText?.runs?.[0] || v.longBylineText?.runs?.[0];
      author = run?.text || "";
      channelId = run?.navigationEndpoint?.browseEndpoint?.browseId || "";
      isShort = JSON.stringify(v.navigationEndpoint || "").includes("/shorts/");
    } else if (kind === "reelItemRenderer") {
      id = v.videoId;
      title = textOf(v.headline);
      views = parseViews(textOf(v.viewCountText));
      isShort = true;
    } else {
      id = v.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId || (String(v.entityId || "").match(/([\w-]{11})$/) || [])[1] || "";
      title = textOf(v.overlayMetadata?.primaryText);
      views = parseViews(textOf(v.overlayMetadata?.secondaryText));
      isShort = true;
    }
    if (!VIDEO_RE.test(id || "") || seen.has(id) || !title) continue;
    seen.add(id);
    if (!isShort && seconds > 0 && seconds <= 75) isShort = true;
    videos.push({
      platform: "youtube",
      id,
      title,
      caption: title,
      published,
      views,
      aspect: isShort ? "short" : "wide",
      topics: [],
      account: {
        platform: "youtube",
        id: CHANNEL_RE.test(channelId) ? channelId : "",
        name: author || "YouTube",
        url: CHANNEL_RE.test(channelId) ? `https://www.youtube.com/channel/${channelId}` : "https://www.youtube.com",
      },
      watchUrl: isShort ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
    });
  }
  return { videos, channels };
}

export async function scrapeSearch(query, sp = "") {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}${sp ? `&sp=${sp}` : ""}&hl=en&gl=US`;
  const response = await fetch(url, {
    headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9", Cookie: "CONSENT=YES+1; SOCS=CAI" },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = extractInitialData(await response.text());
  if (!data) throw new Error("no_initial_data");
  return parseResults(data);
}

const PIPED = ["https://pipedapi.kavin.rocks", "https://pipedapi.adminforge.de", "https://api.piped.private.coffee"];
const INVIDIOUS = ["https://inv.nadeko.net", "https://yewtu.be"];

export async function fallbackSearch(query) {
  for (const base of PIPED) {
    try {
      const r = await fetch(`${base}/search?q=${encodeURIComponent(query)}&filter=videos`, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) continue;
      const data = await r.json();
      const videos = (data.items || [])
        .map((item) => {
          const id = (item.url || "").split("v=")[1];
          if (!VIDEO_RE.test(id || "")) return null;
          const cid = (item.uploaderUrl || "").split("/channel/")[1] || "";
          const isShort = Boolean(item.isShort) || (item.duration > 0 && item.duration <= 75);
          return {
            platform: "youtube", id, title: item.title, caption: item.title,
            published: item.uploaded ? new Date(item.uploaded).toISOString() : "", views: item.views || 0,
            aspect: isShort ? "short" : "wide", topics: [],
            account: { platform: "youtube", id: CHANNEL_RE.test(cid) ? cid : "", name: item.uploaderName || "YouTube", url: CHANNEL_RE.test(cid) ? `https://www.youtube.com/channel/${cid}` : "https://www.youtube.com" },
            watchUrl: isShort ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
          };
        })
        .filter(Boolean);
      if (videos.length) return { videos, channels: [] };
    } catch { /* try next */ }
  }
  for (const base of INVIDIOUS) {
    try {
      const r = await fetch(`${base}/api/v1/search?q=${encodeURIComponent(query)}&type=video`, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) continue;
      const data = await r.json();
      const videos = data
        .filter((item) => VIDEO_RE.test(item.videoId || ""))
        .map((item) => {
          const isShort = item.lengthSeconds > 0 && item.lengthSeconds <= 75;
          return {
            platform: "youtube", id: item.videoId, title: item.title, caption: item.title,
            published: item.published ? new Date(item.published * 1000).toISOString() : "", views: item.viewCount || 0,
            aspect: isShort ? "short" : "wide", topics: [],
            account: { platform: "youtube", id: CHANNEL_RE.test(item.authorId || "") ? item.authorId : "", name: item.author || "YouTube", url: `https://www.youtube.com/channel/${item.authorId}` },
            watchUrl: `https://www.youtube.com/watch?v=${item.videoId}`,
          };
        });
      if (videos.length) return { videos, channels: [] };
    } catch { /* try next */ }
  }
  throw new Error("no_search_backend");
}
