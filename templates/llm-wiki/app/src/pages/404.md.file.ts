import { notFoundTwinFile } from '@ecopages/docs-kit/files';
import { entries } from 'ecopages:content/wiki';
import { docs } from '@/docs.config';

/** `/404.md`, which `ecopages dev` and `ecopages start` answer a missing path with when the request prefers Markdown. */
export default notFoundTwinFile(docs, entries);
