# Scrollr

Scrollr is a mobile-first, full-screen video feed. You swipe one real video at a time. YouTube plays through the official IFrame Player API. Instagram plays through the official `/embed` player. Scrollr never downloads or rehosts video files.

The server only proxies public YouTube channel feeds (Atom/RSS), optional YouTube Data API search, and YouTube oEmbed. Instagram posts are a curated list of public reel URLs plus anything you paste locally.

## Run locally

```bash
npm install
npm test
npm start
```

Open http://localhost:3000 on your phone, or in desktop Safari with a narrow window. The app listens on `0.0.0.0` and `PORT` (default `3000`).

Optional search: copy `.env.example` to `.env` and set `YOUTUBE_API_KEY`. The key stays on the server. Without it, the search button stays hidden and the rest of the feed still works.

## Use it

- **For You** shuffles YouTube and Instagram once per visit.
- **Instagram** and **YouTube** are platform feeds. Topic chips filter both.
- Tap a video to unmute YouTube. Double-tap to like. Likes and saves stay in `localStorage` on this device.
- The avatar opens that creator’s videos. **View on YouTube / Instagram** leaves Scrollr for the real profile.
- **Add a link** accepts a YouTube or Instagram URL and keeps it on this device.
- Share uses the system share sheet, or copies the official video URL.
- On iPhone or iPad Safari: Share → Add to Home Screen. Scrollr is a PWA.

## Add creators

YouTube channels live in `public/content/channels.json`:

```json
{ "id": "UC______________________", "name": "Display name", "topics": ["tech"] }
```

`id` is the `UC…` channel id (24 characters). Topics: `funny`, `sports`, `cars`, `food`, `gaming`, `dubai`, `tech`.

The server reads each channel’s official Shorts playlist and long-form playlist:

- Shorts: `https://www.youtube.com/feeds/videos.xml?playlist_id=UUSH…`
- Videos: `https://www.youtube.com/feeds/videos.xml?playlist_id=UULF…`

Instagram lives in `public/content/instagram.json`. Use a public reel or post URL, not a downloaded file:

```json
{
  "id": "SHORTCODE",
  "kind": "reel",
  "caption": "Short public caption",
  "topics": ["dubai"],
  "account": {
    "id": "visit.dubai",
    "name": "Visit Dubai",
    "url": "https://www.instagram.com/visit.dubai/"
  }
}
```

`kind` is `reel` or `p`. Scrollr embeds `https://www.instagram.com/{reel|p}/{id}/embed`.

## Deploy on Render’s free plan

This project includes `render.yaml` for a **free** web service (`plan: free`, 0.1 CPU / 512 MB, Oregon). Free web services spin down after about 15 minutes of inactivity. The first request after that wakes them up. There is no database and no paid add-on.

Render deploys from GitHub, GitLab, or Bitbucket, not from this machine by itself.

1. Push this repo to GitHub (a public or private repo is fine).
2. Merge this project onto the `main` branch. `render.yaml` watches `main`.
3. Open `https://dashboard.render.com/blueprint/new?repo=https://github.com/YOU/scrollr` (use your repo’s HTTPS URL).
4. Apply the Blueprint. Leave `YOUTUBE_API_KEY` empty, or paste a YouTube Data API key if you want search.
5. When the deploy is live, open the `onrender.com` URL. `/healthz` should return `{"ok":true}`.

You can also create a **Web Service** by hand: runtime Node, build `npm ci`, start `npm start`, plan **Free**, health check path `/healthz`.

## Limits

- YouTube autoplays muted. Sound starts after a tap, which is what mobile browsers allow.
- Instagram’s embed is a cross-origin page. Scrollr can show it and unload it when you swipe away, but it cannot press Instagram’s own mute button. Some public reels still ask you to log in; that screen is Instagram’s, and Scrollr skips embeds that fail to load.
- The YouTube catalog is the latest uploads from the channels in `channels.json`, cached about 10 minutes. It is not an endless firehose of the entire site.
- Search appears only when `YOUTUBE_API_KEY` is set.
- Likes, saves, and pasted links stay on the device. They are not accounts.

Outfit and Syne are used under the SIL Open Font License. See `public/fonts/OFL-outfit.txt` and `public/fonts/OFL-syne.txt`.
