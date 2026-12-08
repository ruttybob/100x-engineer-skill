# pi/

The 100x suite as a package for [Pi](https://pi.dev), the coding agent: the skills in `skills/` and `standalone/`, and the judge as an agent for [@tintinweb/pi-subagents](https://pi.dev/packages/@tintinweb/pi-subagents). Nothing here is a copy, and `package.json` names what Pi loads: the skill folders and `pi/agents`.

## Install

    pi install git:github.com/ruttybob/100x-engineer-skill@pi
    npm link

The first line names the branch outright, so the skills are the ones pushed to it. After a sync, `pi update --extensions` brings them to the newest commit. The second line, run inside the clone, puts `100x` on PATH (Node 22 or newer); every skill calls it, and a link follows the clone, so a sync needs it once.

`100x install` is not for Pi: it links into `~/.agents/skills`, which Pi reads too, so each skill would be there twice.

The skills are modes of one suite and call each other by name: `/skill:100x`, `/skill:100x-mockup`, `/skill:100x-judge`, `/skill:100x-grind`, `/skill:100x-overnight`, and the rest.

## Judge

`100x-judge` and `100x-grind` judge what is built, and `100x-overnight` builds with children. Each starts an agent with the task from `100x review-call --json`, which is one call of the `Agent` tool:

    Agent({
      subagent_type: "100x-judge",
      description: delegateTask.title,
      prompt: delegateTask.task,
      model: delegateTask.target.model,
      run_in_background: true,
    })

On a retry the call passes `fallbackTarget.model`.

`pi/agents/100x-judge.md` pins no model, so the judge is named once, in the role 100x reads and the report names:

    100x config role review --model deepseek/deepseek-flash --option thinking=high --global

Take the id from `pi --list-models`, in its `provider/model` form, and pick a model from another vendor than the one that builds: two copies of one model share blind spots. A judge reads screenshots, so it needs a model that takes images. The agent pins `thinking: high` and `max_turns: 300`, the end of a round that lost its way.

The call returns at once. A real review takes 10 to 60 minutes, pi-subagents notifies the session when the agent ends, and the findings are then in `.100x/review/findings.md`.

`100x-grind` needs no agent of its own. It is the `100x-judge` skill in a loop, and it turns on `review.grind` for the project itself.

## review-verify

`100x review-verify` runs right after a judge starts and says which model the app really ran, from the session file Pi wrote for it. Pi keeps every session, a subagent's included, so no hook is needed. `X100_PI_SESSIONS` points at another sessions folder, and an empty one turns the record off.

## overnight

The children of `100x-overnight` are `general-purpose` agents that read the skills themselves. Every call carries `max_turns`: 1000 for a child.

## bakeoff

`100x-bakeoff` needs the Cursor SDK for signed receipts, so it does not run in Pi. The router, `skills/100x`, leaves it out: it is in neither the description nor the table of the modes, and not in `references/words.md`. Its folder stays, for the tests that read it.
