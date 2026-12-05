import { scanSourceEntryViews } from '@ecopages/core/server-graph';
import { SCAN_ENTRY_ENV, SCAN_RESULT_MARKER_ENV } from './entry-view-scan.js';

/**
 * The entry whose graph this process scans.
 *
 * @remarks
 * It stands in `process.argv[1]`, where the launch puts it, so a config that reads the main module and its arguments
 * sees what the entry's own process sees: `entry-view-scan.js` passes the entry's arguments after this script.
 */
const entryPath = process.env[SCAN_ENTRY_ENV];
process.argv[1] = entryPath;
const views = await scanSourceEntryViews(entryPath);
process.stdout.write(`\n${process.env[SCAN_RESULT_MARKER_ENV]} ${JSON.stringify(views ? [...views] : [])}\n`);
