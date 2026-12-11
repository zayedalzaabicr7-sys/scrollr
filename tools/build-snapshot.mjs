import fs from "node:fs";
import { buildYouTubeCatalog } from "../server/catalog.js";
const channels = JSON.parse(fs.readFileSync(new URL("../public/content/channels.json", import.meta.url))).channels;
const t = Date.now();
const catalog = await buildYouTubeCatalog(channels, { concurrency: 10 });
fs.writeFileSync(new URL("../server/snapshot.json", import.meta.url), JSON.stringify(catalog));
console.log("videos", catalog.videos.length, "channels", catalog.channels, "failed", catalog.failed, "trending", catalog.trending, "ms", Date.now() - t,
  "shorts", catalog.videos.filter(v=>v.aspect==="short").length);
