// Génère le manuel : manuel/index.html et manuel/manuel-vigitrail.pdf.
// Usage : cd manual && node build.mjs   (après node capture.mjs pour les captures)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const outDir = path.join(root, 'manuel');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const shots = JSON.parse(await fs.readFile(path.join(here, 'shots.json'), 'utf8'));
const version = (await fs.readFile(path.join(root, 'js/about.js'), 'utf8')).match(/VERSION = '([^']+)'/)[1];
const date = new Date().toLocaleDateString('fr-BE', { day: 'numeric', month: 'long', year: 'numeric' });
// Le logo NPIXELS est repris tel quel de la fenêtre « À propos » de l'app.
const npx = await logoSVG();
let html = await fs.readFile(path.join(here, 'manuel.src.html'), 'utf8');
// Numéros des chapitres : {{id}} devient le numéro du chapitre « id », dans l'ordre de la page.
const chapters = [...html.matchAll(/<section class="ch" id="([^"]+)"/g)].map((m) => m[1]);
html = html.replace(/\{\{([\w-]+)\}\}/g, (_, id) => {
  const n = chapters.indexOf(id) + 1;
  if (!n) throw new Error(`Chapitre inconnu : ${id}`);
  return String(n).padStart(2, '0');
});
html = html.replace('/*SHOTS*/{}', JSON.stringify(shots)).replaceAll('<!--DATE-->', date).replaceAll('<!--VERSION-->', version)
  .replaceAll('<!--NPX-->', npx)
  .replace('<!--CHAPTERS-->', html.split('<section class="ch"').length - 1)
  .replace('<!--SHOTCOUNT-->', new Set([...html.matchAll(/data-shot="([^"]+)"/g)].map((m) => m[1])).size)
  .replace('/*NPXLOGO*/', await fs.readFile(path.join(here, 'npxlogo.js'), 'utf8'))
  .replace('<link rel="stylesheet" href="manuel.css" />', `<style>\n${await fs.readFile(path.join(here, 'manuel.css'), 'utf8')}</style>`);

// Polices embarquées à côté du manuel (aucune dépendance externe)
const fonts = {
  'inter.woff2': '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'inter-italic.woff2': '@fontsource-variable/inter/files/inter-latin-wght-italic.woff2',
  'bricolage.woff2': '@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2',
  'jetbrains-mono.woff2': '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
};
await fs.mkdir(path.join(outDir, 'fonts'), { recursive: true });
for (const [dst, src] of Object.entries(fonts)) await fs.copyFile(path.join(here, 'node_modules', src), path.join(outDir, 'fonts', dst));

// Chaque capture citée doit exister
for (const [, name] of html.matchAll(/data-shot="([^"]+)"/g)) {
  await fs.access(path.join(outDir, 'img', `${name}.jpg`)).catch(() => { throw new Error(`Capture manquante : ${name}`); });
  if (!shots[name]) throw new Error(`Repères manquants : ${name}`);
}
await fs.writeFile(path.join(outDir, 'index.html'), html);
console.log('✓ manuel/index.html');

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, protocolTimeout: 240000, args: ['--allow-file-access-from-files'] });
const page = await browser.newPage();
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
await page.goto('file://' + path.join(outDir, 'index.html'), { waitUntil: 'networkidle0' });
await page.evaluateHandle('document.fonts.ready');
await page.evaluate(() => Promise.all([...document.images].map((i) => { i.loading = 'eager'; return i.decode().catch(() => {}); })));
// PDF : images ramenées à la définition utile sur papier
await page.evaluate(async () => {
  for (const img of document.querySelectorAll('figure.shot img')) {
    const max = img.closest('.phone') ? 560 : 1500;
    const k = Math.min(1, max / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    img.src = c.toDataURL('image/jpeg', 0.82);
    await img.decode();
  }
});
await page.pdf({
  path: path.join(outDir, 'manuel-vigitrail.pdf'),
  format: 'A4', printBackground: true, displayHeaderFooter: true,
  headerTemplate: '<span></span>',
  footerTemplate: '<div style="width:100%;font:8px Helvetica,Arial,sans-serif;color:#888;padding:0 14mm;display:flex;justify-content:space-between"><span>VigiTrail · Guide de l\'utilisateur</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
  preferCSSPageSize: true,
});
await browser.close();
const mib = (await fs.stat(path.join(outDir, 'manuel-vigitrail.pdf'))).size / 2 ** 20;
console.log(`✓ manuel/manuel-vigitrail.pdf (${mib.toFixed(1)} Mio)`);

// Logo NPIXELS en SVG, construit depuis js/about.js (mêmes lettres que dans l'app).
async function logoSVG() {
  const src = await fs.readFile(path.join(root, 'js/about.js'), 'utf8');
  const letters = [...src.matchAll(/\[(\d+), '([^']+)'\]/g)].map((m) => [m[1], m[2]]);
  const style = 'fill:var(--npx-ink,#0e0e0e);stroke:var(--npx-outline,#d2483e);stroke-opacity:0;stroke-width:1.2';
  return `<svg class="npx-logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 -790 5987 830" role="img" aria-label="NPIXELS" data-delay="600" data-loop="30" style="overflow:visible"><title>NPIXELS</title>${
    letters.map(([x, d]) => `<g class="npx-l" transform="translate(${x} 0)"><path transform="scale(1 -1)" d="${d}" style="${style}" vector-effect="non-scaling-stroke"/></g>`).join('')
  }<g class="npx-sq" transform="translate(5830.0 -115.0)"><rect x="-115.0" y="-115.0" width="230" height="230" style="fill:var(--npx-dot,#e62828)"/></g></svg>`;
}
