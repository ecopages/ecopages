export const CART_COOKIE = 'ecoshop_cart';

/**
 * The cookie of a cart saved as the shopper left a page.
 *
 * @remarks
 * That save can overtake an older one, and a browser keeps the cookie whose answer arrives last, also of a request the
 * page has just cancelled. In a cookie of its own the last save cannot be replaced by the older answer.
 */
export const LEAVING_CART_COOKIE = 'ecoshop_cart_leaving';

const THIRTY_DAYS = 60 * 60 * 24 * 30;

/** A cart id and its revision, which is one higher than that of the cart it was made from. */
type StoredCart = { id: string; revision: number };

function readCookie(headers: Headers, name: string): string | undefined {
	for (const part of (headers.get('cookie') ?? '').split(';')) {
		const separator = part.indexOf('=');
		if (separator === -1 || part.slice(0, separator).trim() !== name) continue;
		try {
			return decodeURIComponent(part.slice(separator + 1).trim());
		} catch {
			return undefined;
		}
	}
	return undefined;
}

function readStoredCart(headers: Headers, name: string): StoredCart | undefined {
	const stored = /^(?<revision>\d+)\.(?<id>.+)$/u.exec(readCookie(headers, name) ?? '')?.groups;
	return stored && { id: stored.id!, revision: Number(stored.revision) };
}

/**
 * The newer of the two carts a request can carry. Two saves made from one cart have the same revision, and the one
 * sent on leaving was the last.
 */
function readNewestCart(headers: Headers): StoredCart | undefined {
	const cart = readStoredCart(headers, CART_COOKIE);
	const leaving = readStoredCart(headers, LEAVING_CART_COOKIE);
	if (!cart || !leaving) return cart ?? leaving;
	return cart.revision > leaving.revision ? cart : leaving;
}

/**
 * Reads the cart id from a request's `Cookie` header.
 */
export function readCartId(headers: Headers): string | undefined {
	return readNewestCart(headers)?.id;
}

/**
 * The `Set-Cookie` value that stores the cart `request` changed.
 *
 * @param options.leaving Whether the shopper was leaving the page, see {@link LEAVING_CART_COOKIE}.
 *
 * @remarks
 * `HttpOnly` keeps the id, which grants access to the cart, away from page scripts; `SameSite=Lax` keeps it off
 * cross-site posts. The cookie is `Secure` when the request URL is https, and works on `http://localhost` without it.
 *
 * Ecopages builds the request URL from the `Host` it allows, with the protocol it listens on. Behind a proxy that
 * terminates TLS the server sees plain HTTP, so set `trustProxy: { proto: true }` in `eco.config.ts` and the
 * request URL reads `X-Forwarded-Proto`.
 */
export function cartCookieFor(cartId: string, request: Request, { leaving = false } = {}): string {
	const name = leaving ? LEAVING_CART_COOKIE : CART_COOKIE;
	const revision = (readNewestCart(request.headers)?.revision ?? 0) + 1;
	const secure = new URL(request.url).protocol === 'https:';
	return `${name}=${encodeURIComponent(`${revision}.${cartId}`)}; Path=/; Max-Age=${THIRTY_DAYS}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}
