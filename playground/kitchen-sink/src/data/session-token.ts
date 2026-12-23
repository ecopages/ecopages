/**
 * The start of the session token that `sessionMiddleware` keeps on the server, so a test can search what the browser
 * receives for it. Only server code imports it.
 */
export const SESSION_TOKEN_PREFIX = 'server-only-session-token-';
