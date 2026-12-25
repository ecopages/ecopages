import { createBodyResponse } from './create-body-response.ts';
import type { ApiResponseBuilder as ApiResponseBuilderContract } from '../../../types/api-response.ts';

/**
 * A builder class for creating Response objects fluently.
 */
export class ApiResponseBuilder implements ApiResponseBuilderContract {
	private _status?: Response['status'];
	private _headers: Headers = new Headers();

	/**
	 * Sets the HTTP status code for the response.
	 * @param code - The HTTP status code.
	 * @returns The builder instance for chaining.
	 */
	status(code: Response['status']): this {
		this._status = code;
		return this;
	}

	/**
	 * Adds or merges headers for the response.
	 * @param headersInit - Headers to add or merge.
	 * @returns The builder instance for chaining.
	 */
	headers(headersInit: HeadersInit): this {
		const inputHeaders = new Headers(headersInit);
		inputHeaders.forEach((value, key) => {
			this._headers.set(key, value);
		});
		return this;
	}

	/**
	 * Creates a JSON response using the configured status and headers.
	 * @param data - The data to serialize.
	 * @returns A Response object.
	 */
	json(data: unknown): Response {
		return createBodyResponse('json', data, { status: this._status, headers: this._headers });
	}

	/**
	 * Creates a plain text response using the configured status and headers.
	 * @param data - The text content.
	 * @returns A Response object.
	 */
	text(data: string): Response {
		return createBodyResponse('text', data, { status: this._status, headers: this._headers });
	}

	/**
	 * Creates an HTML response using the configured status and headers.
	 * @param data - The HTML content.
	 * @returns A Response object.
	 */
	html(data: string): Response {
		return createBodyResponse('html', data, { status: this._status, headers: this._headers });
	}

	/**
	 * Creates a response without a body, and without a `Content-Type` of its own.
	 *
	 * @remarks
	 * The only way to answer with a status that forbids a body: 204, 205 or 304. It works with any other status too.
	 *
	 * @param explicitStatus - Optional explicit status code (overrides status() if provided). Defaults to 204 if not set via status().
	 * @returns A Response object.
	 */
	empty(explicitStatus?: Response['status']): Response {
		return new Response(null, { status: explicitStatus ?? this._status ?? 204, headers: this._headers });
	}

	/**
	 * Creates a redirect response.
	 * @param url - The URL to redirect to.
	 * @param explicitStatus - Optional explicit status code (overrides status() if provided). Defaults to 302 if not set via status().
	 * @returns A Response object.
	 */
	redirect(url: string, explicitStatus?: Response['status']): Response {
		const redirectStatus = explicitStatus ?? this._status ?? 302;
		this._headers.set('Location', url);
		return new Response(null, { status: redirectStatus, headers: this._headers });
	}

	/**
	 * Creates an error response using the configured status and headers.
	 * If data is an object, it's treated as JSON, otherwise as text.
	 * @param data - The error data (string or object).
	 * @param explicitStatus - Optional explicit status code (overrides status() if provided). Defaults to 500 if not set via status().
	 * @returns A Response object.
	 */
	error(data: string | object, explicitStatus?: Response['status']): Response {
		const errorStatus = explicitStatus ?? this._status ?? 500;
		this.status(errorStatus);

		if (typeof data === 'object' && data !== null) {
			return createBodyResponse('json', { error: data }, { status: this._status, headers: this._headers });
		}
		return createBodyResponse('text', String(data), { status: this._status, headers: this._headers });
	}
}
