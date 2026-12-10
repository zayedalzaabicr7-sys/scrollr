const YOUTUBE_ID = /^[\w-]{11}$/;
const INSTAGRAM_ID = /^[\w-]{5,30}$/;

export function videoKey(video) {
  return `${video.platform}:${video.id}`;
}

export function isYouTubeId(id) {
  return typeof id === "string" && YOUTUBE_ID.test(id);
}

export function isInstagramId(id) {
  return typeof id === "string" && INSTAGRAM_ID.test(id);
}

function youtubeResult(id, aspect) {
  return {
    platform: "youtube",
    id,
    aspect: aspect === "short" ? "short" : "wide",
    kind: aspect === "short" ? "short" : "video",
  };
}

/**
 * Turn a pasted YouTube or Instagram URL into a playable reference.
 * Returns null when the link is not one of those official watch/reel URLs.
 */
export function parseShareUrl(input) {
  const raw = String(input || "").trim();
  if (!raw) return null;
  let url;
  try {
    url = new URL(raw.includes("://") ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "").replace(/^m\./, "");

  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0];
    return isYouTubeId(id) ? youtubeResult(id, "wide") : null;
  }

  if (host === "youtube.com" || host === "youtube-nocookie.com" || host === "music.youtube.com") {
    const queryId = url.searchParams.get("v");
    if (isYouTubeId(queryId)) return youtubeResult(queryId, "wide");
    const parts = url.pathname.split("/").filter(Boolean);
    const markers = new Set(["shorts", "embed", "live", "v"]);
    const index = parts.findIndex((part) => markers.has(part));
    const id = index >= 0 ? parts[index + 1] : "";
    if (!isYouTubeId(id)) return null;
    return youtubeResult(id, parts[index] === "shorts" ? "short" : "wide");
  }

  if (host === "instagram.com") {
    const parts = url.pathname.split("/").filter(Boolean);
    const markers = new Set(["reel", "p", "tv"]);
    const index = parts.findIndex((part) => markers.has(part));
    const id = index >= 0 ? parts[index + 1] : "";
    if (!isInstagramId(id)) return null;
    const username = index > 0 && !markers.has(parts[index - 1]) ? parts[index - 1] : "";
    const kind = parts[index] === "p" ? "p" : "reel";
    return {
      platform: "instagram",
      id,
      kind,
      aspect: "short",
      accountId: /^[A-Za-z0-9._]{1,30}$/.test(username) ? username : "",
    };
  }

  return null;
}
