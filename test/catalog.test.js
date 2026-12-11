import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const topics = new Set(["funny", "sports", "cars", "food", "gaming", "dubai", "tech", "science", "music", "arabic", "viral"]);

test("YouTube channels are real ids with known topics", () => {
  const { channels } = JSON.parse(fs.readFileSync(path.join(root, "public/content/channels.json"), "utf8"));
  const ids = new Set();
  assert.ok(channels.length >= 80);
  for (const channel of channels) {
    assert.match(channel.id, /^UC[\w-]{22}$/);
    assert.equal(ids.has(channel.id), false);
    ids.add(channel.id);
    assert.ok(channel.name);
    for (const topic of channel.topics) assert.ok(topics.has(topic), topic);
  }
  const names = channels.map((channel) => channel.name);
  for (const expected of ["NASA", "Visit Dubai", "Emirates", "Marques Brownlee", "NBA"]) {
    assert.ok(names.includes(expected), expected);
  }
});

test("Instagram starter posts point at public reel URLs", () => {
  const { posts } = JSON.parse(fs.readFileSync(path.join(root, "public/content/instagram.json"), "utf8"));
  const ids = new Set();
  assert.ok(posts.length >= 500);
  for (const post of posts) {
    assert.match(post.id, /^[\w-]{5,30}$/);
    assert.equal(ids.has(post.id), false);
    ids.add(post.id);
    assert.ok(post.kind === "reel" || post.kind === "p");
    assert.match(post.account.id, /^[A-Za-z0-9._]{1,30}$/);
    assert.match(post.account.url, /^https:\/\/www\.instagram\.com\/[A-Za-z0-9._]+\/$/);
    for (const topic of post.topics) assert.ok(topics.has(topic), topic);
  }
});
