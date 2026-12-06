# pi/

Skills and one agent for [Pi](https://pi.dev), the coding agent. Everything here is a copy or a companion of what this repository already holds. The files in `skills/` and `standalone/` are untouched.

## Skills

`pi/skills/` holds byte-identical copies, taken from `main` at commit `f2fba0d` (0.1.6):

- `prove-it`, copied from `standalone/prove-it`. Works on its own.
- `100x-adhd`, `100x-judge` and `100x-grind`, copied from the folders of the same name under `skills/`.

Pi reads a skill from any folder it scans: the `skills/` of its agent directory (global, `~/.pi/agent/skills/` by default, or the folder `PI_CODING_AGENT_DIR` names) and the `skills/` of the project's `.pi/`. Call one with `/skill:<name>`, for example `/skill:prove-it`.

    mkdir -p ~/.pi/agent/skills && cp -R pi/skills/. ~/.pi/agent/skills/     # global
    mkdir -p .pi/skills && cp -R pi/skills/. .pi/skills/                     # this project only

The three `100x-*` skills are modes of the 100x suite. Each calls the `100x` command line tool (Node 22 or newer, see [docs/install.md](../docs/install.md)), and each names other skills of the suite. `100x-judge` and `100x-grind` only judge a run that the `100x` skill started. To use them as the suite means them, copy the whole of it:

    cp -R skills/. ~/.pi/agent/skills/

To take a newer copy later, copy the file again. Nothing else changes.

## Agent

`pi/agents/100x-judge.md` is the judge as an agent for [@tintinweb/pi-subagents](https://pi.dev/packages/@tintinweb/pi-subagents). Put it where that extension reads agents:

- global: `~/.pi/agent/agents/100x-judge.md`, or `<agent-dir>/agents/` for a custom agent directory
- project: `.pi/agents/100x-judge.md`

### Set the model

Two settings must name the same model.

1. `model:` in `100x-judge.md` (`thinking:` is pinned the same way). Replace the placeholder with an id from `pi --list-models`, and pick a model from another vendor than the one that builds. Two copies of one model share blind spots.
2. The judge role of 100x, which `100x review-call` reads and the report names:

        100x config role review --provider <provider> --model <id> --option thinking=high --global

The `model:` line wins over any model passed to the `Agent` tool, so the judge always runs on the model you pinned. One consequence: a backup judge (`review.fallbackModel`) cannot start through this agent. To let every call choose its model, delete the `model:` line. The caller then passes `target.model` from `100x review-call --json`, and `fallbackTarget.model` on a retry.

### How a round starts

With a judge chosen and no `review.command`, `100x review-call --json` answers `via: harness` with a `delegateTask` object. In Pi that is one call of the `Agent` tool:

    Agent({
      subagent_type: "100x-judge",
      description: delegateTask.title,
      prompt: delegateTask.task,
      run_in_background: true,
    })

The call returns at once. A real review takes 10 to 60 minutes, and pi-subagents notifies the session when the agent ends. The findings are then in `.100x/review/findings.md`.

`100x-grind` needs no agent of its own. It is the `100x-judge` skill in a loop, and it turns on `review.grind` for the project itself.

### Not verified

The author of 100x marks Pi as untested ([skills/100x/references/apps.md](../skills/100x/references/apps.md)). This agent file was written from the documentation of pi-subagents and has not run against a real judge. `100x review-verify` cannot read which model Pi ran, so the review note says "model not verified by the app".
