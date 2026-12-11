import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { decodeXml } from "./rss.js";
import { buildYouTubeCatalog, loadChannel } from "./catalog.js";
import { scrapeSearch, fallbackSearch, FILTERS } from "./ytsearch.js";
import { fetchProfile } from "./instagram.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const TTL_MS = 10 * 60 * 1000;
const CHANNEL_RE = /^UC[\w-]{22}$/;
const VIDEO_RE = /^[\w-]{11}$/;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon",
};

const SECURITY = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "SAMEORIGIN",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

const cache = new Map();
const inflight = new Map();
const searchHits = new Map();

function readCatalog(name) {
  return JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, "content", name), "utf8"));
}

function cached(key, ttl, fn) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit.value);
  if (inflight.has(key)) return inflight.get(key);
  const pending = Promise.resolve()
    .then(fn)
    .then((value) => {
      cache.set(key, { value, expires: Date.now() + ttl });
      inflight.delete(key);
      return value;
    })
    .catch((error) => {
      inflight.delete(key);
      throw error;
    });
  inflight.set(key, pending);
  return pending;
}

function channels() {
  return readCatalog("channels.json").channels.filter((channel) => CHANNEL_RE.test(channel.id));
}

async function channelVideos(channel) {
  return cached(`yt:channel:${channel.id}`, TTL_MS, () => loadChannel(channel, { shorts: 12, wide: 6 }));
}

// ---- Catalog: instant snapshot on boot, refreshed in the background ----
let catalog = { videos: [], channels: 0, failed: 0, trending: 0, fetchedAt: "" };
let catalogGzip = null;
let refreshing = false;

function setCatalog(next) {
  catalog = next;
  catalogGzip = zlib.gzipSync(JSON.stringify(next), { level: 6 });
}

function loadSnapshot() {
  try {
    const snap = JSON.parse(fs.readFileSync(path.join(__dirname, "snapshot.json"), "utf8"));
    if (snap.videos?.length) setCatalog(snap);
  } catch {
    /* first deploy without snapshot: the refresh below fills it */
  }
}

async function refreshCatalog() {
  if (refreshing) return;
  refreshing = true;
  try {
    const next = await buildYouTubeCatalog(channels(), { previous: catalog });
    if (next.videos.length > 50) setCatalog(next);
    console.log(`catalog refreshed: ${next.videos.length} videos, ${next.failed} failed channels, ${next.trending} trending`);
  } catch (error) {
    console.error("catalog refresh failed", error.message);
  } finally {
    refreshing = false;
  }
}

async function youtubeCatalog() {
  if (!catalog.videos.length) await refreshCatalog();
  return catalog;
}

// ---- Instagram: static verified list, refreshed from public profile embeds ----
const igLive = new Map();
let igRefreshing = false;

async function refreshInstagram() {
  if (igRefreshing) return;
  igRefreshing = true;
  try {
    const accounts = new Map();
    for (const post of readCatalog("instagram.json").posts || []) {
      const id = String(post.account?.id || "").toLowerCase();
      if (id && !accounts.has(id)) accounts.set(id, { topics: new Set() });
      for (const t of post.topics || []) accounts.get(id)?.topics.add(t);
    }
    const names = [...accounts.keys()];
    let cursor = 0;
    let ok = 0;
    async function worker() {
      while (cursor < names.length) {
        const user = names[cursor++];
        try {
          const profile = await fetchProfile(user);
          if (profile.posts.length) {
            ok += 1;
            igLive.set(
              user,
              profile.posts.slice(0, 12).map((p) => ({
                ...p,
                topics: [...accounts.get(user).topics],
                account: { id: user, name: profile.name, url: `https://www.instagram.com/${user}/` },
              })),
            );
          }
        } catch {
          /* keep the static list for this account */
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    await Promise.all([worker(), worker()]);
    console.log(`instagram refreshed: ${ok}/${names.length} accounts`);
  } finally {
    igRefreshing = false;
  }
}

function instagramPosts() {
  const posts = new Map();
  for (const post of readCatalog("instagram.json").posts || []) posts.set(post.id, post);
  for (const list of igLive.values()) for (const post of list) posts.set(post.id, post);
  return [...posts.values()];
}

function normalizeInstagram(post) {
  const id = String(post.id || "");
  const kind = post.kind === "p" || post.kind === "post" ? "p" : "reel";
  const account = post.account || {};
  return {
    platform: "instagram",
    id,
    kind,
    title: post.caption || account.name || "Instagram",
    caption: post.caption || "",
    published: post.published || "",
    views: Number(post.views) || 0,
    aspect: "short",
    topics: post.topics || [],
    account: {
      platform: "instagram",
      id: account.id,
      name: account.name,
      url: account.url || `https://www.instagram.com/${account.id}/`,
    },
    watchUrl: `https://www.instagram.com/${kind}/${id}/`,
    embedUrl: `https://www.instagram.com/${kind}/${id}/embed`,
  };
}

async function youtubeOEmbed(id) {
  const watch = `https://www.youtube.com/watch?v=${id}`;
  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(watch)}&format=json`;
  const response = await fetch(endpoint, {
    headers: { "User-Agent": "Scrollr/1.0", Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const error = new Error("oembed");
    error.status = response.status === 401 || response.status === 403 || response.status === 404 ? 404 : 502;
    throw error;
  }
  const data = await response.json();
  const authorUrl = typeof data.author_url === "string" ? data.author_url : "";
  const channelMatch = authorUrl.match(/\/channel\/(UC[\w-]{22})/);
  return {
    title: decodeXml(String(data.title || "")),
    authorName: decodeXml(String(data.author_name || "")),
    authorUrl,
    channelId: channelMatch ? channelMatch[1] : "",
  };
}

async function apiSearch(query, key) {
  const endpoint = new URL("https://www.googleapis.com/youtube/v3/search");
  endpoint.searchParams.set("part", "snippet");
  endpoint.searchParams.set("type", "video");
  endpoint.searchParams.set("videoEmbeddable", "true");
  endpoint.searchParams.set("safeSearch", "moderate");
  endpoint.searchParams.set("maxResults", "15");
  endpoint.searchParams.set("q", query);
  endpoint.searchParams.set("key", key);
  const response = await fetch(endpoint, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const error = new Error("search_failed");
    error.status = 502;
    throw error;
  }
  const data = await response.json();
  const videos = [];
  for (const item of data.items || []) {
    const id = item.id?.videoId;
    if (!VIDEO_RE.test(id || "")) continue;
    const snippet = item.snippet || {};
    const title = decodeXml(String(snippet.title || "YouTube"));
    const aspect = /#shorts\b/i.test(title) ? "short" : "wide";
    videos.push({
      platform: "youtube",
      id,
      title,
      caption: title,
      published: snippet.publishedAt || "",
      views: 0,
      aspect,
      topics: [],
      account: {
        platform: "youtube",
        id: snippet.channelId || "",
        name: decodeXml(String(snippet.channelTitle || "YouTube")),
        url: snippet.channelId
          ? `https://www.youtube.com/channel/${snippet.channelId}`
          : "https://www.youtube.com",
      },
      watchUrl:
        aspect === "short"
          ? `https://www.youtube.com/shorts/${id}`
          : `https://www.youtube.com/watch?v=${id}`,
    });
  }
  return { videos };
}

function interleave(a, b) {
  const out = [];
  const seen = new Set();
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    for (const v of [a[i], b[i]]) {
      if (v && !seen.has(v.id)) {
        seen.add(v.id);
        out.push(v);
      }
    }
  }
  return out;
}

async function searchYouTube(query) {
  const key = process.env.YOUTUBE_API_KEY;
  if (key) {
    try {
      const api = await apiSearch(query, key);
      if (api.videos.length) return { ...api, channels: [], source: "api" };
    } catch {
      /* fall through to the key-free path */
    }
  }
  try {
    const [main, shorts, chans] = await Promise.all([
      scrapeSearch(query, FILTERS.videos),
      scrapeSearch(query, FILTERS.shortsLength).catch(() => ({ videos: [], channels: [] })),
      scrapeSearch(query, FILTERS.channels).catch(() => ({ videos: [], channels: [] })),
    ]);
    const known = new Map(catalog.videos.map((v) => [v.id, v]));
    const videos = interleave(shorts.videos, main.videos).map((v) => {
      const hit = known.get(v.id);
      return hit ? { ...v, views: v.views || hit.views, topics: hit.topics } : v;
    });
    const channelsFound = (chans.channels.length ? chans.channels : main.channels).slice(0, 3);
    if (videos.length) return { videos, channels: channelsFound, source: "youtube" };
  } catch {
    /* fall through */
  }
  const fb = await fallbackSearch(query);
  return { ...fb, source: "mirror" };
}

function rateLimited(ip) {
  const now = Date.now();
  const recent = (searchHits.get(ip) || []).filter((stamp) => now - stamp < 60_000);
  if (recent.length >= 40) {
    searchHits.set(ip, recent);
    return true;
  }
  recent.push(now);
  searchHits.set(ip, recent);
  return false;
}

function sendJson(res, status, payload, cacheControl = "no-store") {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...SECURITY,
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": cacheControl,
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function sendText(res, status, message) {
  res.writeHead(status, {
    ...SECURITY,
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(message);
}

function serveStatic(res, pathname) {
  const rel = pathname === "/" ? "/index.html" : pathname;
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep) && file !== PUBLIC_DIR) {
    sendText(res, 403, "Forbidden");
    return;
  }
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) {
      sendText(res, 404, "Not found");
      return;
    }
    const immutable = /\.(?:woff2|png|svg)$/.test(file);
    res.writeHead(200, {
      ...SECURITY,
      "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Cache-Control": immutable ? "public, max-age=604800" : "no-cache",
    });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method !== "GET" && req.method !== "HEAD") {
      sendJson(res, 405, { error: "method_not_allowed" });
      return;
    }
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    let pathname = "/";
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      sendText(res, 400, "Bad request");
      return;
    }

    if (pathname === "/healthz") {
      sendJson(res, 200, { ok: true });
      return;
    }
    if (pathname === "/api/config") {
      sendJson(res, 200, { youtubeSearch: true, keyed: Boolean(process.env.YOUTUBE_API_KEY) });
      return;
    }
    if (pathname === "/api/instagram") {
      const posts = instagramPosts()
        .filter((post) => typeof post.id === "string" && /^[\w-]{5,30}$/.test(post.id))
        .map(normalizeInstagram);
      sendJson(res, 200, { posts }, "public, max-age=300");
      return;
    }
    if (pathname === "/api/youtube") {
      const data = await youtubeCatalog();
      if (!data.videos.length) {
        sendJson(res, 502, { error: "catalog_empty" });
        return;
      }
      const acceptsGzip = /\bgzip\b/.test(req.headers["accept-encoding"] || "") && catalogGzip;
      const headers = { ...SECURITY, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=60" };
      if (acceptsGzip) {
        res.writeHead(200, { ...headers, "Content-Encoding": "gzip", Vary: "Accept-Encoding", "Content-Length": catalogGzip.length });
        res.end(req.method === "HEAD" ? undefined : catalogGzip);
      } else {
        const body = JSON.stringify(data);
        res.writeHead(200, { ...headers, "Content-Length": Buffer.byteLength(body) });
        res.end(req.method === "HEAD" ? undefined : body);
      }
      return;
    }

    const channelMatch = pathname.match(/^\/api\/youtube\/channel\/(UC[\w-]{22})$/);
    if (channelMatch) {
      const known = channels().find((channel) => channel.id === channelMatch[1]);
      const channel = known || { id: channelMatch[1], name: "YouTube", topics: [] };
      const videos = await channelVideos(channel);
      sendJson(res, 200, { videos }, "public, max-age=60");
      return;
    }

    const oembedMatch = pathname.match(/^\/api\/youtube\/oembed\/([\w-]{11})$/);
    if (oembedMatch) {
      try {
        const data = await cached(`yt:oembed:${oembedMatch[1]}`, TTL_MS, () => youtubeOEmbed(oembedMatch[1]));
        sendJson(res, 200, data, "public, max-age=300");
      } catch (error) {
        sendJson(res, error.status || 502, { error: "oembed_failed" });
      }
      return;
    }

    if (pathname === "/api/youtube/search") {
      const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress || "local";
      if (rateLimited(ip)) {
        sendJson(res, 429, { error: "rate_limited" });
        return;
      }
      const query = (url.searchParams.get("q") || "").trim().slice(0, 80);
      if (!query) {
        sendJson(res, 400, { error: "empty_query" });
        return;
      }
      try {
        const data = await cached(`yt:search:${query.toLowerCase()}`, 10 * 60 * 1000, () => searchYouTube(query));
        sendJson(res, 200, data, "private, max-age=60");
      } catch {
        sendJson(res, 502, { error: "search_failed" });
      }
      return;
    }

    if (pathname.startsWith("/api/")) {
      sendJson(res, 404, { error: "not_found" });
      return;
    }
    serveStatic(res, pathname);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) sendJson(res, 500, { error: "server_error" });
  }
});

loadSnapshot();
server.listen(PORT, HOST, () => {
  console.log(`Scrollr listening on http://${HOST}:${PORT} (${catalog.videos.length} videos in snapshot)`);
  setTimeout(refreshCatalog, 8000).unref();
  setInterval(refreshCatalog, 30 * 60 * 1000).unref();
  setTimeout(refreshInstagram, 20000).unref();
  setInterval(refreshInstagram, 6 * 60 * 60 * 1000).unref();
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
