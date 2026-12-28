import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const dirs = ['client/src', 'server/src', 'server/tests', 'api'];
const exts = ['', '.ts', '.tsx', '.js', '.jsx', '.css', '.json'];

function walk(dir) {
  const full = path.join(root, dir);
  if (!fs.existsSync(full)) return [];
  const results = [];
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const entryPath = path.join(full, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(path.relative(root, entryPath)));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      results.push(entryPath);
    }
  }
  return results;
}

function exactCaseExists(targetPath) {
  const abs = path.resolve(targetPath);
  const parsed = path.parse(abs);
  const parts = abs.slice(parsed.root.length).split(path.sep).filter(Boolean);
  let current = parsed.root;
  for (const part of parts) {
    if (!fs.existsSync(current)) return { ok: false, missing: true };
    const entries = fs.readdirSync(current);
    const match = entries.find((e) => e === part);
    if (!match) {
      const ciMatch = entries.find((e) => e.toLowerCase() === part.toLowerCase());
      return { ok: false, missing: !ciMatch, actual: ciMatch, expected: part };
    }
    current = path.join(current, match);
  }
  return { ok: true };
}

const importRegex = /(?:from\s+|import\s*\(\s*|import\s+)['"](\.[^'"]+)['"]/g;
let mismatches = 0;

for (const dir of dirs) {
  for (const file of walk(dir)) {
    const content = fs.readFileSync(file, 'utf8');
    for (const m of content.matchAll(importRegex)) {
      const spec = m[1];
      const baseDir = path.dirname(file);

      // NodeNext ESM maps .js imports to .ts/.tsx source files when resolving source.
      const candidates = [path.resolve(baseDir, spec)];
      if (spec.endsWith('.js')) {
        const stem = spec.slice(0, -3);
        candidates.push(path.resolve(baseDir, `${stem}.ts`));
        candidates.push(path.resolve(baseDir, `${stem}.tsx`));
        candidates.push(path.resolve(baseDir, `${stem}/index.ts`));
      } else {
        for (const ext of exts) {
          candidates.push(path.resolve(baseDir, `${spec}${ext}`));
        }
        candidates.push(path.resolve(baseDir, spec, 'index.ts'));
        candidates.push(path.resolve(baseDir, spec, 'index.tsx'));
      }

      const exactHit = candidates.some((c) => fs.existsSync(c) && exactCaseExists(c).ok);
      if (exactHit) continue;

      const caseIssue = candidates
        .map((c) => ({ c, check: exactCaseExists(c) }))
        .find((x) => !x.check.ok && !x.check.missing);

      if (caseIssue) {
        console.error(
          `CASE MISMATCH in ${path.relative(root, file)}: "${spec}" (expected "${caseIssue.check.actual}", got "${caseIssue.check.expected}")`
        );
        mismatches += 1;
      }
    }
  }
}

if (mismatches > 0) {
  console.error(`Found ${mismatches} case-sensitive import mismatch(es).`);
  process.exit(1);
}

console.log('All relative import paths match exact file and folder casing.');
