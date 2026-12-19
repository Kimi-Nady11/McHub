'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { ensureDir } = require('./atomicFs.cjs');

const TILE_SIZE = 512; // 32x32 chunks * 16x16 blocks
const MAP_CACHE_DIR_NAME = 'map-cache-v2';

// Precomputed CRC32 table for fast pure-Node PNG encoding
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.allocUnsafe(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const crc = Buffer.allocUnsafe(4);
  const combined = Buffer.concat([tag, data]);
  crc.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crc]);
}

function encodeRgbaPng(rgba, width = TILE_SIZE, height = TILE_SIZE) {
  const stride = width * 4;
  const raw = Buffer.allocUnsafe(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const rowOut = y * (stride + 1);
    raw[rowOut] = 0;
    rgba.copy(raw, rowOut + 1, y * stride, y * stride + stride);
  }
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  // Deflate level 1 is ~3x faster than level 3 with very compact pixel-art output
  const idat = zlib.deflateSync(raw, { level: 1 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Fast big-endian chunk NBT reader tuned specifically for surface rendering.
 * - Skips starlight light arrays, entities, heightmaps, and block properties.
 * - Stores TAG_Long_Array as raw paired Uint32 (hi, lo) — zero BigInt allocations!
 */
function parseChunkSectionsFast(buf) {
  let offset = 0;
  const len = buf.length;

  function readString() {
    if (offset + 2 > len) return '';
    const sLen = buf.readUInt16BE(offset);
    offset += 2;
    const end = offset + sLen <= len ? offset + sLen : len;
    const s = buf.toString('utf8', offset, end);
    offset = end;
    return s;
  }

  function skipPayload(tag) {
    switch (tag) {
      case 1: offset += 1; break;
      case 2: offset += 2; break;
      case 3:
      case 5: offset += 4; break;
      case 4:
      case 6: offset += 8; break;
      case 7: { const n = buf.readInt32BE(offset); offset += 4 + (n > 0 ? n : 0); break; }
      case 8: { const n = buf.readUInt16BE(offset); offset += 2 + n; break; }
      case 9: {
        const et = buf[offset++];
        const n = buf.readInt32BE(offset);
        offset += 4;
        for (let i = 0; i < n && offset < len; i++) skipPayload(et);
        break;
      }
      case 10: {
        while (offset < len) {
          const t = buf[offset++];
          if (t === 0) break;
          const sl = buf.readUInt16BE(offset);
          offset += 2 + sl;
          skipPayload(t);
        }
        break;
      }
      case 11: { const n = buf.readInt32BE(offset); offset += 4 + (n > 0 ? n * 4 : 0); break; }
      case 12: { const n = buf.readInt32BE(offset); offset += 4 + (n > 0 ? n * 8 : 0); break; }
      default: break;
    }
  }

  // Reads a palette entry extracting only the block name string (skips Properties/properties compounds!)
  function readPaletteEntry(tag) {
    if (tag === 8) return readString();
    if (tag === 10) {
      let blockName = 'minecraft:air';
      while (offset < len) {
        const t = buf[offset++];
        if (t === 0) break;
        const k = readString();
        if (t === 8 && (k === 'Name' || k === 'id' || k === '' || k === 'name')) {
          blockName = readString();
        } else {
          skipPayload(t);
        }
      }
      return blockName;
    }
    skipPayload(tag);
    return 'minecraft:air';
  }

  function readLongArrayHiLo() {
    const n = buf.readInt32BE(offset);
    offset += 4;
    if (n <= 0) return null;
    // Copy big-endian uint64 pairs into plain Uint32Array: [hi0, lo0, hi1, lo1, ...]
    const out = new Uint32Array(n * 2);
    for (let i = 0; i < n && offset + 8 <= len; i++) {
      out[i * 2] = buf.readUInt32BE(offset);
      out[i * 2 + 1] = buf.readUInt32BE(offset + 4);
      offset += 8;
    }
    return out;
  }

  function readBlockStates() {
    let palette = null;
    let data = null;
    while (offset < len) {
      const t = buf[offset++];
      if (t === 0) break;
      const k = readString();
      if (k === 'palette' && t === 9) {
        const et = buf[offset++];
        const n = buf.readInt32BE(offset);
        offset += 4;
        palette = new Array(n > 0 ? n : 0);
        for (let i = 0; i < n && offset < len; i++) {
          palette[i] = readPaletteEntry(et);
        }
      } else if (k === 'data' && t === 12) {
        data = readLongArrayHiLo();
      } else {
        skipPayload(t);
      }
    }
    return { palette, data };
  }

  function readBiomes() {
    let palette = null;
    let data = null;
    while (offset < len) {
      const t = buf[offset++];
      if (t === 0) break;
      const k = readString();
      if (k === 'palette' && t === 9) {
        const et = buf[offset++];
        const n = buf.readInt32BE(offset);
        offset += 4;
        palette = new Array(n > 0 ? n : 0);
        for (let i = 0; i < n && offset < len; i++) {
          palette[i] = et === 8 ? readString() : (skipPayload(et), 'minecraft:plains');
        }
      } else if (k === 'data' && t === 12) {
        data = readLongArrayHiLo();
      } else {
        skipPayload(t);
      }
    }
    return { palette, data };
  }

  function readSection() {
    let Y = 0;
    let block_states = null;
    let biomes = null;
    while (offset < len) {
      const t = buf[offset++];
      if (t === 0) break;
      const k = readString();
      if (k === 'Y' && t === 1) {
        Y = buf.readInt8(offset++);
      } else if (k === 'Y' && t === 3) {
        Y = buf.readInt32BE(offset); offset += 4;
      } else if (k === 'block_states' && t === 10) {
        block_states = readBlockStates();
      } else if (k === 'biomes' && t === 10) {
        biomes = readBiomes();
      } else {
        skipPayload(t);
      }
    }
    return { Y, block_states, biomes };
  }

  if (len < 3 || buf[offset++] !== 10) return null;
  readString(); // root name

  let sections = null;
  while (offset < len) {
    const t = buf[offset++];
    if (t === 0) break;
    const k = readString();
    if ((k === 'sections' || k === 'Sections') && t === 9) {
      const et = buf[offset++];
      const n = buf.readInt32BE(offset);
      offset += 4;
      if (et === 10 && n > 0) {
        sections = new Array(n);
        for (let i = 0; i < n && offset < len; i++) {
          sections[i] = readSection();
        }
      } else {
        for (let i = 0; i < n && offset < len; i++) skipPayload(et);
      }
    } else {
      skipPayload(t);
    }
  }
  return sections;
}

const BLOCK_COLORS = {
  grass_block: [124, 189, 107],
  dirt: [134, 96, 67],
  coarse_dirt: [119, 85, 59],
  rooted_dirt: [144, 103, 76],
  podzol: [122, 87, 57],
  mycelium: [111, 98, 101],
  dirt_path: [148, 121, 65],
  farmland: [104, 68, 39],
  mud: [60, 57, 61],
  packed_mud: [142, 106, 79],
  sand: [219, 207, 163],
  red_sand: [190, 102, 33],
  sandstone: [216, 203, 155],
  red_sandstone: [186, 99, 29],
  gravel: [131, 127, 126],
  clay: [160, 166, 179],
  stone: [125, 125, 125],
  smooth_stone: [158, 158, 158],
  cobblestone: [122, 122, 122],
  mossy_cobblestone: [107, 121, 102],
  granite: [149, 103, 85],
  diorite: [188, 188, 188],
  andesite: [136, 136, 136],
  deepslate: [80, 80, 82],
  cobbled_deepslate: [77, 77, 80],
  tuff: [108, 109, 102],
  calcite: [223, 224, 220],
  dripstone_block: [134, 107, 92],
  bedrock: [84, 84, 84],
  obsidian: [21, 18, 30],
  crying_obsidian: [44, 15, 76],
  water: [59, 118, 222],
  bubble_column: [59, 118, 222],
  ice: [145, 183, 253],
  packed_ice: [141, 180, 250],
  blue_ice: [116, 167, 253],
  frosted_ice: [145, 183, 253],
  snow: [240, 245, 248],
  snow_block: [245, 249, 250],
  powder_snow: [248, 253, 253],
  moss_block: [89, 109, 45],
  moss_carpet: [89, 109, 45],
  oak_leaves: [78, 122, 46],
  spruce_leaves: [61, 97, 61],
  birch_leaves: [98, 135, 65],
  jungle_leaves: [65, 128, 38],
  acacia_leaves: [92, 122, 42],
  dark_oak_leaves: [62, 99, 36],
  mangrove_leaves: [80, 118, 42],
  cherry_leaves: [241, 179, 200],
  pale_oak_leaves: [120, 128, 121],
  red_poplar_leaves: [194, 72, 48],
  orange_poplar_leaves: [224, 134, 42],
  yellow_poplar_leaves: [226, 192, 56],
  poplar_leaves: [198, 152, 58],
  poplar_log: [118, 92, 66],
  azalea_leaves: [90, 125, 48],
  flowering_azalea_leaves: [124, 125, 90],
  oak_log: [109, 85, 50],
  spruce_log: [58, 37, 16],
  birch_log: [216, 215, 210],
  jungle_log: [85, 68, 25],
  acacia_log: [103, 96, 86],
  dark_oak_log: [60, 46, 26],
  cherry_log: [57, 36, 46],
  pale_oak_log: [86, 82, 81],
  oak_planks: [162, 130, 78],
  spruce_planks: [114, 84, 48],
  birch_planks: [192, 175, 121],
  jungle_planks: [160, 115, 80],
  acacia_planks: [168, 90, 50],
  dark_oak_planks: [66, 43, 20],
  cherry_planks: [226, 178, 172],
  poplar_planks: [184, 146, 92],
  bamboo_block: [127, 144, 57],
  terracotta: [152, 94, 67],
  red_terracotta: [142, 60, 46],
  orange_terracotta: [161, 83, 37],
  yellow_terracotta: [186, 133, 36],
  white_terracotta: [209, 177, 161],
  brown_terracotta: [76, 50, 35],
  light_gray_terracotta: [135, 107, 98],
  gray_terracotta: [57, 42, 36],
  cactus: [85, 127, 44],
  sugar_cane: [130, 175, 76],
  pumpkin: [198, 118, 24],
  melon: [111, 144, 30],
  hay_block: [184, 150, 42],
  wheat: [179, 160, 54],
  sweet_berry_bush: [59, 97, 46],
  tall_grass: [112, 170, 88],
  short_grass: [116, 176, 92],
  fern: [90, 146, 68],
  dead_bush: [108, 84, 42],
  lily_pad: [32, 128, 48],
  vine: [60, 114, 42],
  glow_lichen: [112, 131, 122],
  sculk: [12, 29, 36],
  bone_block: [229, 225, 207],
  coal_ore: [105, 105, 105],
  iron_ore: [136, 130, 127],
  copper_ore: [124, 125, 121],
  gold_ore: [143, 140, 125],
  emerald_ore: [115, 136, 115],
  lapis_ore: [107, 117, 141],
  diamond_ore: [121, 141, 140],
  amethyst_block: [133, 97, 191],
  lava: [228, 92, 24],
  magma_block: [142, 63, 31],
  netherrack: [97, 38, 38],
  nether_bricks: [44, 21, 26],
  soul_sand: [81, 62, 50],
  soul_soil: [75, 57, 46],
  basalt: [73, 72, 77],
  blackstone: [42, 35, 40],
  crimson_nylium: [130, 31, 31],
  warped_nylium: [43, 114, 101],
  crimson_wart_block: [114, 0, 0],
  warped_wart_block: [22, 126, 134],
  glowstone: [171, 131, 84],
  shroomlight: [240, 146, 70],
  quartz_block: [235, 229, 222],
  nether_quartz_ore: [117, 65, 62],
  end_stone: [219, 222, 158],
  end_stone_bricks: [218, 224, 162],
  purpur_block: [169, 125, 169],
  chorus_plant: [93, 57, 93],
  chorus_flower: [152, 118, 152],
  torch: [240, 190, 90],
  lantern: [180, 155, 115],
  chest: [143, 105, 45],
  crafting_table: [140, 100, 60],
  furnace: [115, 115, 115],
  bricks: [150, 97, 83],
  stone_bricks: [122, 121, 122],
  glass: [190, 225, 240],
  rail: [130, 120, 105],
  kelp: [54, 114, 168],
  seagrass: [55, 120, 190],
  tall_seagrass: [55, 120, 190],
};

const INVISIBLE_BLOCKS = new Set([
  'air', 'cave_air', 'void_air', 'light', 'structure_void', 'barrier', 'glass_pane', 'iron_bars',
]);
const WATER_BLOCKS = new Set(['water', 'bubble_column', 'kelp', 'kelp_plant', 'seagrass', 'tall_seagrass']);
const BIOME_GRASS_BLOCKS = new Set(['grass_block', 'short_grass', 'tall_grass', 'fern', 'large_fern']);

function getBiomeTint(biomeName) {
  const b = String(biomeName || '').replace(/^minecraft:/, '');
  if (b.includes('desert') || b.includes('savanna') || b.includes('badlands')) return { grass: [191, 183, 85], water: [61, 122, 214] };
  if (b.includes('jungle')) return { grass: [89, 201, 60], water: [48, 134, 214] };
  if (b.includes('swamp') || b.includes('mangrove')) return { grass: [106, 112, 57], water: [76, 101, 89] };
  if (b.includes('taiga') || b.includes('grove')) return { grass: [134, 183, 131], water: [61, 104, 185] };
  if (b.includes('snowy') || b.includes('frozen') || b.includes('ice_spikes')) return { grass: [128, 180, 151], water: [57, 88, 166] };
  if (b.includes('cherry')) return { grass: [148, 201, 111], water: [78, 135, 224] };
  if (b.includes('dark_forest')) return { grass: [80, 122, 50], water: [59, 105, 199] };
  if (b.includes('birch')) return { grass: [136, 187, 103], water: [63, 118, 228] };
  if (b.includes('warm_ocean')) return { grass: [124, 189, 107], water: [67, 168, 220] };
  if (b.includes('lukewarm_ocean')) return { grass: [124, 189, 107], water: [69, 148, 218] };
  if (b.includes('cold_ocean')) return { grass: [124, 189, 107], water: [61, 87, 190] };
  if (b.includes('mushroom')) return { grass: [85, 201, 63], water: [63, 118, 228] };
  return { grass: [121, 192, 90], water: [63, 118, 228] };
}

function classifyBlockColor(shortName) {
  if (BLOCK_COLORS[shortName]) return BLOCK_COLORS[shortName];
  if (shortName.includes('leaves')) return shortName.includes('cherry') ? [241, 179, 200] : [74, 122, 46];
  if (shortName.includes('snow') || shortName.includes('white_')) return [236, 240, 244];
  if (shortName.includes('sand')) return shortName.includes('red') ? [190, 102, 33] : [219, 207, 163];
  if (shortName.includes('water')) return [63, 118, 228];
  if (shortName.includes('lava')) return [228, 92, 24];
  if (shortName.includes('deepslate')) return [80, 80, 84];
  if (shortName.includes('terracotta')) return [152, 94, 67];
  if (shortName.includes('planks') || shortName.includes('wood') || shortName.includes('log') || shortName.includes('fence') || shortName.includes('slab') || shortName.includes('stairs')) return [142, 110, 68];
  if (shortName.includes('stone') || shortName.includes('cobble') || shortName.includes('iron') || shortName.includes('anvil')) return [126, 126, 128];
  if (shortName.includes('flower') || shortName.includes('tulip') || shortName.includes('poppy')) return [196, 98, 102];
  if (shortName.includes('dandelion') || shortName.includes('sunflower') || shortName.includes('gold')) return [226, 198, 56];
  if (shortName.includes('orchid') || shortName.includes('cornflower') || shortName.includes('blue')) return [68, 120, 210];
  if (shortName.includes('red_')) return [165, 58, 50];
  if (shortName.includes('green_') || shortName.includes('moss') || shortName.includes('vine') || shortName.includes('bamboo')) return [90, 138, 58];
  if (shortName.includes('ice')) return [145, 183, 253];
  return [128, 128, 128];
}

// Fast 32-bit bit-packed index reader for [hi, lo] Uint32Array longs (zero BigInt!)
function readPackedIndex(data, idx, bits, perLong, mask) {
  const longIdx = (idx / perLong) | 0;
  const arrOff = longIdx * 2;
  if (arrOff + 1 >= data.length) return 0;
  const bitPos = (idx - longIdx * perLong) * bits;
  if (bitPos + bits <= 32) {
    return (data[arrOff + 1] >>> bitPos) & mask;
  }
  if (bitPos >= 32) {
    return (data[arrOff] >>> (bitPos - 32)) & mask;
  }
  return ((data[arrOff + 1] >>> bitPos) | (data[arrOff] << (32 - bitPos))) & mask;
}

function findRegionFilePath(serverDir, worldName, dimension, rx, rz) {
  const fileName = `r.${rx}.${rz}.mca`;
  const candidates = dimension === 'nether'
    ? [
        path.join(serverDir, `${worldName}_nether`, 'DIM-1', 'region', fileName),
        path.join(serverDir, worldName, 'DIM-1', 'region', fileName),
        path.join(serverDir, worldName, 'dimensions', 'minecraft', 'the_nether', 'region', fileName),
      ]
    : dimension === 'the_end'
      ? [
          path.join(serverDir, `${worldName}_the_end`, 'DIM1', 'region', fileName),
          path.join(serverDir, worldName, 'DIM1', 'region', fileName),
          path.join(serverDir, worldName, 'dimensions', 'minecraft', 'the_end', 'region', fileName),
        ]
      : [
          path.join(serverDir, worldName, 'region', fileName),
          path.join(serverDir, worldName, 'dimensions', 'minecraft', 'overworld', 'region', fileName),
        ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function prepareSection(sec) {
  const bs = sec.block_states;
  if (!bs || !bs.palette || bs.palette.length === 0) return null;
  const plen = bs.palette.length;
  const palKind = new Uint8Array(plen); // 0=air, 1=solid, 2=water, 3=biomeGrass
  const palR = new Uint8Array(plen);
  const palG = new Uint8Array(plen);
  const palB = new Uint8Array(plen);

  let allAir = true;
  for (let i = 0; i < plen; i++) {
    const raw = bs.palette[i];
    const s = raw.startsWith('minecraft:') ? raw.slice(10) : raw;
    if (INVISIBLE_BLOCKS.has(s)) {
      palKind[i] = 0;
      continue;
    }
    allAir = false;
    if (WATER_BLOCKS.has(s)) {
      palKind[i] = 2;
      continue;
    }
    if (BIOME_GRASS_BLOCKS.has(s)) {
      palKind[i] = 3;
      continue;
    }
    palKind[i] = 1;
    const rgb = classifyBlockColor(s);
    palR[i] = rgb[0];
    palG[i] = rgb[1];
    palB[i] = rgb[2];
  }
  if (allAir) return null;

  const bits = plen <= 1 ? 0 : Math.max(4, Math.ceil(Math.log2(plen)));
  const perLong = bits > 0 ? Math.floor(64 / bits) : 0;
  const mask = bits > 0 ? ((1 << bits) - 1) >>> 0 : 0;

  // Precompute biome tints once per section
  const bioPal = sec.biomes?.palette || ['minecraft:plains'];
  const bioLen = bioPal.length;
  const bioTints = bioPal.map(getBiomeTint);
  const bioData = sec.biomes?.data || null;
  const bioBits = bioLen <= 1 ? 0 : Math.ceil(Math.log2(bioLen));
  const bioPerLong = bioBits > 0 ? Math.floor(64 / bioBits) : 0;
  const bioMask = bioBits > 0 ? ((1 << bioBits) - 1) >>> 0 : 0;

  return {
    secY: sec.Y,
    single: plen === 1 || !bs.data,
    data: bs.data,
    bits,
    perLong,
    mask,
    palKind,
    palR,
    palG,
    palB,
    bioSingle: bioLen === 1 || !bioData,
    bioData,
    bioBits,
    bioPerLong,
    bioMask,
    bioTints,
  };
}

/**
 * High-speed pure-Node Minecraft Anvil (.mca) top-down renderer.
 * ~4-6x faster than BigInt/column-loop approach and safe to run inside worker_threads.
 */
function renderRegionTile({ serverDir, worldName = 'world', dimension = 'overworld', rx, rz, force = false }) {
  const mcaPath = findRegionFilePath(serverDir, worldName, dimension, rx, rz);
  if (!mcaPath) return null;

  const cacheDir = path.join(serverDir, '.mchub', MAP_CACHE_DIR_NAME, dimension);
  const cachePath = path.join(cacheDir, `r.${rx}.${rz}.png`);

  let mcaStat;
  try {
    mcaStat = fs.statSync(mcaPath);
  } catch {
    return null;
  }

  if (!force && fs.existsSync(cachePath)) {
    try {
      const cacheStat = fs.statSync(cachePath);
      const isNewer = cacheStat.mtimeMs >= mcaStat.mtimeMs;
      const isRecent = Date.now() - cacheStat.mtimeMs < 15000;
      if ((isNewer || isRecent) && cacheStat.size > 0) {
        const pngBuf = fs.readFileSync(cachePath);
        return { rx, rz, dimension, dataUrl: `data:image/png;base64,${pngBuf.toString('base64')}`, cached: true };
      }
    } catch { /* fall through */ }
  }

  let mcaBuf;
  try {
    mcaBuf = fs.readFileSync(mcaPath);
  } catch {
    return null;
  }
  if (mcaBuf.length < 8192) return null;

  const rgba = Buffer.alloc(TILE_SIZE * TILE_SIZE * 4);
  const heights = new Int16Array(TILE_SIZE * TILE_SIZE).fill(-32768);
  const isNether = dimension === 'nether';

  // Reused per-chunk tracking buffers (zero allocations across 1,024 chunks!)
  const doneState = new Uint8Array(256); // 0=searching, 1=in water, 2=finished
  const roofPassed = new Uint8Array(256);
  const waterDepth = new Uint8Array(256);

  for (let cz = 0; cz < 32; cz++) {
    for (let cx = 0; cx < 32; cx++) {
      const hdrIdx = (cx + cz * 32) * 4;
      const sectorOffset = (mcaBuf[hdrIdx] << 16) | (mcaBuf[hdrIdx + 1] << 8) | mcaBuf[hdrIdx + 2];
      const sectorCount = mcaBuf[hdrIdx + 3];
      if (sectorOffset === 0 || sectorCount === 0) continue;

      const bytePos = sectorOffset * 4096;
      if (bytePos + 5 > mcaBuf.length) continue;
      const compLen = mcaBuf.readUInt32BE(bytePos);
      const compType = mcaBuf[bytePos + 4];
      const dataStart = bytePos + 5;
      const dataEnd = bytePos + 4 + compLen;
      if (compLen <= 1 || dataEnd > mcaBuf.length) continue;

      let nbtBuf;
      try {
        const slice = mcaBuf.subarray(dataStart, dataEnd);
        if (compType === 2) nbtBuf = zlib.inflateSync(slice);
        else if (compType === 1) nbtBuf = zlib.gunzipSync(slice);
        else if (compType === 3) nbtBuf = slice;
        else continue;
      } catch {
        continue;
      }

      let rawSections;
      try {
        rawSections = parseChunkSectionsFast(nbtBuf);
      } catch {
        continue;
      }
      if (!rawSections || rawSections.length === 0) continue;

      const prepared = [];
      for (let i = 0; i < rawSections.length; i++) {
        const s = rawSections[i];
        if (isNether && s.Y * 16 > 120) continue;
        const p = prepareSection(s);
        if (p) prepared.push(p);
      }
      if (prepared.length === 0) continue;
      prepared.sort((a, b) => b.secY - a.secY);

      doneState.fill(0);
      roofPassed.fill(isNether ? 0 : 1);
      waterDepth.fill(0);
      let remaining = 256;

      const baseX = cx * 16;
      const baseZ = cz * 16;

      // Top-down SECTION-by-SECTION scan: stops instantly when remaining === 0!
      for (let s = 0; s < prepared.length && remaining > 0; s++) {
        const sec = prepared[s];
        const secBaseY = sec.secY * 16;
        const yStart = isNether && sec.secY === 7 ? 11 : 15;
        const { palKind, palR, palG, palB, single, data, bits, perLong, mask, bioSingle, bioData, bioBits, bioPerLong, bioMask, bioTints } = sec;

        for (let ly = yStart; ly >= 0 && remaining > 0; ly--) {
          const worldY = secBaseY + ly;
          const layerOff = ly * 256;
          const bioLayerOff = (ly >> 2) * 16;

          for (let lz = 0; lz < 16; lz++) {
            const colRow = lz * 16;
            const pxRowOff = (baseZ + lz) * TILE_SIZE + baseX;
            const bioRowOff = bioLayerOff + (lz >> 2) * 4;

            for (let lx = 0; lx < 16; lx++) {
              const colIdx = colRow + lx;
              const st = doneState[colIdx];
              if (st === 2) continue;

              const pIdx = single ? 0 : readPackedIndex(data, layerOff + colIdx, bits, perLong, mask);
              const kind = palKind[pIdx];

              if (!roofPassed[colIdx]) {
                if (kind === 0) roofPassed[colIdx] = 1;
                continue;
              }

              if (kind === 0) continue; // air

              if (kind === 2) {
                // water
                if (st === 0) {
                  doneState[colIdx] = 1;
                  const bIdx = bioSingle ? 0 : readPackedIndex(bioData, bioRowOff + (lx >> 2), bioBits, bioPerLong, bioMask);
                  const wt = bioTints[bIdx].water;
                  const hIdx = pxRowOff + lx;
                  heights[hIdx] = worldY;
                  const off = hIdx * 4;
                  rgba[off] = wt[0];
                  rgba[off + 1] = wt[1];
                  rgba[off + 2] = wt[2];
                  rgba[off + 3] = 255;
                }
                const wd = ++waterDepth[colIdx];
                if (wd >= 14) {
                  const hIdx = pxRowOff + lx;
                  const off = hIdx * 4;
                  const shade = 0.47;
                  rgba[off] = (rgba[off] * shade) | 0;
                  rgba[off + 1] = (rgba[off + 1] * shade) | 0;
                  rgba[off + 2] = Math.min(255, (rgba[off + 2] * (shade + 0.08)) | 0);
                  doneState[colIdx] = 2;
                  remaining--;
                }
                continue;
              }

              if (st === 1) {
                // Hit river/ocean floor — shade water by depth and finish column!
                const hIdx = pxRowOff + lx;
                const off = hIdx * 4;
                const shade = Math.max(0.47, 1.0 - waterDepth[colIdx] * 0.038);
                rgba[off] = (rgba[off] * shade) | 0;
                rgba[off + 1] = (rgba[off + 1] * shade) | 0;
                rgba[off + 2] = Math.min(255, (rgba[off + 2] * (shade + 0.08)) | 0);
                doneState[colIdx] = 2;
                remaining--;
                continue;
              }

              // Solid or biome-tinted grass surface block
              const hIdx = pxRowOff + lx;
              heights[hIdx] = worldY;
              const off = hIdx * 4;
              if (kind === 3) {
                const bIdx = bioSingle ? 0 : readPackedIndex(bioData, bioRowOff + (lx >> 2), bioBits, bioPerLong, bioMask);
                const gr = bioTints[bIdx].grass;
                rgba[off] = gr[0];
                rgba[off + 1] = gr[1];
                rgba[off + 2] = gr[2];
              } else {
                rgba[off] = palR[pIdx];
                rgba[off + 1] = palG[pIdx];
                rgba[off + 2] = palB[pIdx];
              }
              rgba[off + 3] = 255;
              doneState[colIdx] = 2;
              remaining--;
            }
          }
        }
      }
    }
  }

  // Crisp NW elevation hillshading
  for (let z = 0; z < TILE_SIZE; z++) {
    const rowOff = z * TILE_SIZE;
    for (let x = 0; x < TILE_SIZE; x++) {
      const idx = rowOff + x;
      const off = idx * 4;
      if (rgba[off + 3] === 0) continue;
      const h = heights[idx];
      let shade = 0.96;
      if (z > 0) {
        const hn = heights[idx - TILE_SIZE];
        if (hn !== -32768) {
          const dy = h - hn;
          if (dy > 0) shade += dy > 2 ? 0.22 : dy * 0.09;
          else if (dy < 0) shade += dy < -3 ? -0.26 : dy * 0.09;
        }
      }
      if (x > 0) {
        const hw = heights[idx - 1];
        if (hw !== -32768) {
          const dy = h - hw;
          if (dy > 0) shade += dy > 2 ? 0.10 : dy * 0.04;
          else if (dy < 0) shade += dy < -3 ? -0.12 : dy * 0.04;
        }
      }
      const r = (rgba[off] * shade) | 0;
      const g = (rgba[off + 1] * shade) | 0;
      const b = (rgba[off + 2] * shade) | 0;
      rgba[off] = r > 255 ? 255 : r < 0 ? 0 : r;
      rgba[off + 1] = g > 255 ? 255 : g < 0 ? 0 : g;
      rgba[off + 2] = b > 255 ? 255 : b < 0 ? 0 : b;
    }
  }

  const pngBuf = encodeRgbaPng(rgba, TILE_SIZE, TILE_SIZE);
  try {
    ensureDir(cacheDir);
    fs.writeFileSync(cachePath, pngBuf);
  } catch { /* ignore */ }

  return { rx, rz, dimension, dataUrl: `data:image/png;base64,${pngBuf.toString('base64')}`, cached: false };
}

module.exports = {
  renderRegionTile,
  encodeRgbaPng,
};
