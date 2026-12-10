/**
 * A small pool of official YouTube IFrame API players.
 * Only the slides near the one on screen keep a player. The rest stay posters.
 */
export function createPlayerPool() {
  const players = new Map();
  let activeKey = null;
  let muted = true;
  let apiPromise = null;

  function loadApi() {
    if (window.YT?.Player) return Promise.resolve();
    if (apiPromise) return apiPromise;
    apiPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("youtube_api_timeout")), 12000);
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (typeof previous === "function") previous();
        clearTimeout(timer);
        resolve();
      };
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onerror = () => {
        clearTimeout(timer);
        apiPromise = null;
        reject(new Error("youtube_api_failed"));
      };
      document.head.appendChild(script);
    });
    return apiPromise;
  }

  function applyMute(player) {
    if (!player?.mute) return;
    try {
      if (muted) {
        player.mute();
        player.setVolume(0);
      } else {
        player.unMute();
        player.setVolume(100);
      }
    } catch {
      /* The player can reject calls before the first ready event. */
    }
  }

  function command(player, method) {
    try {
      player?.[method]?.();
    } catch {
      /* Ignore players that were destroyed mid-swipe. */
    }
  }

  async function ensure(job) {
    const existing = players.get(job.key);
    if (existing) return existing;
    await loadApi();
    if (!job.slot?.isConnected) return null;
    const raced = players.get(job.key);
    if (raced) return raced;
    const holder = document.createElement("div");
    holder.id = `ytp-${Math.random().toString(36).slice(2, 10)}`;
    job.slot.replaceChildren(holder);
    const rec = { player: null, ready: false, videoId: job.videoId };
    players.set(job.key, rec);
    rec.player = new window.YT.Player(holder.id, {
      width: "100%",
      height: "100%",
      videoId: job.videoId,
      playerVars: {
        autoplay: 0,
        mute: 1,
        controls: 0,
        rel: 0,
        modestbranding: 1,
        playsinline: 1,
        fs: 0,
        iv_load_policy: 3,
        disablekb: 1,
        origin: window.location.origin,
        enablejsapi: 1,
      },
      events: {
        onReady: () => {
          rec.ready = true;
          applyMute(rec.player);
          if (job.key === activeKey) command(rec.player, "playVideo");
          else command(rec.player, "pauseVideo");
        },
        onError: (event) => job.onError?.(job.key, event?.data),
        onStateChange: (event) => {
          if (event.data === 0 && job.key === activeKey) {
            try {
              rec.player.seekTo(0);
              rec.player.playVideo();
            } catch {
              /* Loop is best-effort. A finished video can still be swiped away. */
            }
          }
          job.onState?.(job.key, event.data);
        },
      },
    });
    return rec;
  }

  return {
    setMuted(next) {
      muted = Boolean(next);
      for (const rec of players.values()) applyMute(rec.player);
    },
    pauseAll() {
      activeKey = null;
      for (const rec of players.values()) command(rec.player, "pauseVideo");
    },
    release(key) {
      const rec = players.get(key);
      if (!rec) return;
      try {
        rec.player?.destroy();
      } catch {
        /* Already gone. */
      }
      players.delete(key);
    },
    destroyAll() {
      for (const key of [...players.keys()]) this.release(key);
      activeKey = null;
    },
    sync(jobs) {
      const active = jobs.find((job) => job.active);
      activeKey = active?.key || null;
      const keep = new Set(jobs.map((job) => job.key));
      for (const key of [...players.keys()]) {
        if (!keep.has(key)) this.release(key);
      }
      for (const job of jobs) {
        ensure(job)
          .then((rec) => {
            if (!rec?.ready || !players.has(job.key)) return;
            applyMute(rec.player);
            if (job.key === activeKey) command(rec.player, "playVideo");
            else command(rec.player, "pauseVideo");
          })
          .catch((error) => job.onError?.(job.key, error));
      }
    },
  };
}
