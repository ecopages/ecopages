import { startLateRoots } from './start-late-roots.ts';

startLateRoots(async () => (await import('./bootstrap.ts')).hydrateRoot);
