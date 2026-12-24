import { vapidKeys } from './vapid-keys.ts';

describe('clés VAPID', () => {
  it('donne une paire P-256 en base64url, neuve à chaque appel', async () => {
    const a = await vapidKeys();
    const b = await vapidKeys();
    expect(Buffer.from(a.publicKey, 'base64url')).toHaveLength(65);
    expect(Buffer.from(a.publicKey, 'base64url')[0]).toBe(4);
    expect(Buffer.from(a.privateKey, 'base64url')).toHaveLength(32);
    expect(a.privateKey).not.toBe(b.privateKey);
  });
});
