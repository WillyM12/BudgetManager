import { createDeps, handleRequest, syncAll, type Env } from './app.ts';

/**
 * `fetch` doit être appelé sans objet : rangé dans un objet puis appelé comme
 * méthode, Cloudflare le refuse (« Illegal invocation »).
 */
const fetchFn = (input: string, init?: RequestInit) => fetch(input, init);

export default {
  fetch(request, env, ctx) {
    return handleRequest(request, createDeps(env, fetchFn), ctx);
  },
  scheduled(_controller, env, ctx) {
    ctx.waitUntil(syncAll(createDeps(env, fetchFn)));
  },
} satisfies ExportedHandler<Env>;
