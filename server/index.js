import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseYouTubeFeed, decodeXml } from "./rss.js";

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

async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      try {
        out[index] = { ok: true, value: await fn(items[index]) };
      } catch (error) {
        out[index] = { ok: false, error };
      }
    }
  }
  const workers = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return out;
}

async function fetchText(url, attempt = 0) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "Scrollr/1.0",
      Accept: "application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
    },
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 404) return null;
  if (response.status === 429 && attempt < 1) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return fetchText(url, attempt + 1);
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

function playlistUrl(channelId, prefix) {
  return `https://www.youtube.com/feeds/videos.xml?playlist_id=${prefix}${channelId.slice(2)}`;
}

function toYouTubeVideo(entry, channel) {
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
    watchUrl:
      aspect === "short"
        ? `https://www.youtube.com/shorts/${entry.id}`
        : `https://www.youtube.com/watch?v=${entry.id}`,
  };
}

async function loadChannel(channel) {
  const [shortsXml, longXml] = await Promise.all([
    fetchText(playlistUrl(channel.id, "UUSH")).catch(() => null),
    fetchText(playlistUrl(channel.id, "UULF")).catch(() => null),
  ]);
  let entries = [];
  if (shortsXml) entries.push(...parseYouTubeFeed(shortsXml, "short"));
  if (longXml) entries.push(...parseYouTubeFeed(longXml, "wide"));
  if (!entries.length) {
    const fallback = await fetchText(
      `https://www.youtube.com/feeds/videos.xml?channel_id=${channel.id}`,
    ).catch(() => null);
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
  const shorts = videos.filter((video) => video.aspect === "short").slice(0, 5);
  const wide = videos.filter((video) => video.aspect === "wide").slice(0, 4);
  return [...shorts, ...wide];
}

function channels() {
  return readCatalog("channels.json").channels.filter((channel) => CHANNEL_RE.test(channel.id));
}

async function channelVideos(channel) {
  return cached(`yt:channel:${channel.id}`, TTL_MS, () => loadChannel(channel));
}

let catalogFlight = null;

async function youtubeCatalog() {
  const hit = cache.get("yt:catalog");
  if (hit && hit.expires > Date.now() && hit.value.videos?.length) return hit.value;
  if (catalogFlight) return catalogFlight;
  catalogFlight = (async () => {
    const list = channels();
    const results = await mapPool(list, 6, (channel) => channelVideos(channel));
    const videos = [];
    const seen = new Set();
    let failed = 0;
    for (const result of results) {
      if (!result?.ok) {
        failed += 1;
        continue;
      }
      for (const video of result.value) {
        if (seen.has(video.id)) continue;
        seen.add(video.id);
        videos.push(video);
      }
    }
    const payload = {
      videos,
      channels: list.length,
      failed,
      fetchedAt: new Date().toISOString(),
    };
    if (videos.length) cache.set("yt:catalog", { value: payload, expires: Date.now() + TTL_MS });
    return payload;
  })().finally(() => {
    catalogFlight = null;
  });
  return catalogFlight;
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
    views: 0,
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

async function youtubeSearch(query) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) {
    const error = new Error("search_unavailable");
    error.status = 404;
    throw error;
  }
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

function rateLimited(ip) {
  const now = Date.now();
  const recent = (searchHits.get(ip) || []).filter((stamp) => now - stamp < 60_000);
  if (recent.length >= 20) {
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
      sendJson(res, 200, { youtubeSearch: Boolean(process.env.YOUTUBE_API_KEY) });
      return;
    }
    if (pathname === "/api/instagram") {
      const posts = (readCatalog("instagram.json").posts || [])
        .filter((post) => typeof post.id === "string" && /^[\w-]{5,30}$/.test(post.id))
        .map(normalizeInstagram);
      sendJson(res, 200, { posts }, "public, max-age=300");
      return;
    }
    if (pathname === "/api/youtube") {
      const catalog = await youtubeCatalog();
      sendJson(res, catalog.videos.length ? 200 : 502, catalog, "public, max-age=60");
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
      if (!process.env.YOUTUBE_API_KEY) {
        sendJson(res, 404, { error: "search_unavailable" });
        return;
      }
      const ip = req.socket.remoteAddress || "local";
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
        sendJson(res, 200, await youtubeSearch(query), "private, max-age=60");
      } catch (error) {
        sendJson(res, error.status || 502, { error: "search_failed" });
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

server.listen(PORT, HOST, () => {
  console.log(`Scrollr listening on http://${HOST}:${PORT}`);
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
