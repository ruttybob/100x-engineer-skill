import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installCliShim } from '../dsh/cli-shim.mjs';
import { apply } from '../dsh/index.mjs';
import { DSH_ADAPTER, PROVIDER_NAME, SKILL_NAME, SKILL_RANK, createSkillProvider, loadSkills } from '../dsh/skills.mjs';
import { parseSkillFrontmatter } from '../lib/skill-spec.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS = path.join(ROOT, 'skills');
const temp = () => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), '100x-dsh-test-'));
const discard = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

test('the package is a DSH bundle with a patch, main, and compatible engine', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.main, 'dsh/index.mjs');
  assert.equal(pkg.dsh.bundle.patch, './dsh/cordis.patch.yml');
  assert.equal(pkg.engines.dsh, '>=0.3.0-rc.4 <0.4.0');
  assert.ok(pkg.files.includes('dsh'));
  const patch = fs.readFileSync(path.join(ROOT, pkg.dsh.bundle.patch), 'utf8');
  assert.match(patch, /^- insert:\n {4}- id: 100x-engineer-skill\n {6}name: 100x-engineer-skill\n?$/);
  assert.match(fs.readFileSync(path.join(ROOT, 'dsh/index.mjs'), 'utf8'), /export const inject = \['skills'\]/);
});

test('the provider lists every shipped skill once, with its own description and DSH shape', () => {
  const provider = createSkillProvider({ skillsDir: SKILLS });
  const listed = provider.list();
  const folders = fs.readdirSync(SKILLS, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  assert.equal(provider.name, PROVIDER_NAME);
  assert.deepEqual(listed.map((skill) => skill.name), folders);
  assert.equal(listed.length, 14);
  assert.deepEqual(listed.map((skill) => skill.name), [...new Set(listed.map((skill) => skill.name))]);
  for (const skill of listed) {
    assert.match(skill.name, SKILL_NAME);
    const file = path.join(SKILLS, skill.name, 'SKILL.md');
    const front = parseSkillFrontmatter(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(front.problems, []);
    assert.equal(skill.description, front.fields.description);
    assert.ok(skill.description.length > 20);
    assert.deepEqual(skill.invocation, { modelInvocable: true, userInvocable: true });
    assert.equal(skill.provider, PROVIDER_NAME);
    assert.equal(skill.source, 'bundled');
    assert.equal(skill.rank, SKILL_RANK);
    assert.ok(Number.isFinite(skill.rank));
    assert.equal(skill.locator, `${PROVIDER_NAME}:${skill.name}`);
    assert.deepEqual(skill.resourceBase, { kind: 'directory', path: path.join(SKILLS, skill.name) });
    assert.equal(skill.path, file);
    assert.equal(Object.hasOwn(skill, 'content'), false);
  }
});

test('get loads the adapted body, keeps the original text, and never leaks frontmatter', () => {
  const provider = createSkillProvider({ skillsDir: SKILLS });
  for (const candidate of provider.list()) {
    const loaded = provider.get(candidate.name);
    const original = fs.readFileSync(candidate.path, 'utf8');
    const front = parseSkillFrontmatter(original);
    assert.equal(loaded.name, candidate.name);
    assert.equal(loaded.description, candidate.description);
    assert.equal(typeof loaded.content, 'string');
    assert.ok(loaded.content.startsWith(`${DSH_ADAPTER.trim()}\n\n`));
    assert.equal(loaded.content.slice(DSH_ADAPTER.trim().length + 2), front.body.trim());
    assert.equal(loaded.content.includes(front.raw), false);
    // The checked-in body still carries the original app-specific text; only
    // the provider's returned content prepends the DSH override.
    assert.equal(original.startsWith(`${DSH_ADAPTER.trim()}\n\n`), false);
  }
  assert.equal(provider.get('not-a-100x-skill'), undefined);
  assert.equal(provider.get('constructor'), undefined);
  const candidate = provider.list()[0];
  const loaded = provider.get(candidate);
  assert.equal(loaded.name, candidate.name);
  assert.equal(loaded.content.startsWith(DSH_ADAPTER.trim()), true);
  assert.equal(Object.hasOwn(loaded, 'rank'), false);
  assert.equal(Object.hasOwn(loaded, 'locator'), false);
});

test('the adapter maps the real DSH subagent interface and does not invent Cursor SDK behavior', () => {
  for (const required of [
    'subagent_fork',
    'delegateTask',
    'providerInstanceId',
    'options.reasoning_effort',
    'description to its title',
    'prompt to its task verbatim',
    'night record',
    'completion notice',
    'wait_agent',
    'review-verify',
    'unknown',
    'X100_CURSOR_LOGS',
    'list_subagent_models',
    'exactly one permitted provider',
    'contextWindow',
    'Do not drop',
    'fallback role shares the judge',
    '100x-solo',
  ]) assert.ok(DSH_ADAPTER.includes(required), `adapter missing ${required}`);
  assert.equal(DSH_ADAPTER.includes('${'), false);
  assert.equal(DSH_ADAPTER.includes('`'), false);
});

test('provider summaries and loaded definitions are copies, not provider state', () => {
  const provider = createSkillProvider({ skillsDir: SKILLS });
  const first = provider.list()[0];
  first.name = 'changed';
  first.invocation.modelInvocable = false;
  assert.notEqual(provider.list()[0].name, 'changed');
  assert.equal(provider.list()[0].invocation.modelInvocable, true);
  provider.get(provider.list()[0]).content = 'changed';
  assert.ok(provider.get(provider.list()[0]).content.startsWith(DSH_ADAPTER.trim()));
});

test('a malformed shipped skill fails loudly instead of disappearing', () => {
  const dir = temp();
  try {
    const skillDir = path.join(dir, '100x-bad');
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: 100x-other\ndescription: A valid description\n---\nBody\n');
    assert.throws(() => loadSkills(dir), /does not match its folder/);
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: Bad_Name\ndescription: A valid description\n---\nBody\n');
    assert.throws(() => loadSkills(dir), /invalid DSH skill name/);
  } finally {
    discard(dir);
  }
});

test('installCliShim puts a working 100x command first on PATH and restores it', () => {
  const dir = temp();
  try {
    // Keep the real environment so Windows can find the interpreter for its
    // .cmd shim. The test still checks that its own PATH is restored exactly.
    const originalPath = process.env.PATH ?? '';
    const env = { ...process.env, PATH: originalPath };
    const cleanup = installCliShim({ packageRoot: ROOT, env, tmpRoot: dir });
    const shimDir = env.PATH.split(path.delimiter)[0];
    assert.ok(shimDir.startsWith(dir));
    const command = process.platform === 'win32' ? path.join(shimDir, '100x.cmd') : path.join(shimDir, '100x');
    assert.equal(fs.existsSync(command), true);
    const logsDir = path.join(shimDir, 'cursor-logs');
    assert.equal(fs.statSync(logsDir).isDirectory(), true);
    assert.deepEqual(fs.readdirSync(logsDir), [], 'review-verify sees an empty Cursor-log folder');
    const script = fs.readFileSync(command, 'utf8');
    assert.ok(script.includes('X100_CURSOR_LOGS'));
    assert.ok(script.includes(logsDir));
    if (process.platform !== 'win32') {
      const mode = fs.statSync(command).mode;
      assert.equal(mode & 0o100, 0o100); // owner can run the shim
      assert.equal(mode & 0o077, 0); // no access for anyone else
    }
    const run = process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/d', '/s', '/c', `call "${command}" --help`], { env, encoding: 'utf8', windowsVerbatimArguments: true })
      : spawnSync(command, ['--help'], { env, encoding: 'utf8' });
    assert.equal(run.status, 0, run.error?.message ?? run.stderr);
    assert.match(run.stdout, /100x\. One-thread prototype pipeline\./);
    cleanup();
    assert.equal(env.PATH, originalPath);
    assert.equal(fs.existsSync(shimDir), false);
    cleanup();
    assert.equal(env.PATH, originalPath);
  } finally {
    discard(dir);
  }
});

test('installCliShim removes only its own PATH entry and keeps later modifications', () => {
  const dir = temp();
  try {
    const originalPath = process.env.PATH ?? '';
    const env = { ...process.env, PATH: originalPath };
    const cleanup = installCliShim({ packageRoot: ROOT, env, tmpRoot: dir });
    const shimDir = env.PATH.split(path.delimiter)[0];
    const before = path.join(dir, 'before');
    const after = path.join(dir, 'after');
    env.PATH = `${before}${path.delimiter}${env.PATH}${path.delimiter}${after}`;
    cleanup();
    assert.equal(env.PATH, `${before}${path.delimiter}${originalPath}${path.delimiter}${after}`);
    assert.equal(env.PATH.includes(shimDir), false);
    assert.equal(fs.existsSync(shimDir), false);
  } finally {
    discard(dir);
  }
});

test('the Windows launcher escapes literal percent signs in paths', () => {
  const dir = temp();
  try {
    const packageRoot = path.join(dir, '100x %root%');
    fs.mkdirSync(path.join(packageRoot, 'bin'), { recursive: true });
    fs.writeFileSync(path.join(packageRoot, 'bin', '100x.mjs'), '');
    const execPath = 'C:\\tools\\node %home%\\node.exe';
    const env = {};
    const cleanup = installCliShim({ packageRoot, env, execPath, platform: 'win32', tmpRoot: dir });
    const shimDir = env.PATH.split(';')[0];
    const command = fs.readFileSync(path.join(shimDir, '100x.cmd'), 'utf8');
    const escaped = (value) => value.replaceAll('%', '%%');
    assert.ok(command.includes('setlocal DisableDelayedExpansion'), 'cmd must not drop literal ! characters in paths');
    assert.ok(command.includes(`"${escaped(execPath)}" "${escaped(path.join(packageRoot, 'bin', '100x.mjs'))}" %*`));
    assert.ok(command.includes(`set "X100_CURSOR_LOGS=${escaped(path.join(shimDir, 'cursor-logs'))}"`));
    assert.equal(fs.statSync(path.join(shimDir, 'cursor-logs')).isDirectory(), true);
    cleanup();
    assert.equal(Object.hasOwn(env, 'PATH'), false);
  } finally {
    discard(dir);
  }
});

test('installCliShim handles an unset PATH and does not write the parent environment', () => {
  const dir = temp();
  try {
    const env = {};
    const cleanup = installCliShim({ packageRoot: ROOT, env, tmpRoot: dir });
    assert.ok(env.PATH.startsWith(dir));
    cleanup();
    assert.equal(Object.hasOwn(env, 'PATH'), false);
    assert.equal(Object.hasOwn(process.env, 'PATH'), true);
    assert.equal(process.env.PATH.includes('dsh-100x-bin-'), false);
  } finally {
    discard(dir);
  }
});

test('apply registers a provider factory and owns its shim through ctx.effect', () => {
  const factories = [];
  const disposers = [];
  const ctx = {
    skills: { registerProvider(create) { factories.push(create); } },
    effect(fn) { disposers.push(fn()); },
  };
  const before = process.env.PATH;
  apply(ctx);
  try {
    assert.equal(factories.length, 1);
    assert.equal(disposers.length, 1);
    const provider = factories[0]();
    assert.equal(provider.name, PROVIDER_NAME);
    assert.equal(provider.list().length, 14);
    assert.equal(provider.get(provider.list().find((skill) => skill.name === '100x')).content.startsWith(DSH_ADAPTER.trim()), true);
    const shimDir = process.env.PATH.split(path.delimiter)[0];
    assert.ok(shimDir.includes('dsh-100x-bin-'));
    assert.ok(process.env.PATH.endsWith(before));
    disposers[0]();
    assert.equal(process.env.PATH, before);
    assert.equal(fs.existsSync(shimDir), false);
  } finally {
    disposers[0]?.();
    if (process.env.PATH !== before) process.env.PATH = before;
  }
});
