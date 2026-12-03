For the **Reddit Game of the Day Hackathon, 2026**, as seen on Devpost.

# Holdout

**A zombie siege is coming. What traps will you wire up with today’s kit?**

![Holdout gameplay showing a wired trap defense](src/client/splash-media/poster.jpg)

Holdout is a daily zombie defense game you play inside a Reddit post. Every day, everyone gets the same map, the same choices of parts, and the same horde. What happens after that depends on what you build.

## How to play

1. **Draft your kit.** Pick the traps and parts you want to work with tonight.
2. **Wire your defense.** Connect a pressure plate to a crusher, power a row of saws with a lever, or aim a piston right at a trap.
3. **Hit Fight.** Watch the zombies find their way toward your house. If the defense falls, move a wire and try again.
4. **See how others held out.** Share your result or watch a saved build to see what another player did with the same challenge.

Your house is about to fall, and you’re already thinking about where you’ll put the next wire. I’ve been chasing that feeling since I was a kid.

## Inspiration

Years ago, I was obsessed with .io games. Fate, or maybe a stroke of luck made ZombsRoyale.io the one I kept coming back to. I wanted to win, obviously. But I also loved that a match gave everyone something to talk about afterward, especially in the competitive scene. Someone had pulled off a ridiculous play. Someone else was already arguing about what they should’ve done. And somehow, there was always time for one more round.

As I got older, Supercell games got me hooked on a different part of competition. I started caring about the decisions you make before the fight even starts. Where do you put the wall? What route will someone take around it? There’s a particular kind of satisfaction in moving one thing and watching an entire plan suddenly work. There’s also that feeling when it goes horribly wrong and you already know what you want to try next.

I wanted to put those two feelings in the same game. Give everyone the same problem for the day, give them room to get clever with it, and give them something to talk about afterward.

So I gave everyone a house to defend, some parts to wire together, and a horde coming for the front door.

## How I built it

I started with the moment that I, myself, wanted to play. You’ve got a house, a handful of parts, and a little time before the zombies show up. You put a saw where you think they’ll walk, run a wire from a lever, and hit **Fight**. Now you get to see whether the plan you had in your head works on the lawn.

I built Holdout as a game you can play inside a Reddit post using Devvit Web. Phaser draws the game, and a TypeScript simulation handles the things you set in motion, i.e where the zombies go, which wires carry power, and when the traps fire. The server can run that same simulation again, so when somebody shares a defense, you can watch how it actually held up.

That mattered to me because of the daily challenge. Every player starts with the same map, the same choices of parts, and the same horde. When you watch the **Build of the Day**, you’re watching somebody solve the problem you had in front of you that day.

## Challenges I faced

The tricky part was making it possible to tell why your house fell. Imagine spending the build phase putting together a beautiful row of saws, then watching the zombies walk right over them. You’re already annoyed. Now you have to figure out if the saws had power, if you wired them wrong, or if the whole plan depended on the zombies taking a path they were never going to take.

That’s why the first lesson starts small. Get power to one trap and see what happens when it works. Once you’ve seen that, a quiet saw in the middle of a raid starts to mean something.

Balancing the daily challenge was its own puzzle. In one playtest of Night 3, a defense killed five zombies before the house fell. Another layout with the same kit stopped all 22. The kit was capable of getting through the night. The hard part was giving players enough feedback to figure out what they could do differently on their next try.

## What I learned

Under the hood, I use Dijkstra’s algorithm to map the cost of reaching the house from every tile. A straight step costs **10**. A diagonal costs **14**, roughly **10 × √2**. Zombies that witness a death also factor danger into their route:

$$
\text{Route cost} = 10s + 14d + \sum_{i=1}^{m} F(v_i)
$$

Here, **s** counts straight steps, **d** counts diagonal steps, and **F(vᵢ)** is the danger penalty for entering a tile. When a zombie dies, its tile gains 40 danger points and the four tiles beside it gain 20 each. To a zombie that saw it happen, crossing that one tile now costs the same as taking four extra straight steps.

What surprised me was how much that changed the way I thought about building. I’d look at a saw and ask, “How many zombies can this kill?” Now I also ask, “Where do the others go after the first one dies?” Sometimes the most important part of the defense is the empty tile you left beside it.

And that’s the kind of thing I love seeing in somebody else’s replay. They got the same kit I did, saw a different path through the yard, and built something I’d never have thought of.

## One more round

I used to think the best moment would be seeing the house still standing at dawn. Now, I’m just as fond of the moment right after a loss, when you spot the empty tile you should’ve put the pressure plate on. You can almost see the next attempt before you’ve even started it.

And sometimes someone else spots something you never would have. You watch their replay, see what they did with the same parts, and think, *Wait, you can do that?*

That’s what I want people to come back for tomorrow. A fresh siege, a fresh kit, and another chance to see what everyone builds.

When I think back to ZombsRoyale.io, I remember wanting one more round long after I’d told myself I was done. I hope Holdout gives somebody a little of that feeling. Maybe they’ll send a friend their build because they can’t believe it worked. Maybe they’ll spend the rest of the evening thinking about one very stupid wire.

Either way, there’ll be another siege tomorrow. And I’m looking forward to seeing what people do with the parts I give them. I have a feeling someone’s going to build a defense I never would’ve thought of.

For now, the sun’s going down. What will you wire up with today’s kit?
