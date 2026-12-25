/**
 * Route B Commercial HD Sprite Baker (2x Supersampled Layered SVG -> Headless Edge Transparent PNG).
 * Follows ASSET_SOURCING_PLAYBOOK.md Section 3.2 Sub-pipeline 2:
 *  - Master canvas: 512x512 SVG with thick #080C16 comic ink outlines & multi-stop metallic bevels
 *  - Rendered via msedge.exe --headless=new --default-background-color=00000000
 *  - 2x HighQualityBicubic downsampled to 256x256 (or 320x320 for Boss) crisp transparent PNG in public/sprites/
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'sprites');
const TMP_DIR = path.join(os.tmpdir(), 'titan-serpent-svg-bake');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

const INK = '#080C16';

function wrapSvg(body, defs = '', size = 512) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="background:transparent">
  <defs>${defs}</defs>
  ${body}
</svg>`;
}

const COMMON_DEFS = `
  <linearGradient id="steelDark" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#64748b"/>
    <stop offset="45%" stop-color="#3b4554"/>
    <stop offset="100%" stop-color="#1e2430"/>
  </linearGradient>
  <linearGradient id="steelLight" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#cbd5e1"/>
    <stop offset="50%" stop-color="#7c8ea6"/>
    <stop offset="100%" stop-color="#475569"/>
  </linearGradient>
  <linearGradient id="crimsonArmor" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#ef4444"/>
    <stop offset="50%" stop-color="#991b1b"/>
    <stop offset="100%" stop-color="#450a0a"/>
  </linearGradient>
  <linearGradient id="goldTrim" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#fef08a"/>
    <stop offset="50%" stop-color="#f59e0b"/>
    <stop offset="100%" stop-color="#92400e"/>
  </linearGradient>
  <linearGradient id="cyberHull" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#273558"/>
    <stop offset="50%" stop-color="#11182c"/>
    <stop offset="100%" stop-color="#070b15"/>
  </linearGradient>
  <linearGradient id="cyberCyan" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#a5f3fc"/>
    <stop offset="55%" stop-color="#22d3ee"/>
    <stop offset="100%" stop-color="#0284c7"/>
  </linearGradient>
  <linearGradient id="cyberPink" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#fbcfe8"/>
    <stop offset="45%" stop-color="#f43f97"/>
    <stop offset="100%" stop-color="#86198f"/>
  </linearGradient>
  <linearGradient id="kaijuArmor" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#52b788"/>
    <stop offset="55%" stop-color="#2d6a4f"/>
    <stop offset="100%" stop-color="#1b4332"/>
  </linearGradient>
  <radialGradient id="furnaceGlow" cx="50%" cy="50%" r="50%">
    <stop offset="0%" stop-color="#fff7d6"/>
    <stop offset="45%" stop-color="#fb923c"/>
    <stop offset="100%" stop-color="#dc2626"/>
  </radialGradient>
  <radialGradient id="cyanGlow" cx="50%" cy="50%" r="50%">
    <stop offset="0%" stop-color="#ffffff"/>
    <stop offset="45%" stop-color="#38bdf8"/>
    <stop offset="100%" stop-color="#0369a1"/>
  </radialGradient>
  <pattern id="hazard" width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <rect width="12" height="24" fill="#f59e0b"/>
    <rect x="12" width="12" height="24" fill="#18181b"/>
  </pattern>
`;

const SPRITES = {
  // 1. Heavy Industrial Mech Serpent Head (pointing UP / North)
  head_industrial: {
    targetSize: 220,
    svg: wrapSvg(`
      <!-- Articulated steel mandibles -->
      <path d="M168 188 L138 92 L182 54 L208 110 L194 172 Z" fill="url(#steelLight)" stroke="${INK}" stroke-width="11" stroke-linejoin="round"/>
      <path d="M344 188 L374 92 L330 54 L304 110 L318 172 Z" fill="url(#steelLight)" stroke="${INK}" stroke-width="11" stroke-linejoin="round"/>
      <!-- Glowing inner plasma maw -->
      <polygon points="196,136 256,88 316,136 292,196 220,196" fill="url(#furnaceGlow)" stroke="${INK}" stroke-width="9"/>
      <!-- Side shoulder exhausts -->
      <rect x="86" y="246" width="54" height="128" rx="14" fill="url(#steelDark)" stroke="${INK}" stroke-width="11"/>
      <rect x="372" y="246" width="54" height="128" rx="14" fill="url(#steelDark)" stroke="${INK}" stroke-width="11"/>
      <rect x="96" y="272" width="34" height="22" rx="4" fill="#fb923c" stroke="${INK}" stroke-width="5"/>
      <rect x="96" y="312" width="34" height="22" rx="4" fill="#fb923c" stroke="${INK}" stroke-width="5"/>
      <rect x="382" y="272" width="34" height="22" rx="4" fill="#fb923c" stroke="${INK}" stroke-width="5"/>
      <rect x="382" y="312" width="34" height="22" rx="4" fill="#fb923c" stroke="${INK}" stroke-width="5"/>
      <!-- Main armored cranium -->
      <path d="M132 396 L112 252 L166 146 L256 118 L346 146 L400 252 L380 396 L306 436 L206 436 Z" fill="url(#steelDark)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <!-- Crimson heavy forehead plate -->
      <path d="M174 282 L192 162 L256 138 L320 162 L338 282 L256 322 Z" fill="url(#crimsonArmor)" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/>
      <!-- Specular chamfer highlight -->
      <polygon points="204,174 256,154 274,176 226,204" fill="#fca5a5" opacity="0.45"/>
      <!-- Hazard stripe neck collar -->
      <rect x="164" y="346" width="184" height="44" rx="8" fill="url(#hazard)" stroke="${INK}" stroke-width="9"/>
      <!-- Menacing furnace visor eyes -->
      <polygon points="154,232 222,256 212,282 146,262" fill="url(#furnaceGlow)" stroke="${INK}" stroke-width="8"/>
      <polygon points="358,232 290,256 300,282 366,262" fill="url(#furnaceGlow)" stroke="${INK}" stroke-width="8"/>
      <!-- Gold crown crest & rivets -->
      <polygon points="236,152 256,120 276,152 268,262 244,262" fill="url(#goldTrim)" stroke="${INK}" stroke-width="8"/>
      <circle cx="152" cy="322" r="9" fill="#cbd5e1" stroke="${INK}" stroke-width="5"/>
      <circle cx="360" cy="322" r="9" fill="#cbd5e1" stroke="${INK}" stroke-width="5"/>
      <circle cx="206" cy="408" r="8" fill="#cbd5e1" stroke="${INK}" stroke-width="5"/>
      <circle cx="306" cy="408" r="8" fill="#cbd5e1" stroke="${INK}" stroke-width="5"/>
    `, COMMON_DEFS),
  },

  // 2. Cyber Neon Rogue Dragon Head (pointing UP / North)
  head_cyber: {
    targetSize: 220,
    svg: wrapSvg(`
      <!-- Sweeping holographic neon horns -->
      <path d="M188 262 L92 366 L64 438 L138 398 L206 318 Z" fill="url(#cyberPink)" stroke="${INK}" stroke-width="11" stroke-linejoin="round"/>
      <path d="M324 262 L420 366 L448 438 L374 398 L306 318 Z" fill="url(#cyberPink)" stroke="${INK}" stroke-width="11" stroke-linejoin="round"/>
      <!-- Sleek energy fangs -->
      <polygon points="204,132 182,58 232,102" fill="url(#cyberCyan)" stroke="${INK}" stroke-width="9" stroke-linejoin="round"/>
      <polygon points="308,132 330,58 280,102" fill="url(#cyberCyan)" stroke="${INK}" stroke-width="9" stroke-linejoin="round"/>
      <!-- Obsidian angular dragon skull -->
      <path d="M256 54 L344 176 L388 308 L322 414 L256 442 L190 414 L124 308 L168 176 Z" fill="url(#cyberHull)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <!-- Cyan edge wing blades -->
      <path d="M168 176 L112 246 L136 330 L176 284 Z" fill="url(#cyberCyan)" stroke="${INK}" stroke-width="9" stroke-linejoin="round"/>
      <path d="M344 176 L400 246 L376 330 L336 284 Z" fill="url(#cyberCyan)" stroke="${INK}" stroke-width="9" stroke-linejoin="round"/>
      <!-- Glowing circuit spine -->
      <path d="M256 96 L282 178 L270 368 L256 404 L242 368 L230 178 Z" fill="url(#cyberCyan)" stroke="${INK}" stroke-width="8"/>
      <polygon points="246,162 256,120 266,162 260,340 252,340" fill="#ffffff" opacity="0.8"/>
      <!-- Cyber slit eyes -->
      <polygon points="168,214 232,238 220,264 156,238" fill="#38bdf8" stroke="${INK}" stroke-width="7"/>
      <polygon points="344,214 280,238 292,264 356,238" fill="#38bdf8" stroke="${INK}" stroke-width="7"/>
      <polygon points="184,226 218,240 212,250 178,236" fill="#ffffff"/>
      <polygon points="328,226 294,240 300,250 334,236" fill="#ffffff"/>
      <!-- Rear magenta core node -->
      <polygon points="216,356 256,332 296,356 256,396" fill="url(#cyberPink)" stroke="${INK}" stroke-width="8"/>
    `, COMMON_DEFS),
  },

  // 3. Retro Showa Tokusatsu Kaiju-Mech Head (pointing UP / North)
  head_tokusatsu: {
    targetSize: 220,
    svg: wrapSvg(`
      <!-- Golden kaiju side fins -->
      <polygon points="118,224 64,280 94,356 142,326" fill="url(#goldTrim)" stroke="${INK}" stroke-width="11" stroke-linejoin="round"/>
      <polygon points="394,224 448,280 418,356 370,326" fill="url(#goldTrim)" stroke="${INK}" stroke-width="11" stroke-linejoin="round"/>
      <!-- Chunky armored retro-mecha snout -->
      <rect x="164" y="76" width="184" height="106" rx="18" fill="url(#steelLight)" stroke="${INK}" stroke-width="12"/>
      <!-- Main tokusatsu armored helm -->
      <path d="M126 164 L386 164 L406 376 L342 430 L170 430 L106 376 Z" fill="url(#kaijuArmor)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <!-- Retro brow crest -->
      <polygon points="146,162 256,92 366,162 344,196 168,196" fill="url(#goldTrim)" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/>
      <!-- Glowing red mono-visor -->
      <rect x="148" y="206" width="216" height="58" rx="12" fill="#18181b" stroke="${INK}" stroke-width="10"/>
      <rect x="162" y="218" width="188" height="34" rx="8" fill="url(#furnaceGlow)"/>
      <rect x="224" y="222" width="64" height="24" rx="6" fill="#fffbeb"/>
      <!-- Dorsal golden spine plates -->
      <rect x="224" y="284" width="64" height="44" rx="8" fill="url(#goldTrim)" stroke="${INK}" stroke-width="8"/>
      <rect x="214" y="340" width="84" height="54" rx="10" fill="url(#goldTrim)" stroke="${INK}" stroke-width="8"/>
      <!-- Snout vent grilles -->
      <rect x="192" y="102" width="128" height="14" rx="4" fill="#1e293b"/>
      <rect x="206" y="126" width="100" height="12" rx="4" fill="#1e293b"/>
    `, COMMON_DEFS),
  },

  // 4. Boss Fortress Dreadnought (pointing DOWN / South)
  boss_fortress: {
    targetSize: 280,
    svg: wrapSvg(`
      <!-- Heavy rear thruster pods -->
      <rect x="116" y="64" width="76" height="92" rx="14" fill="url(#steelDark)" stroke="${INK}" stroke-width="11"/>
      <rect x="320" y="64" width="76" height="92" rx="14" fill="url(#steelDark)" stroke="${INK}" stroke-width="11"/>
      <rect x="132" y="50" width="44" height="28" rx="6" fill="url(#furnaceGlow)" stroke="${INK}" stroke-width="7"/>
      <rect x="336" y="50" width="44" height="28" rx="6" fill="url(#furnaceGlow)" stroke="${INK}" stroke-width="7"/>
      <!-- Twin forward siege cannons -->
      <rect x="108" y="324" width="42" height="132" rx="8" fill="url(#steelLight)" stroke="${INK}" stroke-width="11"/>
      <rect x="362" y="324" width="42" height="132" rx="8" fill="url(#steelLight)" stroke="${INK}" stroke-width="11"/>
      <rect x="116" y="424" width="26" height="24" fill="#ef4444"/>
      <rect x="370" y="424" width="26" height="24" fill="#ef4444"/>
      <!-- Colossal hexagonal fortress hull -->
      <path d="M128 112 L384 112 L462 232 L426 364 L322 414 L190 414 L86 364 L50 232 Z" fill="url(#crimsonArmor)" stroke="${INK}" stroke-width="13" stroke-linejoin="round"/>
      <!-- Inner gunmetal deck & hazard trim -->
      <path d="M158 152 L354 152 L404 242 L364 344 L148 344 L108 242 Z" fill="url(#steelDark)" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/>
      <rect x="168" y="168" width="176" height="26" rx="5" fill="url(#hazard)" stroke="${INK}" stroke-width="7"/>
      <!-- Gold armor wing braces -->
      <polygon points="74,232 138,202 152,292 94,324" fill="url(#goldTrim)" stroke="${INK}" stroke-width="9"/>
      <polygon points="438,232 374,202 360,292 418,324" fill="url(#goldTrim)" stroke="${INK}" stroke-width="9"/>
      <!-- Central glowing reactor core -->
      <circle cx="256" cy="264" r="68" fill="#18181b" stroke="url(#goldTrim)" stroke-width="12"/>
      <circle cx="256" cy="264" r="46" fill="url(#furnaceGlow)" stroke="${INK}" stroke-width="8"/>
      <circle cx="242" cy="248" r="14" fill="#ffffff" opacity="0.8"/>
    `, COMMON_DEFS),
  },

  // 5. Skyscraper Tower Rooftop
  bldg_tower: {
    targetSize: 192,
    svg: wrapSvg(`
      <rect x="64" y="44" width="384" height="424" rx="18" fill="url(#steelDark)" stroke="${INK}" stroke-width="14"/>
      <rect x="88" y="68" width="336" height="376" rx="10" fill="url(#steelLight)" stroke="${INK}" stroke-width="9"/>
      <rect x="114" y="96" width="284" height="320" rx="8" fill="#475569" stroke="${INK}" stroke-width="8"/>
      <!-- Helipad circle -->
      <circle cx="256" cy="212" r="78" fill="#334155" stroke="#facc15" stroke-width="10"/>
      <path d="M224 172 L224 252 M288 172 L288 252 M224 212 L288 212" stroke="#fef08a" stroke-width="16" stroke-linecap="round"/>
      <!-- Rooftop AC units & skylight glass -->
      <rect x="134" y="324" width="108" height="68" rx="6" fill="#64748b" stroke="${INK}" stroke-width="7"/>
      <line x1="148" y1="344" x2="228" y2="344" stroke="#1e293b" stroke-width="7"/>
      <line x1="148" y1="364" x2="228" y2="364" stroke="#1e293b" stroke-width="7"/>
      <rect x="264" y="324" width="114" height="68" rx="6" fill="#fbbf24" stroke="${INK}" stroke-width="7"/>
      <rect x="276" y="336" width="38" height="44" fill="#fef08a"/>
      <rect x="326" y="336" width="38" height="44" fill="#fde047"/>
    `, COMMON_DEFS),
  },

  // 6. Energy Reactor Dome Building
  bldg_reactor: {
    targetSize: 192,
    svg: wrapSvg(`
      <rect x="56" y="56" width="400" height="400" rx="28" fill="url(#steelDark)" stroke="${INK}" stroke-width="14"/>
      <!-- Corner hazard bumpers -->
      <rect x="76" y="76" width="84" height="32" rx="6" fill="url(#hazard)" stroke="${INK}" stroke-width="7"/>
      <rect x="352" y="76" width="84" height="32" rx="6" fill="url(#hazard)" stroke="${INK}" stroke-width="7"/>
      <rect x="76" y="404" width="84" height="32" rx="6" fill="url(#hazard)" stroke="${INK}" stroke-width="7"/>
      <rect x="352" y="404" width="84" height="32" rx="6" fill="url(#hazard)" stroke="${INK}" stroke-width="7"/>
      <!-- Cooling pipes -->
      <rect x="228" y="64" width="56" height="384" fill="url(#steelLight)" stroke="${INK}" stroke-width="9"/>
      <rect x="64" y="228" width="384" height="56" fill="url(#steelLight)" stroke="${INK}" stroke-width="9"/>
      <!-- Glowing reactor core dome -->
      <circle cx="256" cy="256" r="126" fill="#1e293b" stroke="${INK}" stroke-width="12"/>
      <circle cx="256" cy="256" r="96" fill="url(#cyanGlow)" stroke="#e0f2fe" stroke-width="10"/>
      <circle cx="256" cy="256" r="52" fill="#ffffff" opacity="0.72"/>
      <circle cx="256" cy="256" r="110" fill="none" stroke="${INK}" stroke-width="8" stroke-dasharray="28 18"/>
    `, COMMON_DEFS),
  },

  // 7. Heavy Industrial Factory
  bldg_factory: {
    targetSize: 192,
    svg: wrapSvg(`
      <rect x="48" y="68" width="416" height="376" rx="16" fill="url(#steelDark)" stroke="${INK}" stroke-width="14"/>
      <!-- Sawtooth metal roof bays -->
      <rect x="74" y="96" width="170" height="320" rx="8" fill="#52525b" stroke="${INK}" stroke-width="9"/>
      <rect x="88" y="114" width="142" height="52" fill="#f59e0b" stroke="${INK}" stroke-width="6"/>
      <rect x="88" y="192" width="142" height="52" fill="#f59e0b" stroke="${INK}" stroke-width="6"/>
      <rect x="88" y="270" width="142" height="52" fill="#f59e0b" stroke="${INK}" stroke-width="6"/>
      <rect x="88" y="346" width="142" height="52" fill="#d97706" stroke="${INK}" stroke-width="6"/>
      <!-- Dual smokestack silos -->
      <circle cx="352" cy="172" r="70" fill="url(#steelLight)" stroke="${INK}" stroke-width="11"/>
      <circle cx="352" cy="172" r="38" fill="#18181b" stroke="#f97316" stroke-width="7"/>
      <circle cx="352" cy="340" r="70" fill="url(#steelLight)" stroke="${INK}" stroke-width="11"/>
      <circle cx="352" cy="340" r="38" fill="#18181b" stroke="#f97316" stroke-width="7"/>
    `, COMMON_DEFS),
  },

  // 8. Military Command Tower
  bldg_command: {
    targetSize: 192,
    svg: wrapSvg(`
      <polygon points="116,52 396,52 460,116 460,396 396,460 116,460 52,396 52,116" fill="url(#steelDark)" stroke="${INK}" stroke-width="14"/>
      <polygon points="144,92 368,92 420,144 420,368 368,420 144,420 92,368 92,144" fill="#334155" stroke="url(#goldTrim)" stroke-width="10"/>
      <!-- Radar dish assembly -->
      <circle cx="256" cy="256" r="108" fill="url(#steelLight)" stroke="${INK}" stroke-width="11"/>
      <circle cx="256" cy="256" r="68" fill="#1e293b" stroke="#38bdf8" stroke-width="7"/>
      <line x1="256" y1="256" x2="342" y2="174" stroke="#facc15" stroke-width="14" stroke-linecap="round"/>
      <circle cx="256" cy="256" r="24" fill="url(#furnaceGlow)" stroke="${INK}" stroke-width="7"/>
    `, COMMON_DEFS),
  },

  // 9. Military Heavy Armored Tank (pointing RIGHT / +X)
  enemy_tank: {
    targetSize: 140,
    svg: wrapSvg(`
      <!-- Heavy armored treads -->
      <rect x="84" y="96" width="320" height="74" rx="18" fill="#18181b" stroke="${INK}" stroke-width="12"/>
      <rect x="84" y="342" width="320" height="74" rx="18" fill="#18181b" stroke="${INK}" stroke-width="12"/>
      <!-- Tread ribs -->
      <g stroke="#52525b" stroke-width="10">
        <line x1="124" y1="106" x2="124" y2="160"/><line x1="184" y1="106" x2="184" y2="160"/><line x1="244" y1="106" x2="244" y2="160"/><line x1="304" y1="106" x2="304" y2="160"/><line x1="364" y1="106" x2="364" y2="160"/>
        <line x1="124" y1="352" x2="124" y2="406"/><line x1="184" y1="352" x2="184" y2="406"/><line x1="244" y1="352" x2="244" y2="406"/><line x1="304" y1="352" x2="304" y2="406"/><line x1="364" y1="352" x2="364" y2="406"/>
      </g>
      <!-- Hull body -->
      <rect x="108" y="152" width="272" height="208" rx="22" fill="url(#steelDark)" stroke="${INK}" stroke-width="12"/>
      <rect x="134" y="176" width="66" height="160" rx="8" fill="#334155" stroke="${INK}" stroke-width="7"/>
      <!-- Long tank cannon barrel -->
      <rect x="278" y="232" width="196" height="48" rx="10" fill="url(#steelLight)" stroke="${INK}" stroke-width="11"/>
      <rect x="444" y="224" width="36" height="64" rx="6" fill="#475569" stroke="${INK}" stroke-width="9"/>
      <!-- Turret dome -->
      <path d="M180 184 L308 198 L334 256 L308 314 L180 328 L156 256 Z" fill="url(#steelLight)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <circle cx="232" cy="256" r="34" fill="#334155" stroke="${INK}" stroke-width="8"/>
      <circle cx="232" cy="256" r="14" fill="#ef4444"/>
    `, COMMON_DEFS),
  },

  // 10. Attack Gunship Chopper Hull (pointing RIGHT / +X, rotor drawn dynamically in code!)
  enemy_chopper: {
    targetSize: 140,
    svg: wrapSvg(`
      <!-- Tail boom & stabilizers -->
      <polygon points="56,232 224,224 224,288 56,280" fill="url(#steelDark)" stroke="${INK}" stroke-width="11" stroke-linejoin="round"/>
      <rect x="48" y="182" width="38" height="148" rx="10" fill="url(#crimsonArmor)" stroke="${INK}" stroke-width="10"/>
      <!-- Stub weapon wings & missile pods -->
      <polygon points="222,102 296,124 316,388 222,410 202,256" fill="url(#steelDark)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <rect x="242" y="114" width="76" height="40" rx="10" fill="url(#goldTrim)" stroke="${INK}" stroke-width="9"/>
      <rect x="242" y="358" width="76" height="40" rx="10" fill="url(#goldTrim)" stroke="${INK}" stroke-width="9"/>
      <!-- Fuselage & canopy -->
      <path d="M174 204 L366 196 L454 256 L366 316 L174 308 Z" fill="url(#steelLight)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <path d="M312 214 L424 256 L312 298 Z" fill="url(#cyanGlow)" stroke="${INK}" stroke-width="9" stroke-linejoin="round"/>
      <!-- Rotor hub -->
      <circle cx="268" cy="256" r="26" fill="#18181b" stroke="#facc15" stroke-width="8"/>
    `, COMMON_DEFS),
  },

  // 11. Defense Bunker Turret (pointing RIGHT / +X)
  enemy_turret: {
    targetSize: 140,
    svg: wrapSvg(`
      <polygon points="132,76 380,76 436,132 436,380 380,436 132,436 76,380 76,132" fill="url(#steelDark)" stroke="${INK}" stroke-width="14"/>
      <circle cx="256" cy="256" r="128" fill="#334155" stroke="${INK}" stroke-width="11"/>
      <!-- Twin heavy autocannons -->
      <rect x="268" y="182" width="194" height="46" rx="8" fill="url(#steelLight)" stroke="${INK}" stroke-width="11"/>
      <rect x="268" y="284" width="194" height="46" rx="8" fill="url(#steelLight)" stroke="${INK}" stroke-width="11"/>
      <!-- Armored cupola -->
      <circle cx="242" cy="256" r="88" fill="url(#crimsonArmor)" stroke="${INK}" stroke-width="12"/>
      <circle cx="242" cy="256" r="36" fill="url(#goldTrim)" stroke="${INK}" stroke-width="8"/>
    `, COMMON_DEFS),
  },
};

function renderSprite(name, spec) {
  const svgPath = path.join(TMP_DIR, `${name}.svg`);
  const rawPng = path.join(TMP_DIR, `${name}_raw.png`);
  const outPng = path.join(OUT_DIR, `${name}.png`);
  fs.writeFileSync(svgPath, spec.svg, 'utf8');

  execFileSync(
    EDGE_PATH,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--default-background-color=00000000',
      '--window-size=512,512',
      `--screenshot=${rawPng}`,
      pathToFileURL(svgPath).href,
    ],
    { stdio: 'pipe' },
  );

  // 2x HighQualityBicubic downsample using Windows System.Drawing (preserves crisp alpha transparency)
  const psScript = `
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Bitmap]::FromFile('${rawPng.replace(/'/g, "''")}')
$dst = New-Object System.Drawing.Bitmap(${spec.targetSize}, ${spec.targetSize}, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($dst)
$g.Clear([System.Drawing.Color]::Transparent)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$g.DrawImage($src, 0, 0, ${spec.targetSize}, ${spec.targetSize})
$dst.Save('${outPng.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $dst.Dispose(); $src.Dispose()
`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript], { stdio: 'pipe' });
  const stat = fs.statSync(outPng);
  console.log(`Baked ${name}.png (${spec.targetSize}px, ${(stat.size / 1024).toFixed(1)} KB)`);
}

let totalBytes = 0;
for (const [name, spec] of Object.entries(SPRITES)) {
  renderSprite(name, spec);
  totalBytes += fs.statSync(path.join(OUT_DIR, `${name}.png`)).size;
}
console.log(`\nTotal baked sprites: ${Object.keys(SPRITES).length}, total size: ${(totalBytes / 1024).toFixed(1)} KB`);
