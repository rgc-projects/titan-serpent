/**
 * V4 High-Detail 4x-Supersampled Icon & Model Baker (1024px SVG -> 256px Retina PNG).
 * Produces crisp beveled sci-fi Powercore UI icons, Turbo Boost emblem, and richly detailed
 * weathered mecha segments/turrets/buildings/trees matching our hand-painted Hero & Boss art.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'sprites');
const TMP_DIR = path.join(os.tmpdir(), 'titan-serpent-v4-bake');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

const INK = '#080C16';
const DEFS = `
  <linearGradient id="gunD" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#6b7a8f"/><stop offset="42%" stop-color="#3c4758"/><stop offset="100%" stop-color="#181f2b"/>
  </linearGradient>
  <linearGradient id="gunL" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#e5edf7"/><stop offset="45%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#475569"/>
  </linearGradient>
  <linearGradient id="concrete" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#d6d3cb"/><stop offset="55%" stop-color="#a8a49c"/><stop offset="100%" stop-color="#78756e"/>
  </linearGradient>
  <linearGradient id="goldB" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#fef9c3"/><stop offset="35%" stop-color="#f59e0b"/><stop offset="75%" stop-color="#b45309"/><stop offset="100%" stop-color="#78350f"/>
  </linearGradient>
  <linearGradient id="redGem" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#ffd0cc"/><stop offset="32%" stop-color="#ff4d45"/><stop offset="72%" stop-color="#b91c1c"/><stop offset="100%" stop-color="#5c0b0b"/>
  </linearGradient>
  <linearGradient id="yelGem" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#fffce0"/><stop offset="32%" stop-color="#ffd23f"/><stop offset="72%" stop-color="#d97706"/><stop offset="100%" stop-color="#78350f"/>
  </linearGradient>
  <linearGradient id="bluGem" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#e0faff"/><stop offset="32%" stop-color="#38bdf8"/><stop offset="72%" stop-color="#0284c7"/><stop offset="100%" stop-color="#0c3c66"/>
  </linearGradient>
  <linearGradient id="orgFire" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#fff7cc"/><stop offset="38%" stop-color="#fb923c"/><stop offset="78%" stop-color="#ea580c"/><stop offset="100%" stop-color="#7c2d12"/>
  </linearGradient>
  <radialGradient id="cyanRad" cx="45%" cy="40%" r="55%">
    <stop offset="0%" stop-color="#ffffff"/><stop offset="38%" stop-color="#67e8f9"/><stop offset="78%" stop-color="#0284c7"/><stop offset="100%" stop-color="#082f49"/>
  </radialGradient>
  <radialGradient id="fireRad" cx="45%" cy="40%" r="55%">
    <stop offset="0%" stop-color="#fffbeb"/><stop offset="40%" stop-color="#fb923c"/><stop offset="80%" stop-color="#dc2626"/><stop offset="100%" stop-color="#450a0a"/>
  </radialGradient>
  <pattern id="haz4" width="28" height="28" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <rect width="14" height="28" fill="#f59e0b"/><rect x="14" width="14" height="28" fill="#18181b"/>
  </pattern>
`;

const wrap = (body) =>
  `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" style="background:transparent"><defs>${DEFS}</defs>${body}</svg>`;

function powercoreIcon(gemGrad, rimColor, emblemSvg) {
  return wrap(`
    <!-- Heavy beveled octagonal reactor housing -->
    <polygon points="154,32 358,32 480,154 480,358 358,480 154,480 32,358 32,154" fill="url(#gunD)" stroke="${INK}" stroke-width="18" stroke-linejoin="round"/>
    <!-- Metallic top bevel highlight -->
    <polygon points="164,54 348,54 458,164 458,348 348,458 164,458 54,348 54,164" fill="url(#gunL)" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/>
    <!-- Recessed dark socket ring -->
    <circle cx="256" cy="256" r="176" fill="#0f172a" stroke="${INK}" stroke-width="14"/>
    <!-- Armored 4-way clamp latches -->
    <rect x="228" y="38" width="56" height="52" rx="10" fill="url(#gunD)" stroke="${INK}" stroke-width="10"/>
    <rect x="228" y="422" width="56" height="52" rx="10" fill="url(#gunD)" stroke="${INK}" stroke-width="10"/>
    <rect x="38" y="228" width="52" height="56" rx="10" fill="url(#gunD)" stroke="${INK}" stroke-width="10"/>
    <rect x="422" y="228" width="52" height="56" rx="10" fill="url(#gunD)" stroke="${INK}" stroke-width="10"/>
    <!-- Faceted glowing Powercore crystal -->
    <circle cx="256" cy="256" r="144" fill="url(#${gemGrad})" stroke="${rimColor}" stroke-width="12"/>
    <polygon points="256,122 368,188 368,324 256,390 144,324 144,188" fill="none" stroke="#ffffff" stroke-opacity="0.38" stroke-width="8"/>
    <!-- Specular crystal gloss crescent -->
    <path d="M158 192 C178 142 232 122 296 132 C240 150 198 184 176 234 Z" fill="#ffffff" opacity="0.52"/>
    <!-- Crisp weapon emblem inside crystal -->
    ${emblemSvg}
    <!-- Corner rivets -->
    <circle cx="118" cy="118" r="12" fill="#e2e8f0" stroke="${INK}" stroke-width="6"/>
    <circle cx="394" cy="118" r="12" fill="#e2e8f0" stroke="${INK}" stroke-width="6"/>
    <circle cx="118" cy="394" r="12" fill="#e2e8f0" stroke="${INK}" stroke-width="6"/>
    <circle cx="394" cy="394" r="12" fill="#e2e8f0" stroke="${INK}" stroke-width="6"/>
  `);
}

const ASSETS = {
  // 1. Red Siege Cannon Powercore UI Icon
  icon_core_red: {
    size: 220,
    svg: powercoreIcon(
      'redGem',
      '#fca5a5',
      `
        <g stroke="${INK}" stroke-width="10" stroke-linejoin="round">
          <!-- Heavy artillery rocket/shell emblem -->
          <path d="M256 154 C292 184 304 226 300 282 L212 282 C208 226 220 184 256 154 Z" fill="#fff5f5"/>
          <polygon points="212,256 178,312 222,298" fill="#fef08a"/>
          <polygon points="300,256 334,312 290,298" fill="#fef08a"/>
          <rect x="224" y="282" width="64" height="32" rx="6" fill="#fed7aa"/>
          <polygon points="234,314 256,360 278,314" fill="#fef08a"/>
          <circle cx="256" cy="224" r="18" fill="#dc2626"/>
        </g>
      `,
    ),
  },

  // 2. Yellow Gatling Powercore UI Icon
  icon_core_yellow: {
    size: 220,
    svg: powercoreIcon(
      'yelGem',
      '#fef08a',
      `
        <g stroke="${INK}" stroke-width="10" stroke-linejoin="round">
          <!-- Triple rapid-fire bullet / rotary gatling emblem -->
          <path d="M188 188 C188 164 202 152 212 152 C222 152 236 164 236 188 L236 326 L188 326 Z" fill="#fffbeb"/>
          <path d="M232 162 C232 138 246 126 256 126 C266 126 280 138 280 162 L280 340 L232 340 Z" fill="#ffffff"/>
          <path d="M276 188 C276 164 290 152 300 152 C310 152 324 164 324 188 L324 326 L276 326 Z" fill="#fffbeb"/>
          <rect x="176" y="264" width="160" height="30" rx="8" fill="#f59e0b"/>
        </g>
      `,
    ),
  },

  // 3. Blue Arc Shield Powercore UI Icon
  icon_core_blue: {
    size: 220,
    svg: powercoreIcon(
      'bluGem',
      '#bae6fd',
      `
        <g stroke="${INK}" stroke-width="10" stroke-linejoin="round">
          <!-- Shield + high-voltage lightning bolt emblem -->
          <path d="M256 142 L344 176 L332 284 C324 326 290 356 256 372 C222 356 188 326 180 284 L168 176 Z" fill="#0c4a6e" fill-opacity="0.72"/>
          <polygon points="274,158 206,262 254,262 234,352 310,238 260,238" fill="#ffffff"/>
        </g>
      `,
    ),
  },

  // 4. Armored Plasma Drill Boost UI Icon
  icon_boost: {
    size: 220,
    svg: wrap(`
      <circle cx="256" cy="256" r="228" fill="url(#gunD)" stroke="${INK}" stroke-width="18"/>
      <circle cx="256" cy="256" r="196" fill="url(#goldB)" stroke="${INK}" stroke-width="12"/>
      <circle cx="256" cy="256" r="168" fill="url(#orgFire)" stroke="${INK}" stroke-width="12"/>
      <!-- Metallic gloss arc -->
      <path d="M126 184 C156 116 232 94 316 112 C240 132 184 176 154 236 Z" fill="#ffffff" opacity="0.45"/>
      <!-- Double turbo forward chevrons / plasma drill spear -->
      <polygon points="256,112 362,248 308,248 308,300 256,242 204,300 204,248 150,248" fill="#ffffff" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <polygon points="256,262 342,356 296,356 256,312 216,356 170,356" fill="#fef08a" stroke="${INK}" stroke-width="11" stroke-linejoin="round"/>
    `),
  },

  // 5. Upgraded T1-T3 Weathered Armored Serpent Chassis (matching hand-painted Industrial Head!)
  seg_t1: {
    size: 192,
    svg: wrap(`
      <!-- Hydraulic side linkages -->
      <rect x="44" y="212" width="424" height="88" rx="22" fill="#1e293b" stroke="${INK}" stroke-width="14"/>
      <!-- Beveled heavy hexagonal armor shell -->
      <path d="M144 68 L368 68 L442 256 L368 444 L144 444 L70 256 Z" fill="url(#gunD)" stroke="${INK}" stroke-width="18" stroke-linejoin="round"/>
      <path d="M168 104 L344 104 L404 256 L344 408 L168 408 L108 256 Z" fill="url(#gunL)" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/>
      <!-- Battle-scuffed armor panel seams -->
      <line x1="144" y1="68" x2="188" y2="162" stroke="${INK}" stroke-width="8"/>
      <line x1="368" y1="68" x2="324" y2="162" stroke="${INK}" stroke-width="8"/>
      <line x1="144" y1="444" x2="188" y2="350" stroke="${INK}" stroke-width="8"/>
      <line x1="368" y1="444" x2="324" y2="350" stroke="${INK}" stroke-width="8"/>
      <!-- Recessed dark energy core socket -->
      <circle cx="256" cy="256" r="118" fill="#0b1120" stroke="${INK}" stroke-width="14"/>
      <circle cx="256" cy="256" r="102" fill="none" stroke="#64748b" stroke-width="8" stroke-dasharray="26 16"/>
      <!-- Steel rivets -->
      <circle cx="152" cy="144" r="12" fill="#e2e8f0" stroke="${INK}" stroke-width="6"/>
      <circle cx="360" cy="144" r="12" fill="#e2e8f0" stroke="${INK}" stroke-width="6"/>
      <circle cx="152" cy="368" r="12" fill="#e2e8f0" stroke="${INK}" stroke-width="6"/>
      <circle cx="360" cy="368" r="12" fill="#e2e8f0" stroke="${INK}" stroke-width="6"/>
    `),
  },

  seg_t2: {
    size: 208,
    svg: wrap(`
      <!-- Heavy angled armored shoulder pods with hazard accents -->
      <polygon points="104,132 22,196 22,316 104,380 144,256" fill="url(#goldB)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <polygon points="408,132 490,196 490,316 408,380 368,256" fill="url(#goldB)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <!-- Armored octagonal main body -->
      <path d="M134 56 L378 56 L444 186 L444 326 L378 456 L134 456 L68 326 L68 186 Z" fill="url(#gunD)" stroke="${INK}" stroke-width="18" stroke-linejoin="round"/>
      <path d="M164 92 L348 92 L404 202 L404 310 L348 420 L164 420 L108 310 L108 202 Z" fill="url(#gunL)" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/>
      <rect x="184" y="64" width="144" height="30" rx="6" fill="url(#haz4)" stroke="${INK}" stroke-width="8"/>
      <rect x="184" y="418" width="144" height="30" rx="6" fill="url(#haz4)" stroke="${INK}" stroke-width="8"/>
      <circle cx="256" cy="256" r="124" fill="#0b1120" stroke="url(#goldB)" stroke-width="14"/>
    `),
  },

  seg_t3: {
    size: 224,
    svg: wrap(`
      <!-- Dreadnought spiked heavy wing armor -->
      <polygon points="108,96 14,172 34,340 108,416 154,256" fill="url(#goldB)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <polygon points="404,96 498,172 478,340 404,416 358,256" fill="url(#goldB)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <!-- Massive riveted dreadnought fortress hull -->
      <path d="M132 42 L380 42 L454 166 L454 346 L380 470 L132 470 L58 346 L58 166 Z" fill="url(#gunD)" stroke="${INK}" stroke-width="18" stroke-linejoin="round"/>
      <rect x="164" y="54" width="184" height="40" rx="8" fill="url(#haz4)" stroke="${INK}" stroke-width="9"/>
      <rect x="164" y="418" width="184" height="40" rx="8" fill="url(#haz4)" stroke="${INK}" stroke-width="9"/>
      <!-- Crimson dreadnought trim plates -->
      <polygon points="94,166 154,124 154,388 94,346" fill="#991b1b" stroke="${INK}" stroke-width="10"/>
      <polygon points="418,166 358,124 358,388 418,346" fill="#991b1b" stroke="${INK}" stroke-width="10"/>
      <circle cx="256" cy="256" r="134" fill="#0b1120" stroke="url(#goldB)" stroke-width="16"/>
      <circle cx="256" cy="256" r="108" fill="none" stroke="#fef08a" stroke-width="7" stroke-dasharray="24 14"/>
    `),
  },

  // 6. Upgraded Weathered Heavy Mecha Turrets (pointing RIGHT / +X)
  turret_t1: {
    size: 192,
    svg: wrap(`
      <rect x="256" y="216" width="218" height="80" rx="14" fill="url(#gunL)" stroke="${INK}" stroke-width="16"/>
      <rect x="336" y="226" width="66" height="60" fill="#334155" stroke="${INK}" stroke-width="8"/>
      <rect x="424" y="204" width="54" height="104" rx="10" fill="url(#gunD)" stroke="${INK}" stroke-width="14"/>
      <circle cx="256" cy="256" r="76" fill="url(#gunD)" stroke="${INK}" stroke-width="16"/>
      <circle cx="256" cy="256" r="52" fill="url(#gunL)" stroke="${INK}" stroke-width="10"/>
    `),
  },

  turret_t2: {
    size: 208,
    svg: wrap(`
      <rect x="252" y="158" width="224" height="64" rx="12" fill="url(#gunL)" stroke="${INK}" stroke-width="15"/>
      <rect x="252" y="290" width="224" height="64" rx="12" fill="url(#gunL)" stroke="${INK}" stroke-width="15"/>
      <rect x="426" y="148" width="52" height="84" rx="8" fill="url(#goldB)" stroke="${INK}" stroke-width="12"/>
      <rect x="426" y="280" width="52" height="84" rx="8" fill="url(#goldB)" stroke="${INK}" stroke-width="12"/>
      <rect x="178" y="168" width="156" height="176" rx="28" fill="url(#gunD)" stroke="${INK}" stroke-width="16"/>
      <rect x="196" y="192" width="44" height="128" rx="8" fill="#991b1b" stroke="${INK}" stroke-width="8"/>
    `),
  },

  turret_t3: {
    size: 224,
    svg: wrap(`
      <rect x="248" y="124" width="214" height="56" rx="10" fill="url(#gunL)" stroke="${INK}" stroke-width="14"/>
      <rect x="256" y="218" width="242" height="76" rx="12" fill="url(#goldB)" stroke="${INK}" stroke-width="16"/>
      <rect x="248" y="332" width="214" height="56" rx="10" fill="url(#gunL)" stroke="${INK}" stroke-width="14"/>
      <rect x="448" y="206" width="48" height="100" rx="8" fill="url(#gunD)" stroke="${INK}" stroke-width="12"/>
      <path d="M168 144 L334 166 L362 256 L334 346 L168 368 L142 256 Z" fill="url(#gunD)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <path d="M188 186 L284 198 L284 314 L188 326 Z" fill="#991b1b" stroke="${INK}" stroke-width="9"/>
    `),
  },

  // 7. Upgraded Sunlit Concrete & Steel Industrial Factory (matching V4 Skyscraper warmth!)
  bldg_factory: {
    size: 240,
    svg: wrap(`
      <!-- 2.5D south-edge building facade -->
      <rect x="48" y="420" width="416" height="44" rx="8" fill="#475569" stroke="${INK}" stroke-width="14"/>
      <rect x="76" y="432" width="52" height="18" fill="#fbbf24"/><rect x="156" y="432" width="52" height="18" fill="#fbbf24"/>
      <rect x="236" y="432" width="52" height="18" fill="#fbbf24"/><rect x="316" y="432" width="52" height="18" fill="#fbbf24"/>
      <!-- Main sunlit concrete roof slab -->
      <rect x="44" y="46" width="424" height="384" rx="16" fill="url(#concrete)" stroke="${INK}" stroke-width="16"/>
      <!-- Sawtooth skylight bays with cast shadows -->
      <rect x="76" y="82" width="186" height="314" rx="8" fill="#64748b" stroke="${INK}" stroke-width="10"/>
      <rect x="92" y="100" width="154" height="54" fill="url(#orgFire)" stroke="${INK}" stroke-width="8"/>
      <rect x="92" y="176" width="154" height="54" fill="url(#orgFire)" stroke="${INK}" stroke-width="8"/>
      <rect x="92" y="252" width="154" height="54" fill="url(#orgFire)" stroke="${INK}" stroke-width="8"/>
      <rect x="92" y="328" width="154" height="50" fill="#475569" stroke="${INK}" stroke-width="8"/>
      <!-- Steel ducts & pipes -->
      <path d="M262 162 L322 162 M262 326 L322 326" stroke="url(#gunL)" stroke-width="24" stroke-linecap="round"/>
      <!-- Twin industrial furnace smokestacks -->
      <circle cx="364" cy="162" r="76" fill="url(#gunL)" stroke="${INK}" stroke-width="13"/>
      <circle cx="364" cy="162" r="46" fill="#18181b" stroke="#f59e0b" stroke-width="8"/>
      <circle cx="364" cy="162" r="22" fill="url(#fireRad)"/>
      <circle cx="364" cy="326" r="76" fill="url(#gunL)" stroke="${INK}" stroke-width="13"/>
      <circle cx="364" cy="326" r="46" fill="#18181b" stroke="#f59e0b" stroke-width="8"/>
      <circle cx="364" cy="326" r="22" fill="url(#fireRad)"/>
    `),
  },

  // 8. Upgraded Sunlit Energy Reactor Dome Facility
  bldg_reactor: {
    size: 240,
    svg: wrap(`
      <rect x="52" y="422" width="408" height="42" rx="8" fill="#475569" stroke="${INK}" stroke-width="14"/>
      <rect x="48" y="48" width="416" height="384" rx="28" fill="url(#concrete)" stroke="${INK}" stroke-width="16"/>
      <rect x="74" y="74" width="92" height="34" rx="6" fill="url(#haz4)" stroke="${INK}" stroke-width="8"/>
      <rect x="346" y="74" width="92" height="34" rx="6" fill="url(#haz4)" stroke="${INK}" stroke-width="8"/>
      <rect x="74" y="374" width="92" height="34" rx="6" fill="url(#haz4)" stroke="${INK}" stroke-width="8"/>
      <rect x="346" y="374" width="92" height="34" rx="6" fill="url(#haz4)" stroke="${INK}" stroke-width="8"/>
      <rect x="226" y="58" width="60" height="364" fill="url(#gunL)" stroke="${INK}" stroke-width="10"/>
      <rect x="58" y="210" width="396" height="60" fill="url(#gunL)" stroke="${INK}" stroke-width="10"/>
      <circle cx="256" cy="240" r="132" fill="url(#gunD)" stroke="${INK}" stroke-width="14"/>
      <circle cx="256" cy="240" r="98" fill="url(#cyanRad)" stroke="#e0f2fe" stroke-width="10"/>
      <circle cx="238" cy="220" r="34" fill="#ffffff" opacity="0.72"/>
      <circle cx="256" cy="240" r="114" fill="none" stroke="${INK}" stroke-width="9" stroke-dasharray="28 18"/>
    `),
  },

  // 9. Upgraded Sunlit Military Radar Command Center
  bldg_command: {
    size: 240,
    svg: wrap(`
      <rect x="64" y="422" width="384" height="42" rx="8" fill="#475569" stroke="${INK}" stroke-width="14"/>
      <polygon points="118,46 394,46 460,112 460,368 394,434 118,434 52,368 52,112" fill="url(#concrete)" stroke="${INK}" stroke-width="16"/>
      <polygon points="146,82 366,82 422,138 422,342 366,398 146,398 90,342 90,138" fill="url(#gunD)" stroke="url(#goldB)" stroke-width="11"/>
      <circle cx="256" cy="240" r="116" fill="url(#gunL)" stroke="${INK}" stroke-width="13"/>
      <circle cx="256" cy="240" r="76" fill="#0f172a" stroke="#38bdf8" stroke-width="8"/>
      <line x1="256" y1="240" x2="348" y2="152" stroke="#facc15" stroke-width="16" stroke-linecap="round"/>
      <circle cx="256" cy="240" r="28" fill="url(#fireRad)" stroke="${INK}" stroke-width="8"/>
    `),
  },

  // 10. Lush Multi-Layered Urban Park Tree
  prop_tree: {
    size: 160,
    svg: wrap(`
      <!-- Concrete tree planter bed -->
      <rect x="116" y="116" width="280" height="280" rx="44" fill="url(#concrete)" stroke="${INK}" stroke-width="14"/>
      <rect x="144" y="144" width="224" height="224" rx="30" fill="#5c4033" stroke="${INK}" stroke-width="8"/>
      <!-- Rich layered foliage puffs with sunlit highlights -->
      <circle cx="268" cy="274" r="154" fill="#143628" stroke="${INK}" stroke-width="16"/>
      <circle cx="196" cy="222" r="102" fill="#1e563b" stroke="${INK}" stroke-width="13"/>
      <circle cx="318" cy="230" r="96" fill="#1e563b" stroke="${INK}" stroke-width="13"/>
      <circle cx="246" cy="316" r="92" fill="#1e563b" stroke="${INK}" stroke-width="13"/>
      <circle cx="222" cy="204" r="78" fill="#3a9263" stroke="${INK}" stroke-width="11"/>
      <circle cx="294" cy="226" r="64" fill="#3a9263" stroke="${INK}" stroke-width="10"/>
      <circle cx="206" cy="184" r="40" fill="#74c69d"/>
      <circle cx="192" cy="172" r="18" fill="#b7e4c7"/>
    `),
  },
};

for (const [name, spec] of Object.entries(ASSETS)) {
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
      '--force-device-scale-factor=2',
      '--default-background-color=00000000',
      '--window-size=512,512',
      `--screenshot=${rawPng}`,
      pathToFileURL(svgPath).href,
    ],
    { stdio: 'pipe' },
  );
  const ps = `
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Bitmap]::FromFile('${rawPng.replace(/'/g, "''")}')
$dst = New-Object System.Drawing.Bitmap(${spec.size}, ${spec.size}, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($dst)
$g.Clear([System.Drawing.Color]::Transparent)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$g.DrawImage($src, 0, 0, ${spec.size}, ${spec.size})
$dst.Save('${outPng.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $dst.Dispose(); $src.Dispose()
`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { stdio: 'pipe' });
  console.log(`Baked V4 ${name}.png (${spec.size}px, ${(fs.statSync(outPng).size / 1024).toFixed(1)} KB)`);
}
