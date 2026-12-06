import { path } from '@ecopages/file-system/path';
import { scanSourceEntryViews } from '@ecopages/core/server-graph';
import { SCAN_RESULT_MARKER_ENV } from './entry-view-scan.js';

/**
 * The entry whose graph this process scans: its first argument, which `entry-view-scan.js` passes before the entry's
 * own arguments.
 *
 * @remarks
 * The entry takes the place of this script as the main module, in `process.argv[1]` and, on Bun, in `Bun.main`, and
 * its arguments follow it, so a config that reads the main module or its arguments sees what the entry's own process
 * sees. Both hold the native form of the path, as they do in that process: `D:\app\entry.ts` on Windows.
 */
const [entryPath] = process.argv.splice(2, 1);
const mainPath = path.toNative(entryPath);
process.argv[1] = mainPath;
if (process.versions.bun) Bun.main = mainPath;
const views = await scanSourceEntryViews(entryPath);
process.stdout.write(`\n${process.env[SCAN_RESULT_MARKER_ENV]} ${JSON.stringify(views ? [...views] : [])}\n`);
