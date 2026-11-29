// The Devvit server: the game's /api routes, plus the moderator menu action and the
// install trigger that put a Holdout post in the subreddit. Bundled to
// dist/server/index.cjs by the devvit() Vite plugin (see vite.devvit.config.ts).

import { serve } from '@hono/node-server';
import { context, createServer, getServerPort, reddit } from '@devvit/web/server';
import type { OnAppInstallRequest, TriggerResponse, UiResponse } from '@devvit/web/shared';
import { Hono } from 'hono';
import type { InitResponse } from '../shared/types/api';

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
