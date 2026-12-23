import { MemoryRepository } from '../test/memoryRepository';
import { describeWriteError, onWriteError, reportingWrites } from './writeErrors';

describe('écritures refusées', () => {
  it('sont signalées, et l’erreur reste transmise à l’appelant', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const memory = new MemoryRepository();
    const refusal = Object.assign(new Error('refus'), { code: 'permission-denied' });
    memory.classifyTransaction = () => Promise.reject(refusal);
    const repository = reportingWrites(memory);
    const messages: string[] = [];
    const stop = onWriteError((m) => messages.push(m));

    await expect(repository.classifyTransaction('h', 't', null)).rejects.toBe(refusal);
    expect(messages).toEqual([
      'Le serveur a refusé cette modification : elle n’a pas été enregistrée.',
    ]);
    // Les autres méthodes sont inchangées.
    expect(repository.newId()).toMatch(/^id-/);
    await repository.saveRule('h', {
      id: 'r',
      pattern: 'A',
      direction: 'any',
      target: { kind: 'ignore' },
    });
    expect(messages).toHaveLength(1);
    stop();
  });

  it('ont un message générique hors refus des règles d’accès', () => {
    expect(describeWriteError(new Error('réseau'))).toBe(
      'Une modification n’a pas pu être enregistrée. Réessayez plus tard.',
    );
    expect(describeWriteError(null)).toMatch(/Réessayez/);
  });
});
