import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'sprites');
const TMP_DIR = path.join(os.tmpdir(), 'titan-serpent-parts');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

const INK = '#080C16';
const DEFS = `
  <linearGradient id="hull" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#64748b"/>
    <stop offset="50%" stop-color="#334155"/>
    <stop offset="100%" stop-color="#0f172a"/>
  </linearGradient>
  <linearGradient id="plate" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#cbd5e1"/>
    <stop offset="55%" stop-color="#64748b"/>
    <stop offset="100%" stop-color="#334155"/>
  </linearGradient>
  <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#fef08a"/>
    <stop offset="50%" stop-color="#f59e0b"/>
    <stop offset="100%" stop-color="#92400e"/>
  </linearGradient>
`;

const svgWrap = (body) =>
  `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" style="background:transparent"><defs>${DEFS}</defs>${body}</svg>`;

const PARTS = {
  seg_t1: {
    size: 140,
    svg: svgWrap(`
      <path d="M148 92 L364 92 L428 256 L364 420 L148 420 L84 256 Z" fill="url(#hull)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <path d="M174 128 L338 128 L388 256 L338 384 L174 384 L124 256 Z" fill="url(#plate)" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/>
      <circle cx="256" cy="256" r="102" fill="#0f172a" stroke="${INK}" stroke-width="12"/>
      <circle cx="152" cy="156" r="11" fill="#e2e8f0" stroke="${INK}" stroke-width="6"/>
      <circle cx="360" cy="156" r="11" fill="#e2e8f0" stroke="${INK}" stroke-width="6"/>
      <circle cx="152" cy="356" r="11" fill="#e2e8f0" stroke="${INK}" stroke-width="6"/>
      <circle cx="360" cy="356" r="11" fill="#e2e8f0" stroke="${INK}" stroke-width="6"/>
    `),
  },
  seg_t2: {
    size: 160,
    svg: svgWrap(`
      <!-- Side shoulder armor fins -->
      <polygon points="88,166 28,214 28,298 88,346 128,256" fill="url(#gold)" stroke="${INK}" stroke-width="14" stroke-linejoin="round"/>
      <polygon points="424,166 484,214 484,298 424,346 384,256" fill="url(#gold)" stroke="${INK}" stroke-width="14" stroke-linejoin="round"/>
      <!-- Main heavy octagonal hull -->
      <path d="M138 74 L374 74 L434 196 L434 316 L374 438 L138 438 L78 316 L78 196 Z" fill="url(#hull)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <path d="M168 112 L344 112 L392 208 L392 304 L344 400 L168 400 L120 304 L120 208 Z" fill="url(#plate)" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/>
      <circle cx="256" cy="256" r="112" fill="#0f172a" stroke="url(#gold)" stroke-width="12"/>
    `),
  },
  seg_t3: {
    size: 180,
    svg: svgWrap(`
      <!-- Dreadnought spiked armor wings -->
      <polygon points="102,118 18,176 34,336 102,394 146,256" fill="url(#gold)" stroke="${INK}" stroke-width="14" stroke-linejoin="round"/>
      <polygon points="410,118 494,176 478,336 410,394 366,256" fill="url(#gold)" stroke="${INK}" stroke-width="14" stroke-linejoin="round"/>
      <!-- Massive dreadnought chassis -->
      <path d="M134 52 L378 52 L444 174 L444 338 L378 460 L134 460 L68 338 L68 174 Z" fill="url(#hull)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <rect x="172" y="68" width="168" height="36" rx="8" fill="url(#gold)" stroke="${INK}" stroke-width="9"/>
      <rect x="172" y="408" width="168" height="36" rx="8" fill="url(#gold)" stroke="${INK}" stroke-width="9"/>
      <circle cx="256" cy="256" r="126" fill="#0f172a" stroke="url(#gold)" stroke-width="16"/>
      <circle cx="256" cy="256" r="102" fill="none" stroke="#e2e8f0" stroke-width="6" stroke-dasharray="22 14"/>
    `),
  },
  // Rotating turret barrels pointing strictly RIGHT (+X), centered at (256, 256)
  turret_t1: {
    size: 140,
    svg: svgWrap(`
      <rect x="256" y="220" width="212" height="72" rx="14" fill="url(#plate)" stroke="${INK}" stroke-width="14"/>
      <rect x="424" y="210" width="48" height="92" rx="8" fill="url(#hull)" stroke="${INK}" stroke-width="12"/>
      <circle cx="256" cy="256" r="64" fill="url(#hull)" stroke="${INK}" stroke-width="14"/>
    `),
  },
  turret_t2: {
    size: 160,
    svg: svgWrap(`
      <rect x="256" y="168" width="216" height="58" rx="12" fill="url(#plate)" stroke="${INK}" stroke-width="14"/>
      <rect x="256" y="286" width="216" height="58" rx="12" fill="url(#plate)" stroke="${INK}" stroke-width="14"/>
      <rect x="424" y="160" width="44" height="74" rx="6" fill="url(#gold)" stroke="${INK}" stroke-width="10"/>
      <rect x="424" y="278" width="44" height="74" rx="6" fill="url(#gold)" stroke="${INK}" stroke-width="10"/>
      <rect x="192" y="182" width="136" height="148" rx="26" fill="url(#hull)" stroke="${INK}" stroke-width="14"/>
    `),
  },
  turret_t3: {
    size: 180,
    svg: svgWrap(`
      <rect x="252" y="138" width="206" height="52" rx="10" fill="url(#plate)" stroke="${INK}" stroke-width="13"/>
      <rect x="258" y="224" width="234" height="64" rx="12" fill="url(#gold)" stroke="${INK}" stroke-width="14"/>
      <rect x="252" y="322" width="206" height="52" rx="10" fill="url(#plate)" stroke="${INK}" stroke-width="13"/>
      <path d="M180 156 L326 174 L350 256 L326 338 L180 356 L156 256 Z" fill="url(#hull)" stroke="${INK}" stroke-width="14" stroke-linejoin="round"/>
    `),
  },
};

for (const [name, spec] of Object.entries(PARTS)) {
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
