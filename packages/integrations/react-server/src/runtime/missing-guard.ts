/** The error of a function or refresh that names nobody who may call it. The build and the runtime both find one. */
export const explainMissingGuard = (name: string): string =>
	`everyone who can reach the app could call ${name}, since its "middleware" holds no guard. Add a middleware made by createGuard() from '@ecopages/core', or anyone from '@ecopages/react-server' when that is what you want.`;
