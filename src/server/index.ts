import { buildSize } from '../shared/build/generate';
// The Devvit server: the game's /api routes (init, raids, builds to watch, sharing a result
// in the night's results thread), the 11:59 pm job that posts how the night went and its Build of the Day,
// the moderator menu actions, and the install trigger that puts a Holdout post in the
// subreddit. Bundled to dist/server/index.cjs by the devvit() Vite plugin (see
// vite.devvit.config.ts). What it remembers is in nights.ts.

import { serve } from '@hono/node-server';
import { context, createServer, getServerPort, reddit, redis } from '@devvit/web/server';
// shortcut: Devvit's public API has no profile icon, so this asks the internal Users plugin; swap for a public call once there is one
import * as devvitPlugins from '../../node_modules/@devvit/reddit/plugin.js';
type UserAbout = { data?: { iconImg?: string; subreddit?: { iconImg?: string } } };
const { getRedditApiPlugins } = devvitPlugins as unknown as {
  getRedditApiPlugins(): { Users: { UserAbout(req: { username: string }, metadata: unknown): Promise<UserAbout> } };
};
import type { JsonObject, OnAppInstallRequest, TriggerResponse, UiResponse } from '@devvit/web/shared';
import { Hono } from 'hono';
import { dayForNight, nightNumber, nightStartsAt, setVariant, variantOf } from '../shared/demo/days';
import { bossTitle, reportText, reportTitle } from '../shared/report';
import { cleanRun, playRun } from '../shared/run';
import { shareComment, shareOf } from '../shared/share';
import type { Board, Boss, ChallengePost, ChallengeRunResponse, BossGive, Profile, InitResponse, NightReport, PostInfo, MakeInfo, RunResponse, SavedRun, ShareResponse, VoteInfo, WatchList } from '../shared/types/api';
import { boss, claimBoss, claimTestBoss, giveBoss, editBoss, markBossSeen, startBoss } from './boss';
import { completeTutorial } from './nights';
import { challengeRun, dropChallenge, getChallenge, makeChallenge, postOf, validId } from './challenges';
import { challengeTitle } from '../shared/challenge';
import { isTestingAdmin } from '../shared/admin';
import { playerProgress, testAccount } from './admin';
import { type Player, type Store, board, seedHouseBoard, castVote, designsNow, markBestSeen, makeInfo, makeNight, dropThread, getRun, getThread, giveBack, loadVariants, maySee, mourned, openCrates, nightEnding, nightIsOn, nightReport, profile, playerReplays, recordRun, setThread, shareRun, standing, takeOnce, unshareRun, userKey, voteInfo, watchList, winOf } from './nights';

const POST_TITLE = 'Holdout: wire your traps, survive the night';

const db = redis as unknown as Store;

/** The app's own posts skip the mod queue: it approves each as it's made (it's a moderator where it's installed). */
async function approved<P extends { approve(): Promise<void> }>(made: Promise<P>): Promise<P> {
  const post = await made;
  await post.approve().catch((error) => console.error(`Approving a post failed: ${error}`));
  return post;
}

function createPost() {
  return approved(reddit.submitCustomPost({ title: POST_TITLE }));
}

/** Who's playing, if they're signed in. */
async function player(): Promise<Player | null> {
  const { userId } = context;
  if (!userId) return null;
  const name = context.username ?? (await reddit.getCurrentUsername().catch(() => undefined));
  return name ? { id: userId, name } : null;
}

const api = new Hono();

api.post('/admin/boss/edit', async (c) => {
  const who = await player();
  if (!who || !isTestingAdmin(who.name)) return c.json({ ok: false, reason: 'Access denied.' }, 403);
  const result = await editBoss(db, who, await c.req.json().catch(() => null), Date.now());
  return c.json(result, result.ok ? 200 : 400);
});

api.post('/best/seen', async (c) => {
  if (!context.userId) return c.json({ ok: false }, 401);
  await markBestSeen(db, context.userId, Date.now());
  return c.json({ ok: true });
});

api.post('/boss/seen', async (c) => {
  if (!context.userId) return c.json({ ok: false }, 401);
  const body = await c.req.json().catch(() => null);
  const ok = await markBossSeen(db, context.userId, Date.now(), body?.week, body?.watched === true);
  return c.json({ ok }, ok ? 200 : 409);
});

api.post('/admin/boss/start', async (c) => {
  const who = await player();
  if (!who || !isTestingAdmin(who.name)) return c.json({ ok: false, reason: 'Access denied.' }, 403);
  const body = await c.req.json().catch(() => null);
  const raid = await startBoss(db, who, body?.week, Date.now());
  return raid ? c.json({ ok: true, raid }) : c.json({ ok: false, reason: 'The weekly build changed. Try again.' }, 409);
});

api.post('/admin/boss/claim', async (c) => {
  const who = await player();
  if (!who || !isTestingAdmin(who.name)) return c.json({ ok: false }, 403);
  const body = await c.req.json().catch(() => null);
  const ok = await claimTestBoss(db, who, body?.week, Date.now());
  return c.json({ ok }, ok ? 200 : 409);
});

api.post('/admin/progress', async (c) => {
  const admin = await player();
  if (!admin || !isTestingAdmin(admin.name)) return c.json({ ok: false, reason: 'Access denied.' }, 403);
  const body = await c.req.json().catch(() => null);
  const username = typeof body?.username === 'string' ? body.username.trim().replace(/^u\//i, '') : '';
  if (!/^[a-z0-9_-]{3,20}$/i.test(username)) return c.json({ ok: false, reason: 'Enter a Reddit username.' }, 400);
  const account = await reddit.getUserByUsername(username);
  if (!account) return c.json({ ok: false, reason: 'Player not found.' }, 404);
  const result = await playerProgress(db, admin, { id: account.id, name: account.username }, body.action, body.progress, Date.now());
  return c.json(result, result.ok ? 200 : 400);
});

api.post('/admin/test', async (c) => {
  const who = await player();
  if (!who || !isTestingAdmin(who.name)) return c.json({ ok: false, reason: 'Access denied.' }, 403);
  const body = await c.req.json().catch(() => null);
  const result = await testAccount(db, who, body?.action, Date.now());
  return c.json(result, result.ok ? 200 : 400);
});

api.post('/tutorial/complete', async (c) => {
  const who = await player();
  if (!who) return c.json({ ok: false }, 401);
  await Promise.all([
    completeTutorial(db, who.id),
    db.hSet('names', { [who.id]: who.name }),
    db.hSet('ids', { [who.name.toLowerCase()]: who.id }),
  ]);
  return c.json({ ok: true });
});

api.get('/standing', async (c) => {
  c.header('Cache-Control', 'no-store');
  const id = context.userId;
  if (!id) return c.json({ me: null }, 401);
  const revision = await db.hGet(userKey(id), 'adminRevision');
  if ((revision ?? '') === (c.req.query('revision') ?? '')) return c.json({ me: null });
  return c.json({ me: await standing(db, id, Date.now()) });
});

// (which wave tonight is, and last night was: everything below goes by it)
api.use('*', async (_c, next) => {
  await loadVariants(db, Date.now()).catch((error) => console.error(`Loading the waves failed: ${error}`));
  await next();
});

api.get('/init', async (c) => {
  let userName: string | null = null;
  try {
    userName = context.username ?? (await reddit.getCurrentUsername()) ?? null;
  } catch {
    // signed out, or the Reddit API is unavailable: the game plays on anonymously
  }
  const me = context.userId ? await standing(db, context.userId, Date.now()).catch(() => null) : null;
  const now = Date.now();
  const night = me?.assignedNight ?? nightNumber(now);
  const assigned = night !== nightNumber(now);
  if (assigned) setVariant(night, Number(await db.hGet('chosen', String(night)) ?? 0));
  const vote = assigned ? null : await voteInfo(db, context.userId ?? null, now).catch(() => null);
  const win = context.userId ? await winOf(db, context.userId, now, night).catch(() => null) : null;
  const make = assigned ? null : await makeInfo(db, context.userId ?? null, now).catch(() => null);
  return c.json<InitResponse>({ admin: !!context.userId && isTestingAdmin(userName), userName, postId: context.postId ?? null, me, variant: variantOf(night), vote, win, designs: assigned ? {} : designsNow(now), make, post: (context.postData ?? null) as unknown as PostInfo | null });
});

// A raid began, or ended: first tries, stars and streaks (see nights.ts).
api.post('/run', async (c) => {
  const no = (status: 400 | 401 | 500) => c.json<RunResponse>({ ok: false, first: false, me: null }, status);
  try {
    const who = await player();
    if (!who) return no(401);
    const r = await recordRun(db, who, await c.req.json().catch(() => null), Date.now());
    return r ? c.json<RunResponse>(r) : no(400);
  } catch (error) {
    console.error(`Recording a raid failed: ${error}`);
    return no(500);
  }
});

// The builds shared tonight, and one of them (tonight's only once you've won it yourself).
const FIRST = 'Win tonight first, then see how everyone else built theirs.';
api.get('/watch', async (c) => {
  const now = Date.now();
  const night = nightNumber(now);
  try {
    const all = await maySee(db, context.userId ?? null, night, now);
    return c.json<WatchList>({ ok: true, ...(all ? {} : { locked: true }), items: await watchList(db, night, all) });
  } catch (error) {
    console.error(`Listing builds failed: ${error}`);
    return c.json<WatchList>({ ok: false, reason: "The builds didn't load. Try again in a moment.", items: [] }, 500);
  }
});
api.get('/player-replays', async (c) => {
  const name = (c.req.query('user') ?? '').trim().replace(/^u\//i, '').toLowerCase();
  if (!/^[a-z0-9_-]{3,20}$/.test(name)) return c.json({ ok: false, reason: 'Enter a Reddit username.' }, 400);
  const history = await playerReplays(db, name, context.userId ?? null, Date.now());
  if (!history) return c.json({ ok: false, reason: 'Player not found.' }, 404);
  const night = c.req.query('night');
  if (night === undefined) return c.json({
    ok: true, by: history.by, raids: history.runs.map(run => ({ night: run.night, variant: run.variant, size: buildSize(run.build) })),
  });
  const run = history.runs.find(run => String(run.night) === night);
  if (!run) return c.json({ ok: false, reason: 'Replay unavailable.' }, 404);
  return c.json({ ok: true, saved: { id: 'player-replay', by: history.by, run, result: playRun(run) } });
});

api.get('/watch/:id', async (c) => {
  try {
    const s = await getRun(db, c.req.param('id'));
    if (!s) return c.json({ ok: false, reason: 'That build is gone.' }, 404);
    if (!(await maySee(db, context.userId ?? null, s.run.night, Date.now()))) return c.json({ ok: false, reason: FIRST }, 403);
    return c.json<{ ok: true; saved: SavedRun }>({ ok: true, saved: s });
  } catch (error) {
    console.error(`Loading a build failed: ${error}`);
    return c.json({ ok: false, reason: "That build didn't load. Try again in a moment." }, 500);
  }
});

// The leaderboard.
api.get('/board', async (c) => {
  try {
    await seedHouseBoard(db);
    return c.json<Board>(await board(db, context.userId ?? null, Date.now()));
  } catch (error) {
    console.error(`The leaderboard failed: ${error}`);
    return c.json<Board>({ ok: false, night: 0, tonight: [], stars: [], mine: { tonight: null, stars: null } }, 500);
  }
});

// A winner's vote for who leads tomorrow.
api.post('/vote', async (c) => {
  try {
    const who = await player();
    const body = (await c.req.json().catch(() => null)) as { choice?: unknown } | null;
    const v = who && (await castVote(db, who, body?.choice, Date.now()));
    return v ? c.json<VoteInfo>(v) : c.json({ ok: false }, 400);
  } catch (error) {
    console.error(`A vote failed: ${error}`);
    return c.json({ ok: false }, 500);
  }
});

// Tonight's leader makes tomorrow's night.
api.post('/make', async (c) => {
  try {
    const who = await player();
    const body = (await c.req.json().catch(() => null)) as { design?: unknown } | null;
    const m = who && (await makeNight(db, who, body?.design, Date.now()));
    return m ? c.json<MakeInfo>(m) : c.json({ ok: false }, 400);
  } catch (error) {
    console.error(`Making a night failed: ${error}`);
    return c.json({ ok: false }, 500);
  }
});

// The player's opened their crates of new parts.
api.post('/opened', async (c) => {
  try {
    const who = await player();
    const body = (await c.req.json().catch(() => null)) as { n?: unknown } | null;
    return who ? c.json({ ok: true, me: await openCrates(db, who.id, body?.n, Date.now()) }) : c.json({ ok: false }, 401);
  } catch (error) {
    console.error(`Opening a crate failed: ${error}`);
    return c.json({ ok: false }, 500);
  }
});

// They've seen the streak they lost go.
api.post('/mourned', async (c) => {
  try {
    const who = await player();
    if (who) await mourned(db, who.id);
    return c.json({ ok: !!who }, who ? 200 : 401);
  } catch (error) {
    console.error(`A lost streak failed: ${error}`);
    return c.json({ ok: false }, 500);
  }
});

/** The profile picture Reddit shows for them ('' if none, or the lookup fails). */
async function profileIcon(name: string): Promise<string> {
  try {
    const about = await getRedditApiPlugins().Users.UserAbout({ username: name }, context.metadata);
    const d = about.data;
    return (d?.iconImg || d?.subreddit?.iconImg || '').replace(/&amp;/g, '&');
  } catch {
    return '';
  }
}

// Someone's Reddit picture ('' if they have none), kept for a few days: the profile icon Reddit shows,
// else their Snoovatar.
async function avatarOf(name: string): Promise<string> {
  const k = `avatar2:${name}`;
  try {
    const had = await db.get(k);
    if (had !== undefined) return had;
    const url = (await profileIcon(name)) || ((await reddit.getSnoovatarUrl(name)) ?? '');
    await db.set(k, url, { expiration: new Date(Date.now() + 3 * 86_400_000) });
    return url;
  } catch {
    return '';
  }
}

// The week's boss: its field, adding to it, and taking what it leaves.
api.get('/boss', async (c) => {
  try {
    return c.json<Boss>(await boss(db, await player().catch(() => null), Date.now()));
  } catch (error) {
    console.error(`The boss failed: ${error}`);
    return c.json({ ok: false }, 500);
  }
});
api.post('/boss', async (c) => {
  try {
    const who = await player();
    if (!who) return c.json<BossGive>({ ok: false, reason: 'Log in to Reddit to add to the build.' }, 401);
    return c.json<BossGive>(await giveBoss(db, who, await c.req.json().catch(() => null), Date.now()));
  } catch (error) {
    console.error(`Adding to the build failed: ${error}`);
    return c.json<BossGive>({ ok: false, reason: "That didn't go in. Try again in a moment." }, 500);
  }
});
api.post('/boss/claim', async (c) => {
  try {
    const who = await player();
    return c.json({ ok: !!who && (await claimBoss(db, who, Date.now())) });
  } catch (error) {
    console.error(`Claiming failed: ${error}`);
    return c.json({ ok: false }, 500);
  }
});

// Open challenges: a player's own wave, posted by the app; played by anyone, a win counted once each.
api.post('/challenge', async (c) => {
  const who = await player().catch(() => null);
  if (!who) return c.json({ ok: false, reason: 'Log in to Reddit to post a challenge.' }, 401);
  const body = (await c.req.json().catch(() => null)) as { challenge?: unknown } | null;
  const now = Date.now();
  try {
    const made = await makeChallenge(db, who, body?.challenge, now, () => Math.random().toString(36).slice(2, 10).padEnd(8, '0'));
    if (!made.ok) return c.json({ ok: false, reason: made.reason }, made.status);
    try {
      const post = await postChallenge(made.info.by, made.info.ch.design.name, postOf(made.info));
      return c.json({ ok: true, id: made.info.id, url: `https://www.reddit.com${post.permalink}` });
    } catch (error) {
      console.error(`Posting a challenge failed: ${error}`);
      await dropChallenge(db, who, made.info.id, now).catch(() => {});
      return c.json({ ok: false, reason: "That didn't post. Try again in a moment." }, 500);
    }
  } catch (error) {
    console.error(`Making a challenge failed: ${error}`);
    return c.json({ ok: false, reason: "That didn't post. Try again in a moment." }, 500);
  }
});
api.get('/challenge/:id', async (c) => {
  try {
    const info = validId(c.req.param('id')) ? await getChallenge(db, c.req.param('id')) : null;
    return info ? c.json({ ok: true, ...info }) : c.json({ ok: false, reason: 'That challenge is gone.' }, 404);
  } catch (error) {
    console.error(`Loading a challenge failed: ${error}`);
    return c.json({ ok: false, reason: "That didn't load. Try again in a moment." }, 500);
  }
});
api.post('/challenge/:id/run', async (c) => {
  const no = (status: 400 | 401 | 404 | 429 | 500) => c.json<ChallengeRunResponse>({ ok: false }, status);
  try {
    const who = await player().catch(() => null);
    if (!who) return no(401);
    const r = await challengeRun(db, who, c.req.param('id'), await c.req.json().catch(() => null));
    return r === 'slow' ? no(429) : r ? c.json<ChallengeRunResponse>(r) : no(404);
  } catch (error) {
    console.error(`A challenge raid failed: ${error}`);
    return no(500);
  }
});

// A player, and all they've done.
api.get('/profile', async (c) => {
  try {
    const name = c.req.query('name') ?? (await player())?.name ?? '';
    const p = await profile(db, name, Date.now());
    if (!p) return c.json({ ok: false }, 404);
    const avatar = await avatarOf(p.name);
    return c.json<Profile>(avatar ? { ...p, avatar } : p);
  } catch (error) {
    console.error(`A profile failed: ${error}`);
    return c.json({ ok: false }, 500);
  }
});

type T3 = `t3_${string}`;

/** The night's results thread (made the first time someone shares): results don't pile up under the game's own post. */
async function resultsThread(night: number): Promise<T3> {
  for (let tries = 0; tries < 5; tries++) {
    const id = await getThread(db, night);
    if (id) return id as T3;
    if (await takeOnce(db, `${night}:thread`)) {
      try {
        const post = await approved(
          reddit.submitPost({
            subredditName: context.subredditName as string,
            title: `Night ${night}, ${dayForNight(night).mutationName}: results thread`,
            text: 'Won tonight? Share your result here from the game.',
          }),
        );
        await setThread(db, night, post.id);
        return post.id;
      } catch (error) {
        await giveBack(db, `${night}:thread`).catch(() => {});
        throw error;
      }
    }
    await new Promise((ok) => setTimeout(ok, 700)); // (someone else is making it)
  }
  throw new Error('no results thread');
}

// Shares a won night as a comment in its results thread, once a night per player, posted as
// them. What it says is worked out here, by playing the raid again, with the player's note
// under it. The raid is saved, for others to watch.
api.post('/share', async (c) => {
  const no = (reason: string, status: 400 | 401 | 409 | 500) => c.json<ShareResponse>({ ok: false, reason }, status);
  const who = await player().catch(() => null);
  if (!who) return no('Log in to Reddit to share your result.', 401);
  const body = (await c.req.json().catch(() => null)) as { run?: unknown; note?: unknown; veteran?: unknown } | null;
  const run = cleanRun(body?.run);
  // (a game opened just before midnight can still share that night)
  if (!run || !nightIsOn(run.night, Date.now())) return no("That result can't be shared.", 400);
  const once = `share:${run.night}:${who.id}`;
  try {
    if ((await redis.incrBy(once, 1)) > 1) return no("You've already shared this night.", 409);
    await redis.expire(once, 3 * 86_400);
  } catch (error) {
    console.error(`Share check failed: ${error}`);
    return no("That didn't post. Try again in a moment.", 500);
  }
  let saved: SavedRun | null = null;
  try {
    saved = await shareRun(db, who, run, Date.now(), body?.veteran === true);
    if (!saved) {
      await redis.del(once);
      return no('Only a night you won can be shared.', 400);
    }
    const thread = await resultsThread(run.night);
    const text = shareComment({ ...shareOf(run, saved.result), ...(saved.veteran ? { veteran: true } : {}) }, body?.note);
    const comment = await reddit.submitComment({ id: thread, text, runAs: 'USER' });
    return c.json<ShareResponse>({ ok: true, id: saved.id, url: `https://www.reddit.com${comment.permalink}` });
  } catch (error) {
    console.error(`Sharing a result failed: ${error}`);
    // it can be tried again (with a new thread, if this one's been taken down)
    if (saved) await unshareRun(db, saved).catch(() => {});
    await redis.del(once).catch(() => {});
    const thread = await getThread(db, run.night).catch(() => undefined);
    if (thread) {
      const up = await reddit.getPostById(thread as T3).then((p) => !p.removed && !p.spam, () => true);
      if (!up) await dropThread(db, run.night).catch(() => {});
    }
    return no("That didn't post. Try again in a moment.", 500);
  }
});

// ---- the night's end --------------------------------------------------------------

const asData = (p: PostInfo) => p as unknown as JsonObject;
const postReport = (r: NightReport) =>
  approved(reddit.submitCustomPost({ title: reportTitle(r), postData: asData({ kind: 'report', night: r.night, report: r }), textFallback: { text: reportText(r) } }));

const postBoss = (b: Boss) => {
  const parts = b.parts.reduce((n, t) => n + t.n, 0);
  const info: PostInfo = { kind: 'boss', night: b.raidNight, boss: { name: b.name, week: b.week, players: b.players, parts } };
  return approved(reddit.submitCustomPost({ title: bossTitle(b.name, parts), postData: asData(info), textFallback: { text: `${b.name} is here. ${b.players} players built for it: ${parts} parts.` } }));
};

const postChallenge = (by: string, name: string, challenge: ChallengePost) => {
  const info: PostInfo = { kind: 'challenge', night: nightNumber(Date.now()), challenge };
  return approved(reddit.submitCustomPost({ title: challengeTitle(by, name), postData: asData(info), textFallback: { text: `u/${by} challenges you: ${name}. ${challenge.zombies.reduce((n, z) => n + z.count, 0)} zombies.` } }));
};

/** Posts a night's results (the Build of the Day is on that post) and the boss thread, each once (unless it's a moderator trying it out). */
async function postNight(night: number, trying = false): Promise<string[]> {
  const r = await nightReport(db, night, !trying);
  const made: string[] = [];
  const once = async (job: string, post: () => Promise<{ id: string }>) => {
    if (!trying && !(await takeOnce(db, job))) return;
    try {
      made.push((await post()).id);
    } catch (error) {
      console.error(`Posting ${job} failed: ${error}`);
      if (!trying) await giveBack(db, job).catch(() => {});
    }
  };
  // (nobody played, or nobody held: nothing to post)
  if (r.held + r.overrun > 0) await once(`${night}:report`, () => postReport(r));
  // (the boss's night is the one that's about to begin)
  if (!trying) {
    const b = await boss(db, null, nightStartsAt(night + 1) + 60_000).catch(() => null);
    if (b?.ok && b.raidNight === night + 1 && b.raid) await once(`${night + 1}:boss`, () => postBoss(b));
  }
  return made;
}

const internal = new Hono();
internal.use('*', async (_c, next) => {
  await loadVariants(db, Date.now()).catch((error) => console.error(`Loading the waves failed: ${error}`));
  await next();
});

// At 11:59 pm UTC, as the night ends, and again a little after in case that failed (each post is made once).
internal.post('/scheduler/midnight', async (c) => {
  await postNight(nightEnding(Date.now()));
  return c.json({}, 200);
});

internal.post('/menu/post-create', async (c) => {
  try {
    const post = await createPost();
    return c.json<UiResponse>({ navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${post.id}` }, 200);
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>({ showToast: 'Failed to create the post' }, 400);
  }
});

// Tries out the midnight posts with tonight's results so far (the real ones still come at midnight).
internal.post('/menu/try-midnight', async (c) => {
  try {
    const night = nightNumber(Date.now());
    const made = await postNight(night, true);
    return c.json<UiResponse>({ showToast: made.length ? `Posted ${made.length} (Night ${night}, ${dayForNight(night).mutationName}, so far)` : 'No first tries to post about yet' }, 200);
  } catch (error) {
    console.error(`Trying the midnight posts failed: ${error}`);
    return c.json<UiResponse>({ showToast: "That didn't work: see the logs" }, 400);
  }
});

internal.post('/triggers/on-app-install', async (c) => {
  try {
    const post = await createPost();
    const input = await c.req.json<OnAppInstallRequest>();
    return c.json<TriggerResponse>(
      { status: 'success', message: `Post created in r/${context.subredditName} with id ${post.id} (trigger: ${input.type})` },
      200,
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<TriggerResponse>({ status: 'error', message: 'Failed to create the post' }, 400);
  }
});

const app = new Hono();
app.route('/api', api);
app.route('/internal', internal);

serve({ fetch: app.fetch, createServer, port: getServerPort() });
