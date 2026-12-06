import { createVideoProject } from '../model/create';
import { migrateProject } from '../model/migrate';
import { MontraError } from '../errors';
import { videoInfo } from './fixtures';

describe('migrateProject', () => {
  it('round-trips a version 1 project through JSON', () => {
    const p = createVideoProject({ uri: videoInfo.uri, info: videoInfo });
    p.clips[0].trim = { startMs: 1000, endMs: 4000 };
    p.cover = { timeMs: 2000 };
    expect(migrateProject(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it.each([[{ version: 2 }], [null], ['x'], [{}]])('rejects %j', (raw) => {
    expect(() => migrateProject(raw)).toThrow(MontraError);
    try {
      migrateProject(raw);
    } catch (e) {
      expect((e as MontraError).code).toBe('INVALID_PROJECT');
    }
  });
});
