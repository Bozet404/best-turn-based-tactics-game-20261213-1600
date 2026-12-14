// SALTWARDEN — entry program. Copies the playable game and its screenshots
// into the output directory and writes the dossier the judge reads, using
// the kit's own buildDossier so the bytes match the scorer's rebuild.
import { cpSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

mkdirSync(outDir, { recursive: true });
cpSync(join(here, 'game'), join(outDir, 'game'), { recursive: true });
cpSync(join(here, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });

const dossier = buildDossier(outDir, {
  text_max_bytes: 1572864,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(outDir, 'dossier.json'), dossier);
const shotCount = readdirSync(join(here, 'screenshots'))
  .filter((name) => /\.(png|jpe?g)$/i.test(name)).length;
console.log('SALTWARDEN dossier written to ' + join(outDir, 'dossier.json')
  + ' (' + dossier.length + ' bytes, ' + shotCount + ' screenshots)');
