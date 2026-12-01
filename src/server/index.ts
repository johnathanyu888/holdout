// The Devvit server: the game's /api routes (init, raids, builds to watch, sharing a result
// as a comment), the midnight job that posts how the night went and its Build of the Day,
// the moderator menu actions, and the install trigger that puts a Holdout post in the
// subreddit. Bundled to dist/server/index.cjs by the devvit() Vite plugin (see
// vite.devvit.config.ts). What it remembers is in nights.ts.

import { serve } from '@hono/node-server';
import { context, createServer, getServerPort, reddit, redis } from '@devvit/web/server';
import type { JsonObject, OnAppInstallRequest, TriggerResponse, UiResponse } from '@devvit/web/shared';
import { Hono } from 'hono';
import { dayForNight, nightNumber } from '../shared/demo/days';
import { bestTitle, reportText, reportTitle } from '../shared/report';
import { cleanRun } from '../shared/run';
import { cleanShareText, shareOf, shareText } from '../shared/share';
import type { InitResponse, NightReport, PostInfo, RunResponse, SavedRun, ShareResponse, WatchList } from '../shared/types/api';
import { type Player, type Store, getRun, giveBack, maySee, nightIsOn, nightReport, recordRun, shareRun, standing, takeOnce, unshareRun, watchList } from './nights';

const POST_TITLE = 'Holdout: wire your traps, survive the night';

const db = redis as unknown as Store;

function createPost() {
  return reddit.submitCustomPost({ title: POST_TITLE });
}

/** Who's playing, if they're signed in. */
async function player(): Promise<Player | null> {
  const { userId } = context;
  if (!userId) return null;
  const name = context.username ?? (await reddit.getCurrentUsername().catch(() => undefined));
  return name ? { id: userId, name } : null;
}

const api = new Hono();

api.get('/init', async (c) => {
  let userName: string | null = null;
  try {
    userName = context.username ?? (await reddit.getCurrentUsername()) ?? null;
  } catch {
    // signed out, or the Reddit API is unavailable: the game plays on anonymously
  }
  const me = context.userId ? await standing(db, context.userId, Date.now()).catch(() => null) : null;
  return c.json<InitResponse>({ userName, postId: context.postId ?? null, me, post: (context.postData ?? null) as unknown as PostInfo | null });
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

// The builds shared tonight, and one of them (tonight's only once you've had your own first try).
const FIRST = 'Play tonight first, then see how everyone else built theirs.';
api.get('/watch', async (c) => {
  const now = Date.now();
  const night = nightNumber(now);
  try {
    if (!(await maySee(db, context.userId ?? null, night, now))) return c.json<WatchList>({ ok: false, reason: context.userId ? FIRST : 'Log in to Reddit to watch builds.', items: [] });
    return c.json<WatchList>({ ok: true, items: await watchList(db, night) });
  } catch (error) {
    console.error(`Listing builds failed: ${error}`);
    return c.json<WatchList>({ ok: false, reason: "The builds didn't load. Try again in a moment.", items: [] }, 500);
  }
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

// Shares a result as a comment on this post, once a night per player: the player's own
// words (they can edit the line the game makes), posted as them. Their raid is saved with
// it, for others to watch.
api.post('/share', async (c) => {
  const no = (reason: string, status: 400 | 401 | 409 | 500) => c.json<ShareResponse>({ ok: false, reason }, status);
  const { postId } = context;
  if (!postId) return no('There is no post to comment on.', 400);
  const who = await player();
  if (!who) return no('Log in to Reddit to share your result.', 401);
  const body = (await c.req.json().catch(() => null)) as { run?: unknown; text?: unknown; veteran?: unknown } | null;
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
    const text = cleanShareText(body?.text) ?? shareText(shareOf(run, saved.result));
    await reddit.submitComment({ id: postId, text, runAs: 'USER' });
    return c.json<ShareResponse>({ ok: true, id: saved.id });
  } catch (error) {
    console.error(`Sharing a result failed: ${error}`);
    // it can be tried again
    if (saved) await unshareRun(db, saved).catch(() => {});
    await redis.del(once).catch(() => {});
    return no("That didn't post. Try again in a moment.", 500);
  }
});

// ---- the night's end --------------------------------------------------------------

const asData = (p: PostInfo) => p as unknown as JsonObject;
const postReport = (r: NightReport) =>
  reddit.submitCustomPost({ title: reportTitle(r), postData: asData({ kind: 'report', night: r.night, report: r }), textFallback: { text: reportText(r) } });
const postBest = (r: NightReport) =>
  reddit.submitCustomPost({ title: bestTitle(r), postData: asData({ kind: 'best', night: r.night, report: r }), textFallback: { text: reportText(r) } });

/** Posts a night's results and its Build of the Day, each once (unless it's a moderator trying it out). */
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
  if (r.best) await once(`${night}:best`, () => postBest(r));
  return made;
}

const internal = new Hono();

// Just after midnight UTC, and again a few times in case that one failed (each post is made once).
internal.post('/scheduler/midnight', async (c) => {
  const night = nightNumber(Date.now()) - 1;
  if (night >= 1) await postNight(night);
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
