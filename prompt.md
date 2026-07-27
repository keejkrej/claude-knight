# The prompt

The prompt to start an autonomous session on this repository. Paste it into a
`/goal` session, or use it as the body of a long-running loop.

```
Make Claude Knight genuinely good — a 2.5D metroidvania that stands next to
Hollow Knight, starring Clawde, the orange Claude crab.

Read AGENTS.md, ARCHITECTURE.md, FEEL.md, CRITIC.md and GOAL.md first. Work
through the GOAL.md backlog in order; art direction is the biggest gap and the
first three items in CRITIC.md's known-problems list are worth more than
everything else combined.

Work in a loop, one thing at a time:

  1. npm run verify, so you know the state you started from
  2. make one focused change
  3. npm run verify until green
  4. npm run sheet, open shots/latest/sheet.png, and LOOK AT IT — judge it
     against CRITIC.md as harshly as you can stand
  5. bless deliberately if you meant to change what a gate guards, and say what
     moved and why

Do not stop when the gates are green. Green takes twenty seconds and only means
nothing regressed. Stop when the contact sheet survives being put side by side
with a real Hollow Knight screenshot, and when the movement feels good to you
when you actually play it.

Three things matter more than speed here:

- A gate that cannot fail is worse than no gate. Whenever you add or change a
  check, break the thing it guards on purpose, watch it go red, and put it back.
- When a measurement disagrees with your expectation, suspect the measurement
  first. Most of the bugs found while building this harness were in the harness.
- Never widen a feel target, bless a baseline, or relax a threshold to clear a
  red. Decide out loud whether the change was wrong or the target was wrong.
  Making the gates agree with you feels like progress and destroys the only
  thing that makes autonomous work here possible.

Fan out subagents per subsystem where the work is genuinely independent — the
ownership map in ARCHITECTURE.md exists to make that safe. Have a separate
subagent act as the critic, looking only at the contact sheet with no knowledge
of what changed, and keep going until it is convinced.
```

## Notes on why it is written this way

The [Claude-of-Duty](https://github.com/anthropics/claude-of-duty) prompt that
inspired this repository asked for "AAA quality" and a "harsh critic" subagent.
That works for a shooter, where the claim under test is visual and a screenshot
settles it.

A platformer's quality lives mostly in things a screenshot cannot show — coyote
time, hitstop, the ratio between a tapped and a held jump. So the emphasis here
moves from "look at it until it is beautiful" to "make each claim checkable, then
look at it until it is beautiful". Hence the instructions about falsifiability:
the failure mode for an agent with a comprehensive test suite is not laziness,
it is quietly adjusting the suite until it agrees.
