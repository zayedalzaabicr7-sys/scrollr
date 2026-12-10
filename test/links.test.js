import test from "node:test";
import assert from "node:assert/strict";
import { parseShareUrl, videoKey } from "../public/js/links.js";

test("parses YouTube watch, shorts, share, and embed URLs", () => {
  assert.deepEqual(parseShareUrl("https://www.youtube.com/watch?v=abcdefghijk"), {
    platform: "youtube",
    id: "abcdefghijk",
    aspect: "wide",
    kind: "video",
  });
  assert.equal(parseShareUrl("https://youtu.be/abcdefghijk").id, "abcdefghijk");
  assert.equal(parseShareUrl("https://www.youtube.com/shorts/abcdefghijk").aspect, "short");
  assert.equal(parseShareUrl("https://m.youtube.com/embed/abcdefghijk").id, "abcdefghijk");
  assert.equal(parseShareUrl("youtube.com/watch?v=abcdefghijk&t=12").platform, "youtube");
});

test("parses Instagram reel and post URLs, including the username", () => {
  assert.deepEqual(parseShareUrl("https://www.instagram.com/nasa/reel/C9dP4atJFYh/"), {
    platform: "instagram",
    id: "C9dP4atJFYh",
    kind: "reel",
    aspect: "short",
    accountId: "nasa",
  });
  assert.equal(parseShareUrl("https://instagram.com/p/C9dP4atJFYh/").kind, "p");
  assert.equal(parseShareUrl("https://www.instagram.com/reel/DDNLev2q-dO/").id, "DDNLev2q-dO");
  assert.equal(parseShareUrl("https://www.instagram.com/reel/DDNLev2q-dO/").accountId, "");
});

test("rejects unrelated links", () => {
  assert.equal(parseShareUrl(""), null);
  assert.equal(parseShareUrl("https://example.com/watch?v=abcdefghijk"), null);
  assert.equal(parseShareUrl("not a url"), null);
  assert.equal(parseShareUrl("https://www.youtube.com/watch?v=short"), null);
});

test("videoKey is stable per platform and id", () => {
  assert.equal(videoKey({ platform: "youtube", id: "abcdefghijk" }), "youtube:abcdefghijk");
});
