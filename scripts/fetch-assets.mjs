// Downloads the CC0 models and textures from Poly Haven and shrinks them for the game.
// Usage: npm run assets
import { mkdir, writeFile, stat, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';

const MODELS = {
  // name: target triangle count
  rock_07: 9000, rock_09: 9000, stone_01: 9000, boulder_01: 12000, namaqualand_boulder_03: 12000,
  namaqualand_boulder_05: 12000, moon_rock_03: 8000,
  dead_quiver_branch_01: 10000,
  dead_tree_trunk: 16000,
  carved_wooden_elephant: 3000, horse_statue_01: 12000, gothic_statue: 14000, marble_bust_01: 12000,
  treasure_chest: 14000, antique_ceramic_vase_01: 7000, lambis_shell: 8000, bronze_whale_statue: 4000,
  wine_barrel_01: 7000, concrete_cat_statue: 8000,
};
const TEXTURES = ['wood_peeling_paint_weathered', 'castle_wall_slates'];
const UA = { 'User-Agent': 'asset-fetch/1.0' };
const cache = '.cache/assets';

async function get(url, file) {
  if (existsSync(file)) return;
  await mkdir(dirname(file), { recursive: true });
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  await writeFile(file, Buffer.from(await r.arrayBuffer()));
}
const files = async (n) => (await fetch(`https://api.polyhaven.com/files/${n}`, { headers: UA })).json();
const cli = 'node_modules/@gltf-transform/cli/bin/cli.js';

for (const [name, tris] of Object.entries(MODELS)) {
  const out = `public/models/${name}.glb`;
  if (existsSync(out)) continue;
  try {
    const g = (await files(name)).gltf['1k'].gltf;
    const dir = join(cache, name), main = join(dir, `${name}.gltf`);
    await get(g.url, main);
    for (const [p, f] of Object.entries(g.include)) await get(f.url, join(dir, p));
    const { polycount } = (await (await fetch(`https://api.polyhaven.com/info/${name}`, { headers: UA })).json());
    const ratio = Math.min(1, tris / polycount);
    execFileSync('node', [cli, 'optimize', main, out, '--compress', 'meshopt', '--texture-compress', 'webp',
      '--texture-size', '1024', '--simplify', ratio < 1 ? 'true' : 'false', '--simplify-ratio', String(ratio), '--simplify-error', '0.02'], { stdio: 'pipe' });
    console.log(name, polycount, '->', tris, Math.round((await stat(out)).size / 1024) + ' KB');
  } catch (e) { console.error('FAILED', name, String(e.message).slice(0, 300)); }
}
for (const t of TEXTURES) {
  const f = await files(t);
  for (const [k, s] of [['Diffuse', 'diff'], ['nor_gl', 'nor'], ['Rough', 'rough']])
    if (f[k]) await get(f[k]['1k'].jpg.url, `public/textures/${t}_${s}.jpg`);
  console.log(t);
}
console.log((await readdir('public/models')).length, 'models');
