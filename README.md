# McHub — Desktop Minecraft Server Control Panel

A **100% free, open-source**, high-density dark-mode desktop Minecraft server control panel built with **Electron + React + TypeScript + Tailwind CSS**. No paywalls, no paid tiers, no subscriptions, and no sign-in walls.

## Download

Grab the latest Windows installer (`Mc-Hub-Setup-1.0.0.exe`) or portable executable (`Mc-Hub-1.0.0-portable.exe`) from the [GitHub Releases](https://github.com/Kimi-Nady11/McHub/releases) page.

> **Install tip:** Keep the default installation directory (`%LocalAppData%\Programs\Mc Hub`) or select a separate folder. Do not install into a source code checkout folder.

## Features

- **100% Free & Unlocked Workspace:** All 10 tabs unlocked (`Activity & Chat`, `Scoreboard`, `Player Engagement`, `Player Relationships`, `Access Control`, `Investigate`, `Map`, `modrinth Plugins`, `modrinth Datapacks`, and `World Settings`).
- **Disk-First Profiles (`uni-profile.json`):** Stores each server's authoritative profile at `Documents\Minecraft Servers\<name>\uni-profile.json` (plus any custom scanned folders). Reinstalling or moving the `.exe` never loses servers — use **Scan folder for servers** in the Server Manager anytime.
- **Customizable UI & Moveable Windows:**
  - 5 dark theme presets (`Midnight Slate`, `Obsidian OLED`, `Nether Crimson`, `Deep Ocean`, `Overworld Pine`), custom accent color, density (`Compact` / `Comfortable` / `Spacious`), corner radius, font scale, frosted glass cards, and panel visibility toggles in **Settings → Appearance & UI**.
  - **Docked Grid Mode:** Drag any panel's `Drag` grip badge to reorder or swap panels across rows.
  - **Freeform Moveable Windows Mode:** Toggle **Windows / Floating** in the top bar to freely drag, resize, collapse, maximize, snap to a `12px` grid, and auto-tile every panel — plus every modal dialog is draggable too.
- **Real Mode First & Official JAR Downloader:** Never silently simulates a missing JAR. Blocks launch if the server JAR or `eula.txt` is missing and opens the official **Version Selector & JAR Downloader** (`PaperMC fill v3`, `Purpur`, `Fabric`, and `Vanilla` Mojang API) with checksum verification and explicit EULA acceptance. Opt-in QA simulation actions live under `Actions...` and are clearly badged `TEST / SIMULATED`.
- **Real Java Process Lifecycle & Crash Safety:**
  - Runs `java -version` pre-launch and warns if Java 21+ is missing for modern Minecraft/Paper versions.
  - Pre-launch `server-port` conflict check before spawning Java.
  - Graceful shutdown (`stop\n` → up to 15s wait → `taskkill /T /F` tree kill on Windows).
  - Real descendant `java` process-tree PID tracking with live CPU %, working-set RSS bytes vs. `-Xmx`, and a live Diagnostics readout.
- **Persistent RCON & Real Analytics:**
  - Single persistent TCP RCON socket per server (eliminates 1-second RCON connect/disconnect log spam).
  - Byte-offset `logs/latest.log` tailing with rotation detection, Purpur/Minecraft `26.x` `System chat:` parsing, and disk stat syncing across both `world/players/stats/` (`26.x`) and `world/stats/` (`1.x–1.21.x`).
  - Scoreboard tracks **Playtime**, **Sessions**, **Blocks Mined**, **Blocks Placed**, **Mobs Killed**, **Kills**, **Deaths**, **Advancements**, and **Chat**, with CSV export.
  - Charts start strictly at `sessionStartedAt` with zero pre-seeded historical curves.
- **Built-in Real Terrain World Map:** Pure-Node Anvil `.mca` renderer (supports Minecraft `1.18–26.3`, including all `26.3` block palette formats and Nether roof skipping) with parallel `worker_threads` rendering, biome/depth shading, NW hillshading, live player pins, waypoints, drag-to-pan, and zoom up to `800%`.
- **Atomic Config Writes:** Writes `server.properties`, `ops.json`, `whitelist.json`, `banned-players.json`, `banned-ips.json`, and `uni-profile.json` atomically via `.tmp` + `fsync` + rename (with Windows lock retries).
- **Console Performance & System Tray:**
  - Batched log IPC (`120 ms`) capped in memory at **800 lines** while preserving complete history in `logs/latest.log`.
  - Electron System Tray (`Show Control Panel`, `Stop All Servers`, `Quit`) and close prompt (**Keep running in background** vs. **Gracefully stop servers and quit**) while servers are running.
- **Modrinth Streaming Downloads:** Searches `paper`/`purpur`/`spigot`/`bukkit` plugins as a unified ecosystem, automatically selects the best loader-compatible build (never blindly picking a Fabric build for a Paper/Purpur server), streams with progress & SHA verification, and blocks incompatible loaders.
- **One-Click `.zip` World Backups:** Under **Settings → Storage & Backup**, sends `save-off` and `save-all flush` when running, archives the world into `backups/`, and restores `save-on` afterward.
- **Fast Web Test Mode:** Run `npm run dev:web` for browser UI testing via `WebTestAdapter`, optionally paired with `npm run test:bridge` (`http://127.0.0.1:4195`) for local SSE log tailing and RCON.

## System Requirements

- **OS:** Windows 10 / 11 (64-bit) for the packaged `.exe` releases
- **Java:** **Java 21+** recommended (required for Minecraft `1.20.5+`, `1.21+`, and `26.x`)
- **Memory:** 4 GB+ RAM free (depends on your server's `-Xmx` allocation)
- **Disk:** ~400 MB for the app plus space for server JARs, worlds, and backups

## Build From Source

```bash
git clone https://github.com/Kimi-Nady11/McHub.git
cd McHub
npm install

# Fast browser dev mode
npm run dev:web
# Optional local Node log/RCON test bridge
npm run test:bridge

# Verify Electron syntax & frontend build
npm run check:electron
npm run build

# Package Windows NSIS Setup.exe and Portable.exe into release/
npm run app:build-installer
```

## License

MIT
