import test from "node:test";
import assert from "node:assert/strict";
import { baseScore, rankPool, forYouPage } from "../public/js/rank.js";

const now = Date.parse("2026-12-11T00:00:00Z");
const v = (id, views, daysAgo, extra = {}) => ({
  platform: "youtube", id, views, published: new Date(now - daysAgo * 86400000).toISOString(),
  topics: [], account: { platform: "youtube", id: `acc${id}` }, ...extra,
});

test("more watched and fresher scores higher", () => {
  assert.ok(baseScore(v("aaaaaaaaaaa", 5_000_000, 3), now) > baseScore(v("bbbbbbbbbbb", 5_000, 3), now));
  assert.ok(baseScore(v("aaaaaaaaaaa", 1_000_000, 1), now) > baseScore(v("bbbbbbbbbbb", 1_000_000, 400), now));
});

test("taste lifts liked topics and seen items sink", () => {
  const a = v("aaaaaaaaaaa", 100_000, 5, { topics: ["cars"] });
  const b = v("bbbbbbbbbbb", 120_000, 5, { topics: ["music"] });
  const taste = { topics: { cars: 10 }, accounts: {}, n: 20 };
  const out = rankPool([b, a], { taste, seed: 1, now });
  assert.equal(out[0].id, a.id);
  const seen = new Set(["youtube:aaaaaaaaaaa"]);
  const out2 = rankPool([a, b], { seed: 1, now, seen, mode: "trending" });
  assert.equal(out2[0].id, b.id);
});

test("no account repeats back to back and instagram is blended in", () => {
  const yt = Array.from({ length: 30 }, (_, i) => v(`yyyyyyyyy${String(i).padStart(2, "0")}`, 1e6 - i, 2, { account: { platform: "youtube", id: `c${i % 3}` } }));
  const ig = Array.from({ length: 10 }, (_, i) => ({ platform: "instagram", id: `ig${i}xxxx`, views: 0, topics: [], account: { platform: "instagram", id: `u${i}` } }));
  const page = forYouPage(yt, ig, { seed: 3, now, limit: 20 });
  assert.equal(page.length, 20);
  assert.ok(page.some((x) => x.platform === "instagram"));
  for (let i = 1; i < page.length; i += 1) assert.notEqual(page[i].account.id, page[i - 1].account.id);
});
