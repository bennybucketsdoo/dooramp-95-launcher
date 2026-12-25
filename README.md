# Dooramp ’95 Launcher • Alpha 6

## Internet rooms

In a compatible game, choose **Online → Host Game** and share the six-character code. Friends can choose **Online → Join Room** in the launcher, on the web or in the standalone game. Keep the hosting game window open. Only share codes with trusted friends because WebRTC connections can reveal your IP address to other players.

The launcher permits the game's local match worker and secure Dooramp signaling at `wss://0.peerjs.com/peerjs`. This applies to online-capable official releases, previews discovered in the owner's project and the verified standalone v2.0 Alpha 3 playtest. Other HTML imports and older games retain their offline policy. Custom relay addresses require the browser game.

Launcher and game updates arrive separately. In a launcher with signed updates, choose **Settings → Check now**, then close and reopen the launcher when the update is ready. Select a compatible game under **Versions**. Enable development builds for an alpha, or import the matching playtest HTML or ZIP.

To test a live room in both directions with Chrome and a temporary launcher profile, run `node tools/verify-rooms.mjs "path/to/Dooramp 95.html"` after compiling. Add `--packaged` to test the unpacked Windows build.

## Open or send the launcher

In **Dooramp 95 Launcher**, double-click **Dooramp '95 Launcher.exe**. This is the small Windows x64 starter. To send it through Discord, attach **Files/dist/Dooramp-95-Launcher-Discord.zip** (about 4.7 MB). Your friend should extract it and run the EXE. Only the starter is in the ZIP.

The first launch needs internet, GitHub access and about 700 MB of free space for setup. It downloads about 277 MB directly from the official Electron release and the original game repository. No GitHub account, Node installation or administrator access is required. The unsigned EXE uses Windows .NET Framework 4.8. Share only with intended players. Windows may show an unknown publisher warning.

Setup checks SHA-256 hashes for Electron, game files and the launcher interface. It restores the three earliest games from embedded game code and the classic cover. Completed files stay in `%LOCALAPPDATA%\Dooramp95\Launcher`. If a download fails, **Retry** reuses verified files. Keep the EXE to launch again, including when offline. Deleting the cache will require a fresh download. Player profiles and settings live separately.

The installed desktop shortcut on the owner PC still opens the full app. **Files** contains the project, local signing keys, branding, build tools and optional signed folder updates. Keep that folder private. The source and signed interface updates are public. The Windows executables are distributed separately.

## Full offline alternatives

- **Files/dist/Dooramp95-Portable-1.0.0-alpha.5.exe** includes all 38 initial games and runs without setup downloads.
- **Files/dist/Dooramp95-Setup-1.0.0-alpha.5.exe** installs the full offline app for the current Windows account.

## Cover art and icon

The launcher reads the selected game's embedded cover directly, including local builds and HTML or ZIP imports. Keep the standalone game’s img element with id="cover" and a base64 PNG, JPEG or WebP src. Earlier games use a new Image assignment. The launcher never executes a game to preview the artwork.

The Brand folder contains the transparent game wordmark at 276 × 130 and 2208 × 1040, the 256 px PNG icon and a multi-size Windows ICO. To regenerate these exports, use `node tools/art.mjs "../../Dooramp live 95" --brand-only`. Run `node --test tools/covers.test.mjs` after compiling to check all embedded covers, menu selections, restart behavior and icon sizes.

## Play

1. Start the launcher. The default is v1.7.1 at 960 × 720, scaled to fit smaller desktops.
2. Choose a game in the dropdown or press **V** to browse Versions. Development builds are visible by default for playtesting. **S** opens Settings and **R** opens release notes.
3. Choose **PLAY**. Use the in-game controls, including **F** to toggle fullscreen. **F11** and **Alt+Enter** are also available. **Alt+F4** or closing the game returns to the launcher.
4. Click the court picture to see another court and team badge. The gallery does not change your game settings.

The launcher remembers the selected game, display preferences and menu sound preference. It saves data in the current Windows user’s Electron profile, including for the portable build. On upgrade the launcher imports the previously selected build’s settings when available, then tries the most recently used game profiles. It shares only dooramp95.settings.v1, saved as game-settings.json in the launcher profile. Before play, the selected game receives those preferences. Older games ignore unsupported options. Separate storage partitions keep season saves and other progress with their original game builds.

**Remove** takes a version out of the playable list and retains the offline payload and profile. **Install** restores access. **Settings → Reset shared game settings** resets game options for all versions on their next launch. Season saves and launcher display preferences stay intact. **Show file** locates the selected file. A portable build extracts bundled files into a temporary folder while running.

**Import HTML or ZIP** accepts a trusted standalone HTML file or the official play and website ZIP packages. Use the playable package when sharing. A recognized game selects its existing entry. Other imports appear in Experimental with a short hash ID. Never run unknown HTML. Imported builds remain sandboxed. Only the recognized playtest above has access to Internet rooms when imported directly.

## Automatic build discovery on the owner PC

The Windows account used to develop the game has a local owner profile. On startup it scans the game repository, Play, Release and each immediate release folder. The scan repeats every 10 seconds while the launcher is idle and when it regains focus. Use **Settings → Check now** for an immediate scan. The same screen shows GitHub check status. GitHub checks run on startup and every five minutes while the launcher is idle. After an offline period, the next successful check catches up.

The launcher reads Git tags and branch heads using a separate bare mirror in the user profile. It uses Git for Windows and the existing Git Credential Manager login for bennybucketsdoo. The checks leave the game checkout untouched. It loads playable HTML from the tagged commit or branch tip. A commit with source only still needs a standalone game build.

**Versions → Show development builds** reveals alphas, betas and Experimental. Untagged builds also appear at the top of the dropdown with short content hashes. The launcher keeps different builds with the same version number and ignores duplicate copies. Giving a local build a new tag preserves its existing game profile. Deliberately removed versions stay removed. The home page highlights the latest named release visible under your filter. Click the yellow version in What's New to select it. Updating the list leaves your last selection alone.

Only the owner PC has `%APPDATA%\\dooramp-95-launcher\\owner.json`. Its fields are `project` (absolute path to the game checkout) and `github` (true or false). Move this file out of the profile with the launcher closed to turn off both sources. To change computers, recreate it with the correct local path, install Git for Windows in its default folder and sign in to Git Credential Manager as bennybucketsdoo. Never distribute your user profile.

## Automatic game updates for players

Send the starter ZIP once. Initial setup restores 36 tags through v1.8.0-beta.1 and the Summit and jersey variants. Earlier launchers need this one-time replacement to enable launcher updates and shared settings. The optional installer works the same way.

At startup and every five minutes while idle, a player copy checks the public tags of [bennybucketsdoo/dooramp-95](https://github.com/bennybucketsdoo/dooramp-95/tags). Choose **Settings → Check now** to check immediately. Stable, alpha, beta and playtest tags are eligible. **Show development builds** controls visibility. The launcher keeps your current selection and previous versions, including removal preferences. Choose the new version when you want to play it. Offline modes work without a connection.

For each release, push a new tag such as `v1.8.0-alpha.1` or `v1.8.0` to the original game repository. Include a self-contained `Play/Dooramp 95.html` or `Release/Dooramp 95.html` and optionally `docs/Update log.txt` at that commit. The launcher reads GitHub's tag list, checks the commit and file tree, downloads the exact file from that commit over HTTPS and verifies its length and Git blob ID. It records a SHA-256 digest for offline play. Reusing a tag never replaces an installed game. A formal GitHub Release or an online owner PC is unnecessary. Branch-only builds stay out of the player auto-updater.

The game repository, its branches, tags and history are public. Keep personal material and credentials out of all commits. The launcher project is also public. The updater trusts the game repository and GitHub over HTTPS. Game and interface updates never install a Windows executable. If GitHub is unavailable or rate-limited, installed games still work and the next check retries. No GitHub credential is included.

## Launcher updates

Alpha 5 and later check this repository's `updates/latest.json` at startup, every 15 minutes while idle and through **Settings → Check now**. Compatible updates download in the background. Reopen the launcher when the Settings screen says an update is ready. The launcher verifies the signed manifest, archive size and SHA-256 digest before staging an interface archive in the Windows profile. At startup it verifies that archive again. A failed first startup falls back on the next open. Internet access is optional after initial setup.

The installed app, full portable build and small starter use the same launcher profile. Alpha 4 and earlier need a new starter once. Changes to Electron, the bootstrap loader or Windows starter require redistributing a compatible starter. Keep the Windows binaries out of this repository.

## Optional signed folder updates

**Refresh Games.cmd** refreshes the next bundle and signs the local **Private Updates** folder. It reads your game tags using a separate Git cache. To transfer builds without internet, copy that folder to the other computer. Choose **Settings → Choose folder** and select the folder containing the HTML files, `manifest.json` and `manifest.sig`. **Remove folder** disconnects that folder. Automatic GitHub checks continue. Keep the signing key and owner profile on your own PC.

**Owner key backup** — Preserve the game key `.cache/publisher.pem` and the separate launcher key `.cache/launcher-signing.pem` in a separate encrypted backup. It is intentionally excluded from Git and all distributions. Existing launchers trust that key's public counterpart. Losing the private key would require a new launcher release to change trust. Avoid clearing the entire .cache folder. A clean checkout can build the launcher without the key.

## Build and distribute a launcher update

Use Windows x64, .NET Framework 4.8, Git, Node.js 24 with npm and a local checkout. Run these commands from Files. The bundled releases and artwork are already in Git.

```powershell
npm ci
npm run build
node --test tools/shared.test.mjs tools/library.test.mjs tools/sync.test.mjs tools/online.test.mjs tools/covers.test.mjs
node tools/preferences.test.mjs
node tools/test.mjs --all
npm run dist
node tools/test.mjs --packaged --all
Get-FileHash -Algorithm SHA256 -Path dist/*.exe
```

The postdist step compiles the starter and replaces the top-level EXE. Run npm run postdist to regenerate the small EXE and Discord ZIP from an existing build. Run node tools/test.mjs --starter --all after first launch to check the downloaded runtime. The offline-entry script switches the top-level file to the full portable build if needed.

Before building a new release, bump the version with `npm version --no-git-tag-version 1.0.0-alpha.7` or your intended version. Test the packaged app. The release owner can then run `npm run launcher-release` to sign the app archive and `node --test tools/launcher-updates.test.mjs` to verify it. Review the files and commit the new `updates/launcher-VERSION.asar` and `updates/latest.json` together with the matching source on main. Use a fresh version for every change. Pushing only the source does not activate an update. Never commit the local keys, build cache, profile or Windows installers.

For local game integration without GitHub, use `node tools/bundle.mjs "../../Dooramp live 95"`, then `node tools/publish.mjs "Private Updates"` on the owner PC. A release catalog records version ID, channel, date, changelog, filename, byte length, SHA-256 and commit. A detached Ed25519 signature covers the exact catalog bytes. The publisher refuses missing historical entries and changed files. Each new standalone release needs its own ID. Bundling refreshes the next installer; rebuilding is optional for existing testers connected to the feed.

The historical tool reads tagged blobs and uses isolated git archives and original build scripts for playtest-1, v1.0.0 and v1.1.0. Run `npm run bundle -- "../../Dooramp live 95" --rebuild` to verify those rebuilds with the original lockfiles. The first archive has 24 tagged games and an additional Alpha 3 Summit build from eb395ac. The untagged 7186311 HTML matches the rebuilt v1.1.0. Release dates use commit dates. The original playtest starts directly in a match.

If artwork changes, `node tools/art.mjs "../../Dooramp live 95"` exports original branding, badges and court previews using the game's installed development dependencies and a local Chrome installation. This is an optional development step. Launching games never requires an external browser.

## Owner test checklist

Check the physical controller layout, two-player local mode, sound, a multi-monitor setup, Windows scaling, and an install on a second PC before wider distribution. Current builds are designed for offline games. A future networked version needs a reviewed connection policy.
