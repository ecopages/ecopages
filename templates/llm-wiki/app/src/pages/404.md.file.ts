import { notFoundTwinFile } from '@ecopages/docs-kit/files';
import { docs } from '@/docs.config';

/**
 * `/404.md`, which `ecopages dev` and `ecopages start` answer a missing path with when the request prefers Markdown.
 *
 * @remarks
 * It gets no entries: the kit would link the first entry under `/docs`, and wiki pages live under `/wiki`, so the
 * twin links the sitemap and the catalog at `/` instead.
 */
export default notFoundTwinFile(docs, []);
