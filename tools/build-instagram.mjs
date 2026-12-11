import fs from "node:fs";
import { fetchProfile } from "../server/instagram.js";
const A = JSON.parse(fs.readFileSync(new URL("./ig-accounts.json", import.meta.url)));
const old = JSON.parse(fs.readFileSync(new URL("../public/content/instagram.json", import.meta.url)));
const accounts = new Map();
for (const [topic, list] of Object.entries(A)) for (const u of list) { const k = u.toLowerCase(); if (!accounts.has(k)) accounts.set(k, new Set()); accounts.get(k).add(topic); }
for (const p of old.posts) { const k = p.account.id.toLowerCase(); if (!accounts.has(k)) accounts.set(k, new Set()); for (const t of p.topics || []) accounts.get(k).add(t); }
const names = [...accounts.keys()];
const out = []; const summary = []; let i = 0;
async function worker() {
  while (i < names.length) {
    const u = names[i++];
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const { name, posts } = await fetchProfile(u);
        summary.push(`${u}:${posts.length}`);
        for (const p of posts.slice(0, 12)) out.push({ ...p, topics: [...accounts.get(u)], account: { id: u, name, url: `https://www.instagram.com/${u}/` } });
        break;
      } catch (e) { if (attempt) summary.push(`${u}:ERR(${e.message})`); else await new Promise((r) => setTimeout(r, 1500)); }
    }
    await new Promise((r) => setTimeout(r, 400));
  }
}
await Promise.all(Array.from({ length: 3 }, worker));
// keep previously verified reels too
const have = new Set(out.map((p) => p.id));
for (const p of old.posts) if (!have.has(p.id)) out.push(p);
const uniq = new Set(); for (let i = out.length - 1; i >= 0; i--) { if (uniq.has(out[i].id)) out.splice(i, 1); else uniq.add(out[i].id); }
out.sort((a, b) => String(b.published).localeCompare(String(a.published)));
fs.writeFileSync(new URL("../public/content/instagram.json", import.meta.url), JSON.stringify({ posts: out }, null, 1));
console.log(summary.join(" "));
console.log("reels", out.length, "accounts", new Set(out.map((p) => p.account.id)).size);
