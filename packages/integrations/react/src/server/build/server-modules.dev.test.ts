import { attachDevServerGraph } from '../../../../../core/src/build/server/dev-server-graph.test-helpers.ts';
import { createConfig, useApp } from './server-graph.test-helpers.ts';
import { testServerModules } from './server-modules.test-helpers.ts';

useApp('development');

testServerModules(async (entry) => (await attachDevServerGraph(await createConfig())).importModule(entry));
