import { test } from '../../app-fixture';
import { registerIslandTests } from './react-islands.e2e-shared';

test.describe('React islands in an app with react-router', () => {
	registerIslandTests(test, { hasReactRouter: true });
});
