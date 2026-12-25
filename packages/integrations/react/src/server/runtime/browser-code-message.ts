/** The message for browser code in a server part: which component, what it uses, and the fix. */
export function explainBrowserCode(owner: string, problem: string): string {
	return `${owner} uses ${problem}, and it renders as part of a server component, which never runs in the browser. Make the component that needs it an island: eco.component({ island: true, render }) in a file of its own. It renders on the server too, and then runs in the browser.`;
}
