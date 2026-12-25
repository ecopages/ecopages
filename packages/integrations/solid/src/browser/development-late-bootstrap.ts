import { startLateRoots } from './start-late-roots.ts';

startLateRoots(async () => (await import('./development-bootstrap.ts')).hydrateRoot);
