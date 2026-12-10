const VIDEO_ID = /^[\w-]{11}$/;

export function decodeXml(value) {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function plainText(value) {
  return decodeXml(value).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function tag(block, name) {
  const re = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`);
  const match = block.match(re);
  return match ? match[1].trim() : "";
}

function attr(block, element, name) {
  const re = new RegExp(`<${element}\\b[^>]*\\s${name}="([^"]*)"`, "i");
  const match = block.match(re);
  return match ? match[1] : "";
}

/**
 * Parse a YouTube Atom channel or playlist feed.
 * `preset` is "short" or "wide" when the playlist itself tells us the shape.
 * A /shorts/ link in the entry always wins.
 */
export function parseYouTubeFeed(xml, preset = "wide") {
  if (!xml || !xml.includes("<entry")) return [];
  const videos = [];
  const parts = xml.split("<entry>").slice(1);
  for (const part of parts) {
    const block = part.split("</entry>")[0];
    const id = plainText(tag(block, "yt:videoId"));
    if (!VIDEO_ID.test(id)) continue;
    const href = decodeXml(attr(block, "link", "href"));
    const fromShorts = href.includes("/shorts/");
    const aspect = preset === "short" || fromShorts ? "short" : "wide";
    const views = Number(attr(block, "media:statistics", "views"));
    videos.push({
      id,
      title: plainText(tag(block, "title")),
      author: plainText(tag(block, "name")),
      channelId: plainText(tag(block, "yt:channelId")),
      published: plainText(tag(block, "published")),
      href,
      views: Number.isFinite(views) ? views : 0,
      aspect,
    });
  }
  return videos;
}
