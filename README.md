# Holdout

**A daily zombie-defense circuit puzzle that lives inside a Reddit post.**

![Holdout: a wired defense holding the line](src/client/splash-media/poster.jpg)

Every night the whole subreddit gets the same map, the same zombie wave and the same kit. You wire a machine out of saws, spikes, flames, crushers and a lot of copper, then press **Fight** and watch the horde walk into it. Hold the house until dawn and you earn a part, a star rating and a place on the board. Then you get to see how everyone else solved the same night.

Holdout is built with [Devvit Web](https://developers.reddit.com/) (a Reddit app that runs in a post), Phaser 3 for the lawn, Preact for the interface and a deterministic TypeScript simulation that the client and the server both run.

- [The idea in one minute](#the-idea-in-one-minute)
- [The daily loop](#the-daily-loop)
- [Building a defense](#building-a-defense)
- [The parts](#the-parts)
- [The zombies](#the-zombies)
- [The raid](#the-raid)
- [Scoring, stars and the board](#scoring-stars-and-the-board)
- [Progression](#progression)
- [Community features](#community-features)
- [Onboarding](#onboarding)
- [How it lives on Reddit](#how-it-lives-on-reddit)
- [Under the hood](#under-the-hood)
- [Run it locally](#run-it-locally)
- [Credits](#credits)

---

## The idea in one minute

1. **Everyone gets the same night.** One map, one wave of zombies, one set of parts. Nobody has a better kit than you; the only difference is what you do with it.
2. **You build, you don't aim.** There are no guns and no character to control. The defense is a circuit: a power source, wire, and traps at the end of it. Where you put each piece, and what powers what, is the whole game.
3. **The raid is hands-off.** Press Fight and the simulation runs at ten steps a second. You can speed it up or watch it at normal pace. A little help is available in the form of three spells (below), but the plan has to be good before the first zombie shows up.
4. **Everything you build is content for somebody else.** Your build can become the Best Build of the night, your score can earn you the right to design tomorrow's raid, and you can post a whole wave of your own as an open challenge. A weekly boss is fought on a field the whole community builds.

---

## The daily loop

| Step | What happens |
| --- | --- |
| **New night** | A scheduled job runs at the end of each day. It finalises the night, picks the player who gets to design tomorrow, and makes the Reddit posts. |
| **Best Build card** | The first time you open the game each night you are shown last night's best build on its own lawn, and you can tap through. |
| **Inventory** | A short card shows exactly what tonight gives you: parts and materials. No stats to read. |
| **Build** | Place your house, drop parts, lay wire, put up walls, clear rocks and trees. A timer runs; the build phase is yours to spend. |
| **Fight** | The raid plays out. Zombies walk in from the edges of the lawn and head for the house. If one reaches it, the night is lost. |
| **Result** | A big **HELD OUT!** (or **OVERRUN**) card with your stars, your pieces, your raid time and your score, plus the replay button and share. |
| **Chest** | Every night held drops a chest that contains a piece of a new part. |
| **Afterwards** | Open the leaderboard, visit another player's yard, watch somebody's replay, add a part to the weekly boss field, or try an open challenge. |

Each night is a different place with its own look and its own name (a Green Meadow, an Amber Orchard, a Hollow Graveyard, a Red Canyon, a White Snowfield, a Drowned Swamp, a Black Blight). The same place never comes twice in a row. About seven nights in ten also carry a **quirk**:

| Quirk | Effect |
| --- | --- |
| Deep mud | Slower zombies, and wires wear faster |
| Frenzy | Faster zombies with less health |
| Rust | Traps wear out faster |
| Thick skins | Tougher zombies, but slower |
| Full moon | Two of each spell instead of one |

---

## Building a defense

### The lawn

The play area is a square grid of tiles in the middle of a forest. Zombies come out of the trees and walk onto the lawn from **edge tiles** (the arrows on the lawn show where tonight's gates are). Only one thing can occupy a tile: the house, a part, a piece of wire, a wall, a map machine or a rock or tree.

- **Your house** goes anywhere on open ground. Its position is the first decision: close to an edge and the zombies reach it quickly; in the middle and every side is equally exposed.
- **Rocks and trees** block zombies, parts and wire. Tap one to clear it, which costs a slice of build time. They bend zombie paths, so leaving a rock in place is often the better choice.
- **Walls** come in **wood** and **stone** and are thin strips that join to their neighbours. Zombies path around them, and Brutes crack them.
- **Wire** is dragged out as a path. Tiles pick their shape (straight, corner, tee, cross, end) from their neighbours. Zombies walking over wire wear it down, so wire in the zombies' path is wire you may have to replace.

### The one rule that matters: power

Every circuit has three parts: **a source, wire, and a trap**.

**Sources**

| Source | Behaviour |
| --- | --- |
| **Lever** | A switch you flip. On, it sends steady power into every wire next to it. Flip it while building to choose how the raid starts, and flip it again during the raid. There is no fixed limit on what a lever can run. |
| **Pressure plate** | Sends power while a zombie is standing on it and for three seconds after the last one steps off, long enough for the traps further along the path to keep running while that zombie walks through them. A plate powers the nearest trap that nothing else powers. |
| **Battery** | Comes charged with eight seconds of power and does nothing until **you** trigger it during the raid. One use: when it runs out it is spent. |

**Wire** carries a signal at a **strength**. Sources send out at full strength; each wire tile reduces it by one, and at zero the signal stops. Every tile keeps the highest strength that reaches it. A trap that touches a source is powered directly, with no wire needed.

**Strength is power.** A trap's damage scales with the strength reaching it, so a short run hits harder than a long one.

**Strength is wear.** Every trap has durability. Each hit wears it down by the damage dealt times the strength, so full power kills fast and burns out sooner. A worn-out trap stops for the rest of the raid. Saws also wear a little every step they spin with nothing on them, so a saw left running all raid on a lever will burn itself out, while a saw on a plate only runs when zombies come.

**Chips** do not create power, they only shape it:

- **Delay** passes power along after 0.5, 1 or 2 seconds, refreshing the strength so it can carry power across a long run. A second mode turns steady power into a **blink**, a beat of on and off, so a spike floor punches in time.
- **Wait mode vs blink mode** is chosen on the part while building.

The sim is deterministic: the same build on the same night gives the same result every time, which is what makes replays, shared builds and challenges trustworthy.

---

## The parts

Twelve parts, learned over time. The tutorial teaches wire, saws and a lever first.

| Part | Role | What it does |
| --- | --- | --- |
| **Lever** | Source | A switch that makes steady power. Flip it while building or any time during the raid. |
| **Pressure plate** | Source | Powers while stepped on, and for three seconds after. The classic way to make a trap fire only when zombies are there. |
| **Battery** | Source | Eight seconds of power, spent when you trigger it. |
| **Delay** | Chip | Waits 0.5, 1 or 2 seconds, or blinks. Refreshes weak signals so they travel. |
| **Saw blade** | Killer | Spins on its tile and cuts everything on it: about 60 damage a second at full power after a short spin-up. A tick of power gives one half-second spin. |
| **Spike floor** | Killer | Punches up every second for 35 damage to everything on the tile. Zombies on powered spikes move at half speed, so they take more punches and spend longer on the saw next to them. |
| **Flamethrower** | Killer | Throws a widening cone of fire three tiles long in the direction it faces. About 30 damage a second, plus a burn that continues for two seconds after. Its fire goes over walls and wire, and it can be rotated. It only wears while someone is in front of it. |
| **Tesla coil** | Killer | Zaps the nearest zombie within 2.5 tiles for 70, then arcs to the next nearest. Needs more strength than most traps (three), so keep it close to its source. |
| **Crusher** | Killer | A heavy block that drops on a zombie standing under it: 120 damage, a stun on survivors, and a couple of seconds to winch back up. Only a pressure plate can run it. Best against tough zombies and wasted on a lone crawler. |
| **Mortar** | Killer | Slow and ranged. It charges for four seconds of power, then lobs a shell at the spot that catches the most zombies within five tiles. 90 damage at the centre, falling off to the edge of a 1.5 tile blast, and everyone hit is staggered. **Every shell is a block of stone** loaded while building. |
| **Piston** | Steering | Shoves everything on the tile in front of it two tiles on and stuns it for a second. Into a wall it deals extra damage. Its purpose is to push zombies onto saws, spikes or into a Tesla coil's reach. It can be rotated. |
| **Wrecking ball** | Killer | A post with a ball on a chain that swings all the way around, hits everyone in reach, knocks them back a tile and stuns them. You choose the chain length: longer reaches further but hits softer and winds up more slowly. Brutes do not budge. |

Every part has a card with a looping demo, run by the real simulation, that shows it wired the way it is meant to be used.

---

## The zombies

Thirteen kinds. Most nights use two or three of them, and each one asks a different question of your build. Briefing and tutorial show them in action instead of explaining them in text.

| Zombie | What makes it different |
| --- | --- |
| **Shambler** | The standard zombie. Slow, plain, comes in groups. |
| **Sprinter** | Every three seconds it digs in for half a second, then bolts for most of a second and nothing slows it while it runs. Frail: catch it while it digs in. |
| **Screamer** | Stops to scream, and every zombie within three tiles charges for three seconds. |
| **Mender** | Every 1.8 seconds, everyone hurt within 2.6 tiles of it heals. It cannot heal itself, so kill it first. |
| **Brute** | Slow and very tough. Every five seconds it smashes the ground: traps within 1.5 tiles stop for almost two seconds and walls crack. Pistons and wrecking balls cannot shift it. |
| **Phantom** | Every 3.5 seconds it blinks two tiles ahead along its path, past whatever traps are there, and never onto a spot where another zombie died. Spread your traps out. |
| **Gnawer** | Stops beside a wire for a second and a half and bites it, always the soundest one in reach. If the wire is live, it gets a shock. |
| **Digger** | Goes underground for a second and a half every four and a half seconds. No trap touches it down there, so spread your traps along its path. |
| **Riot** | Armoured. It takes half damage until it is down to half health, when the plates come off. Big hits, or a lot of small ones. |
| **Bloater** | Swells as it is hurt and bursts when it dies: acid eats traps and wire within 1.6 tiles, the pool keeps eating for three more seconds, and two crawlers come out. Kill it away from your machine. |
| **Crawler** | What is inside a bloater. Small, quick, gone in one good hit. |
| **Brood** | A walking nest. Not very tough, but four crawlers come out when it dies. Kill it well before the house. |
| **Colossus** | The weekly boss (see below). Huge, slow, smashes the ground every six seconds, and nothing shifts it. |

### How zombies think

Zombies path to the house with **Dijkstra's algorithm** over the grid. A straight step costs 10 and a diagonal costs 14 (about 10 × √2), and walls, rocks and parts are obstacles.

On top of that they **learn from deaths**. When a zombie dies, the tile it died on gains 40 danger and the four tiles beside it gain 20. Every zombie within five tiles saw it and turns wary, and from then on pays that danger as extra route cost:

```
route cost = 10 * straight steps + 14 * diagonal steps + sum of danger on every tile entered
```

A death tile costs a wary zombie as much as four extra steps, so a trap that kills the first zombie sends the next ones around it. Often the most important tile in the defense is the empty one you left beside the saw.

---

## The raid

- **Speed.** Watch at 1x, 2x or 4x, or pause.
- **Zombie waves** trickle in from the gates in groups rather than all at once. Each night sets the rhythm.
- **Danger feedback.** As zombies close in on the house a red heartbeat pulses at the screen edges, faster the closer they get.
- **The three spells.** You are not completely hands-off. Tap one, then tap the lawn.

| Spell | Effect | Limit |
| --- | --- | --- |
| **Lightning** | 80 damage to every zombie in a small radius | One a night (two on a full moon) |
| **Freeze** | Freezes zombies solid in a radius for three seconds and chills a wider ring to under half speed | One a night (two on a full moon) |
| **Overcharge** | A trap you choose runs at double damage for three seconds, at the cost of wearing faster | Cooldown (fifteen seconds) |

A win that depended on spells only counts for **one star**: if the same build cannot hold on its own, it does not earn a three-star rating.

- **Replays.** Every raid is a recorded run: build, seed and the inputs you made. Anyone can watch it, and the server can re-run it to verify it.

---

## Scoring, stars and the board

- **Stars.** A lost night is 0. A held night is **1 star**. Hold it with a build of at most 1.25 times the veteran's par size and you get **2**. Hold it with a build smaller than par and you get **3**. The live counter shows your pieces against par while you build.
- **Score.** Points for a held night reward a small build, a short raid and build time left over, and scale with the size of the wave:
  `(2000 - 12 x pieces - 8 x raid seconds + build time left / 2) x wave factor`
- **Leaderboard.** Two tabs: tonight's board, and all-time stars. Tonight's board ranks by score, with fewer pieces, a faster raid and more build time left all counting in your favour. Tap anyone to open their yard.
- **Streaks.** Holding nights on consecutive days builds a streak, shown on the splash, on your yard and on the feed card.

---

## Progression

You start with a small kit and a handful of zombies. Every night you hold, a **chest** drops a share of a part, and the better the night went, the more you get. When a part is whole it is yours to use. The order they turn up in:

| Chest | Parts |
| --- | --- |
| 1 | Pressure plate, Spike floor |
| 2 | Battery, Flamethrower |
| 3 | Crusher, Tesla coil |
| 4 | Mortar, Delay |
| 5 | Piston, Wrecking ball |

The first chest is fixed, later chests alternate between unfinished blueprints. A new part's chest does not just hand it over: you place it yourself on a small practice field and kill a zombie with it.

### Badges

| Badge | How to earn it |
| --- | --- |
| **First night** | Hold a night |
| **Three in a row** | Hold three nights running |
| **A full week** | Hold seven nights running |
| **Ten stars** | Earn ten stars |
| **Every part** | Find all the parts |
| **Night maker** | Make five nights that everyone plays |
| **Fair fight** | Make nights most players beat on the first try |
| **Challenger** | Win three open challenges |
| **Giant killer** | Help bring down a weekly boss |

Badges show on your yard and on the leaderboard.

---

## Community features

Holdout is built around the idea that what a player makes is what the next player plays.

### Tomorrow's raid is made by a player

Whoever holds the top score when the day ends designs the next night. The editor lets them:

- choose the **map and place** (its ground, trees and name),
- pick **one to three zombie kinds**,
- put each kind on the **edge tiles** it will come out of, by tapping the border of the lawn,
- add extra **rocks and trees**, and place the night's broken **machine**.

How many zombies come, how fast, how tough, and which parts are on offer stay under the game's control, so a maker can shape a night but cannot make it unfair. A live **difficulty meter** reads the design as the maker edits, and the design is validated before it is saved. Each maker earns the **Night maker** and **Fair fight** badges for the nights players beat.

### Best Build

Each night the best build, chosen by score, is shown to everybody on its own lawn as the first thing they see on their next visit. It is a lightweight card, not a full raid, and tapping through goes straight on. The same build is on the Watch list and in the feed post.

### Watch

The **Watch** card lists recommended builds with a big hero card for the top one, and a **More** list of others, each shown on its own night's lawn. It is also a search: look up any player by name and see their available replays. Every replay is a real re-run of their saved build, not a recording, so what you see is exactly how it held.

### Player yards

Tap any name on the leaderboard to open that player's **yard**: their streak, nights held and days played, and their badges drawn in a ring around the house.

### Open challenges

Swipe left on the Watch card (or use the arrow on its edge) to **create an open challenge**: a whole wave of your own, posted to r/Holdout as its own post.

1. **Zombies and Parts.** One tab of steppers for each zombie kind, and one for every part and material in the kit you hand over. Counts are generous by design (up to 3000 zombies and 1000 of any part), and the builder warns you when a horde is big enough to slow a device down.
2. **The lawn.** Place the ways in, exactly as in the tomorrow editor.
3. **Name it.** A short name with a live preview of the post. Names are letters, numbers and spaces only and are run through a profanity filter. You can post **one challenge a day**.
4. **The post.** A poster that carries everything: the zombies by kind and count, the ways in, the kit with counts, who made it, and how many have won it.
5. **Playing it.** An opening card slams the challenge's name, then the raid runs with the maker's kit, even for parts you have not unlocked yet. Wins are counted per challenge, a result card tells you where you rank (**"#N to beat"**), and three wins earn the **Challenger** badge.

Challenges stand apart from the nightly game. They never touch your streak, your stars, the nightly board or your records. You do not have to beat your own wave. The maker can choose whether the zombies' dotted **path guide** is shown, and the server verifies every run.

### The weekly boss

A week is seven nights. From the first night to the sixth, **everyone who holds a night adds one part** to a field they all share, onto a free tile or onto an existing part to make it stronger, so the field never fills up. The field runs on its own grid in which **everything is powered**. On the seventh night the boss (The Colossus, The Gravedigger, Old Ironhide, The Landslide, in rotation) comes for the house in the middle of it. The boss smashes the ground every six seconds, stopping traps near it and cracking walls, and nothing pushes it around. Its health is set by the field it faces.

If the community wins, everyone who helped gets a **house skin** and the **Giant killer** badge.

The boss panel stays hidden until you have held the night, so only players who take part get to place a part.

---

## Onboarding

The first minute is the part of the game that has to work, so onboarding is visual first and almost wordless.

- **A tutorial built from the real simulation.** The first lesson starts small: place the wire, three saws and a lever, flip it, and watch the first zombie die. The camera closes in once and holds still, taps use the tile under your finger at the moment you touch the screen, and undo and redo are greyed out so nothing gets in the way.
- **The first raid already includes tonight's zombie kinds**, so you meet the abilities you are about to face.
- **Part cards** loop a tiny live demo of each part wired up and working. A new part's chest makes you place it yourself and kill one zombie with it.
- **Briefing by demonstration.** Each zombie's ability is shown, not described.
- **Everything animates in and out.** Cards and panels spring in and drop away; nothing just appears.

---

## How it lives on Reddit

- **The feed card** is a short interactive splash: tonight's name, an animated mini scene with the circuit and the lane that zombies walk into, tonight's zombie kinds, your streak, and a Play button. Different posts get different cards: the **night post**, the **result post** (how the community did, with a bar of held versus overrun), an **open-challenge post** and the **boss posts**.
- **The game** opens full screen from the post (`game` entry point), as does a standalone **watch** view.
- **Scheduled jobs** run near the end of each day to close the night, choose the next maker, post the results and update the weekly boss.
- **Moderator menu items** create tonight's post and rehearse the midnight posts.
- **Sharing.** The result card has a share button; the server can post as the player with their permission.
- **State** lives in Redis: profiles, nights, runs, challenges, the boss field and the leaderboards.

---

## Under the hood

```
src/
  shared/    the deterministic sim, build rules, the night generator, run recording and verification
    sim/       core (step, power flood, pathing, zombie movement), one file per part, one per zombie
    build/     rules, the draft, the build generator used by the balance tests
    demo/      the night calendar, maps, quirks, tutorial lessons
  server/    Devvit Web server: nights, runs, boss, challenges, admin
  client/    Phaser scene, renderers, part views, Preact UI, synthesised audio
art/         source SVGs for every part, structure, zombie and map (baked into atlases)
tests/       Vitest suites for the sim, the rules, the generator and the practice lessons
```

- **Determinism.** The sim steps at 10 ticks a second with a seeded random source. A run is `build + inputs + night`, and replaying it always produces the same events, which is what lets the server verify results and run other people's builds.
- **The shared sim runs in three places:** in the browser for live play, on the server to verify runs and challenges, and inside the tests to prove that every night is winnable.
- **Balance is tested, not guessed.** A build generator searches layouts, fills them using only the night's own kit, verifies each against the real sim and trims to the smallest winning build. Tests assert that the demo kit can clear the day's wave and that tonight's zombie kinds are all beatable with a small build.
- **Rendering.** Art is authored as SVG at 96 x 96 per part and baked into texture atlases at build time; the lawn is cut into chunks small enough for any mobile GPU. Audio is synthesised at runtime and the raid music is credited in-game.
- **Mobile first.** The UI is checked at phone, desktop and fullscreen sizes; the item bar, the cards and the editors all scale, and touch input is designed around single taps and drags.

---

## Run it locally

You need Node.js. From the repository root:

```bash
npm install
npm run dev          # http://localhost:5173  (add ?sandbox for the sandbox)
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run typecheck` | Type-check client, shared and server |
| `npm test` | Run the Vitest suites |
| `npm run bake` | Re-bake the art atlases after any `art/**/*.svg` change |
| `npm run balance` | Check that today's kit can clear today's wave, and how tightly |
| `npm run build` | Typecheck, then a production bundle |

Deploying to Reddit uses the Devvit CLI (`npx devvit upload`) against the Devvit app config in `devvit.json`.

---

## Credits

- Game design, art and code: the Holdout team.
- Music: **"Dragon Fire" by Makai Symphony** ([makai-symphony.com](https://makai-symphony.com)), used under their free-music terms.
- Built for the **Reddit Game of the Day Hackathon, 2026**.
