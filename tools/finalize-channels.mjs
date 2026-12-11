import fs from "node:fs";
const r = JSON.parse(fs.readFileSync(new URL("./resolved.json", import.meta.url)));
const bad = /아담|Jean-Marc|Onur|M abdallah|Swimming Pool|Spida|Softboy|Kids Diana|Cocomelon|Vlad and Niki|SciShow Kids|Huawei$|Rhett|FULL SEND/i;
const gulf = /Emirates|Etihad|Khalid Al Ameri|Fazza|Dubai|Abu Dhabi|AboFlah|Sama|Supercar Blondie|دبي|الإمارات/i;
const out = [];
for (const c of r) {
  if (bad.test(c.name)) continue;
  const arabicTopic = c.topics.includes("arabic");
  const isGulf = gulf.test(c.name);
  const min = arabicTopic ? 8000 : 100000;
  if (!(c.known || c.median >= min || isGulf)) continue;
  let topics = [...new Set(c.topics.map((t) => (t === "satisfying" ? "science" : t)))];
  if (isGulf && !topics.includes("dubai")) topics.push("dubai");
  if (/Khalid Al Ameri|AboFlah|Fazza|Sama|Dubai/i.test(c.name) && !topics.includes("arabic")) topics.push("arabic");
  if (/Mark Rober|NileRed|Stuff Made|BackyardScientist|Zack D|Slow Mo/i.test(c.name) && !topics.includes("science")) topics.push("science");
  out.push({ id: c.id, name: c.name, topics });
}
out.sort((a, b) => a.name.localeCompare(b.name));
fs.writeFileSync(new URL("../public/content/channels.json", import.meta.url), JSON.stringify({ channels: out }, null, 1));
const by = {}; for (const c of out) for (const t of c.topics) by[t] = (by[t] || 0) + 1;
console.log(out.length, by);
