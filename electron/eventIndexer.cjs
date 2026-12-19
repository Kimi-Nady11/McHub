'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { atomicWriteJson, safeReadJson, ensureDir } = require('./atomicFs.cjs');

const INDEX_VERSION = 2;
const MAX_EVENTS = 4000;
const MAX_SESSIONS = 1500;

const DEATH_KEYWORDS = [
  'was slain by',
  'was shot by',
  'was blown up by',
  'was killed by',
  'fell from a high place',
  'hit the ground too hard',
  'drowned',
  'burned to death',
  'went up in flames',
  'tried to swim in lava',
  'suffocated in a wall',
  'starved to death',
  'fell out of the world',
  'withered away',
  'froze to death',
  'experienced kinetic energy',
  'was impaled by',
  'was pricked to death',
  'was squashed by',
  'discovered the floor was lava',
  'was struck by lightning',
  'was pummeled by',
  'died',
];

function makeEventId(prefix = 'evt') {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

function normalizeDimension(rawDim) {
  const d = String(rawDim || '').toLowerCase();
  if (d.includes('nether') || d === 'dim-1' || d === '-1') return 'nether';
  if (d.includes('end') || d === 'dim1' || d === '1') return 'the_end';
  return 'overworld';
}

function createEmptyIndex() {
  return {
    version: INDEX_VERSION,
    offset: 0,
    inode: null,
    lastUpdatedAt: null,
    lastTps: null,
    lastMspt: null,
    pendingUuids: {},
    events: [],
    players: {},
    playerPositions: {}, // name -> { name, dimension, x, y, z, updatedAt }
    sessions: [],
    tpsHistory: [],
    onlineHistory: [],
  };
}

function getIndexPath(serverDir) {
  return path.join(serverDir, '.mchub', 'activity-index.json');
}

function parseLogLineMeta(rawLine, fallbackTs = Date.now()) {
  const line = String(rawLine || '').replace(/\r$/, '');
  if (!line) return null;

  let ts = fallbackTs;
  let level = 'INFO';
  let source = 'Server';
  let message = line;

  // Format A: [HH:MM:SS] [Server thread/INFO]: message  OR  [HH:MM:SS][INFO]message
  let m = line.match(/^\[(\d{2}):(\d{2}):(\d{2})\]\s*\[([^\]/]+)(?:\/([A-Z]+))?\]:?\s*(.*)$/);
  if (m) {
    const d = new Date(fallbackTs);
    d.setHours(Number(m[1]), Number(m[2]), Number(m[3]), 0);
    ts = d.getTime();
    if (!m[5] && /^(TRACE|DEBUG|INFO|WARN|ERROR|FATAL)$/i.test(m[4])) {
      level = m[4].toUpperCase();
      source = 'Server';
    } else {
      source = m[4].trim();
      level = (m[5] || 'INFO').toUpperCase();
    }
    message = m[6];
  } else {
    // Format B: [HH:MM:SS INFO]: message  (Paper/Purpur 26.x default console output)
    m = line.match(/^\[(\d{2}):(\d{2}):(\d{2})\s+([A-Z]+)\]:?\s*(.*)$/);
    if (m) {
      const d = new Date(fallbackTs);
      d.setHours(Number(m[1]), Number(m[2]), Number(m[3]), 0);
      ts = d.getTime();
      level = m[4].toUpperCase();
      message = m[5];
    } else {
      // Format C: 2026-12-19T01:51:20.569Z ServerMain WARN message (Log4j stderr)
      m = line.match(/^(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\s+(\S+)\s+(TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\s+(.*)$/);
      if (m) {
        const parsed = Date.parse(m[1]);
        if (Number.isFinite(parsed)) ts = parsed;
        source = m[2];
        level = m[3].toUpperCase();
        message = m[4];
      } else {
        // Format D: [YYYY-MM-DD HH:MM:SS INFO] message
        m = line.match(/^\[(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})\s+([A-Z]+)\]\s*(.*)$/);
        if (m) {
          const parsed = Date.parse(`${m[1]}T${m[2]}`);
          if (Number.isFinite(parsed)) ts = parsed;
          level = m[3].toUpperCase();
          message = m[4];
        }
      }
    }
  }

  return { raw: line, ts, level, source, message };
}

/**
 * Strip Paper/Purpur 26.x console prefixes like "System chat: " or "[Not Secure] ".
 */
function stripSystemChatPrefix(msg) {
  return String(msg || '')
    .replace(/^System chat:\s*/i, '')
    .replace(/^\[Not Secure\]\s*/i, '')
    .trim();
}

/**
 * Scan explored Minecraft region (.mca) files across Overworld, Nether, and The End.
 * Handles both classic Bukkit/Paper folders (world_nether/DIM-1/region) and
 * modern Minecraft 26.x dimension paths (world/dimensions/minecraft/the_nether/region).
 */
function listWorldRegions(serverDir, worldName = 'world') {
  const candidates = {
    overworld: [
      path.join(serverDir, worldName, 'region'),
      path.join(serverDir, worldName, 'dimensions', 'minecraft', 'overworld', 'region'),
    ],
    nether: [
      path.join(serverDir, `${worldName}_nether`, 'DIM-1', 'region'),
      path.join(serverDir, worldName, 'DIM-1', 'region'),
      path.join(serverDir, worldName, 'dimensions', 'minecraft', 'the_nether', 'region'),
    ],
    the_end: [
      path.join(serverDir, `${worldName}_the_end`, 'DIM1', 'region'),
      path.join(serverDir, worldName, 'DIM1', 'region'),
      path.join(serverDir, worldName, 'dimensions', 'minecraft', 'the_end', 'region'),
    ],
  };

  const result = { overworld: [], nether: [], the_end: [] };
  for (const [dim, dirs] of Object.entries(candidates)) {
    const seen = new Set();
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue;
      try {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          if (!ent.isFile()) continue;
          const m = ent.name.match(/^r\.(-?\d+)\.(-?\d+)\.mca$/);
          if (!m) continue;
          const key = `${m[1]},${m[2]}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const full = path.join(dir, ent.name);
          let sizeBytes = 0;
          try { sizeBytes = fs.statSync(full).size; } catch { /* ignore */ }
          if (sizeBytes > 0) {
            result[dim].push({ rx: Number(m[1]), rz: Number(m[2]), sizeBytes });
          }
        }
      } catch { /* ignore */ }
    }
  }
  return result;
}

/**
 * Determine whether a `minecraft:used` stat entry represents placing a block
 * (filters out tools, weapons, armor, food, buckets, potions, books, projectiles, etc.).
 */
const NON_PLACEABLE_EXACT = new Set([
  'bow', 'crossbow', 'trident', 'shield', 'fishing_rod', 'carrot_on_a_stick',
  'warped_fungus_on_a_stick', 'flint_and_steel', 'shears', 'spyglass', 'brush',
  'mace', 'elytra', 'firework_rocket', 'ender_pearl', 'ender_eye', 'snowball',
  'egg', 'wind_charge', 'experience_bottle', 'splash_potion', 'lingering_potion',
  'potion', 'honey_bottle', 'milk_bucket', 'water_bucket', 'lava_bucket',
  'bucket', 'cod_bucket', 'salmon_bucket', 'pufferfish_bucket', 'tropical_fish_bucket',
  'axolotl_bucket', 'tadpole_bucket', 'bread', 'apple', 'golden_apple',
  'enchanted_golden_apple', 'carrot', 'golden_carrot', 'potato', 'baked_potato',
  'poisonous_potato', 'beetroot', 'melon_slice', 'sweet_berries', 'glow_berries',
  'chorus_fruit', 'cookie', 'pumpkin_pie', 'mushroom_stew', 'rabbit_stew',
  'beetroot_soup', 'suspicious_stew', 'beef', 'cooked_beef', 'porkchop',
  'cooked_porkchop', 'chicken', 'cooked_chicken', 'mutton', 'cooked_mutton',
  'rabbit', 'cooked_rabbit', 'cod', 'cooked_cod', 'salmon', 'cooked_salmon',
  'tropical_fish', 'pufferfish', 'dried_kelp', 'rotten_flesh', 'spider_eye',
  'bone_meal', 'writable_book', 'written_book', 'book', 'filled_map', 'map',
  'compass', 'recovery_compass', 'lead', 'name_tag', 'saddle', 'totem_of_undying',
  'goat_horn', 'music_disc', 'debug_stick', 'knowledge_book', 'ominous_bottle',
]);

function isLikelyPlacedBlock(itemKey) {
  const short = String(itemKey || '').replace(/^minecraft:/, '');
  if (!short || NON_PLACEABLE_EXACT.has(short)) return false;
  if (
    short.endsWith('_pickaxe') || short.endsWith('_axe') || short.endsWith('_shovel')
    || short.endsWith('_hoe') || short.endsWith('_sword') || short.endsWith('_helmet')
    || short.endsWith('_chestplate') || short.endsWith('_leggings') || short.endsWith('_boots')
    || short.endsWith('_bucket') || short.endsWith('_boat') || short.endsWith('_raft')
    || short.endsWith('_minecart') || short.endsWith('_spawn_egg') || short.endsWith('_dye')
    || short.endsWith('_potion') || short.endsWith('_soup') || short.endsWith('_stew')
    || short.endsWith('_horse_armor') || short.endsWith('_bundle') || short.endsWith('_spear')
  ) {
    return false;
  }
  return true;
}

/**
 * Read authoritative Minecraft disk stats across BOTH:
 * - Minecraft 26.x layout: <world>/players/stats/<uuid>.json & <world>/players/advancements/<uuid>.json
 * - Legacy 1.x–1.21.x layout: <world>/stats/<uuid>.json & <world>/advancements/<uuid>.json
 */
function readDiskPlayerStats(serverDir, worldName = 'world') {
  const uuidToName = new Map();
  const usercache = safeReadJson(path.join(serverDir, 'usercache.json'), []);
  if (Array.isArray(usercache)) {
    for (const entry of usercache) {
      if (entry?.uuid && entry?.name) uuidToName.set(String(entry.uuid).toLowerCase(), String(entry.name));
    }
  }

  const statsDirs = [
    path.join(serverDir, worldName, 'players', 'stats'),
    path.join(serverDir, worldName, 'stats'),
  ];
  const advDirs = [
    path.join(serverDir, worldName, 'players', 'advancements'),
    path.join(serverDir, worldName, 'advancements'),
  ];
  const out = new Map(); // playerName -> stats

  const getOrCreate = (name, uuid) => {
    if (!out.has(name)) {
      out.set(name, {
        name,
        uuid,
        playtimeMs: 0,
        leaveCount: 0,
        deaths: 0,
        advancements: 0,
        blocksMined: 0,
        blocksPlaced: 0,
        mobKills: 0,
        playerKills: 0,
      });
    }
    return out.get(name);
  };

  for (const statsDir of statsDirs) {
    if (!fs.existsSync(statsDir)) continue;
    try {
      for (const file of fs.readdirSync(statsDir)) {
        if (!file.endsWith('.json')) continue;
        const uuid = file.slice(0, -5).toLowerCase();
        const name = uuidToName.get(uuid);
        if (!name) continue;
        const data = safeReadJson(path.join(statsDir, file), null);
        const allStats = data?.stats || {};
        const custom = allStats['minecraft:custom'] || {};
        const minedObj = allStats['minecraft:mined'] || {};
        const usedObj = allStats['minecraft:used'] || {};

        let minedSum = 0;
        for (const v of Object.values(minedObj)) minedSum += Number(v) || 0;
        let placedSum = 0;
        for (const [k, v] of Object.entries(usedObj)) {
          if (isLikelyPlacedBlock(k)) placedSum += Number(v) || 0;
        }

        const playTicks = Number(custom['minecraft:play_time'] ?? custom['minecraft:play_one_minute'] ?? 0);
        const leaveCount = Number(custom['minecraft:leave_game'] ?? 0);
        const deaths = Number(custom['minecraft:deaths'] ?? 0);
        const mobKills = Number(custom['minecraft:mob_kills'] ?? 0);
        const playerKills = Number(custom['minecraft:player_kills'] ?? 0);

        const rec = getOrCreate(name, uuid);
        rec.playtimeMs = Math.max(rec.playtimeMs, playTicks * 50);
        rec.leaveCount = Math.max(rec.leaveCount, leaveCount);
        rec.deaths = Math.max(rec.deaths, deaths);
        rec.blocksMined = Math.max(rec.blocksMined, minedSum);
        rec.blocksPlaced = Math.max(rec.blocksPlaced, placedSum);
        rec.mobKills = Math.max(rec.mobKills, mobKills);
        rec.playerKills = Math.max(rec.playerKills, playerKills);
      }
    } catch { /* ignore */ }
  }

  for (const advDir of advDirs) {
    if (!fs.existsSync(advDir)) continue;
    try {
      for (const file of fs.readdirSync(advDir)) {
        if (!file.endsWith('.json')) continue;
        const uuid = file.slice(0, -5).toLowerCase();
        const name = uuidToName.get(uuid);
        if (!name) continue;
        const data = safeReadJson(path.join(advDir, file), null);
        if (!data || typeof data !== 'object') continue;
        let doneCount = 0;
        for (const [key, val] of Object.entries(data)) {
          if (key === 'DataVersion' || key.startsWith('minecraft:recipes/')) continue;
          if (val && typeof val === 'object' && val.done === true) doneCount += 1;
        }
        const rec = getOrCreate(name, uuid);
        rec.advancements = Math.max(rec.advancements, doneCount);
      }
    } catch { /* ignore */ }
  }

  return out;
}

class LogEventIndexer {
  constructor() {
    this.cache = new Map(); // serverDir -> { index, dirty, saveTimer, dedupSet, dedupOrder }
  }

  _getEntry(serverDir) {
    const key = path.resolve(serverDir);
    if (this.cache.has(key)) return this.cache.get(key);
    const loaded = safeReadJson(getIndexPath(key), null);
    // Upgrade older v1 indexes (before Purpur 26.x "System chat:" parsing fix) by re-reading logs/latest.log from offset 0
    const index = loaded && loaded.version === INDEX_VERSION
      ? { ...createEmptyIndex(), ...loaded }
      : createEmptyIndex();
    const entry = {
      index,
      dirty: !loaded || loaded.version !== INDEX_VERSION,
      saveTimer: null,
      dedupSet: new Set(),
      dedupOrder: [],
    };
    this.cache.set(key, entry);
    return entry;
  }

  loadIndex(serverDir) {
    return this._getEntry(serverDir).index;
  }

  _isDuplicate(serverDir, dedupKey) {
    const entry = this._getEntry(serverDir);
    if (entry.dedupSet.has(dedupKey)) return true;
    entry.dedupSet.add(dedupKey);
    entry.dedupOrder.push(dedupKey);
    if (entry.dedupOrder.length > 500) {
      const oldest = entry.dedupOrder.shift();
      entry.dedupSet.delete(oldest);
    }
    return false;
  }

  scheduleSave(serverDir) {
    const key = path.resolve(serverDir);
    const entry = this._getEntry(key);
    entry.dirty = true;
    if (entry.saveTimer) return;
    entry.saveTimer = setTimeout(() => {
      entry.saveTimer = null;
      this.flushSync(key);
    }, 1000);
  }

  flushSync(serverDir) {
    const key = path.resolve(serverDir);
    const entry = this.cache.get(key);
    if (!entry || !entry.dirty) return;
    try {
      ensureDir(path.join(key, '.mchub'));
      atomicWriteJson(getIndexPath(key), entry.index);
      entry.dirty = false;
    } catch { /* retry next cycle */ }
  }

  ensurePlayer(index, name, ts) {
    if (!index.players[name]) {
      index.players[name] = {
        name,
        uuid: index.pendingUuids[name] || null,
        firstSeen: ts,
        lastSeen: ts,
        totalPlaytimeMs: 0,
        sessions: 0,
        joins: 0,
        leaves: 0,
        chatCount: 0,
        advancements: 0,
        deaths: 0,
        commands: 0,
        online: false,
        currentSessionStart: null,
      };
    } else if (!index.players[name].uuid && index.pendingUuids[name]) {
      index.players[name].uuid = index.pendingUuids[name];
    }
    return index.players[name];
  }

  updatePlayerPosition(serverDir, name, dimension, x, y, z, ts = Date.now(), persist = true) {
    const index = this.loadIndex(serverDir);
    if (!name || !Number.isFinite(Number(x)) || !Number.isFinite(Number(z))) return;
    if (!index.playerPositions) index.playerPositions = {};
    index.playerPositions[name] = {
      name,
      dimension: normalizeDimension(dimension),
      x: Number(Number(x).toFixed(1)),
      y: Number.isFinite(Number(y)) ? Number(Number(y).toFixed(1)) : 64,
      z: Number(Number(z).toFixed(1)),
      updatedAt: ts,
    };
    if (persist) this.scheduleSave(serverDir);
  }

  pushEvent(index, event) {
    index.events.push({
      id: makeEventId('evt'),
      simulated: false,
      ...event,
    });
    if (index.events.length > MAX_EVENTS) {
      index.events.splice(0, index.events.length - MAX_EVENTS);
    }
  }

  recordOnlineCount(index, ts) {
    const online = Object.values(index.players).filter((p) => p.online).length;
    index.onlineHistory.push({ ts, online });
    if (index.onlineHistory.length > 5000) {
      index.onlineHistory.splice(0, index.onlineHistory.length - 5000);
    }
  }

  ingestLine(serverDir, rawLine, fallbackTs = Date.now(), persist = true) {
    const meta = parseLogLineMeta(rawLine, fallbackTs);
    if (!meta) return null;
    const index = this.loadIndex(serverDir);
    const { ts, level, source } = meta;
    const message = meta.message;
    const cleanMsg = stripSystemChatPrefix(message);
    let emittedEvent = null;

    // UUID capture (User Authenticator line)
    const uuidMatch = cleanMsg.match(/^UUID of player ([A-Za-z0-9_]{1,32}) is ([0-9a-f-]{36})$/i);
    if (uuidMatch) {
      index.pendingUuids[uuidMatch[1]] = uuidMatch[2];
      if (index.players[uuidMatch[1]]) index.players[uuidMatch[1]].uuid = uuidMatch[2];
      if (persist) this.scheduleSave(serverDir);
      return null;
    }

    // Live login coordinates (e.g., PlayerName[/203.0.113.10:50000] logged in with entity id 28 at ([minecraft:overworld]-0.5, 70.0, -2.5))
    const loginMatch = cleanMsg.match(/^([A-Za-z0-9_]{1,32})\[\/[^\]]+\]\s+logged in with entity id \d+ at \(\[([^\]]+)\](-?[\d.]+),\s*(-?[\d.]+),\s*(-?[\d.]+)\)/i);
    if (loginMatch) {
      const pName = loginMatch[1];
      this.updatePlayerPosition(serverDir, pName, loginMatch[2], loginMatch[3], loginMatch[4], loginMatch[5], ts, persist);
      const p = this.ensurePlayer(index, pName, ts);
      p.lastSeen = ts;
      if (!p.online) {
        p.online = true;
        p.sessions += 1;
        p.joins += 1;
        p.currentSessionStart = ts;
        this.recordOnlineCount(index, ts);
      }
      if (persist) this.scheduleSave(serverDir);
      return null;
    }

    // TPS capture (Paper/Purpur /tps output)
    const tpsMatch = cleanMsg.match(/TPS from last 1m, 5m, 15m:\s*\*?([\d.]+)/i);
    if (tpsMatch) {
      const tps = Math.min(20, Number(tpsMatch[1]));
      if (Number.isFinite(tps)) {
        index.lastTps = tps;
        index.tpsHistory.push({ ts, tps });
        if (index.tpsHistory.length > 3000) index.tpsHistory.splice(0, index.tpsHistory.length - 3000);
        if (persist) this.scheduleSave(serverDir);
      }
    }

    // Join (supports both "Player joined the game" and "System chat: Player joined the game")
    let m = cleanMsg.match(/^([A-Za-z0-9_]{1,32}) joined the game$/);
    if (m) {
      const dedupKey = `join|${m[1]}|${Math.floor(ts / 3000)}`;
      if (this._isDuplicate(serverDir, dedupKey)) return null;
      const p = this.ensurePlayer(index, m[1], ts);
      p.lastSeen = ts;
      if (!p.online) {
        p.online = true;
        p.sessions += 1;
        p.joins += 1;
        p.currentSessionStart = ts;
      }
      emittedEvent = { ts, type: 'join', player: m[1], message: `${m[1]} joined the game`, level: 'INFO' };
      this.pushEvent(index, emittedEvent);
      this.recordOnlineCount(index, ts);
      index.lastUpdatedAt = ts;
      if (persist) this.scheduleSave(serverDir);
      return emittedEvent;
    }

    // Leave
    m = cleanMsg.match(/^([A-Za-z0-9_]{1,32}) left the game$/);
    if (m) {
      const dedupKey = `leave|${m[1]}|${Math.floor(ts / 3000)}`;
      if (this._isDuplicate(serverDir, dedupKey)) return null;
      const p = this.ensurePlayer(index, m[1], ts);
      p.lastSeen = ts;
      p.leaves += 1;
      if (p.online && p.currentSessionStart) {
        const dur = Math.max(0, ts - p.currentSessionStart);
        p.totalPlaytimeMs += dur;
        index.sessions.push({
          player: m[1],
          startAt: p.currentSessionStart,
          endAt: ts,
          durationMs: dur,
        });
        if (index.sessions.length > MAX_SESSIONS) {
          index.sessions.splice(0, index.sessions.length - MAX_SESSIONS);
        }
      }
      p.online = false;
      p.currentSessionStart = null;
      emittedEvent = { ts, type: 'leave', player: m[1], message: `${m[1]} left the game`, level: 'INFO' };
      this.pushEvent(index, emittedEvent);
      this.recordOnlineCount(index, ts);
      index.lastUpdatedAt = ts;
      if (persist) this.scheduleSave(serverDir);
      return emittedEvent;
    }

    // Chat
    m = cleanMsg.match(/^<([A-Za-z0-9_]{1,32})>\s+(.+)$/);
    if (m) {
      const dedupKey = `chat|${m[1]}|${m[2]}|${Math.floor(ts / 3000)}`;
      if (this._isDuplicate(serverDir, dedupKey)) return null;
      const p = this.ensurePlayer(index, m[1], ts);
      p.lastSeen = ts;
      p.chatCount += 1;
      emittedEvent = { ts, type: 'chat', player: m[1], message: m[2], level: 'INFO' };
      this.pushEvent(index, emittedEvent);
      index.lastUpdatedAt = ts;
      if (persist) this.scheduleSave(serverDir);
      return emittedEvent;
    }

    // Advancement / Challenge / Goal
    m = cleanMsg.match(/^([A-Za-z0-9_]{1,32}) has (?:made the advancement|completed the challenge|reached the goal) \[(.+)\]$/);
    if (m) {
      const dedupKey = `adv|${m[1]}|${m[2]}|${Math.floor(ts / 3000)}`;
      if (this._isDuplicate(serverDir, dedupKey)) return null;
      const p = this.ensurePlayer(index, m[1], ts);
      p.lastSeen = ts;
      p.advancements += 1;
      emittedEvent = { ts, type: 'advancement', player: m[1], message: cleanMsg, level: 'INFO' };
      this.pushEvent(index, emittedEvent);
      index.lastUpdatedAt = ts;
      if (persist) this.scheduleSave(serverDir);
      return emittedEvent;
    }

    // Issued server command (audit)
    m = cleanMsg.match(/^([A-Za-z0-9_]{1,32}) issued server command:\s*(.+)$/);
    if (m) {
      const dedupKey = `cmd|${m[1]}|${m[2]}|${Math.floor(ts / 3000)}`;
      if (this._isDuplicate(serverDir, dedupKey)) return null;
      const p = this.ensurePlayer(index, m[1], ts);
      p.lastSeen = ts;
      p.commands += 1;
      emittedEvent = { ts, type: 'command', player: m[1], message: m[2], level: 'INFO', source };
      this.pushEvent(index, emittedEvent);
      index.lastUpdatedAt = ts;
      if (persist) this.scheduleSave(serverDir);
      return emittedEvent;
    }

    // Server ready
    if (/^Done \([\d.]+s\)! For help, type "help"/.test(cleanMsg)) {
      const dedupKey = `done|${Math.floor(ts / 5000)}`;
      if (this._isDuplicate(serverDir, dedupKey)) return null;
      emittedEvent = { ts, type: 'server', message: cleanMsg, level: 'INFO', source };
      this.pushEvent(index, emittedEvent);
      index.lastUpdatedAt = ts;
      if (persist) this.scheduleSave(serverDir);
      return emittedEvent;
    }

    // Deaths (supports System chat prefix + known or online players)
    const deathPrefix = cleanMsg.match(/^([A-Za-z0-9_]{1,32})\s+(.+)$/);
    if (
      deathPrefix
      && !deathPrefix[1].startsWith('Thread')
      && DEATH_KEYWORDS.some((kw) => deathPrefix[2].toLowerCase().includes(kw))
      && (index.players[deathPrefix[1]] || /^System chat:/i.test(message))
    ) {
      const playerName = deathPrefix[1];
      const dedupKey = `death|${playerName}|${cleanMsg}|${Math.floor(ts / 3000)}`;
      if (this._isDuplicate(serverDir, dedupKey)) return null;
      const p = this.ensurePlayer(index, playerName, ts);
      p.deaths += 1;
      p.lastSeen = ts;
      emittedEvent = { ts, type: 'death', player: playerName, message: cleanMsg, level: 'INFO' };
      this.pushEvent(index, emittedEvent);
      index.lastUpdatedAt = ts;
      if (persist) this.scheduleSave(serverDir);
      return emittedEvent;
    }

    // Warnings / Errors (skip harmless RCON noise)
    if (
      (level === 'WARN' || level === 'ERROR' || level === 'FATAL' || cleanMsg.includes("Can't keep up!"))
      && !/Advanced terminal features are not available/i.test(cleanMsg)
    ) {
      const dedupKey = `lvl|${level}|${cleanMsg.slice(0, 80)}|${Math.floor(ts / 3000)}`;
      if (this._isDuplicate(serverDir, dedupKey)) return null;
      emittedEvent = { ts, type: level === 'WARN' ? 'warn' : 'error', message: cleanMsg, level, source };
      this.pushEvent(index, emittedEvent);
      index.lastUpdatedAt = ts;
      if (persist) this.scheduleSave(serverDir);
      return emittedEvent;
    }

    return null;
  }

  readNewLogLines(serverDir) {
    const logPath = path.join(serverDir, 'logs', 'latest.log');
    if (!fs.existsSync(logPath)) return { lines: [], events: [], rotated: false, exists: false };

    const index = this.loadIndex(serverDir);
    let stat;
    try {
      stat = fs.statSync(logPath);
    } catch {
      return { lines: [], events: [], rotated: false, exists: false };
    }

    let rotated = false;
    const currentInode = Number(stat.ino || 0);
    if (index.inode !== null && index.inode !== currentInode) {
      index.offset = 0;
      rotated = true;
    } else if (stat.size < index.offset) {
      index.offset = 0;
      rotated = true;
    }
    index.inode = currentInode;

    if (stat.size === index.offset) {
      return { lines: [], events: [], rotated, exists: true };
    }

    const maxReadBytes = 512 * 1024;
    let startOffset = index.offset;
    if (stat.size - startOffset > maxReadBytes) {
      startOffset = stat.size - maxReadBytes;
    }

    const bytesToRead = stat.size - startOffset;
    const buf = Buffer.alloc(bytesToRead);
    let fd;
    try {
      fd = fs.openSync(logPath, 'r');
      fs.readSync(fd, buf, 0, bytesToRead, startOffset);
    } catch {
      return { lines: [], events: [], rotated, exists: true };
    } finally {
      if (fd !== undefined) {
        try { fs.closeSync(fd); } catch { /* ignore */ }
      }
    }

    const lastNewline = buf.lastIndexOf(0x0a);
    if (lastNewline < 0) return { lines: [], events: [], rotated, exists: true };

    const completeText = buf.subarray(0, lastNewline).toString('utf8');
    index.offset = startOffset + lastNewline + 1;

    const lines = completeText.split(/\r?\n/).filter((l) => l.length > 0);
    const events = [];
    for (const line of lines) {
      const ev = this.ingestLine(serverDir, line, stat.mtimeMs || Date.now(), false);
      if (ev) events.push(ev);
    }
    this.scheduleSave(serverDir);
    return { lines, events, rotated, exists: true };
  }

  readTailLines(serverDir, maxLines = 800) {
    const logPath = path.join(serverDir, 'logs', 'latest.log');
    if (!fs.existsSync(logPath)) return [];
    try {
      const stat = fs.statSync(logPath);
      const readSize = Math.min(stat.size, 512 * 1024);
      const start = stat.size - readSize;
      const buf = Buffer.alloc(readSize);
      const fd = fs.openSync(logPath, 'r');
      try {
        fs.readSync(fd, buf, 0, readSize, start);
      } finally {
        fs.closeSync(fd);
      }
      return buf.toString('utf8').split(/\r?\n/).filter(Boolean).slice(-maxLines);
    } catch {
      return [];
    }
  }

  markAllPlayersOffline(serverDir, ts = Date.now()) {
    const index = this.loadIndex(serverDir);
    let changed = false;
    for (const p of Object.values(index.players)) {
      if (p.online) {
        if (p.currentSessionStart) {
          const dur = Math.max(0, ts - p.currentSessionStart);
          p.totalPlaytimeMs += dur;
          index.sessions.push({
            player: p.name,
            startAt: p.currentSessionStart,
            endAt: ts,
            durationMs: dur,
          });
        }
        p.online = false;
        p.currentSessionStart = null;
        p.lastSeen = ts;
        changed = true;
      }
    }
    if (changed) {
      this.recordOnlineCount(index, ts);
      this.scheduleSave(serverDir);
    }
  }

  getAnalyticsSnapshot(serverDir, worldName = 'world', onlineNames = null) {
    // Catch up logs/latest.log cleanly whenever analytics is requested
    this.readNewLogLines(serverDir);

    const index = this.loadIndex(serverDir);
    const now = Date.now();
    const diskStats = readDiskPlayerStats(serverDir, worldName);
    const onlineSet = Array.isArray(onlineNames) ? new Set(onlineNames) : null;

    // Ensure every player from disk stats or currently online list appears
    const mergedPlayers = new Map();
    for (const [name, p] of Object.entries(index.players)) {
      mergedPlayers.set(name, { ...p });
    }
    for (const [name, ds] of diskStats.entries()) {
      if (!mergedPlayers.has(name)) {
        mergedPlayers.set(name, {
          name,
          uuid: ds.uuid,
          firstSeen: now,
          lastSeen: now,
          totalPlaytimeMs: ds.playtimeMs,
          sessions: ds.leaveCount,
          joins: ds.leaveCount,
          leaves: ds.leaveCount,
          chatCount: 0,
          advancements: ds.advancements,
          deaths: ds.deaths,
          commands: 0,
          online: false,
          currentSessionStart: null,
        });
      }
    }
    if (onlineSet) {
      for (const name of onlineSet) {
        if (!mergedPlayers.has(name)) {
          mergedPlayers.set(name, {
            name,
            uuid: index.pendingUuids[name] || null,
            firstSeen: now,
            lastSeen: now,
            totalPlaytimeMs: 0,
            sessions: 1,
            joins: 1,
            leaves: 0,
            chatCount: 0,
            advancements: 0,
            deaths: 0,
            commands: 0,
            online: true,
            currentSessionStart: now,
          });
        }
      }
    }

    const playersList = Array.from(mergedPlayers.values()).map((p) => {
      const ds = diskStats.get(p.name);
      const isOnline = onlineSet ? onlineSet.has(p.name) : Boolean(p.online);
      const activeMs = isOnline && p.currentSessionStart ? Math.max(0, now - p.currentSessionStart) : 0;
      const loggedPlaytimeMs = (p.totalPlaytimeMs || 0) + activeMs;
      const totalMs = Math.max(loggedPlaytimeMs, ds?.playtimeMs || 0);
      const totalSessions = Math.max(
        p.sessions || 0,
        (ds?.leaveCount || 0) + (isOnline ? 1 : 0),
        isOnline ? 1 : 0,
      );
      return {
        ...p,
        online: isOnline,
        uuid: p.uuid || ds?.uuid || null,
        totalPlaytimeMs: totalMs,
        playtimeMinutes: Math.round(totalMs / 60000),
        sessions: totalSessions,
        advancements: Math.max(p.advancements || 0, ds?.advancements || 0),
        deaths: Math.max(p.deaths || 0, ds?.deaths || 0),
        blocksMined: ds?.blocksMined || 0,
        blocksPlaced: ds?.blocksPlaced || 0,
        mobKills: ds?.mobKills || 0,
        playerKills: ds?.playerKills || 0,
      };
    });

    // Build combined sessions (completed + currently active)
    const allSessions = [...index.sessions];
    for (const p of playersList) {
      if (p.online && p.currentSessionStart) {
        allSessions.push({
          player: p.name,
          startAt: p.currentSessionStart,
          endAt: now,
          durationMs: Math.max(0, now - p.currentSessionStart),
          active: true,
        });
      }
    }

    // 24-hour activity heatmap strictly from real events
    const hourlyActivity = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
    for (const ev of index.events) {
      if (ev.type === 'join' || ev.type === 'chat' || ev.type === 'advancement' || ev.type === 'death') {
        const h = new Date(ev.ts).getHours();
        if (h >= 0 && h < 24) hourlyActivity[h].count += 1;
      }
    }

    // Co-play relationships strictly from overlapping sessions
    const pairMap = new Map();
    for (let i = 0; i < allSessions.length; i++) {
      const a = allSessions[i];
      for (let j = i + 1; j < allSessions.length; j++) {
        const b = allSessions[j];
        if (a.player === b.player) continue;
        const overlapStart = Math.max(a.startAt, b.startAt);
        const overlapEnd = Math.min(a.endAt, b.endAt);
        if (overlapEnd > overlapStart) {
          const [p1, p2] = [a.player, b.player].sort();
          const key = `${p1}::${p2}`;
          const prev = pairMap.get(key) || { source: p1, target: p2, overlapMinutes: 0, encounters: 0 };
          prev.overlapMinutes += (overlapEnd - overlapStart) / 60000;
          prev.encounters += 1;
          pairMap.set(key, prev);
        }
      }
    }

    const relationships = Array.from(pairMap.values()).map((r) => ({
      ...r,
      overlapMinutes: Math.round(r.overlapMinutes * 10) / 10,
    }));

    return {
      lastUpdatedAt: index.lastUpdatedAt,
      lastTps: index.lastTps,
      lastMspt: index.lastMspt,
      events: index.events.slice(-600),
      players: playersList,
      playerPositions: Object.values(index.playerPositions || {}),
      sessions: allSessions.slice(-200),
      hourlyActivity,
      relationships,
      onlineHistory: index.onlineHistory.slice(-1000),
      tpsHistory: index.tpsHistory.slice(-1000),
    };
  }
}

module.exports = {
  LogEventIndexer,
  parseLogLineMeta,
  listWorldRegions,
  readDiskPlayerStats,
  normalizeDimension,
};
