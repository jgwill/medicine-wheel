/**
 * The skills this package ships: `skills/<name>/SKILL.md`, listed in the
 * package's `files`, so the text an agent reads describes the version of
 * `mw-repomap` installed beside it. `mw-repomap skill` lists, prints and
 * installs them. Nothing here runs a skill: a skill is a document a person or
 * an agent follows.
 */

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import * as path from 'node:path';
import { parseSkillFrontMatter } from '../capability-scan';

/** Where the package's skills are once built: `dist/node/skills.js` sits two folders under the package root. */
export const SHIPPED_SKILLS_DIR = path.join(__dirname, '..', '..', 'skills');

/** Where `skill install` writes when no folder is named: the folder the wheel's other commands install skills into. */
export const DEFAULT_SKILL_INSTALL_DIR = path.join('.mw', 'skills');

export interface ShippedSkill {
  name: string;
  description?: string;
  /** the folder that holds its SKILL.md and whatever it references */
  folder: string;
  file: string;
}

export function listShippedSkills(dir: string = SHIPPED_SKILLS_DIR): ShippedSkill[] {
  if (!existsSync(dir)) return [];
  const skills: ShippedSkill[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const folder = path.join(dir, entry.name);
    const file = path.join(folder, 'SKILL.md');
    if (!existsSync(file)) continue;
    const front = parseSkillFrontMatter(readFileSync(file, 'utf8'));
    skills.push({ name: front.name ?? entry.name, ...(front.description ? { description: front.description } : {}), folder, file });
  }
  return skills.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** A shipped skill's SKILL.md, or undefined when the package ships none of that name. */
export function readShippedSkill(name: string, dir: string = SHIPPED_SKILLS_DIR): string | undefined {
  const skill = listShippedSkills(dir).find((s) => s.name === name);
  return skill ? readFileSync(skill.file, 'utf8') : undefined;
}

export interface SkillInstallResult {
  name: string;
  target: string;
  /** `installed`: written. `current`: already there, same text. `differs`: a different SKILL.md is there, left as it is. */
  outcome: 'installed' | 'current' | 'differs';
}

/**
 * Copy shipped skills into `<into>/<name>/`. A folder that already holds a
 * different SKILL.md is left as it is and reported, unless `replace`: someone
 * may have edited it.
 */
export function installShippedSkills(names: readonly string[], into: string, options: { replace?: boolean; dir?: string } = {}): SkillInstallResult[] {
  const shipped = listShippedSkills(options.dir);
  return names.map((name) => {
    const skill = shipped.find((s) => s.name === name);
    if (!skill) throw new Error(`no skill named ${name}: ${shipped.map((s) => s.name).join(', ') || 'this package ships none'}`);
    const target = path.join(into, skill.name);
    const existing = path.join(target, 'SKILL.md');
    if (existsSync(existing) && statSync(existing).isFile()) {
      if (readFileSync(existing, 'utf8') === readFileSync(skill.file, 'utf8')) return { name, target, outcome: 'current' as const };
      if (!options.replace) return { name, target, outcome: 'differs' as const };
    }
    mkdirSync(target, { recursive: true });
    cpSync(skill.folder, target, { recursive: true });
    return { name, target, outcome: 'installed' as const };
  });
}
