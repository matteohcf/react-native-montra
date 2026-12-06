import { MontraError } from '../errors';
import type { EditProject } from './types';

export function migrateProject(raw: unknown): EditProject {
  if (typeof raw !== 'object' || raw === null || (raw as { version?: unknown }).version !== 1) {
    throw new MontraError('INVALID_PROJECT', 'unknown edit project version');
  }
  return raw as EditProject;
}
