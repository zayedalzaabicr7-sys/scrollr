import test from "node:test";
import assert from "node:assert/strict";
import { parseYouTubeFeed, decodeXml } from "../server/rss.js";

const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed>
  <title>Short videos</title>
  <entry>
    <id>yt:video:abcdefghijk</id>
    <yt:videoId>abcdefghijk</yt:videoId>
    <yt:channelId>UCBJycsmduvYEL83R_U4JriQ</yt:channelId>
    <title>Tom &amp; Jerry &#39;s 10Gbps!</title>
    <link rel="alternate" href="https://www.youtube.com/shorts/abcdefghijk"/>
    <author><name>Marques Brownlee</name></author>
    <published>2026-12-09T19:40:07+00:00</published>
    <media:group>
      <media:title>ignored</media:title>
      <media:thumbnail url="https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg" width="480" height="360"/>
      <media:description>A short description</media:description>
      <media:community>
        <media:statistics views="1115359"/>
      </media:community>
    </media:group>
  </entry>
  <entry>
    <yt:videoId>not-an-id</yt:videoId>
    <title>skip me</title>
  </entry>
  <entry>
    <yt:videoId>ZZZZZZZZZZZ</yt:videoId>
    <title>Desk tour &amp; lights</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=ZZZZZZZZZZZ"/>
    <author><name>NASA</name></author>
    <published>2026-01-02T00:00:00+00:00</published>
  </entry>
</feed>`;

test("decodeXml handles the entities YouTube puts in titles", () => {
  assert.equal(decodeXml("Tom &amp; Jerry &#39;s"), "Tom & Jerry 's");
});

test("parseYouTubeFeed keeps shorts, views, and skips bad ids", () => {
  const videos = parseYouTubeFeed(FEED, "wide");
  assert.equal(videos.length, 2);
  assert.deepEqual(videos[0], {
    id: "abcdefghijk",
    title: "Tom & Jerry 's 10Gbps!",
    author: "Marques Brownlee",
    channelId: "UCBJycsmduvYEL83R_U4JriQ",
    published: "2026-12-09T19:40:07+00:00",
    href: "https://www.youtube.com/shorts/abcdefghijk",
    views: 1115359,
    aspect: "short",
  });
  assert.equal(videos[1].id, "ZZZZZZZZZZZ");
  assert.equal(videos[1].aspect, "wide");
  assert.equal(videos[1].title, "Desk tour & lights");
  assert.equal(videos[1].views, 0);
});

test("a shorts playlist marks entries short even without a shorts URL", () => {
  const xml = `<feed><entry><yt:videoId>abcdefghijk</yt:videoId><title>Hi</title><link rel="alternate" href="https://www.youtube.com/watch?v=abcdefghijk"/><author><name>A</name></author></entry></feed>`;
  const videos = parseYouTubeFeed(xml, "short");
  assert.equal(videos[0].aspect, "short");
});
