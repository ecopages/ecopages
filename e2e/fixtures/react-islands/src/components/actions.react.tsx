/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { useEffect, useState, type ReactNode } from 'react';

type ActionsProps = { name: string };

/**
 * What a click does in the browser on its own, beside a counter only React answers.
 *
 * @remarks
 * The link and the form load into a frame each, so the Page stays and a second run of either shows as a second request.
 * The counter adds to the count of its last render, so two clicks between renders would count as one.
 */
function Actions({ name }: ActionsProps) {
	const [count, setCount] = useState(0);
	const [mounts, setMounts] = useState(0);
	useEffect(() => setMounts((value) => value + 1), []);
	return (
		<div data-testid={name} data-mounts={mounts}>
			<a href={`/plain/?linked=${name}`} target={`${name}-link`}>
				link {name}
			</a>
			<form action="/plain/" target={`${name}-form`}>
				<input type="hidden" name="submitted" value={name} />
				<button>submit {name}</button>
			</form>
			<input type="checkbox" aria-label={`check ${name}`} />
			<button type="button" data-testid={`${name}-count`} onClick={() => setCount(count + 1)}>
				{count}
			</button>
			<iframe title={`${name} link`} name={`${name}-link`} />
			<iframe title={`${name} form`} name={`${name}-form`} />
		</div>
	);
}

export const LoadedActions = eco.component<ActionsProps, ReactNode>({
	render: (props) => <Actions {...props} />,
});

export const WaitingActions = eco.component<ActionsProps, ReactNode>({
	island: { 'on:interaction': 'mouseenter,focusin' },
	render: (props) => <Actions {...props} />,
});
