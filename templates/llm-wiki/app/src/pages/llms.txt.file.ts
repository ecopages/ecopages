import { llmsTxtFile } from '@ecopages/docs-kit/files';
import { entries } from 'ecopages:content/wiki';
import { docs } from '@/docs.config';

/** `/llms.txt`: every wiki page's twin, by category, in sidebar order. */
export default llmsTxtFile(docs, entries);
