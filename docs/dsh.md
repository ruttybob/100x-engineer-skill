# DeepSeek Harness

100x is a DSH plugin bundle for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). It brings all 14 skills and the `100x` command into DSH. It adapts the skills to DSH's own subagent and model tools instead of pointing the model at Cursor's.

The bundle is made for DSH `>=0.3.0-rc.4 <0.4.0`. It was tested on DSH `0.3.0-rc.4` with the desktop profile.

## Install

Open **Plugins** in DSH and add `100x-engineer-skill` (once the marketplace lists it), or install it from a terminal:

```bash
dsh plugin --profile desktop add github:DeadInternetStudios/100x-engineer-skill
```

Use your own profile name in place of `desktop` if you run DSH in another one. Restart DSH, then start a 100x brief in a chat. For example, type `100x` and ask for a small status page for this project.

Do not run `100x install` for DSH. The bundle puts its own `100x` command on the PATH DSH tools use, and loads the skills itself. Running the installer as well would add a second copy under `~/.agents/skills`. The bundle's copy still wins there, but there is no reason to make it.

To remove it:

```bash
dsh plugin --profile desktop remove 100x-engineer-skill
```

## What DSH gets

- **14 skills, adapted when loaded.** The bundle registers a read-only `100x-dsh` skill provider at rank 350. The checked-in `SKILL.md` files are not changed on disk. At load time the provider puts a DeepSeek Harness adapter before each skill's body. It maps a 100x `delegateTask` to DSH's `subagent` tool, maps the requested provider, model and reasoning effort, and tells `100x-setup` to list models with DSH's `list_subagent_models` tool. DSH's subagent takes only a provider/model pair and a reasoning effort; when 100x asks for a route or option DSH cannot reproduce exactly, the adapter follows 100x's fallback rules instead of silently launching on DSH's defaults. A project's own skills and skills in custom skill directories still take precedence.
- **The `100x` command.** On startup the bundle makes a small temporary bin directory and prepends it to the plugin process's PATH. Its `100x` launcher runs the bundled CLI with DSH's Node runtime, so no global `npm install` is needed. The launcher also points `X100_CURSOR_LOGS` at an empty folder inside that directory, so `100x review-verify` cannot read a local Cursor log and report it as a DSH helper's provenance. The directory is removed when the plugin stops.
- **No installer side effects.** Installing the bundle does not write a `.100x` project file, a `~/.100x` settings file, or a link under `~/.agents`, `~/.dsh`, or an app folder. Those come from 100x itself the first time you configure or run a project.

## Using 100x in DSH

- Start a run with `100x` and your job. The modes are called by name, for example `100x-setup`, `100x-judge`, and `100x-status`.
- `100x-setup` reads DSH's available subagent routes with `list_subagent_models`. For a role it saves a provider id, a model id, and, when offered, a reasoning effort with the normal `100x config role` command. The fallback role shares the review role's provider, so it is saved without `--provider`.
- When a 100x skill asks for a subagent, DSH's `subagent` tool starts it. Its returned name is the child's task id for `100x night record`. DSH wakes the parent chat when the child finishes, so a run can wait for that notice instead of polling.
- Child credentials and tool permissions are DSH's. Model providers come from routes already configured and authorised in DSH; the bundle adds no credentials and makes no network request by itself.

## Limits

DSH does not expose another app's subagent log format, so `100x review-verify` cannot tell which model DSH actually ran. The bundle isolates the check from local Cursor logs and therefore gets unknown. The review note records the route that was requested and that the app did not verify it. A run should not report a verified model for a DSH child.

A context window lock is not one of the options a DSH subagent route can take. The adapter refuses it rather than launch with a weaker lock. 100x then follows its normal fallback path; when no compatible reviewer is available, the run records itself as unreviewed.

The skill adapter uses DSH's public tools and skill-provider interface as they were in `0.3.0-rc.4`. Those interfaces can change in a later DSH release. The package declares only the `0.3.x` line as supported.

## For maintainers

The plugin entry is `dsh/index.mjs`, declared in `package.json` under `dsh.bundle.patch`. Its tests are in `test/dsh-plugin.test.mjs` and run with:

```bash
node --test test/dsh-plugin.test.mjs
```

They check the manifest and patch, the exact 14-skill catalog, the DSH adapter, malformed-skill failures, the temporary `100x` launcher including its script escaping, Cursor-log isolation, PATH cleanup and an unset PATH, and registration through a fake DSH context. A release that changes the skills needs `npm run stamp` and `npm run plugin`, as for the other plugin manifests.
