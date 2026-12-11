// Resolves YouTube handles -> channel IDs, checks the public RSS feeds, keeps real popular channels.
import fs from "node:fs";
import { parseYouTubeFeed } from "../server/rss.js";
const H = JSON.parse(fs.readFileSync(new URL("./handles.json", import.meta.url)));
const existing = JSON.parse(fs.readFileSync(new URL("../public/content/channels.json", import.meta.url)));
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36";
async function get(u) {
  const r = await fetch(u, { headers: { "User-Agent": UA, "Accept-Language": "en", Cookie: "CONSENT=YES+1; SOCS=CAI" }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) return null; return r.text();
}
const jobs = [];
const seenH = new Set();
for (const [topic, list] of Object.entries(H)) for (const h of list) { const k = h.replace(/\s+/g, ""); if (seenH.has(topic+k)) continue; seenH.add(topic+k); jobs.push({ topic, handle: k }); }
for (const c of existing.channels) jobs.push({ topic: null, known: c });
const byId = new Map();
let i = 0;
async function worker() {
  while (i < jobs.length) {
    const j = jobs[i++];
    try {
      let id, name, topics;
      if (j.known) { id = j.known.id; name = j.known.name; topics = j.known.topics; }
      else {
        const html = await get(`https://www.youtube.com/@${encodeURIComponent(j.handle)}`);
        if (!html) continue;
        id = (html.match(/"externalId":"(UC[\w-]{22})"/) || [])[1];
        name = ((html.match(/og:title" content="([^"]*)"/) || [])[1] || "").replace(/&amp;/g, "&").replace(/&#39;/g, "'");
        topics = [j.topic];
      }
      if (!id) continue;
      if (byId.has(id)) { const e = byId.get(id); for (const t of topics) if (t && !e.topics.includes(t)) e.topics.push(t); continue; }
      const [s, l] = await Promise.all([get(`https://www.youtube.com/feeds/videos.xml?playlist_id=UUSH${id.slice(2)}`), get(`https://www.youtube.com/feeds/videos.xml?playlist_id=UULF${id.slice(2)}`)]);
      const shorts = s ? parseYouTubeFeed(s, "short") : [];
      const wide = l ? parseYouTubeFeed(l, "wide") : [];
      const all = [...shorts, ...wide];
      if (!all.length) { console.error("nofeed", j.handle || name); continue; }
      const views = all.map((v) => v.views).sort((a, b) => a - b);
      const median = views[Math.floor(views.length / 2)] || 0;
      const latest = all.map((v) => Date.parse(v.published)).filter(Boolean).sort((a, b) => b - a)[0] || 0;
      byId.set(id, { id, name, topics: topics.filter(Boolean), median, latest, shorts: shorts.length, wide: wide.length, handle: j.handle, known: Boolean(j.known) });
    } catch (e) { console.error("err", j.handle, e.message); }
  }
}
await Promise.all(Array.from({ length: 8 }, worker));
const out = [...byId.values()];
fs.writeFileSync(new URL("./resolved.json", import.meta.url), JSON.stringify(out, null, 1));
console.log("resolved", out.length);
