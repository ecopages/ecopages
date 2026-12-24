/**
 * Builds the response of a handler.
 *
 * @remarks
 * `json`, `text`, `html` and `error` throw for a status that forbids a body (204, 205, 304).
 */
export interface ApiResponseBuilder {
	status(code: Response['status']): this;
	headers(headersInit: HeadersInit): this;
	json(data: unknown): Response;
	text(data: string): Response;
	html(data: string): Response;
	/** Answers without a body, as 204, 205 and 304 require. The status is 204 when none is set. */
	empty(explicitStatus?: Response['status']): Response;
	redirect(url: string, explicitStatus?: Response['status']): Response;
	error(data: string | object, explicitStatus?: Response['status']): Response;
}
