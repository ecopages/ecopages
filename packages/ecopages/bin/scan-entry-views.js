import { scanSourceEntryViews } from '@ecopages/core/server-graph';
import { SCAN_RESULT_MARKER_ENV } from './bun-view-references.js';

const views = await scanSourceEntryViews(process.argv[2]);
process.stdout.write(`\n${process.env[SCAN_RESULT_MARKER_ENV]} ${JSON.stringify(views ? [...views] : [])}\n`);
