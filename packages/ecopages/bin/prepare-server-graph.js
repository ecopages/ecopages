import { prepareServerGraph } from '@ecopages/core/server-graph';
import { SERVER_GRAPH_RESULT_ENV, writePreparedServerGraph } from '@ecopages/core/cli';

/**
 * Emits the production server graph from source and records where it went, then exits.
 *
 * @remarks
 * `ecopages build` and `ecopages preview` run this in its own process before the build that renders from the graph:
 * the source core loaded here must never share an isolate with the graph's bundled core.
 */
const resultFile = process.env[SERVER_GRAPH_RESULT_ENV];
if (!resultFile) throw new Error(`${SERVER_GRAPH_RESULT_ENV} must name the file that receives the prepared graph.`);
const prepared = await prepareServerGraph({ entryFile: process.env.ECOPAGES_ENTRY_FILE ?? 'app.ts' });
writePreparedServerGraph(resultFile, prepared);
process.exit(0);
