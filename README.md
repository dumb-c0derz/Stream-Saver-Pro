# Stream Saver Pro v3.0.0

Android-first static PWA for downloading **media you own or are permitted to save**. There is no server, proxy, account, tracking integration or native APK. Source files are organized by responsibility; all transfers and processing take place on the user's device.

## Deploy on GitHub Pages

1. Extract the ZIP. Create a repository (or use your existing repository) and upload **the contents of `stream-saver-project/`**, not just the ZIP or an outer folder. Keep `index.html` at the repository root. Include the hidden `.github` and `.nojekyll` files.
2. Commit to the `main` branch.
3. In the repository, open **Settings → Pages**. Under Build and deployment, set the source to **GitHub Actions**. The included Pages workflow runs the automated tests, then publishes the static website. Alternatively, select **Deploy from a branch → main → / (root)**.
4. Open the GitHub Pages URL on Chrome Android. Use Chrome's **Install app** or the in-app Install button when available. The project uses relative paths and works on a repository subpath.
5. Test the providers from the hosted origin, especially RedshoreMedia. It returned a CORS error from the local file origin in previous tests. No workaround for a provider's access restrictions is built in.

To run a local development server, from this folder run `python3 -m http.server 8080` and open `http://localhost:8080/`. ES modules do not reliably work from a raw `file://` page. A local HTTP address on another device is useful for UI testing, but HTTPS is required for full PWA/file-system/clipboard capabilities.

## Android download design

- One active video by default. The optional two-video mode requires the browser to report at least 8 GB device memory and shares the configured buffer budget. Unknown resource capability falls back to one video. No browser can guarantee accurate available RAM.
- Downloads use ordered, adaptive segment windows and a configurable raw buffer budget. The browser and converter need additional buffer overhead. Oversized windows shrink rather than allowing arbitrary unbounded allocations.
- When origin-private storage is available, recovery mode stages raw segments on disk, saves a checkpoint, then remuxes or copies segments incrementally into the final file. This can temporarily use approximately twice the media size. Turn recovery off to stream directly to disk without raw staging.
- Choose a save location on browsers supporting the File System Access API, or store the output in origin-private storage and use the Save button when ready. Origin-private storage is quota-limited and may be evicted by the browser. The memory-only fallback has a 96 MB safety cap.
- MP4 output is a **fragmented MP4** for HLS; this allows bounded-memory writing and is a valid MP4 container. Some players may have limited seeking. Native fMP4 tracks and compatible MPEG-TS/H.264/AAC can be handled. Other codecs/playlist layouts may require Original format.
- Pause stops new transfer work at safe boundaries (in-flight requests may finish); cancel aborts work. HLS checkpoints can recover from interruption by re-entering a matching authorized source, format and quality. Direct MP4 and jobs without staging must restart after page loss. The app does not guarantee background operation after Android suspends or kills it.
- Wi-Fi-only mode waits when the browser cannot confirm Wi-Fi. Network-change detection is best effort, and already in-flight requests may complete on a changed network.

## Provider compatibility and diagnostics

Supported detection paths: Bunny embed/play, Cloudflare Stream, direct MP4/HLS and generic readable pages containing explicit media references or supported embeds. No remote scripts from video pages are executed. CORS, DRM, authentication limits, expired links, private endpoints, live streams, discontinuities and some HLS layouts can prevent downloads.

HTTP 200 plus a CORS failure cannot be read as an HTTP status by page JavaScript. The diagnostic history therefore records **possible CORS/network** rather than inventing a status. The app has a specific RedshoreMedia diagnostic, but automatic source detection is not confirmed from GitHub Pages. Use provider-approved direct URLs where available.

Failure reports store hostname, category, stage, available status, timestamp, retry count, and browser info; query strings and authorization URLs are not included. Queue links are session-only. The recovery records store a hashed playlist signature and segment counts instead of source tokens. Privacy mode disables new history/diagnostics/checkpoints. Clear local data controls are available.

## Media tools and optional dependencies

- The TS-to-MP4 download worker loads pinned mux.js 6.3.0 from jsDelivr when needed.
- Preview loads hls.js 1.5.18 only on request if native HLS playback is unavailable.
- Local file remux, trim, compatible merge and audio extraction load a pinned single-thread FFmpeg.wasm core 0.12.10 on demand. Local input total is capped at 96 MB because the WASM filesystem is memory-backed. Stream-copy trim is keyframe-dependent; merge requires compatible tracks. Browser-native inspector/thumbnail tools use local files.
- Optional libraries require an internet connection and the CDN to be reachable. The app-only offline cache does not cache media or signed URLs. Native fMP4 downloading does not require mux.js.
- Advanced conversion libraries and Android permissions have not been end-to-end verified in this build environment. Test them on the target phone before relying on them for client production workloads.

## Tests

Run `npm test` (Node 22+). There are no npm runtime dependencies for the static web app. Tests include provider parsing, signed path preservation, CORS classification, adaptive ordered transfers and retry, cancellation, memory safety, native fMP4 compatibility verified with FFprobe, separate video/audio join, and recovery from disk checkpoints. The FFmpeg integration cases skip if FFmpeg/FFprobe are unavailable.

See CHANGELOG.md. This is an integrated first release for device testing, not an assurance of universal provider support.
