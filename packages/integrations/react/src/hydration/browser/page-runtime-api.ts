/**
 * The Page Browser Runtime functions that `@ecopages/react-router` calls, published as `@ecopages/react/page-runtime`.
 *
 * @remarks
 * This is a contract between Integrations, not an API for application code: it can change in any minor release
 * before 1.0. It exists so the router reads and writes the Page state React hydration holds through the one module
 * instance of the production `vendor-ecopages-*` chunk and of the development vendor graph.
 */
export { cleanupPageRoot, getMountGeneration, getPageState, setPageState } from './page-runtime.ts';
