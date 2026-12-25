/**
 * V3.0 Multi-Biome Commercial HD Asset Baker (4x-Supersampled SVG -> Headless Edge -> ffmpeg WebP).
 * Generates 43 bold-ink cel-shaded top-down sprites for Cyber & Alien Worlds:
 * - 4 Cyber + 4 Alien Buildings
 * - 16 Cyber + 16 Alien Enemies & Articulated Turrets/Feet
 * - 3 Dedicated Biome Bosses (boss_alien_leviathan, boss_cyber_carrier, boss_cyber_arbiter)
 * (head_alien.webp & boss_alien_matriarch.webp are already hand-painted via Nano Banana.)
 */
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'sprites', 'hd');
const TMP_DIR = path.join(os.tmpdir(), 'titan-serpent-v3-biomes');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

const INK = '#10182b';

const DEFS = `
  <linearGradient id="cyDark" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#3b4d70"/><stop offset="48%" stop-color="#1e2942"/><stop offset="100%" stop-color="#0d1324"/>
  </linearGradient>
  <linearGradient id="cyMid" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#647aa8"/><stop offset="50%" stop-color="#334366"/><stop offset="100%" stop-color="#172038"/>
  </linearGradient>
  <linearGradient id="cyCyan" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#e0ffff"/><stop offset="40%" stop-color="#38e8ff"/><stop offset="100%" stop-color="#0284c7"/>
  </linearGradient>
  <linearGradient id="cyMag" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#ffe4fa"/><stop offset="40%" stop-color="#f454d8"/><stop offset="100%" stop-color="#86198f"/>
  </linearGradient>
  <radialGradient id="cyGlow" cx="45%" cy="40%" r="55%">
    <stop offset="0%" stop-color="#ffffff"/><stop offset="38%" stop-color="#67f4ff"/><stop offset="78%" stop-color="#0ea5e9"/><stop offset="100%" stop-color="#0c2848"/>
  </radialGradient>
  <radialGradient id="cyMagGlow" cx="45%" cy="40%" r="55%">
    <stop offset="0%" stop-color="#ffffff"/><stop offset="38%" stop-color="#f890ff"/><stop offset="78%" stop-color="#c026d3"/><stop offset="100%" stop-color="#3b0764"/>
  </radialGradient>

  <linearGradient id="alDark" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#6a3b8c"/><stop offset="50%" stop-color="#3d1e59"/><stop offset="100%" stop-color="#1c0d2e"/>
  </linearGradient>
  <linearGradient id="alMid" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#9b5ec4"/><stop offset="50%" stop-color="#5c2d82"/><stop offset="100%" stop-color="#2a1242"/>
  </linearGradient>
  <linearGradient id="alCrim" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#d96bb8"/><stop offset="50%" stop-color="#8b296d"/><stop offset="100%" stop-color="#3d1035"/>
  </linearGradient>
  <linearGradient id="alGold" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#fef9c3"/><stop offset="45%" stop-color="#d4b34e"/><stop offset="100%" stop-color="#785b18"/>
  </linearGradient>
  <linearGradient id="alAcid" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#eafff0"/><stop offset="38%" stop-color="#4ade80"/><stop offset="100%" stop-color="#047857"/>
  </linearGradient>
  <radialGradient id="alGlow" cx="45%" cy="40%" r="55%">
    <stop offset="0%" stop-color="#ffffff"/><stop offset="35%" stop-color="#86ffbc"/><stop offset="75%" stop-color="#10b981"/><stop offset="100%" stop-color="#064e3b"/>
  </radialGradient>
  <radialGradient id="alSpore" cx="42%" cy="38%" r="58%">
    <stop offset="0%" stop-color="#f7fee7"/><stop offset="36%" stop-color="#a3e635"/><stop offset="78%" stop-color="#16a34a"/><stop offset="100%" stop-color="#14532d"/>
  </radialGradient>
`;

const wrap = (body, vb = 512) =>
  `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 ${vb} ${vb}" style="background:transparent"><defs>${DEFS}</defs>${body}</svg>`;

const ASSETS = {
  // ======================== 1. CYBER BUILDINGS (4) ========================
  bldg_cyber_tower: {
    size: 240,
    svg: wrap(`
      <rect x="44" y="422" width="424" height="44" rx="10" fill="#172540" stroke="${INK}" stroke-width="14"/>
      <rect x="74" y="434" width="66" height="16" rx="4" fill="#38e8ff"/>
      <rect x="168" y="434" width="66" height="16" rx="4" fill="#f454d8"/>
      <rect x="278" y="434" width="66" height="16" rx="4" fill="#38e8ff"/>
      <rect x="372" y="434" width="66" height="16" rx="4" fill="#f454d8"/>
      <polygon points="82,42 430,42 468,80 468,392 430,430 82,430 44,392 44,80" fill="url(#cyDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <polygon points="104,68 408,68 440,100 440,372 408,404 104,404 72,372 72,100" fill="url(#cyMid)" stroke="#38e8ff" stroke-width="6" stroke-linejoin="round"/>
      <!-- Circuit bus grid -->
      <path d="M126 112 H386 M126 360 H386 M126 112 V360 M386 112 V360" stroke="#38e8ff" stroke-opacity="0.55" stroke-width="6" fill="none"/>
      <rect x="108" y="102" width="52" height="52" rx="10" fill="url(#cyDark)" stroke="${INK}" stroke-width="10"/>
      <rect x="352" y="102" width="52" height="52" rx="10" fill="url(#cyDark)" stroke="${INK}" stroke-width="10"/>
      <rect x="108" y="318" width="52" height="52" rx="10" fill="url(#cyDark)" stroke="${INK}" stroke-width="10"/>
      <rect x="352" y="318" width="52" height="52" rx="10" fill="url(#cyDark)" stroke="${INK}" stroke-width="10"/>
      <circle cx="134" cy="128" r="14" fill="url(#cyMagGlow)"/>
      <circle cx="378" cy="128" r="14" fill="url(#cyMagGlow)"/>
      <circle cx="134" cy="344" r="14" fill="url(#cyMagGlow)"/>
      <circle cx="378" cy="344" r="14" fill="url(#cyMagGlow)"/>
      <!-- Central glowing holographic data spire -->
      <polygon points="256,120 352,236 256,352 160,236" fill="#0d1324" stroke="${INK}" stroke-width="14" stroke-linejoin="round"/>
      <polygon points="256,148 326,236 256,324 186,236" fill="url(#cyCyan)" stroke="#ffffff" stroke-width="5" stroke-linejoin="round"/>
      <circle cx="256" cy="236" r="34" fill="url(#cyGlow)" stroke="${INK}" stroke-width="8"/>
    `),
  },

  bldg_cyber_factory: {
    size: 240,
    svg: wrap(`
      <rect x="38" y="416" width="436" height="44" rx="10" fill="#172540" stroke="${INK}" stroke-width="14"/>
      <rect x="38" y="54" width="436" height="372" rx="24" fill="url(#cyDark)" stroke="${INK}" stroke-width="16"/>
      <!-- Twin fabrication bays -->
      <rect x="68" y="88" width="166" height="298" rx="16" fill="#0d1324" stroke="${INK}" stroke-width="12"/>
      <rect x="278" y="88" width="166" height="298" rx="16" fill="#0d1324" stroke="${INK}" stroke-width="12"/>
      <rect x="88" y="114" width="126" height="66" rx="8" fill="url(#cyCyan)" stroke="${INK}" stroke-width="8"/>
      <rect x="88" y="204" width="126" height="66" rx="8" fill="url(#cyCyan)" stroke="${INK}" stroke-width="8"/>
      <rect x="88" y="294" width="126" height="66" rx="8" fill="url(#cyMag)" stroke="${INK}" stroke-width="8"/>
      <rect x="298" y="114" width="126" height="66" rx="8" fill="url(#cyMag)" stroke="${INK}" stroke-width="8"/>
      <rect x="298" y="204" width="126" height="66" rx="8" fill="url(#cyCyan)" stroke="${INK}" stroke-width="8"/>
      <rect x="298" y="294" width="126" height="66" rx="8" fill="url(#cyCyan)" stroke="${INK}" stroke-width="8"/>
      <!-- Central laser gantry rail -->
      <rect x="234" y="66" width="44" height="348" rx="10" fill="url(#cyMid)" stroke="${INK}" stroke-width="10"/>
      <circle cx="256" cy="148" r="24" fill="url(#cyGlow)" stroke="${INK}" stroke-width="8"/>
      <circle cx="256" cy="240" r="26" fill="url(#cyMagGlow)" stroke="${INK}" stroke-width="8"/>
      <circle cx="256" cy="332" r="24" fill="url(#cyGlow)" stroke="${INK}" stroke-width="8"/>
    `),
  },

  bldg_cyber_command: {
    size: 240,
    svg: wrap(`
      <rect x="64" y="422" width="384" height="42" rx="8" fill="#172540" stroke="${INK}" stroke-width="14"/>
      <polygon points="122,42 390,42 466,118 466,364 390,440 122,440 46,364 46,118" fill="url(#cyDark)" stroke="${INK}" stroke-width="16"/>
      <polygon points="146,72 366,72 434,140 434,342 366,410 146,410 78,342 78,140" fill="url(#cyMid)" stroke="#f454d8" stroke-width="8"/>
      <circle cx="256" cy="240" r="126" fill="#0d1324" stroke="${INK}" stroke-width="14"/>
      <circle cx="256" cy="240" r="96" fill="none" stroke="#38e8ff" stroke-width="7" stroke-dasharray="28 16"/>
      <circle cx="256" cy="240" r="62" fill="url(#cyDark)" stroke="#f454d8" stroke-width="6"/>
      <line x1="256" y1="240" x2="362" y2="150" stroke="#38e8ff" stroke-width="14" stroke-linecap="round"/>
      <circle cx="256" cy="240" r="30" fill="url(#cyGlow)" stroke="${INK}" stroke-width="8"/>
      <circle cx="118" cy="118" r="20" fill="url(#cyMagGlow)" stroke="${INK}" stroke-width="8"/>
      <circle cx="394" cy="364" r="20" fill="url(#cyMagGlow)" stroke="${INK}" stroke-width="8"/>
    `),
  },

  bldg_cyber_reactor: {
    size: 240,
    svg: wrap(`
      <rect x="44" y="420" width="424" height="44" rx="10" fill="#172540" stroke="${INK}" stroke-width="14"/>
      <rect x="44" y="44" width="424" height="390" rx="22" fill="url(#cyDark)" stroke="${INK}" stroke-width="16"/>
      <!-- 4 diagonal superconductor conduits -->
      <line x1="94" y1="94" x2="418" y2="386" stroke="#38e8ff" stroke-width="26" stroke-linecap="round"/>
      <line x1="418" y1="94" x2="94" y2="386" stroke="#38e8ff" stroke-width="26" stroke-linecap="round"/>
      <line x1="94" y1="94" x2="418" y2="386" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>
      <line x1="418" y1="94" x2="94" y2="386" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>
      <!-- 4 corner capacitor nodes -->
      <rect x="66" y="66" width="76" height="76" rx="16" fill="url(#cyMid)" stroke="${INK}" stroke-width="12"/>
      <rect x="370" y="66" width="76" height="76" rx="16" fill="url(#cyMid)" stroke="${INK}" stroke-width="12"/>
      <rect x="66" y="336" width="76" height="76" rx="16" fill="url(#cyMid)" stroke="${INK}" stroke-width="12"/>
      <rect x="370" y="336" width="76" height="76" rx="16" fill="url(#cyMid)" stroke="${INK}" stroke-width="12"/>
      <circle cx="104" cy="104" r="18" fill="url(#cyMagGlow)"/>
      <circle cx="408" cy="104" r="18" fill="url(#cyMagGlow)"/>
      <circle cx="104" cy="374" r="18" fill="url(#cyMagGlow)"/>
      <circle cx="408" cy="374" r="18" fill="url(#cyMagGlow)"/>
      <!-- Quantum core chamber -->
      <polygon points="184,118 328,118 386,176 386,304 328,362 184,362 126,304 126,176" fill="#0d1324" stroke="${INK}" stroke-width="14"/>
      <circle cx="256" cy="240" r="96" fill="url(#cyGlow)" stroke="#f454d8" stroke-width="10"/>
      <circle cx="256" cy="240" r="46" fill="url(#cyMagGlow)" stroke="#ffffff" stroke-width="6"/>
    `),
  },

  // ======================== 2. ALIEN BUILDINGS (4) ========================
  bldg_alien_tower: {
    size: 240,
    svg: wrap(`
      <!-- Organic violet chitin hive base -->
      <polygon points="256,28 418,92 482,256 418,420 256,484 94,420 30,256 94,92" fill="url(#alDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <!-- 6 jagged radial glowing emerald crystal shards -->
      <polygon points="256,42 292,162 256,192 220,162" fill="url(#alAcid)" stroke="${INK}" stroke-width="12"/>
      <polygon points="454,148 360,218 326,198 352,158" fill="url(#alAcid)" stroke="${INK}" stroke-width="12"/>
      <polygon points="454,364 352,354 326,314 360,294" fill="url(#alAcid)" stroke="${INK}" stroke-width="12"/>
      <polygon points="256,470 220,350 256,320 292,350" fill="url(#alAcid)" stroke="${INK}" stroke-width="12"/>
      <polygon points="58,364 152,294 186,314 160,354" fill="url(#alAcid)" stroke="${INK}" stroke-width="12"/>
      <polygon points="58,148 160,158 186,198 152,218" fill="url(#alAcid)" stroke="${INK}" stroke-width="12"/>
      <!-- Armored central spire dome -->
      <circle cx="256" cy="256" r="108" fill="url(#alMid)" stroke="${INK}" stroke-width="14"/>
      <polygon points="256,162 332,216 306,306 206,306 180,216" fill="url(#alGlow)" stroke="${INK}" stroke-width="10"/>
      <circle cx="256" cy="250" r="36" fill="#ffffff" fill-opacity="0.72"/>
    `),
  },

  bldg_alien_factory: {
    size: 240,
    svg: wrap(`
      <!-- Bio-hatchery ribbed chitin incubator -->
      <ellipse cx="256" cy="256" rx="224" ry="206" fill="url(#alDark)" stroke="${INK}" stroke-width="16"/>
      <ellipse cx="256" cy="256" rx="186" ry="168" fill="url(#alCrim)" stroke="${INK}" stroke-width="12"/>
      <!-- 4 luminous brood spore sacs -->
      <ellipse cx="164" cy="176" rx="68" ry="56" transform="rotate(-18 164 176)" fill="url(#alSpore)" stroke="${INK}" stroke-width="12"/>
      <ellipse cx="348" cy="176" rx="68" ry="56" transform="rotate(18 348 176)" fill="url(#alSpore)" stroke="${INK}" stroke-width="12"/>
      <ellipse cx="164" cy="336" rx="68" ry="56" transform="rotate(18 164 336)" fill="url(#alSpore)" stroke="${INK}" stroke-width="12"/>
      <ellipse cx="348" cy="336" rx="68" ry="56" transform="rotate(-18 348 336)" fill="url(#alSpore)" stroke="${INK}" stroke-width="12"/>
      <!-- Central chitin spine rib arch -->
      <path d="M256 76 C298 152 298 360 256 436 C214 360 214 152 256 76 Z" fill="url(#alMid)" stroke="${INK}" stroke-width="14"/>
      <circle cx="256" cy="256" r="44" fill="url(#alGlow)" stroke="${INK}" stroke-width="10"/>
    `),
  },

  bldg_alien_command: {
    size: 240,
    svg: wrap(`
      <!-- Psionic star-obelisk nexus -->
      <polygon points="256,34 456,144 456,368 256,478 56,368 56,144" fill="url(#alDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <polygon points="256,66 426,162 426,350 256,446 86,350 86,162" fill="url(#alMid)" stroke="url(#alGold)" stroke-width="10" stroke-linejoin="round"/>
      <!-- 4 levitating golden psionic prongs -->
      <polygon points="256,78 292,162 256,140 220,162" fill="url(#alGold)" stroke="${INK}" stroke-width="10"/>
      <polygon points="256,434 292,350 256,372 220,350" fill="url(#alGold)" stroke="${INK}" stroke-width="10"/>
      <polygon points="78,256 162,220 140,256 162,292" fill="url(#alGold)" stroke="${INK}" stroke-width="10"/>
      <polygon points="434,256 350,220 372,256 350,292" fill="url(#alGold)" stroke="${INK}" stroke-width="10"/>
      <!-- Central neural eye -->
      <circle cx="256" cy="256" r="88" fill="#180b29" stroke="${INK}" stroke-width="12"/>
      <polygon points="256,174 330,256 256,338 182,256" fill="url(#alGlow)" stroke="#ffffff" stroke-width="6"/>
    `),
  },

  bldg_alien_reactor: {
    size: 240,
    svg: wrap(`
      <!-- Mother-Hive Crystal Heart (destroying restores serpent shields!) -->
      <circle cx="256" cy="256" r="222" fill="url(#alDark)" stroke="${INK}" stroke-width="16"/>
      <!-- 8 chitin armored lotus petals -->
      ${[0,45,90,135,180,225,270,315].map(a => `<path d="M256 256 L220 74 Q256 38 292 74 Z" transform="rotate(${a} 256 256)" fill="url(#alMid)" stroke="${INK}" stroke-width="11" stroke-linejoin="round"/>`).join('')}
      <!-- Glowing bio-plasma veins -->
      ${[22,67,112,157,202,247,292,337].map(a => `<line x1="256" y1="256" x2="256" y2="96" transform="rotate(${a} 256 256)" stroke="#4ade80" stroke-width="9" stroke-linecap="round"/>`).join('')}
      <!-- Massive multi-faceted emerald mother crystal -->
      <polygon points="256,112 362,172 362,340 256,400 150,340 150,172" fill="url(#alGlow)" stroke="${INK}" stroke-width="14" stroke-linejoin="round"/>
      <polygon points="256,148 326,192 326,320 256,364 186,320 186,192" fill="#d1fae5" fill-opacity="0.58" stroke="#ffffff" stroke-width="5"/>
      <circle cx="256" cy="256" r="34" fill="#ffffff"/>
    `),
  },

  // ======================== 3. ALIEN ENEMIES & PARTS (16, facing RIGHT +X) ========================
  enemy_alien_humvee: {
    size: 180,
    svg: wrap(`
      <!-- 6 insectoid scout legs -->
      ${[-1,1].map(s => `
        <path d="M180 ${256+s*64} L130 ${256+s*148} L84 ${256+s*162}" fill="none" stroke="${INK}" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M180 ${256+s*64} L130 ${256+s*148} L84 ${256+s*162}" fill="none" stroke="#8b5cf6" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M266 ${256+s*72} L274 ${256+s*162} L246 ${256+s*190}" fill="none" stroke="${INK}" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M266 ${256+s*72} L274 ${256+s*162} L246 ${256+s*190}" fill="none" stroke="#8b5cf6" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M342 ${256+s*56} L394 ${256+s*132} L432 ${256+s*126}" fill="none" stroke="${INK}" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M342 ${256+s*56} L394 ${256+s*132} L432 ${256+s*126}" fill="none" stroke="#8b5cf6" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
      `).join('')}
      <!-- Serrated mandibles -->
      <path d="M388 214 Q458 190 478 232 Q442 232 396 242 Z" fill="url(#alGold)" stroke="${INK}" stroke-width="12"/>
      <path d="M388 298 Q458 322 478 280 Q442 280 396 270 Z" fill="url(#alGold)" stroke="${INK}" stroke-width="12"/>
      <!-- Armored beetle carapace -->
      <ellipse cx="238" cy="256" rx="168" ry="102" fill="url(#alDark)" stroke="${INK}" stroke-width="16"/>
      <ellipse cx="268" cy="256" rx="126" ry="74" fill="url(#alMid)" stroke="${INK}" stroke-width="12"/>
      <path d="M136 256 H380" stroke="#4ade80" stroke-width="10" stroke-linecap="round"/>
      <circle cx="352" cy="224" r="14" fill="url(#alGlow)"/>
      <circle cx="352" cy="288" r="14" fill="url(#alGlow)"/>
    `),
  },

  enemy_alien_boom_truck: {
    size: 200,
    svg: wrap(`
      ${[-1,1].map(s => `
        <path d="M210 ${256+s*90} L168 ${256+s*176}" stroke="${INK}" stroke-width="28" stroke-linecap="round"/>
        <path d="M316 ${256+s*86} L366 ${256+s*162}" stroke="${INK}" stroke-width="28" stroke-linecap="round"/>
      `).join('')}
      <!-- Volatile acid-filled bloated spore abdomen -->
      <ellipse cx="192" cy="256" rx="146" ry="132" fill="url(#alSpore)" stroke="${INK}" stroke-width="16"/>
      <circle cx="152" cy="212" r="38" fill="#fef08a" fill-opacity="0.72" stroke="${INK}" stroke-width="8"/>
      <circle cx="218" cy="296" r="44" fill="#d9f99d" fill-opacity="0.78" stroke="${INK}" stroke-width="8"/>
      <circle cx="144" cy="294" r="28" fill="#86efac" stroke="${INK}" stroke-width="7"/>
      <!-- Forward ramming chitin head -->
      <path d="M306 168 L442 208 L474 256 L442 304 L306 344 Z" fill="url(#alDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <path d="M342 204 L436 256 L342 308 Z" fill="url(#alAcid)" stroke="${INK}" stroke-width="10"/>
    `),
  },

  enemy_alien_tank: {
    size: 200,
    svg: wrap(`
      <!-- Heavy armored purple siege beetle hull -->
      <polygon points="86,122 396,108 468,180 468,332 396,404 86,390 42,320 42,192" fill="url(#alDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <!-- Side chitin spike treads -->
      ${[112,184,256,328,396].map(x => `
        <polygon points="${x},98 ${x+22},132 ${x-16},132" fill="url(#alGold)" stroke="${INK}" stroke-width="8"/>
        <polygon points="${x},414 ${x+22},380 ${x-16},380" fill="url(#alGold)" stroke="${INK}" stroke-width="8"/>
      `).join('')}
      <rect x="96" y="144" width="320" height="224" rx="48" fill="url(#alMid)" stroke="${INK}" stroke-width="14"/>
      <path d="M138 190 H364 M138 322 H364" stroke="#4ade80" stroke-width="10" stroke-linecap="round"/>
      <circle cx="246" cy="256" r="68" fill="#180b29" stroke="${INK}" stroke-width="12"/>
    `),
  },

  enemy_alien_tank_turret: {
    size: 180,
    svg: wrap(`
      <!-- Rotating organic bio-mortar carapace cannon -->
      <rect x="242" y="218" width="218" height="76" rx="28" fill="url(#alMid)" stroke="${INK}" stroke-width="14"/>
      <rect x="278" y="236" width="174" height="40" rx="16" fill="url(#alAcid)" stroke="${INK}" stroke-width="10"/>
      <ellipse cx="222" cy="256" rx="112" ry="96" fill="url(#alCrim)" stroke="${INK}" stroke-width="16"/>
      <circle cx="218" cy="256" r="46" fill="url(#alGlow)" stroke="${INK}" stroke-width="10"/>
    `),
  },

  enemy_alien_turret: {
    size: 190,
    svg: wrap(`
      <polygon points="256,40 412,102 472,256 412,410 256,472 100,410 40,256 100,102" fill="url(#alDark)" stroke="${INK}" stroke-width="16"/>
      ${[0,60,120,180,240,300].map(a => `<polygon points="256,56 286,126 226,126" transform="rotate(${a} 256 256)" fill="url(#alAcid)" stroke="${INK}" stroke-width="10"/>`).join('')}
      <circle cx="256" cy="256" r="118" fill="url(#alMid)" stroke="${INK}" stroke-width="14"/>
      <circle cx="256" cy="256" r="64" fill="#180b29" stroke="#4ade80" stroke-width="8"/>
    `),
  },

  enemy_alien_turret_gun: {
    size: 180,
    svg: wrap(`
      <rect x="246" y="182" width="212" height="46" rx="18" fill="url(#alAcid)" stroke="${INK}" stroke-width="13"/>
      <rect x="246" y="284" width="212" height="46" rx="18" fill="url(#alAcid)" stroke="${INK}" stroke-width="13"/>
      <ellipse cx="224" cy="256" rx="102" ry="92" fill="url(#alCrim)" stroke="${INK}" stroke-width="15"/>
      <circle cx="224" cy="256" r="42" fill="url(#alGlow)" stroke="${INK}" stroke-width="9"/>
    `),
  },

  enemy_alien_chopper: {
    size: 220,
    svg: wrap(`
      <!-- Wide insectoid dragonfly gunship with dual glowing wing pods -->
      <ellipse cx="232" cy="108" rx="94" ry="76" fill="url(#alAcid)" fill-opacity="0.72" stroke="${INK}" stroke-width="14"/>
      <ellipse cx="232" cy="404" rx="94" ry="76" fill="url(#alAcid)" fill-opacity="0.72" stroke="${INK}" stroke-width="14"/>
      <circle cx="232" cy="108" r="46" fill="url(#alDark)" stroke="${INK}" stroke-width="12"/>
      <circle cx="232" cy="404" r="46" fill="url(#alDark)" stroke="${INK}" stroke-width="12"/>
      <path d="M52 256 L176 196 L396 206 L468 256 L396 306 L176 316 Z" fill="url(#alMid)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <ellipse cx="356" cy="256" rx="54" ry="34" fill="url(#alGlow)" stroke="${INK}" stroke-width="10"/>
      <path d="M232 108 V404" stroke="url(#alDark)" stroke-width="34" stroke-linecap="round"/>
    `),
  },

  enemy_alien_fighter_jet: {
    size: 210,
    svg: wrap(`
      <!-- Swept bat-wing bio-interceptor -->
      <path d="M466 256 L264 62 L134 102 L192 214 L64 256 L192 298 L134 410 L264 450 Z" fill="url(#alDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <path d="M424 256 L268 118 L206 164 L256 256 L206 348 L268 394 Z" fill="url(#alCrim)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <path d="M180 124 L258 96 M180 388 L258 416" stroke="#4ade80" stroke-width="14" stroke-linecap="round"/>
      <ellipse cx="338" cy="256" rx="64" ry="28" fill="url(#alGlow)" stroke="${INK}" stroke-width="10"/>
    `),
  },

  enemy_alien_sky_frigate: {
    size: 230,
    svg: wrap(`
      <!-- Floating alien sky-whale bio-frigate -->
      <path d="M62 184 Q124 88 264 96 Q412 110 474 256 Q412 402 264 416 Q124 424 62 328 L108 256 Z" fill="url(#alDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <path d="M116 196 Q240 132 426 256 Q240 380 116 316 Z" fill="url(#alMid)" stroke="${INK}" stroke-width="12"/>
      <!-- Twin glowing siphon turbine pods -->
      <circle cx="142" cy="144" r="52" fill="#180b29" stroke="${INK}" stroke-width="13"/>
      <circle cx="142" cy="144" r="28" fill="url(#alGlow)"/>
      <circle cx="142" cy="368" r="52" fill="#180b29" stroke="${INK}" stroke-width="13"/>
      <circle cx="142" cy="368" r="28" fill="url(#alGlow)"/>
      <ellipse cx="378" cy="256" rx="44" ry="26" fill="url(#alGlow)" stroke="${INK}" stroke-width="9"/>
    `),
  },

  enemy_alien_frigate_turret: {
    size: 160,
    svg: wrap(`
      <rect x="242" y="200" width="198" height="36" rx="14" fill="url(#alAcid)" stroke="${INK}" stroke-width="12"/>
      <rect x="242" y="276" width="198" height="36" rx="14" fill="url(#alAcid)" stroke="${INK}" stroke-width="12"/>
      <circle cx="222" cy="256" r="82" fill="url(#alCrim)" stroke="${INK}" stroke-width="15"/>
      <circle cx="222" cy="256" r="34" fill="url(#alGlow)"/>
    `),
  },

  enemy_alien_assault_corvette: {
    size: 210,
    svg: wrap(`
      <!-- Crescent manta-ray bio striker -->
      <path d="M466 172 Q336 86 164 114 L56 256 L164 398 Q336 426 466 340 L344 284 L394 256 L344 228 Z" fill="url(#alCrim)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <path d="M446 180 L338 158 L302 204 M446 332 L338 354 L302 308" fill="none" stroke="#4ade80" stroke-width="14" stroke-linecap="round"/>
      <ellipse cx="226" cy="256" rx="82" ry="52" fill="url(#alMid)" stroke="${INK}" stroke-width="12"/>
      <circle cx="256" cy="256" r="32" fill="url(#alGlow)"/>
    `),
  },

  enemy_alien_scout_mech: {
    size: 190,
    svg: wrap(`
      <!-- Agile purple arachnid bio-stalker torso -->
      <path d="M294 118 L434 128 L448 172 L294 176 Z" fill="url(#alAcid)" stroke="${INK}" stroke-width="13"/>
      <path d="M294 336 L448 340 L434 384 L294 394 Z" fill="url(#alAcid)" stroke="${INK}" stroke-width="13"/>
      <polygon points="102,162 296,120 398,196 398,316 296,392 102,350 66,256" fill="url(#alDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <ellipse cx="254" cy="256" rx="92" ry="74" fill="url(#alMid)" stroke="${INK}" stroke-width="12"/>
      <circle cx="322" cy="226" r="18" fill="url(#alGlow)"/>
      <circle cx="322" cy="286" r="18" fill="url(#alGlow)"/>
    `),
  },

  enemy_alien_medium_mech: {
    size: 210,
    svg: wrap(`
      <!-- Left spore missile pod + right neon emerald crystal scythe arm -->
      <rect x="200" y="64" width="166" height="92" rx="22" fill="url(#alSpore)" stroke="${INK}" stroke-width="14"/>
      <path d="M262 356 L456 382 L478 424 L372 436 L252 406 Z" fill="url(#alAcid)" stroke="${INK}" stroke-width="14" stroke-linejoin="round"/>
      <polygon points="94,154 282,118 394,186 394,326 282,394 94,358 58,256" fill="url(#alDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <ellipse cx="242" cy="256" rx="98" ry="86" fill="url(#alCrim)" stroke="${INK}" stroke-width="13"/>
      <polygon points="274,202 356,256 274,310 232,256" fill="url(#alGlow)" stroke="${INK}" stroke-width="10"/>
    `),
  },

  enemy_alien_heavy_mech: {
    size: 240,
    svg: wrap(`
      <!-- Colossal Alien Juggernaut Beetle-Beast Elite -->
      <rect x="176" y="42" width="198" height="102" rx="26" fill="url(#alSpore)" stroke="${INK}" stroke-width="15"/>
      <circle cx="232" cy="92" r="22" fill="#fef08a" stroke="${INK}" stroke-width="8"/>
      <circle cx="310" cy="92" r="22" fill="#fef08a" stroke="${INK}" stroke-width="8"/>
      <path d="M216 368 L458 378 L482 426 L422 464 L216 446 Z" fill="url(#alAcid)" stroke="${INK}" stroke-width="15" stroke-linejoin="round"/>
      <!-- Massive horned violet carapace -->
      <polygon points="74,142 272,102 414,174 414,338 272,410 74,370 42,256" fill="url(#alDark)" stroke="${INK}" stroke-width="17" stroke-linejoin="round"/>
      <ellipse cx="236" cy="256" rx="116" ry="104" fill="url(#alCrim)" stroke="${INK}" stroke-width="14"/>
      <path d="M352 178 Q438 148 456 202 Q410 214 368 220 Z" fill="url(#alGold)" stroke="${INK}" stroke-width="12"/>
      <path d="M352 334 Q438 364 456 310 Q410 298 368 292 Z" fill="url(#alGold)" stroke="${INK}" stroke-width="12"/>
      <polygon points="266,192 352,256 266,320 202,256" fill="url(#alGlow)" stroke="${INK}" stroke-width="11"/>
    `),
  },

  enemy_alien_prism_tank: {
    size: 210,
    svg: wrap(`
      <!-- Floating Alien Psionic Seer Crystal Construct -->
      <polygon points="256,42 442,148 442,364 256,470 70,364 70,148" fill="url(#alDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <polygon points="468,256 354,186 354,326" fill="url(#alGold)" stroke="${INK}" stroke-width="14" stroke-linejoin="round"/>
      <polygon points="256,102 384,186 384,326 256,410 128,326 128,186" fill="url(#alMid)" stroke="${INK}" stroke-width="13"/>
      <polygon points="256,144 352,256 256,368 160,256" fill="url(#alGlow)" stroke="#ffffff" stroke-width="8"/>
    `),
  },

  enemy_alien_foot: {
    size: 120,
    svg: wrap(`
      <path d="M72 178 L368 148 L452 214 L452 298 L368 364 L72 334 Z" fill="url(#alDark)" stroke="${INK}" stroke-width="18" stroke-linejoin="round"/>
      <path d="M342 186 L448 256 L342 326 Z" fill="url(#alGold)" stroke="${INK}" stroke-width="14"/>
      <rect x="116" y="218" width="186" height="76" rx="22" fill="url(#alMid)" stroke="${INK}" stroke-width="12"/>
    `),
  },

  // ======================== 4. CYBER ENEMIES & PARTS (16, facing RIGHT +X) ========================
  enemy_cyber_humvee: {
    size: 180,
    svg: wrap(`
      <!-- Twin-prong neon hover interceptor -->
      <path d="M58 176 L192 122 L456 154 L388 214 L468 256 L388 298 L456 358 L192 390 L58 336 Z" fill="url(#cyDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <path d="M112 192 L352 172 L396 256 L352 340 L112 320 Z" fill="url(#cyMid)" stroke="#38e8ff" stroke-width="8"/>
      <rect x="128" y="224" width="168" height="64" rx="18" fill="#0d1324" stroke="#f454d8" stroke-width="8"/>
      <circle cx="212" cy="256" r="24" fill="url(#cyGlow)"/>
    `),
  },

  enemy_cyber_boom_truck: {
    size: 200,
    svg: wrap(`
      <polygon points="56,144 374,126 472,216 472,296 374,386 56,368" fill="url(#cyDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <circle cx="206" cy="256" r="102" fill="url(#cyMagGlow)" stroke="${INK}" stroke-width="14"/>
      <circle cx="206" cy="256" r="56" fill="url(#cyGlow)" stroke="#ffffff" stroke-width="6"/>
      <polygon points="344,174 448,256 344,338" fill="url(#cyCyan)" stroke="${INK}" stroke-width="12"/>
    `),
  },

  enemy_cyber_tank: {
    size: 200,
    svg: wrap(`
      <!-- Angular stealth hover tank hull -->
      <polygon points="72,116 408,116 468,176 468,336 408,396 72,396 36,336 36,176" fill="url(#cyDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <rect x="82" y="132" width="332" height="36" rx="10" fill="url(#cyCyan)" stroke="${INK}" stroke-width="10"/>
      <rect x="82" y="344" width="332" height="36" rx="10" fill="url(#cyCyan)" stroke="${INK}" stroke-width="10"/>
      <rect x="102" y="182" width="298" height="148" rx="24" fill="url(#cyMid)" stroke="${INK}" stroke-width="12"/>
      <circle cx="246" cy="256" r="56" fill="#0d1324" stroke="#f454d8" stroke-width="8"/>
    `),
  },

  enemy_cyber_tank_turret: {
    size: 180,
    svg: wrap(`
      <rect x="242" y="206" width="228" height="34" rx="8" fill="url(#cyCyan)" stroke="${INK}" stroke-width="12"/>
      <rect x="242" y="272" width="228" height="34" rx="8" fill="url(#cyCyan)" stroke="${INK}" stroke-width="12"/>
      <polygon points="122,184 282,168 336,214 336,298 282,344 122,328" fill="url(#cyMid)" stroke="${INK}" stroke-width="15" stroke-linejoin="round"/>
      <circle cx="216" cy="256" r="38" fill="url(#cyMagGlow)" stroke="${INK}" stroke-width="9"/>
    `),
  },

  enemy_cyber_turret: {
    size: 190,
    svg: wrap(`
      <polygon points="154,46 358,46 466,154 466,358 358,466 154,466 46,358 46,154" fill="url(#cyDark)" stroke="${INK}" stroke-width="16"/>
      <polygon points="178,84 334,84 428,178 428,334 334,428 178,428 84,334 84,178" fill="url(#cyMid)" stroke="#38e8ff" stroke-width="8"/>
      <circle cx="256" cy="256" r="102" fill="#0d1324" stroke="#f454d8" stroke-width="8"/>
    `),
  },

  enemy_cyber_turret_gun: {
    size: 180,
    svg: wrap(`
      <rect x="242" y="186" width="222" height="38" rx="10" fill="url(#cyMag)" stroke="${INK}" stroke-width="12"/>
      <rect x="242" y="288" width="222" height="38" rx="10" fill="url(#cyMag)" stroke="${INK}" stroke-width="12"/>
      <polygon points="134,176 286,162 330,256 286,350 134,336" fill="url(#cyDark)" stroke="${INK}" stroke-width="15"/>
      <circle cx="222" cy="256" r="36" fill="url(#cyGlow)"/>
    `),
  },

  enemy_cyber_chopper: {
    size: 220,
    svg: wrap(`
      <!-- Twin anti-grav ring cyber gunship -->
      <circle cx="232" cy="108" r="82" fill="url(#cyDark)" stroke="${INK}" stroke-width="15"/>
      <circle cx="232" cy="108" r="54" fill="#0d1324" stroke="#38e8ff" stroke-width="10"/>
      <circle cx="232" cy="404" r="82" fill="url(#cyDark)" stroke="${INK}" stroke-width="15"/>
      <circle cx="232" cy="404" r="54" fill="#0d1324" stroke="#38e8ff" stroke-width="10"/>
      <polygon points="56,256 174,194 402,202 472,256 402,310 174,318" fill="url(#cyMid)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <polygon points="304,224 416,256 304,288" fill="url(#cyMagGlow)" stroke="${INK}" stroke-width="10"/>
    `),
  },

  enemy_cyber_fighter_jet: {
    size: 210,
    svg: wrap(`
      <!-- Forward-swept needle stealth cyber jet -->
      <polygon points="478,256 318,214 374,76 266,76 168,212 64,234 94,256 64,278 168,300 266,436 374,436 318,298" fill="url(#cyDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <path d="M352 96 L284 214 M352 416 L284 298" stroke="#38e8ff" stroke-width="12" stroke-linecap="round"/>
      <polygon points="236,226 426,256 236,286" fill="url(#cyCyan)" stroke="${INK}" stroke-width="10"/>
      <ellipse cx="332" cy="256" rx="44" ry="18" fill="url(#cyMagGlow)"/>
    `),
  },

  enemy_cyber_sky_frigate: {
    size: 230,
    svg: wrap(`
      <polygon points="54,190 184,96 378,136 476,256 378,376 184,416 54,322 86,256" fill="url(#cyDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <polygon points="118,202 362,174 426,256 362,338 118,310" fill="url(#cyMid)" stroke="#38e8ff" stroke-width="8"/>
      <circle cx="146" cy="146" r="46" fill="#0d1324" stroke="#38e8ff" stroke-width="11"/>
      <circle cx="146" cy="366" r="46" fill="#0d1324" stroke="#38e8ff" stroke-width="11"/>
      <rect x="316" y="232" width="114" height="48" rx="14" fill="url(#cyMagGlow)" stroke="${INK}" stroke-width="9"/>
    `),
  },

  enemy_cyber_frigate_turret: {
    size: 160,
    svg: wrap(`
      <rect x="242" y="204" width="204" height="32" rx="8" fill="url(#cyCyan)" stroke="${INK}" stroke-width="12"/>
      <rect x="242" y="276" width="204" height="32" rx="8" fill="url(#cyCyan)" stroke="${INK}" stroke-width="12"/>
      <polygon points="142,188 286,188 318,256 286,324 142,324" fill="url(#cyMid)" stroke="${INK}" stroke-width="14"/>
      <circle cx="222" cy="256" r="32" fill="url(#cyMagGlow)"/>
    `),
  },

  enemy_cyber_assault_corvette: {
    size: 210,
    svg: wrap(`
      <polygon points="468,164 252,112 62,256 252,400 468,348 334,284 406,256 334,228" fill="url(#cyDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <path d="M432 174 L256 146 M432 338 L256 366" stroke="#f454d8" stroke-width="14" stroke-linecap="round"/>
      <polygon points="146,256 312,196 364,256 312,316" fill="url(#cyMid)" stroke="#38e8ff" stroke-width="8"/>
      <circle cx="268" cy="256" r="30" fill="url(#cyGlow)"/>
    `),
  },

  enemy_cyber_scout_mech: {
    size: 190,
    svg: wrap(`
      <rect x="276" y="114" width="174" height="42" rx="12" fill="url(#cyCyan)" stroke="${INK}" stroke-width="12"/>
      <rect x="276" y="356" width="174" height="42" rx="12" fill="url(#cyCyan)" stroke="${INK}" stroke-width="12"/>
      <polygon points="94,168 296,136 382,202 382,310 296,376 94,344" fill="url(#cyDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <polygon points="168,196 336,214 336,298 168,316" fill="url(#cyMid)" stroke="#38e8ff" stroke-width="8"/>
      <circle cx="272" cy="256" r="34" fill="url(#cyMagGlow)"/>
    `),
  },

  enemy_cyber_medium_mech: {
    size: 210,
    svg: wrap(`
      <!-- Cyber samurai torso with glowing magenta plasma blade + cyan railgun -->
      <rect x="218" y="62" width="206" height="72" rx="16" fill="url(#cyCyan)" stroke="${INK}" stroke-width="14"/>
      <polygon points="246,368 474,394 426,442 232,418" fill="url(#cyMag)" stroke="${INK}" stroke-width="14" stroke-linejoin="round"/>
      <polygon points="88,154 294,116 392,192 392,320 294,396 88,358 58,256" fill="url(#cyDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <polygon points="154,186 336,196 336,316 154,326" fill="url(#cyMid)" stroke="#38e8ff" stroke-width="9"/>
      <polygon points="274,212 362,256 274,300" fill="url(#cyGlow)" stroke="${INK}" stroke-width="9"/>
    `),
  },

  enemy_cyber_heavy_mech: {
    size: 240,
    svg: wrap(`
      <!-- Hulking Cyber Guardian Titan Elite -->
      <rect x="174" y="42" width="214" height="96" rx="20" fill="url(#cyMag)" stroke="${INK}" stroke-width="15"/>
      <rect x="224" y="378" width="248" height="76" rx="18" fill="url(#cyCyan)" stroke="${INK}" stroke-width="15"/>
      <polygon points="68,144 282,102 414,174 414,338 282,410 68,368 42,256" fill="url(#cyDark)" stroke="${INK}" stroke-width="17" stroke-linejoin="round"/>
      <polygon points="134,166 346,184 366,256 346,328 134,346" fill="url(#cyMid)" stroke="#38e8ff" stroke-width="9"/>
      <rect x="228" y="206" width="112" height="100" rx="22" fill="#0d1324" stroke="#f454d8" stroke-width="9"/>
      <circle cx="284" cy="256" r="34" fill="url(#cyGlow)"/>
    `),
  },

  enemy_cyber_prism_tank: {
    size: 210,
    svg: wrap(`
      <polygon points="468,256 174,76 62,158 62,354 174,436" fill="url(#cyDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <polygon points="416,256 196,126 116,184 116,328 196,386" fill="url(#cyMid)" stroke="#38e8ff" stroke-width="9"/>
      <polygon points="348,256 218,174 166,256 218,338" fill="url(#cyMagGlow)" stroke="#ffffff" stroke-width="8"/>
    `),
  },

  enemy_cyber_foot: {
    size: 120,
    svg: wrap(`
      <polygon points="74,174 378,154 454,218 454,294 378,358 74,338" fill="url(#cyDark)" stroke="${INK}" stroke-width="18" stroke-linejoin="round"/>
      <rect x="134" y="218" width="234" height="76" rx="18" fill="url(#cyCyan)" stroke="${INK}" stroke-width="12"/>
    `),
  },

  // ======================== 5. DEDICATED BIOME BOSSES (3, facing DOWN +Y) ========================
  boss_alien_leviathan: {
    size: 420,
    svg: wrap(`
      <!-- Colossal Biomechanical Alien Hive Mothership (facing DOWN +Y) -->
      <!-- 4 diagonal flanking tentacle weapon pods (aligned to helicarrier nacelle coordinates!) -->
      <ellipse cx="98" cy="148" rx="70" ry="66" fill="url(#alDark)" stroke="${INK}" stroke-width="14"/>
      <circle cx="98" cy="148" r="38" fill="url(#alGlow)" stroke="${INK}" stroke-width="10"/>
      <ellipse cx="414" cy="148" rx="70" ry="66" fill="url(#alDark)" stroke="${INK}" stroke-width="14"/>
      <circle cx="414" cy="148" r="38" fill="url(#alGlow)" stroke="${INK}" stroke-width="10"/>
      <ellipse cx="104" cy="326" rx="70" ry="66" fill="url(#alDark)" stroke="${INK}" stroke-width="14"/>
      <circle cx="104" cy="326" r="38" fill="url(#alGlow)" stroke="${INK}" stroke-width="10"/>
      <ellipse cx="408" cy="326" rx="70" ry="66" fill="url(#alDark)" stroke="${INK}" stroke-width="14"/>
      <circle cx="408" cy="326" r="38" fill="url(#alGlow)" stroke="${INK}" stroke-width="10"/>
      <!-- Chitin cross-arms joining pods to hull -->
      <path d="M98 148 L256 202 L414 148 M104 326 L256 300 L408 326" stroke="url(#alMid)" stroke-width="38" stroke-linecap="round"/>
      <!-- Main ribbed obsidian-violet hive dreadnought hull -->
      <path d="M256 36 C348 48 378 134 368 256 C362 356 326 442 256 482 C186 442 150 356 144 256 C134 134 164 48 256 36 Z" fill="url(#alDark)" stroke="${INK}" stroke-width="16"/>
      <path d="M256 68 C318 82 338 156 332 256 C326 338 300 404 256 442 C212 404 186 338 180 256 C174 156 194 82 256 68 Z" fill="url(#alCrim)" stroke="${INK}" stroke-width="12"/>
      <!-- Segmented glowing emerald brood ribs -->
      ${[124,174,224,274,324].map(y => `<path d="M188 ${y} Q256 ${y+22} 324 ${y}" fill="none" stroke="#4ade80" stroke-width="10" stroke-linecap="round"/>`).join('')}
      <!-- Central Hive Brood Chamber -->
      <ellipse cx="256" cy="222" rx="56" ry="74" fill="url(#alSpore)" stroke="${INK}" stroke-width="12"/>
      <!-- Bow Psychic Beam Emitter Jaws (+Y bottom) -->
      <path d="M196 392 L222 478 L256 442 L290 478 L316 392 Z" fill="url(#alGold)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <circle cx="256" cy="420" r="36" fill="url(#alGlow)" stroke="#ffffff" stroke-width="6"/>
    `),
  },

  boss_cyber_carrier: {
    size: 420,
    svg: wrap(`
      <!-- Colossal Neon Cyber Matrix Helicarrier (facing DOWN +Y) -->
      <!-- 4 outer hexagonal hover-turbine wings calibrated to helicarrier turbine offsets -->
      ${[[98,148],[414,148],[104,326],[408,326]].map(([cx,cy]) => `
        <polygon points="${cx},${cy-68} ${cx+62},${cy-34} ${cx+62},${cy+34} ${cx},${cy+68} ${cx-62},${cy+34} ${cx-62},${cy-34}" fill="url(#cyDark)" stroke="${INK}" stroke-width="14"/>
        <circle cx="${cx}" cy="${cy}" r="38" fill="#0d1324" stroke="#38e8ff" stroke-width="10"/>
        <circle cx="${cx}" cy="${cy}" r="18" fill="url(#cyGlow)"/>
      `).join('')}
      <!-- Wing strut trusses -->
      <path d="M98 148 L256 192 L414 148 M104 326 L256 296 L408 326" stroke="url(#cyMid)" stroke-width="34" stroke-linecap="round"/>
      <!-- Diamond stealth warship hull -->
      <polygon points="184,38 328,38 386,162 356,368 256,482 156,368 126,162" fill="url(#cyDark)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <polygon points="204,64 308,64 352,172 326,356 256,446 186,356 160,172" fill="url(#cyMid)" stroke="#38e8ff" stroke-width="8" stroke-linejoin="round"/>
      <!-- Holographic magenta catapult flight deck -->
      <rect x="224" y="88" width="64" height="278" rx="14" fill="#0d1324" stroke="#f454d8" stroke-width="8"/>
      ${[116,164,212,260,308].map(y => `<polygon points="256,${y+22} 276,${y} 236,${y}" fill="#38e8ff" fill-opacity="0.82"/>`).join('')}
      <!-- Bow Quantum Rail-Cannon Core (+Y bottom) -->
      <circle cx="256" cy="418" r="38" fill="url(#cyGlow)" stroke="#f454d8" stroke-width="9"/>
    `),
  },

  boss_cyber_arbiter: {
    size: 400,
    svg: wrap(`
      <!-- Colossal Cyber Samurai Arbiter Mech Boss (facing DOWN +Y) -->
      <!-- Twin shoulder missile bays -->
      <rect x="92" y="34" width="84" height="92" rx="16" fill="url(#cyMag)" stroke="${INK}" stroke-width="14"/>
      <rect x="336" y="34" width="84" height="92" rx="16" fill="url(#cyMag)" stroke="${INK}" stroke-width="14"/>
      <!-- Left 4-rail Hyper-Railgun Arm -->
      <polygon points="44,148 158,148 158,348 118,476 62,476 44,348" fill="url(#cyDark)" stroke="${INK}" stroke-width="15" stroke-linejoin="round"/>
      <rect x="66" y="318" width="18" height="148" rx="6" fill="url(#cyCyan)" stroke="${INK}" stroke-width="8"/>
      <rect x="96" y="318" width="18" height="148" rx="6" fill="url(#cyCyan)" stroke="${INK}" stroke-width="8"/>
      <!-- Right Giant Plasma Greatsword Arm -->
      <polygon points="354,148 468,148 468,318 424,352 354,318" fill="url(#cyDark)" stroke="${INK}" stroke-width="15" stroke-linejoin="round"/>
      <polygon points="418,308 462,334 446,488 398,448 392,334" fill="url(#cyMag)" stroke="#ffffff" stroke-width="7" stroke-linejoin="round"/>
      <!-- Armored Samurai Torso & Pauldrons -->
      <polygon points="134,116 378,116 422,224 362,368 150,368 90,224" fill="url(#cyMid)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <!-- Quantum Core Chest Reactor -->
      <polygon points="256,196 322,248 256,318 190,248" fill="#0d1324" stroke="#38e8ff" stroke-width="8"/>
      <circle cx="256" cy="256" r="34" fill="url(#cyGlow)"/>
      <!-- Cyber Horned Visor Helmet -->
      <polygon points="204,132 308,132 324,208 256,238 188,208" fill="url(#cyDark)" stroke="${INK}" stroke-width="14" stroke-linejoin="round"/>
      <polygon points="208,184 304,184 286,214 226,214" fill="url(#cyMagGlow)"/>
    `),
  },
};

async function bakeOne(name, spec) {
  const svgPath = path.join(TMP_DIR, `${name}.svg`);
  const rawPng = path.join(TMP_DIR, `${name}_raw.png`);
  const outWebp = path.join(OUT_DIR, `${name}.webp`);
  fs.writeFileSync(svgPath, spec.svg, 'utf8');
  await execFileAsync(EDGE_PATH, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=2',
    '--default-background-color=00000000',
    '--window-size=512,512',
    `--screenshot=${rawPng}`,
    pathToFileURL(svgPath).href,
  ]);
  await execFileAsync('ffmpeg', [
    '-y', '-i', rawPng,
    '-vf', `scale=${spec.size}:${spec.size}:flags=lanczos`,
    '-c:v', 'libwebp', '-quality', '88', '-compression_level', '6',
    outWebp,
  ]);
  return { name, bytes: fs.statSync(outWebp).size };
}

const entries = Object.entries(ASSETS);
const results = [];
const CONCURRENCY = 6;
for (let i = 0; i < entries.length; i += CONCURRENCY) {
  const chunk = entries.slice(i, i + CONCURRENCY);
  const done = await Promise.all(chunk.map(([n, s]) => bakeOne(n, s)));
  results.push(...done);
}
const totalKB = results.reduce((s, r) => s + r.bytes, 0) / 1024;
console.log(`Baked ${results.length} V3.0 HD WebP sprites, total = ${totalKB.toFixed(1)} KB`);
