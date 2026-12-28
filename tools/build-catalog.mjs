// Turns assets/catalog.json + assets/look.json into docs/ASSETS.md.
import { readFileSync, writeFileSync } from 'node:fs';
const items = JSON.parse(readFileSync('assets/catalog.json', 'utf8'));
const looks = JSON.parse(readFileSync('assets/look.json', 'utf8'));
const groups = [...new Set(items.map((i) => i.group))];
const n = (v) => (v == null ? '–' : v.toLocaleString('de-CH'));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const intro = 'Die Zeilen mit ✔ schlage ich vor, die übrigen sind Reserve. Dreiecke und Lizenzen stammen aus den Schnittstellen der Anbieter, bei Poly Haven habe ich die Dreiecke in den Dateien gezählt.';
let md = `# DIRTLINE: Look und Assets\n\n${intro}\n\n## Look\n\n`;
for (const l of looks) md += `### ${l.name}\n\n<img src="${l.image}" width="640" alt="${esc(l.name)}">\n\nFoto: ${l.credit}, [Quelle](${l.source}). Nur Referenz, wird nicht im Spiel verwendet.\n\n${l.text}\n\n**Umsetzung:** ${l.build}\n\n`;
for (const g of groups) {
  const sound = g === 'Sounds';
  md += `## ${g}\n\n${sound ? '| | Name | Lizenz | Einsatz | Bemerkung |\n|---|---|---|---|---|\n' : '| | Vorschau | Name | Lizenz | Dreiecke | Texturen | Einsatz | Bemerkung |\n|---|---|---|---|---|---|---|---|\n'}`;
  for (const i of items.filter((x) => x.group === g)) {
    const name = `[${i.name.replaceAll('|', '/')}](${i.url})<br>${i.author}`;
    md += sound ? `| ${i.pick ? '✔' : ''} | ${name} | ${i.license} | ${i.use} | ${i.note} |\n`
      : `| ${i.pick ? '✔' : ''} | <img src="${i.preview}" width="200" alt=""> | ${name} | ${i.license} | ${n(i.triangles)} | ${i.textures} | ${i.use} | ${i.note} |\n`;
  }
  md += '\n';
}
writeFileSync('docs/ASSETS.md', md);
