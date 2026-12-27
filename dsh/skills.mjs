import fs from 'node:fs';
import path from 'node:path';
import { parseSkillFrontmatter } from '../lib/skill-spec.mjs';

export const PROVIDER_NAME = '100x-dsh';

// Within DSH's global layer, rank 350 sits between custom skills (300) and
// user-installed skills (400). This adapted bundle therefore wins over an older
// copy in ~/.agents/skills without overriding a skill the owner deliberately
// put in a project or in a custom skill directory.
export const SKILL_RANK = 350;

// DSH's validation accepts only these names. All 14 shipped names are in this form.
export const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// This text leads every loaded skill body and is not part of the checked-in
// SKILL.md files, so the other app installs keep their own instructions.
// It names no unavailable DSH tool and does not route DSH through Cursor's SDK.
export const DSH_ADAPTER = `## DeepSeek Harness (DSH) adapter

This block is for DeepSeek Harness. It overrides generic host text in this skill or its references where they differ. DSH loads these skills through the 100x bundle, and the bundle puts 100x on PATH for shell commands; do not run 100x install to add them to DSH.

- **Starting a 100x child or judge.** When 100x gives you a delegateTask object, call DSH's **subagent** tool rather than passing that object through. Set description to its title and prompt to its task verbatim. DSH's subagent accepts a route only as a provider and model pair, with reasoning_effort only beside both. If target has both providerInstanceId and model, pass them as DSH's provider and model, and if target.options.reasoning_effort is set pass that as reasoning_effort. If target has a model but no providerInstanceId, call list_subagent_models and use that exact model with a provider only when exactly one permitted provider offers it. If the route is missing, ambiguous, or rejected, or asks for any other option DSH cannot express (including contextWindow), do not launch on DSH's default route as if the requested selection held: follow 100x's fallback rules and never report the requested model as having run. Do not drop a model, provider, effort, or context window silently. Omit every route field when target is empty or absent, and do not pass role, isolation, mode, or other unsupported fields. Do not use subagent_fork for this; it inherits this chat instead of starting a fresh 100x helper.
- **After it starts.** subagent returns a name: that is the taskId for 100x night record with the slug and that name. DSH wakes this conversation with the child's completion notice, so do not poll or sleep. Continue independent work or end your turn, and read the result when the notice arrives. If 100x says to wait in this thread, use DSH's wait_agent tool when it is available.
- **Verifying the model.** DSH has no helper-start record for 100x review-verify, so that command reports unknown. The bundle's launcher points X100_CURSOR_LOGS at an empty temporary folder, so review-verify cannot mistake a local Cursor hook log for this run. Keep 100x's rule for unknown: in the review note, say that the app did not verify the model, and record the route you requested and the subagent name DSH returned. Never write a ran result. A review.command run still executes the command 100x was given.
- **Model setup (100x-setup).** DSH's app model list is the list_subagent_models tool, not 100x helper models or Cursor's SDK. Call it with no arguments for providers, with provider for that provider's models, and with both provider and model for the model's efforts. Save exactly the ids it returns by running "100x config role <role> --provider <provider> --model <model>"; add "--option reasoning_effort=<effort>" for an effort you choose, and --global or --local as the skill asks. The fallback role shares the judge's review provider: omit --provider for fallback; the command refuses a different provider. If the tool is unavailable or shows no selectable route, do not invent a model; leave that role unset where 100x allows it and report the gap. 100x-solo starts no subagents.
- **Names and other app text.** Call skills by name; no slash prefix is needed in DSH. Ignore generic lines that list only Claude Code, Codex, Cursor or another app's folders or invocation syntax; they do not describe DSH. Where a 100x skill says to use the app's subagent tool, use DSH's subagent as mapped above.`;

// Read the checked-in skills and adapt them for DSH without changing the files
// other agents load. A malformed shipped skill is a bundle error: failing here
// is better than silently hiding one of the 14 modes from the model.
export function loadSkills(skillsDir, adapter = DSH_ADAPTER) {
  const names = fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(skillsDir, entry.name, 'SKILL.md')))
    .map((entry) => entry.name)
    .sort();

  const skills = new Map();
  for (const folder of names) {
    const skillDir = path.join(skillsDir, folder);
    const skillFile = path.join(skillDir, 'SKILL.md');
    const text = fs.readFileSync(skillFile, 'utf8');
    const front = parseSkillFrontmatter(text);
    if (!front) throw new Error(`${skillFile} has no frontmatter`);
    if (front.problems.length) throw new Error(`${skillFile} frontmatter: ${front.problems.join('; ')}`);
    const name = front.fields.name;
    const description = front.fields.description;
    if (typeof name !== 'string' || !SKILL_NAME.test(name)) {
      throw new Error(`${skillFile} has an invalid DSH skill name: ${JSON.stringify(name)}`);
    }
    if (name !== folder) throw new Error(`${skillFile} name ${name} does not match its folder`);
    if (typeof description !== 'string' || !description.trim()) throw new Error(`${skillFile} has no description`);

    const candidate = {
      name,
      description,
      invocation: { modelInvocable: true, userInvocable: true },
      provider: PROVIDER_NAME,
      source: 'bundled',
      resourceBase: { kind: 'directory', path: skillDir },
      rank: SKILL_RANK,
      locator: `${PROVIDER_NAME}:${name}`,
      path: skillFile,
    };
    const content = `${adapter.trim()}\n\n${front.body.trim()}`;
    skills.set(name, { candidate, content });
  }
  return skills;
}

// One provider owns both list and get, so candidates and loaded definitions
// cannot disagree. Return fresh objects: a consumer changing a summary must
// not alter what the next load sees.
export function createSkillProvider({ skillsDir, adapter = DSH_ADAPTER }) {
  const loaded = loadSkills(skillsDir, adapter);
  const copy = (candidate) => ({
    ...candidate,
    invocation: { ...candidate.invocation },
    resourceBase: { ...candidate.resourceBase },
  });
  return {
    name: PROVIDER_NAME,
    list() {
      return [...loaded.values()].map(({ candidate }) => copy(candidate));
    },
    get(candidate) {
      const name = typeof candidate === 'string' ? candidate : candidate?.name;
      const skill = loaded.get(name);
      if (!skill) return undefined;
      const { candidate: summary } = skill;
      return {
        name: summary.name,
        description: summary.description,
        invocation: { ...summary.invocation },
        provider: summary.provider,
        source: summary.source,
        resourceBase: { ...summary.resourceBase },
        path: summary.path,
        content: skill.content,
      };
    },
  };
}
