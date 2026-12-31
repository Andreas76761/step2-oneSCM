// Etappe 126: Container-Image ohne C++-Werkzeuge
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

describe('Etappe 126', () => {
  it('[T-457] Dockerfile: npm ci ohne Installationsskripte, keine C++-Werkzeuge im Build-Schritt', () => {
    const df = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
    const ci = df.split('\n').filter((l) => /\bnpm ci\b/.test(l));
    expect(ci.length).toBeGreaterThan(0);
    for (const l of ci) expect(l).toContain('--ignore-scripts');
    // better-sqlite3 bringt seine Binärdateien mit; python3/make/g++ würden nur das Image vergrößern
    expect(df).not.toMatch(/\b(?:g\+\+|build-essential)\b|install[^\n]*\bpython3\b/);
  });
});
