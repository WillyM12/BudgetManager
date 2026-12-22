/** Appels au service de synchronisation bancaire, authentifiés par le jeton Firebase. */
import type { BankApi } from './model';

export function bankApi(baseUrl: string, idToken: () => Promise<string>): BankApi {
  async function call<T>(path: string, hid: string): Promise<T> {
    const response = await fetch(new URL(path, baseUrl), {
      method: 'POST',
      headers: { authorization: `Bearer ${await idToken()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ hid }),
    });
    const body = (await response.json().catch(() => ({}))) as { error?: string } & T;
    if (!response.ok) throw new Error(body.error ?? 'Service bancaire indisponible');
    return body;
  }

  return {
    async connect(hid) {
      const { url } = await call<{ url: string }>('/connect', hid);
      return url;
    },
    async refresh(hid) {
      await call('/sync', hid);
    },
  };
}
