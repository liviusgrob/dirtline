// Collects the licence texts of all software inside the built game, which has
// to travel with it:  npm run notices  ->  public/licenses.txt
import fs from 'node:fs';
import { ROOT } from './chrome.mjs';

const dir = `${ROOT}node_modules/`;
const lock = JSON.parse(fs.readFileSync(`${ROOT}package.json`, 'utf8'));
const parts = Object.keys(lock.dependencies).sort().map((name) => {
  const { version, license } = JSON.parse(fs.readFileSync(`${dir}${name}/package.json`, 'utf8'));
  const file = fs.readdirSync(dir + name).find((f) => /^licen[cs]e/i.test(f));
  if (!file) throw new Error(`no licence text for ${name}`);
  return `${name} ${version} (${license})\n\n${fs.readFileSync(`${dir}${name}/${file}`, 'utf8').trim()}`;
});
const apache = fs.readFileSync(`${dir}@dimforge/rapier3d-compat/LICENSE`, 'utf8');
if (!/Apache License/.test(apache)) throw new Error('expected the Apache licence here');
parts.push('Basis Universal transcoder, Binomial LLC, public/basis (Apache-2.0)\nhttps://github.com/BinomialLLC/basis_universal\n\nLicence text: see @dimforge/rapier3d-compat above.');
parts.push(`meshoptimizer decoder, Arseny Kapoulkine (MIT)\n\n${fs.readFileSync(`${dir}meshoptimizer/${fs.readdirSync(`${dir}meshoptimizer`).find((f) => /^licen[cs]e/i.test(f)) ?? 'LICENSE.md'}`, 'utf8').trim()}`);
parts.push(`Fonts Barlow and Barlow Condensed, Jeremy Tribby and The Barlow Project Authors (OFL-1.1)\n\n${fs.readFileSync(`${ROOT}src/ui/fonts/OFL.txt`, 'utf8').trim()}`);
fs.writeFileSync(`${ROOT}public/licenses.txt`, `Software and fonts inside DIRTLINE\n\n${parts.join(`\n\n${'-'.repeat(78)}\n\n`)}\n`);
console.log(parts.length, 'licences');
