// Writes runs of the game-rule Quint specs (spec/ownGift.qnt, spec/boomerang.qnt) as ITF traces, each
// step with the move it took, into spec/traces/ (git-ignored). test/specReplay.test.ts plays every one
// through the real GameLogic and checks the code does what the spec did, step by step.
//
//   node scripts/spec-traces.mjs              (npm run spec runs it; SPEC_TRACES=n for more or fewer runs)
//   node scripts/spec-traces.mjs --if-missing (npm run test:worker: only if there are none yet)
//
// Fixed seeds, so a failing run comes back the same. Quint hands out a few runs per seed, so it's run
// once per seed until there are enough different runs (runs it has already written are dropped).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const QUINT = ['-y', '@informalsystems/quint@0.35.0'];
const WANT = Number(process.env.SPEC_TRACES) || 150;
const SPECS = [
    { name: 'ownGift', steps: 12 },
    { name: 'boomerang', steps: 10 },
];
const OUT = 'spec/traces';
const TMP = join(OUT, '.tmp');

if (process.argv.includes('--if-missing') && SPECS.every(s => existsSync(join(OUT, s.name)))) process.exit(0);
rmSync(OUT, { recursive: true, force: true });
for (const spec of SPECS) {
    const dir = join(OUT, spec.name);
    mkdirSync(dir, { recursive: true });
    const seen = new Set();
    for (let seed = 1; seen.size < WANT && seed <= WANT * 4; seed++) {
        rmSync(TMP, { recursive: true, force: true });
        mkdirSync(TMP, { recursive: true });
        execFileSync('npx', [...QUINT, 'run', `spec/${spec.name}.qnt`, '--invariant', 'inv', '--backend', 'rust',
            '--max-samples', '20', '--max-steps', String(spec.steps), '--seed', String(seed), '--mbt',
            '--n-traces', '20', '--out-itf', join(TMP, 't{seq}.itf.json')], { stdio: ['ignore', 'ignore', 'inherit'] });
        for (const file of readdirSync(TMP)) {
            const text = readFileSync(join(TMP, file), 'utf8');
            // The same run twice says nothing new: keyed by its states (not the file's metadata).
            const key = createHash('sha1').update(JSON.stringify(JSON.parse(text).states)).digest('hex');
            if (seen.has(key) || seen.size >= WANT) continue;
            seen.add(key);
            writeFileSync(join(dir, `seed${seed}-${file}`), text);
        }
    }
    console.log(`${spec.name}: ${seen.size} different runs in ${dir}`);
    if (seen.size < WANT / 2) throw new Error(`${spec.name}: only ${seen.size} different runs`);
}
rmSync(TMP, { recursive: true, force: true });
