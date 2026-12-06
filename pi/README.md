# pi/

The judge of the 100x suite as an agent for [Pi](https://pi.dev), the coding agent, and where Pi finds the skills. Nothing here is a copy: the skills are used from `skills/` and `standalone/`, which stay untouched.

## Skills

Pi reads a skill from any folder it scans: `~/.agents/skills`, the `skills/` of its agent directory (`~/.pi/agent/skills/` by default) and the `skills/` of the project's `.pi/`. Link a skill there instead of copying it, and call it with `/skill:<name>`, for example `/skill:prove-it`.

    ln -s "$PWD/standalone/prove-it" ~/.agents/skills/prove-it

`prove-it` works on its own. `100x install` ([docs/install.md](../docs/install.md)) links the rest of the suite, the `100x-*` skills, and puts `100x` on PATH. They are modes of one suite: each calls that command line tool (Node 22 or newer) and names other skills of the suite, and `100x-judge` and `100x-grind` only judge a run that the `100x` skill started.

## Agent

`pi/agents/100x-judge.md` is the judge as an agent for [@tintinweb/pi-subagents](https://pi.dev/packages/@tintinweb/pi-subagents). Put it where that extension reads agents:

- global: `~/.pi/agent/agents/100x-judge.md`, or `<agent-dir>/agents/` for a custom agent directory
- project: `.pi/agents/100x-judge.md`
- a pi package that declares the folder: `"pi": {"subagents": {"agents": ["./agents"]}}` in its `package.json`. An undeclared `agents/` folder is never read.

### Set the model

Two settings must name the same model.

1. `model:` in `100x-judge.md` (`thinking:` is pinned the same way). Replace the placeholder with an id from `pi --list-models`, and pick a model from another vendor than the one that builds. Two copies of one model share blind spots. While the placeholder stays, pi-subagents falls back to the model of the thread that called it, and only the model column of `/agents` says so.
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
