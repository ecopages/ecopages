import { scanSourceEntryViews } from '@ecopages/core/server-graph';
import { SCAN_RESULT_PREFIX } from './bun-view-references.js';

const views = await scanSourceEntryViews(process.argv[2]);
process.stdout.write(`\n${SCAN_RESULT_PREFIX}${JSON.stringify(views ? [...views] : [])}\n`);
