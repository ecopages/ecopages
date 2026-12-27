export const SOLID_PLUGIN_NAME = 'solid';

/** The static browser script that hydrates every Solid root of the document. */
export const BOOTSTRAP_PACKAGE = '@ecopages/solid/bootstrap';

/** {@link BOOTSTRAP_PACKAGE} in development, where hot updates have to reach what it loads. */
export const DEVELOPMENT_BOOTSTRAP_PACKAGE = '@ecopages/solid/development-bootstrap';

/** The static browser script of the Solid roots with a trigger. It loads no Solid before one fires. */
export const LATE_BOOTSTRAP_PACKAGE = '@ecopages/solid/late-bootstrap';

/** {@link LATE_BOOTSTRAP_PACKAGE} in development. */
export const DEVELOPMENT_LATE_BOOTSTRAP_PACKAGE = '@ecopages/solid/development-late-bootstrap';

/** The browser module that keeps the server HTML of the Components other Integrations own. */
export const FOREIGN_BOUNDARY_PACKAGE = '@ecopages/solid/foreign-boundary';

/** The browser module that applies an edit to the running page in development. */
export const REFRESH_PACKAGE = '@ecopages/solid/refresh';

export const BOOTSTRAP_SCRIPT_ID = 'ecopages-solid-bootstrap';

export const LATE_BOOTSTRAP_SCRIPT_ID = 'ecopages-solid-late-bootstrap';

/** The peer range of `solid-js` and `@solidjs/web`, whose internals `solid-internals/` reads. */
export const SUPPORTED_SOLID_VERSIONS = '~2.0.6';

/** Starts the module id of a `lazy` call this package cannot read; the place of the call follows. */
export const UNREADABLE_LAZY_PREFIX = 'unreadable-lazy:';
