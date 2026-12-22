import { createDeps, handleRequest, syncAll, type Env } from './app.ts';

export default {
  fetch(request, env, ctx) {
    return handleRequest(request, createDeps(env, fetch), ctx);
  },
  scheduled(_controller, env, ctx) {
    ctx.waitUntil(syncAll(createDeps(env, fetch)));
  },
} satisfies ExportedHandler<Env>;
