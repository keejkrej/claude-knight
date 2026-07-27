---
name: critic
description: Review the visual quality of Claude Knight as a harsh critic, using the contact sheet and pixel statistics. Use after any art, lighting, palette, world or rig change, or when asked whether the game looks good enough.
---

# Critic

Gates prove nothing regressed. Only looking decides whether it got better. This
skill is the looking.

## Procedure

```bash
npm run sheet     # 13 shots + shots/latest/sheet.png
```

**Open `shots/latest/sheet.png` and look at it before reading anything else** —
including before reading what changed. A critic who knows what was intended
grades the intention.

Then work the rubric in [CRITIC.md](../../../CRITIC.md) heading by heading and,
for each one, write down the worst thing you can honestly say. If you cannot find
anything wrong, you are not looking hard enough: pull up a real Hollow Knight
screenshot and put it side by side.

Individual framings, when you need them:

```bash
npm run shot -- --shot=hero
node tools/analyze.mjs           # per-region luminance, saturation, value spread
node tools/crop.mjs shots/latest/crab.png /tmp/eye.png 820 380 280 200 4
```

`crop.mjs` takes `in out x y w h [scale]` and magnifies with nearest neighbour,
because a review at 1920×1080 scaled down hides exactly the defects that matter
close up — aliased silhouettes, normal-map noise, texel density on a wall Clawde
stands next to.

`analyze.mjs` confirms a suspicion; it does not replace looking. A frame can have
textbook histograms and still be ugly.

## The squint test, first and always

Blur the image until detail is gone. You should read, in this order: **Clawde**,
then the surface he is standing on, then the threat, then the background. If the
background competes with the character, nothing else in the rubric matters yet.

## Verdict format

Report as:

```
BLOCKING   — ships as ugly; must fix before this is called done
WEAK       — noticeably below the target; fix soon
NIT        — would improve it; optional
```

Be specific about the cause, not the symptom. "The frame is monochrome" is
useful; "it looks bad" is not. "Distant parallax layers are the same saturation
as near ones, so the stack reads flat" is better still, because it names the fix.

## The trap

The failure mode is grading the diff instead of the frame. A change can be a
clear improvement over yesterday and still be nowhere near good. Judge the image
in front of you against Hollow Knight, not against the previous screenshot.

## Current known problems

[CRITIC.md](../../../CRITIC.md) has a "Known problems" list — seven specific
defects in the current art direction, in rough priority order. Check whether the
change addressed one, and whether it introduced anything not on the list.
