export const SOLID_PLUGIN_NAME = 'solid';

/** The static browser script that hydrates every Solid root of the document. */
export const BOOTSTRAP_PACKAGE = '@ecopages/solid/bootstrap';

/** {@link BOOTSTRAP_PACKAGE} in development, where hot updates have to reach what it loads. */
export const DEVELOPMENT_BOOTSTRAP_PACKAGE = '@ecopages/solid/development-bootstrap';

/** The static browser script of the Solid roots with a trigger. It loads no Solid before one fires. */
export const LATE_BOOTSTRAP_PACKAGE = '@ecopages/solid/late-bootstrap';

/** {@link LATE_BOOTSTRAP_PACKAGE} in development. */
export const DEVELOPMENT_LATE_BOOTSTRAP_PACKAGE = '@ecopages/solid/development-late-bootstrap';

/** The browser script of the client router, for the Solid Pages it runs. */
export const ROUTER_BOOTSTRAP_PACKAGE = '@ecopages/solid/router/bootstrap';

/** What a Solid Page or Layout imports `useRouter` from. */
export const ROUTER_PACKAGE = '@ecopages/solid/router';

/** The browser module that keeps the server HTML of the Components other Integrations own. */
export const FOREIGN_BOUNDARY_PACKAGE = '@ecopages/solid/foreign-boundary';

/** The browser module that applies an edit to the running page in development. */
export const REFRESH_PACKAGE = '@ecopages/solid/refresh';

/** The runtime helper that adapts MDX `_components` and `MDXLayout` maps for Solid 2. */
export const MDX_RUNTIME_PACKAGE = '@ecopages/solid/mdx-runtime';

/** The browser/server collection lookup package for Solid MDX content collections. */
export const LAZY_COLLECTION_PACKAGE = '@ecopages/solid/lazy-collection-components';

/** Matches JavaScript/TypeScript source module extensions. */
export const SCRIPT_EXTENSION = /\.[cm]?[jt]sx?$/i;

export const BOOTSTRAP_SCRIPT_ID = 'ecopages-solid-bootstrap';

export const LATE_BOOTSTRAP_SCRIPT_ID = 'ecopages-solid-late-bootstrap';

export const ROUTER_SCRIPT_ID = 'ecopages-solid-router';

/** Names the client router as the owner of a document. */
export const ROUTER_OWNER = 'solid-router';

/** The peer range of `solid-js` and `@solidjs/web`, whose internals `solid-internals/` reads. */
export const SUPPORTED_SOLID_VERSIONS = '~2.0.6';

/** Starts the module id of a `lazy` call this package cannot read; the place of the call follows. */
export const UNREADABLE_LAZY_PREFIX = 'unreadable-lazy:';

/** Starts the `$$moduleUrl` id of a Solid MDX content collection entry; its source key follows. */
export const COLLECTION_ENTRY_PREFIX = 'eco-solid-entry:';
