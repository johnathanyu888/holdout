// The Devvit server: the game's /api routes (init, and sharing a result as a comment), plus the moderator menu action and the
// install trigger that put a Holdout post in the subreddit. Bundled to
// dist/server/index.cjs by the devvit() Vite plugin (see vite.devvit.config.ts).

import { serve } from '@hono/node-server';
import { context, createServer, getServerPort, reddit, redis } from '@devvit/web/server';
import type { OnAppInstallRequest, TriggerResponse, UiResponse } from '@devvit/web/shared';
import { Hono } from 'hono';
import { nightNumber } from '../shared/demo/days';
import { cleanShare, cleanShareText, shareText } from '../shared/share';
import type { InitResponse, ShareResponse } from '../shared/types/api';

const POST_TITLE = 'Holdout: wire your traps, survive the night';

function createPost() {
  return reddit.submitCustomPost({ title: POST_TITLE });
}

const api = new Hono();

api.get('/init', async (c) => {
  let userName: string | null = null;
  try {
    userName = (await reddit.getCurrentUsername()) ?? null;
  } catch {
    // signed out, or the Reddit API is unavailable: the game plays on anonymously
  }
  return c.json<InitResponse>({ userName, postId: context.postId ?? null });
});

// Shares a result as a comment on this post, once a night per player: the player's own
// words (they can edit the line the game makes), posted as them.
api.post('/share', async (c) => {
  const no = (reason: string, status: 400 | 401 | 409 | 500) => c.json<ShareResponse>({ ok: false, reason }, status);
  const { postId, userId } = context;
  if (!postId) return no('There is no post to comment on.', 400);
  if (!userId) return no('Log in to Reddit to share your result.', 401);
  const body: unknown = await c.req.json().catch(() => null);
  const req = cleanShare(body);
  // (a game opened just before midnight can still share that night)
  if (!req || Math.abs(req.night - nightNumber(Date.now())) > 1) return no("That result can't be shared.", 400);
  const once = `share:${postId}:${req.night}:${userId}`;
  try {
    if ((await redis.incrBy(once, 1)) > 1) return no("You've already shared this night.", 409);
    await redis.expire(once, 3 * 86_400);
  } catch (error) {
    console.error(`Share check failed: ${error}`);
    return no("That didn't post. Try again in a moment.", 500);
  }
  const text = cleanShareText((body as { text?: unknown }).text) ?? shareText(req);
  try {
    await reddit.submitComment({ id: postId, text, runAs: 'USER' });
    return c.json<ShareResponse>({ ok: true });
  } catch (error) {
    console.error(`Sharing a result failed: ${error}`);
    await redis.del(once).catch(() => {}); // it can be tried again
    return no("That didn't post. Try again in a moment.", 500);
  }
});

const internal = new Hono();

internal.post('/menu/post-create', async (c) => {
  try {
    const post = await createPost();
    return c.json<UiResponse>({ navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${post.id}` }, 200);
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>({ showToast: 'Failed to create the post' }, 400);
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
