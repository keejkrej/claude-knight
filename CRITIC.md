# CRITIC — how to look at this game

The gates prove nothing regressed. They cannot tell you it looks good. That
judgement is yours, and it is the one that decides whether this is worth playing.

**Method.** Run `npm run sheet`, open `shots/latest/sheet.png`, and look at it
before reading anything else. Then go through the rubric below and, for each
heading, write down the *worst* thing you can honestly say. If you cannot find
anything wrong, you are not looking hard enough — go back and compare against a
Hollow Knight screenshot.

`node tools/analyze.mjs` gives per-region luminance, saturation and value spread,
which is useful for confirming a suspicion. It is not a substitute for looking:
a frame can have textbook histograms and still be ugly.

## Rubric

### 1. Reading order

Squint until the image blurs. In that order, you should see: **Clawde**, then the
surface he is standing on, then the threat, then the background. If the
background competes with the character, nothing else in this document matters.

- Is Clawde the highest-contrast object in the frame?
- Is the platform he is standing on unambiguously distinct from the wall behind it?
- Can you tell what is standable and what is scenery, in one glance, with no
  colour vision?

### 2. Depth

This is a 2.5D game. Depth is the entire visual premise, and it is the easiest
thing to lose.

- Do the parallax layers actually recede, or are they all the same value and
  saturation at different sizes? Each layer back should be **lower contrast,
  lower saturation, and closer to the fog colour** than the one in front.
- Is there anything in the foreground? Near-black occluders at the frame edges
  are what sell the camera as being inside a space rather than pointed at a
  backdrop.
- Do the background silhouettes read as *cave*, or as rectangles? Hard vertical
  edges and flat tops look like geometry, not rock.

### 3. Value and colour

- How many distinct values are in the frame? A frame that is all one value is
  mush regardless of how nice each element is on its own.
- How many hues? One hue everywhere is the failure mode this game keeps drifting
  into. Hollow Knight's caverns are blue **and** the lanterns are warm **and** the
  moss is green — the blue reads as blue because something else does not.
- Is anything pure black or pure white? Both are almost always a mistake.

### 4. Clawde

He is the mascot and the camera is on him for the entire game.

- Does he read as a *crab* in silhouette alone, at gameplay distance? Check the
  `silhouette` shot.
- Does he read as *Claude's* crab — the specific orange, the eye stalks, the
  proportions — or as a generic crab?
- Do his poses communicate state? Run, jump, dash and attack should each be
  identifiable from a still frame. Check `crab-run`, `crab-jump`, `crab-dash`,
  `crab-attack`.

### 5. Impact

- Does an attack look like it hurt? Hitstop, a flash, particles, knockback and a
  camera nudge together — any one of them alone reads as weak.
- Do the enemies read as *creatures* in silhouette, or as capsules?

### 6. Restraint

- Is the bloom doing work, or is it hiding a lack of contrast?
- Is the grain visible enough to notice? If you notice it, it is too strong.
- Is the HUD readable without covering the play space, and does it look like it
  belongs to this world rather than to a debug build?

## Known problems

The state of the art direction as of the first green harness run. This is the
backlog, not a description of something acceptable.

1. **The frame is monochrome blue.** Playfield rock, background pillars, and fog
   are all the same hue at nearly the same saturation. Clawde reads only because
   he is orange; the level itself does not read at all.
2. **Background pillars are rectangles.** Hard vertical edges, flat tops, obvious
   box geometry. They need irregular silhouettes and to lose contrast with
   distance.
3. **The parallax stack does not recede.** Distant layers are as contrasty as
   near ones, so the depth the whole camera setup exists to show is invisible.
4. **Platforms have no edge separation.** The top surface of a platform is the
   same value as the wall behind it. A rim light or a lighter top-edge band along
   standable surfaces would fix most of the readability problem in one change.
5. **No foreground occluders in most shots.** Nothing frames the camera.
6. **Enemies read as pale capsules.** No silhouette, no threat.
7. **The HUD mask pips are nearly invisible** against the background.

## Standards

- **Fix causes, not screenshots.** If a shot looks dark, the question is whether
  the palette is authored as physical reflectance or as final pixel values — not
  what number to add to exposure. That specific confusion has already produced
  one nearly black build here.
- **One visual change at a time, then re-capture.** `npm run verify` will fail
  its `pixels` gate; that is correct, it means you changed something visible.
  Look at the diff, confirm it is what you intended, then `npm run bless`.
- **Never bless without looking.** The pixel gate is only worth anything if
  blessing is a judgement.
