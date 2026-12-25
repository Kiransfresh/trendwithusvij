# The yt-dlp worker

`media-worker/worker.py` uses the official [yt-dlp](https://github.com/yt-dlp/yt-dlp) to find the file behind a public page, on services that offer their files for download.

## What works where

Checked with real links on 25 December 2026.

| Service | Result | How |
| --- | --- | --- |
| Internet Archive | Download | yt-dlp |
| media.ccc.de | Download | yt-dlp |
| PeerTube (servers listed in the administration) | Download, when the creator allows it | yt-dlp and the server's own download setting |
| Wikimedia Commons, Google Drive, Dropbox, cloud storage, direct file links | Download | without yt-dlp |
| YouTube, Instagram, Facebook, LinkedIn, X | Preview only | official player |
| TikTok, Netflix, Spotify | Recognised only | |

yt-dlp has readers for YouTube, Instagram, Facebook, LinkedIn, X and TikTok too. They are **not used**: those services do not permit downloading that way. The list of permitted services is in the worker itself (`SITES`), so neither a setting nor a changed request can add them.

## How a link becomes a file

1. The API or the queue worker sees that the page belongs to a permitted service that is switched on.
2. It asks the yt-dlp worker over a signed request (HMAC-SHA256, valid for one minute), reachable only inside the container.
3. The worker checks that the extractor works, and reads the page in a separate short process: 40 seconds at most, two at a time, no server secrets, and no connection to private addresses. It answers with one plain file, or with the exact reason why there is none.
4. The existing BullMQ worker fetches that file itself. Size limits, private-address checks on every redirect, real progress, cancelling, retries and object storage are the same as for any other link. A download counts as completed only after the whole file has arrived, its type has been checked and it is stored.

The file streams straight into storage, so there are no temporary files to clean up. Streams that would have to be joined (HLS, DASH) and protected files are refused.

## Railway

The root `Dockerfile` installs yt-dlp, and `infrastructure/railway/start.mjs` runs the worker inside both services and starts it again if it ends. No new service or variable is needed. Optional variables: `MEDIA_WORKER=off`, `MEDIA_WORKER_CONCURRENCY` (2), `MEDIA_WORKER_PORT` (4320).

Its log lines are JSON with `"service":"media-worker"`. They hold the service, host, time and result, never the full link. Administration → Platforms shows the version and whether each reader works; each service can be switched off or limited there. Add a PeerTube server by adding its address to the PeerTube platform.

**Hostinger** has no Python for this, so there these pages are refused with a clear message. Direct file links work.

## Development

```
pip install --no-deps --require-hashes -r media-worker/requirements.txt      # Python 3.11 or newer
cd media-worker && python -m unittest
MEDIA_WORKER_SECRET=<32 characters> python worker.py
```

Set `MEDIA_WORKER_URL=http://127.0.0.1:4320` and the same `MEDIA_WORKER_SECRET` for the backend. To update yt-dlp, change the version and checksum in `requirements.txt`. If a service stops working, that is the first thing to try.
