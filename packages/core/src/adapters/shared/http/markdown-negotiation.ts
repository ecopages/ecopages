import { isFileResponse, markFileResponse } from './dist-file-handler.ts';

export function withVaryAccept(response: Response): Response {
	const headers = new Headers(response.headers);
	const vary = headers
		.get('Vary')
		?.split(',')
		.map((field) => field.trim().toLowerCase());
	if (vary?.includes('*') || vary?.includes('accept')) return response;
	headers.append('Vary', 'Accept');
	const varied = new Response(response.body, { status: response.status, statusText: response.statusText, headers });
	return isFileResponse(response) ? markFileResponse(varied) : varied;
}
