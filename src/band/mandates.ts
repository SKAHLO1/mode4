/** Checks and writes the four seat mandates. */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { shipped } from '../paths.ts';

export const MANDATES = ['relay.md', 'forge.md', 'redteam.md', 'revive.md'] as const;

export interface MandateProblem {
  file: string;
  line: number;
  kind: 'setting' | 'specific' | 'missing';
  message: string;
}

const PLACEHOLDER = /^(?:UNSET|TODO|TBD|\.\.\.|<.*>)?$/i;
/** The identifier shapes the official checker compares with a track's vocabulary. */
export const IDENTIFIER_SHAPES = [
  /(?<![a-z0-9_])\/[a-z][a-z0-9_]*(?:[/-][a-z0-9_{}]+)*/g,
  /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g,
  /\b[a-z][a-z0-9]*(?:-[a-z0-9]+)+\b/g,
];

export function identifiersIn(line: string): string[] {
  const lowered = line.toLowerCase();
  return IDENTIFIER_SHAPES.flatMap((shape) => [...lowered.matchAll(shape)].map((match) => match[0]));
}

/** `folder` holds the four Mode4 mandates. */
export function checkMandates(folder: string): MandateProblem[] {
  const files = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.md')) : [];
  const problems: MandateProblem[] = MANDATES.filter((name) => !files.includes(name)).map((file) => ({
    file,
    line: 0,
    kind: 'missing',
    message: 'this mandate is missing',
  }));
  for (const file of files) {
    const lines = readFileSync(join(folder, file), 'utf8').split(/\r?\n/);
    for (const field of ['Harness', 'Model', 'Effort']) {
      const index = lines.findIndex((line) => line.startsWith(`${field}:`));
      // Effort is optional, so leaving the line out is fine. A placeholder is not.
      if (index < 0 && field === 'Effort') continue;
      const value = index < 0 ? '' : (lines[index] as string).slice(field.length + 1).trim();
      if (PLACEHOLDER.test(value))
        problems.push({ file, line: index + 1, kind: 'setting', message: `set ${field} to what this seat actually runs` });
    }
    lines.forEach((line, index) => {
      if (/^(Harness|Model|Effort|Provider):/.test(line)) return;
      for (const term of identifiersIn(line))
        problems.push({ file, line: index + 1, kind: 'specific', message: `"${term}" looks like an identifier. Keep mandates generic` });
    });
  }
  return problems;
}

export interface SeatSettings {
  harness?: string;
  model?: string;
  effort?: string;
}

/** Copies the mandates into a result repository, filling in what each seat runs. */
export function writeMandates(repo: string, settings: SeatSettings, force = false): string[] {
  const folder = join(repo, 'mandates');
  const clashes = MANDATES.filter((name) => existsSync(join(folder, name)));
  if (clashes.length > 0 && !force)
    throw new Error(`${clashes.map((name) => `mandates/${name}`).join(', ')} already exist. Use --force to replace them`);
  for (const [field, value] of Object.entries(settings))
    if (value !== undefined && (/[\r\n]/.test(value) || value.trim() === ''))
      throw new Error(`--${field} must be one line of text`);
  mkdirSync(folder, { recursive: true });
  return MANDATES.map((name) => {
    let text = readFileSync(shipped('practice', 'mandates', name), 'utf8');
    for (const [field, label] of [['harness', 'Harness'], ['model', 'Model'], ['effort', 'Effort']] as const) {
      const value = settings[field];
      if (value) text = text.replace(`${label}: UNSET`, `${label}: ${value.trim()}`);
    }
    writeFileSync(join(folder, name), text);
    return `mandates/${name}`;
  });
}
