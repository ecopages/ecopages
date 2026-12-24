import { test } from '../../app-fixture';
import { registerIslandTests } from './react-islands.e2e-shared';

test.describe('React islands under `ecopages start`', () => {
	registerIslandTests(test, { hasReactRouter: false });
});
