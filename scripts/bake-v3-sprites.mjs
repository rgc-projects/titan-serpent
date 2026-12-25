/**
 * V3 Cohesive Route B HD Sprite Baker (12 additional environment, boss & theme sprites).
 * Uses 2x supersampled layered SVG -> Headless Edge transparent PNG -> HighQualityBicubic downsample.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'sprites');
const TMP_DIR = path.join(os.tmpdir(), 'titan-serpent-v3-bake');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

const INK = '#080C16';
const DEFS = `
  <linearGradient id="steelD" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#64748b"/><stop offset="50%" stop-color="#334155"/><stop offset="100%" stop-color="#141b26"/>
  </linearGradient>
  <linearGradient id="steelL" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#e2e8f0"/><stop offset="55%" stop-color="#7c8ea6"/><stop offset="100%" stop-color="#3f4c60"/>
  </linearGradient>
  <linearGradient id="ironRed" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#dc2626"/><stop offset="55%" stop-color="#7f1d1d"/><stop offset="100%" stop-color="#3b0a0a"/>
  </linearGradient>
  <linearGradient id="goldM" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#fef08a"/><stop offset="50%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#92400e"/>
  </linearGradient>
  <linearGradient id="cyberDark" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#1e2948"/><stop offset="55%" stop-color="#0f172a"/><stop offset="100%" stop-color="#060913"/>
  </linearGradient>
  <linearGradient id="cyberCyan" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#cffafe"/><stop offset="55%" stop-color="#22d3ee"/><stop offset="100%" stop-color="#0284c7"/>
  </linearGradient>
  <linearGradient id="cyberPink" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#fbcfe8"/><stop offset="50%" stop-color="#ec4899"/><stop offset="100%" stop-color="#86198f"/>
  </linearGradient>
  <linearGradient id="tokuStone" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#d6cfa6"/><stop offset="55%" stop-color="#9c946b"/><stop offset="100%" stop-color="#5e5a3e"/>
  </linearGradient>
  <linearGradient id="tokuOlive" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#84a98c"/><stop offset="55%" stop-color="#52796f"/><stop offset="100%" stop-color="#2f3e46"/>
  </linearGradient>
  <radialGradient id="fireCore" cx="50%" cy="50%" r="50%">
    <stop offset="0%" stop-color="#fffbeb"/><stop offset="45%" stop-color="#fb923c"/><stop offset="100%" stop-color="#dc2626"/>
  </radialGradient>
  <radialGradient id="cyanCore" cx="50%" cy="50%" r="50%">
    <stop offset="0%" stop-color="#ffffff"/><stop offset="45%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#0369a1"/>
  </radialGradient>
  <pattern id="haz" width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <rect width="12" height="24" fill="#f59e0b"/><rect x="12" width="12" height="24" fill="#18181b"/>
  </pattern>
`;

const wrap = (body) =>
  `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" style="background:transparent"><defs>${DEFS}</defs>${body}</svg>`;

const SPRITES = {
  // 1. Boss 1: 铁幕重炮列车 (Heavy Armored Artillery Train, pointing DOWN / South)
  boss_train: {
    size: 280,
    svg: wrap(`
      <!-- Heavy steel railway crawler treads -->
      <rect x="76" y="48" width="66" height="368" rx="14" fill="#18181b" stroke="${INK}" stroke-width="12"/>
      <rect x="370" y="48" width="66" height="368" rx="14" fill="#18181b" stroke="${INK}" stroke-width="12"/>
      <g stroke="#52525b" stroke-width="10">
        <line x1="84" y1="90" x2="134" y2="90"/><line x1="84" y1="150" x2="134" y2="150"/><line x1="84" y1="210" x2="134" y2="210"/><line x1="84" y1="270" x2="134" y2="270"/><line x1="84" y1="330" x2="134" y2="330"/><line x1="84" y1="382" x2="134" y2="382"/>
        <line x1="378" y1="90" x2="428" y2="90"/><line x1="378" y1="150" x2="428" y2="150"/><line x1="378" y1="210" x2="428" y2="210"/><line x1="378" y1="270" x2="428" y2="270"/><line x1="378" y1="330" x2="428" y2="330"/><line x1="378" y1="382" x2="428" y2="382"/>
      </g>
      <!-- Massive cowcatcher ramming plow at front (bottom) -->
      <polygon points="104,384 408,384 352,474 256,492 160,474" fill="url(#haz)" stroke="${INK}" stroke-width="13" stroke-linejoin="round"/>
      <line x1="208" y1="392" x2="208" y2="478" stroke="${INK}" stroke-width="9"/>
      <line x1="256" y1="392" x2="256" y2="486" stroke="${INK}" stroke-width="9"/>
      <line x1="304" y1="392" x2="304" y2="478" stroke="${INK}" stroke-width="9"/>
      <!-- Main locomotive armored hull -->
      <rect x="122" y="42" width="268" height="354" rx="22" fill="url(#steelD)" stroke="${INK}" stroke-width="13"/>
      <rect x="148" y="68" width="216" height="302" rx="14" fill="url(#ironRed)" stroke="${INK}" stroke-width="10"/>
      <!-- Boiler exhaust stacks -->
      <circle cx="194" cy="116" r="28" fill="#18181b" stroke="url(#goldM)" stroke-width="9"/>
      <circle cx="318" cy="116" r="28" fill="#18181b" stroke="url(#goldM)" stroke-width="9"/>
      <circle cx="194" cy="116" r="14" fill="url(#fireCore)"/>
      <circle cx="318" cy="116" r="14" fill="url(#fireCore)"/>
      <!-- Heavy twin siege railway cannons -->
      <rect x="206" y="252" width="38" height="196" rx="8" fill="url(#steelL)" stroke="${INK}" stroke-width="11"/>
      <rect x="268" y="252" width="38" height="196" rx="8" fill="url(#steelL)" stroke="${INK}" stroke-width="11"/>
      <rect x="202" y="410" width="46" height="32" rx="5" fill="#475569" stroke="${INK}" stroke-width="8"/>
      <rect x="264" y="410" width="46" height="32" rx="5" fill="#475569" stroke="${INK}" stroke-width="8"/>
      <!-- Central armored turret cupola -->
      <path d="M174 166 L338 166 L360 250 L328 312 L184 312 L152 250 Z" fill="url(#steelL)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <rect x="190" y="188" width="132" height="28" rx="6" fill="url(#haz)" stroke="${INK}" stroke-width="7"/>
      <circle cx="256" cy="256" r="36" fill="url(#fireCore)" stroke="${INK}" stroke-width="9"/>
    `),
  },

  // 2. Boss 2: 天穹轨道巨像 (Orbital Plasma Colossus Fortress, pointing DOWN / South)
  boss_colossus: {
    size: 280,
    svg: wrap(`
      <!-- Outer orbital stabilizer ring -->
      <circle cx="256" cy="256" r="212" fill="none" stroke="${INK}" stroke-width="34"/>
      <circle cx="256" cy="256" r="212" fill="none" stroke="url(#cyberCyan)" stroke-width="16" stroke-dasharray="96 42"/>
      <!-- Quad heavy orbital railgun arms -->
      <polygon points="88,162 28,256 88,350 156,310 156,202" fill="url(#cyberDark)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <polygon points="424,162 484,256 424,350 356,310 356,202" fill="url(#cyberDark)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <rect x="156" y="340" width="44" height="132" rx="10" fill="url(#cyberCyan)" stroke="${INK}" stroke-width="11"/>
      <rect x="312" y="340" width="44" height="132" rx="10" fill="url(#cyberCyan)" stroke="${INK}" stroke-width="11"/>
      <!-- Hexagonal armored citadel -->
      <polygon points="256,52 404,148 404,352 256,436 108,352 108,148" fill="url(#cyberDark)" stroke="${INK}" stroke-width="14" stroke-linejoin="round"/>
      <polygon points="256,96 364,166 364,334 256,392 148,334 148,166" fill="#1e293b" stroke="url(#goldM)" stroke-width="10" stroke-linejoin="round"/>
      <!-- Glowing orbital core -->
      <circle cx="256" cy="248" r="82" fill="#090d1a" stroke="url(#cyberPink)" stroke-width="12"/>
      <circle cx="256" cy="248" r="56" fill="url(#cyanCore)" stroke="${INK}" stroke-width="8"/>
      <circle cx="242" cy="232" r="16" fill="#ffffff" opacity="0.88"/>
      <!-- Gold circuit veins -->
      <path d="M256 102 L256 164 M256 332 L256 388 M152 248 L174 248 M338 248 L360 248" stroke="#facc15" stroke-width="11" stroke-linecap="round"/>
    `),
  },

  // 3. Cyber Skyscraper (Obsidian + Neon Circuit Rooftop)
  bldg_cyber_tower: {
    size: 192,
    svg: wrap(`
      <rect x="58" y="44" width="396" height="424" rx="18" fill="url(#cyberDark)" stroke="${INK}" stroke-width="14"/>
      <rect x="82" y="68" width="348" height="376" rx="10" fill="#111b33" stroke="#22d3ee" stroke-width="8"/>
      <!-- Neon data conduit lines -->
      <path d="M104 124 L204 124 L236 156 L396 156 M104 374 L276 374 L308 342 L396 342" fill="none" stroke="#ec4899" stroke-width="10" stroke-linecap="round"/>
      <!-- Holographic landing pad -->
      <polygon points="256,158 342,208 342,304 256,354 170,304 170,208" fill="#090f20" stroke="#22d3ee" stroke-width="10"/>
      <polygon points="256,192 312,224 312,288 256,320 200,288 200,224" fill="url(#cyanCore)" opacity="0.85"/>
      <!-- Corner cyber vents -->
      <rect x="104" y="88" width="56" height="22" rx="4" fill="#38bdf8"/>
      <rect x="352" y="88" width="56" height="22" rx="4" fill="#f43f97"/>
      <rect x="104" y="398" width="56" height="22" rx="4" fill="#f43f97"/>
      <rect x="352" y="398" width="56" height="22" rx="4" fill="#38bdf8"/>
    `),
  },

  // 4. Cyber Neon Core Reactor
  bldg_cyber_reactor: {
    size: 192,
    svg: wrap(`
      <polygon points="128,48 384,48 464,128 464,384 384,464 128,464 48,384 48,128" fill="url(#cyberDark)" stroke="${INK}" stroke-width="14"/>
      <polygon points="150,76 362,76 436,150 436,362 362,436 150,436 76,362 76,150" fill="#131c36" stroke="#ec4899" stroke-width="9"/>
      <circle cx="256" cy="256" r="126" fill="#070b16" stroke="#22d3ee" stroke-width="12"/>
      <circle cx="256" cy="256" r="88" fill="url(#cyberPink)" stroke="#ffffff" stroke-width="8"/>
      <circle cx="256" cy="256" r="44" fill="#ffffff" opacity="0.85"/>
      <line x1="256" y1="68" x2="256" y2="128" stroke="#22d3ee" stroke-width="14"/>
      <line x1="256" y1="384" x2="256" y2="444" stroke="#22d3ee" stroke-width="14"/>
      <line x1="68" y1="256" x2="128" y2="256" stroke="#22d3ee" stroke-width="14"/>
      <line x1="384" y1="256" x2="444" y2="256" stroke="#22d3ee" stroke-width="14"/>
    `),
  },

  // 5. Tokusatsu Retro Showa Stepped Tower (Crisp Hard-Edge Blocky Pixel-Arcade Feel)
  bldg_toku_tower: {
    size: 192,
    svg: wrap(`
      <rect x="60" y="48" width="392" height="416" fill="url(#tokuStone)" stroke="${INK}" stroke-width="16"/>
      <rect x="92" y="80" width="328" height="352" fill="#e7dfb8" stroke="${INK}" stroke-width="10"/>
      <!-- Retro rooftop water tank & antenna penthouse -->
      <rect x="116" y="104" width="156" height="140" fill="url(#tokuOlive)" stroke="${INK}" stroke-width="10"/>
      <rect x="136" y="124" width="44" height="44" fill="#f59e0b" stroke="${INK}" stroke-width="6"/>
      <rect x="204" y="124" width="44" height="44" fill="#f59e0b" stroke="${INK}" stroke-width="6"/>
      <rect x="304" y="108" width="88" height="88" fill="#d97706" stroke="${INK}" stroke-width="10"/>
      <rect x="324" y="128" width="48" height="48" fill="#fef08a" stroke="${INK}" stroke-width="6"/>
      <!-- Pixel-stepped skylights -->
      <rect x="116" y="280" width="280" height="52" fill="#3b82f6" stroke="${INK}" stroke-width="9"/>
      <rect x="132" y="294" width="72" height="24" fill="#bae6fd"/>
      <rect x="220" y="294" width="72" height="24" fill="#bae6fd"/>
      <rect x="308" y="294" width="72" height="24" fill="#bae6fd"/>
      <rect x="116" y="356" width="280" height="48" fill="#78716c" stroke="${INK}" stroke-width="9"/>
    `),
  },

  // 6. Tokusatsu Retro Power Plant / Factory
  bldg_toku_factory: {
    size: 192,
    svg: wrap(`
      <rect x="52" y="64" width="408" height="384" fill="url(#tokuOlive)" stroke="${INK}" stroke-width="16"/>
      <rect x="80" y="92" width="192" height="328" fill="#c2b88d" stroke="${INK}" stroke-width="10"/>
      <rect x="100" y="116" width="152" height="56" fill="#dc2626" stroke="${INK}" stroke-width="8"/>
      <rect x="100" y="196" width="152" height="56" fill="#f59e0b" stroke="${INK}" stroke-width="8"/>
      <rect x="100" y="276" width="152" height="56" fill="#dc2626" stroke="${INK}" stroke-width="8"/>
      <rect x="100" y="352" width="152" height="48" fill="#475569" stroke="${INK}" stroke-width="8"/>
      <!-- Twin retro blocky chimneys -->
      <rect x="304" y="108" width="124" height="124" fill="#e7dfb8" stroke="${INK}" stroke-width="12"/>
      <rect x="332" y="136" width="68" height="68" fill="#18181b" stroke="#f97316" stroke-width="8"/>
      <rect x="304" y="280" width="124" height="124" fill="#e7dfb8" stroke="${INK}" stroke-width="12"/>
      <rect x="332" y="308" width="68" height="68" fill="#18181b" stroke="#f97316" stroke-width="8"/>
    `),
  },

  // 7. Armored Police Cruiser (pointing RIGHT / +X)
  prop_police: {
    size: 96,
    svg: wrap(`
      <rect x="72" y="132" width="368" height="248" rx="48" fill="#1e293b" stroke="${INK}" stroke-width="18"/>
      <rect x="164" y="148" width="176" height="216" rx="22" fill="#f8fafc" stroke="${INK}" stroke-width="12"/>
      <!-- Windshield & rear glass -->
      <polygon points="316,164 388,184 388,328 316,348" fill="#38bdf8" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <polygon points="104,180 166,166 166,346 104,332" fill="#0ea5e9" stroke="${INK}" stroke-width="11" stroke-linejoin="round"/>
      <!-- Roof siren lightbar housing -->
      <rect x="234" y="176" width="44" height="78" rx="8" fill="#ef4444" stroke="${INK}" stroke-width="9"/>
      <rect x="234" y="258" width="44" height="78" rx="8" fill="#3b82f6" stroke="${INK}" stroke-width="9"/>
      <!-- Front headlights -->
      <rect x="412" y="160" width="24" height="44" rx="6" fill="#fef08a"/>
      <rect x="412" y="308" width="24" height="44" rx="6" fill="#fef08a"/>
    `),
  },

  // 8. Urban Civilian Sedan (pointing RIGHT / +X)
  prop_sedan: {
    size: 96,
    svg: wrap(`
      <rect x="78" y="142" width="356" height="228" rx="52" fill="#d97706" stroke="${INK}" stroke-width="18"/>
      <rect x="168" y="164" width="160" height="184" rx="26" fill="#fbbf24" stroke="${INK}" stroke-width="11"/>
      <polygon points="314,176 382,194 382,318 314,336" fill="#7dd3fc" stroke="${INK}" stroke-width="11" stroke-linejoin="round"/>
      <polygon points="112,192 168,178 168,334 112,320" fill="#38bdf8" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/>
      <rect x="410" y="172" width="22" height="36" rx="5" fill="#fef9c3"/>
      <rect x="410" y="304" width="22" height="36" rx="5" fill="#fef9c3"/>
    `),
  },

  // 9. Stylized Cel-Shaded Urban Tree Cluster
  prop_tree: {
    size: 112,
    svg: wrap(`
      <!-- Tree planter curb -->
      <rect x="132" y="132" width="248" height="248" rx="42" fill="#475569" stroke="${INK}" stroke-width="12"/>
      <!-- Layered comic foliage canopy -->
      <circle cx="256" cy="264" r="144" fill="#1b4332" stroke="${INK}" stroke-width="16"/>
      <circle cx="212" cy="212" r="92" fill="#2d6a4f" stroke="${INK}" stroke-width="12"/>
      <circle cx="308" cy="222" r="84" fill="#2d6a4f" stroke="${INK}" stroke-width="12"/>
      <circle cx="252" cy="306" r="82" fill="#2d6a4f" stroke="${INK}" stroke-width="12"/>
      <circle cx="238" cy="218" r="68" fill="#52b788" stroke="${INK}" stroke-width="10"/>
      <circle cx="222" cy="198" r="32" fill="#95d5b2"/>
    `),
  },

  // 10. Cyber Holographic Neon Street Tree / Pylon
  prop_tree_cyber: {
    size: 112,
    svg: wrap(`
      <polygon points="256,74 416,166 416,346 256,438 96,346 96,166" fill="#0f172a" stroke="${INK}" stroke-width="16"/>
      <polygon points="256,112 380,184 380,328 256,400 132,328 132,184" fill="#13223e" stroke="#22d3ee" stroke-width="12"/>
      <polygon points="256,166 334,212 334,300 256,346 178,300 178,212" fill="url(#cyberPink)" stroke="${INK}" stroke-width="10"/>
      <circle cx="256" cy="256" r="36" fill="#ffffff" opacity="0.88"/>
    `),
  },

  // 11. Shattered Concrete & Exposed Rebar Rubble Crater
  prop_rubble: {
    size: 192,
    svg: wrap(`
      <!-- Blast scorch outer ring -->
      <ellipse cx="256" cy="264" rx="212" ry="188" fill="#141418" opacity="0.72"/>
      <ellipse cx="256" cy="256" rx="164" ry="142" fill="#262320" stroke="${INK}" stroke-width="12"/>
      <!-- Glowing ember cracks in pit -->
      <path d="M188 232 L256 266 L328 224 M256 266 L234 328 M256 266 L306 312" fill="none" stroke="#f97316" stroke-width="14" stroke-linecap="round"/>
      <path d="M196 236 L256 266 L320 228" fill="none" stroke="#fef08a" stroke-width="6" stroke-linecap="round"/>
      <!-- Jagged broken concrete slabs -->
      <polygon points="78,148 188,116 218,186 112,226" fill="url(#steelD)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <polygon points="312,102 426,154 394,234 294,184" fill="url(#steelL)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <polygon points="94,316 196,294 228,392 114,404" fill="url(#steelL)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <polygon points="304,312 424,296 402,402 288,386" fill="url(#steelD)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <!-- Exposed twisted rebar rods -->
      <g stroke="#94a3b8" stroke-width="9" stroke-linecap="round">
        <line x1="176" y1="162" x2="232" y2="194"/><line x1="336" y1="172" x2="284" y2="212"/>
        <line x1="178" y1="342" x2="236" y2="306"/><line x1="322" y1="346" x2="276" y2="296"/>
      </g>
    `),
  },

  // 12. Civic Plaza Monument & Fountain Centerpiece
  prop_plaza_monument: {
    size: 220,
    svg: wrap(`
      <polygon points="156,56 356,56 456,156 456,356 356,456 156,456 56,356 56,156" fill="url(#steelD)" stroke="${INK}" stroke-width="14"/>
      <polygon points="178,86 334,86 426,178 426,334 334,426 178,426 86,334 86,178" fill="#1e293b" stroke="url(#goldM)" stroke-width="10"/>
      <!-- Glowing water fountain ring -->
      <circle cx="256" cy="256" r="134" fill="#0ea5e9" stroke="${INK}" stroke-width="12"/>
      <circle cx="256" cy="256" r="102" fill="#38bdf8" stroke="#bae6fd" stroke-width="7" stroke-dasharray="34 18"/>
      <!-- Central golden obelisk pedestal -->
      <polygon points="256,144 334,256 256,368 178,256" fill="url(#goldM)" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/>
      <polygon points="256,184 302,256 256,328 210,256" fill="#fef9c3" stroke="${INK}" stroke-width="8"/>
      <circle cx="256" cy="256" r="22" fill="url(#cyanCore)" stroke="${INK}" stroke-width="6"/>
    `),
  },
};

for (const [name, spec] of Object.entries(SPRITES)) {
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
  const ps = `
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Bitmap]::FromFile('${rawPng.replace(/'/g, "''")}')
$dst = New-Object System.Drawing.Bitmap(${spec.size}, ${spec.size}, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($dst)
$g.Clear([System.Drawing.Color]::Transparent)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$g.DrawImage($src, 0, 0, ${spec.size}, ${spec.size})
$dst.Save('${outPng.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $dst.Dispose(); $src.Dispose()
`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { stdio: 'pipe' });
  console.log(`Baked ${name}.png (${spec.size}px, ${(fs.statSync(outPng).size / 1024).toFixed(1)} KB)`);
}
