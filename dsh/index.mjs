import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installCliShim } from './cli-shim.mjs';
import { createSkillProvider } from './skills.mjs';

export const name = '100x-engineer-skill';
export const inject = ['skills'];

const packageRoot = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

// DSH owns plugin loading and skill selection. The 100x bundle's single job is
// to make the 14 skills model-invocable in DSH and make the 100x command the
// skills call available to the shell. Both effects are undone on unload.
export function apply(ctx) {
  const provider = createSkillProvider({ skillsDir: path.join(packageRoot, 'skills') });
  ctx.skills.registerProvider(() => provider);
  ctx.effect(() => installCliShim({ packageRoot }));
}
