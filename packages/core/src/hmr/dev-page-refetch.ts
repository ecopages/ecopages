/**
 * The request header of the development refetch of the open page that follows a hot update.
 *
 * @remarks
 * The dev server renders such a request instead of answering it from the page cache, so the refetched head carries
 * the Page's Dependencies as the edit left them, also in an app that enables the page cache in development. A server
 * outside development ignores the header, so no client can make it skip its cache.
 */
export const DEV_PAGE_REFETCH_HEADER = 'x-ecopages-page-refetch';
