// Reads the public profile embed page (instagram.com/<user>/embed/) and returns recent public videos.
const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

export function parseProfileEmbed(html, username) {
  const match = String(html).match(/"contextJSON":"((?:[^"\\]|\\.)*)"/);
  if (!match) return { name: username, posts: [] };
  let data;
  try {
    data = JSON.parse(JSON.parse(`"${match[1]}"`));
  } catch {
    return { name: username, posts: [] };
  }
  const posts = [];
  let fullName = "";
  const seen = new Set();
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    if (typeof node.full_name === "string" && node.full_name && !fullName) fullName = node.full_name;
    if (typeof node.shortcode === "string" && node.is_video === true && /^[\w-]{5,30}$/.test(node.shortcode) && !seen.has(node.shortcode)) {
      seen.add(node.shortcode);
      let caption = "";
      try {
        caption = node.edge_media_to_caption.edges[0].node.text || "";
      } catch {
        /* no caption */
      }
      const ts = Number(node.taken_at_timestamp);
      posts.push({
        id: node.shortcode,
        kind: "reel",
        caption: caption.replace(/\s+/g, " ").trim().slice(0, 140),
        views: Number(node.video_view_count) || 0,
        published: ts ? new Date(ts * 1000).toISOString() : "",
      });
    }
    Object.values(node).forEach(walk);
  };
  walk(data);
  return { name: fullName || username, posts };
}

export async function fetchProfile(username) {
  const response = await fetch(`https://www.instagram.com/${encodeURIComponent(username)}/embed/`, {
    headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return parseProfileEmbed(await response.text(), username);
}
