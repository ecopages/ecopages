/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { ReactCounter } from '@/components/react-counter.react';
import { getGuardCaseHref, guardCases } from '@/data/guard-cases';
import { getPageTestId, getRouteLinkTestId } from '@/data/primary-links';
import { sessionMiddleware } from '@/handlers/session-middleware';
import { ReactPlaygroundLayout } from '@/layouts/react-playground-layout.react';
import { requestLayoutProps } from '@/layouts/request-layout-props';

export default eco.page({
	layout: { component: ReactPlaygroundLayout, props: requestLayoutProps },
	cache: 'dynamic',
	middleware: [sessionMiddleware],
	dependencies: { components: [ReactCounter] },
	metadata: () => ({
		title: 'Locals in React',
		description: 'Two middleware stages provide Locals to a React Page and its Layout.',
	}),
	props: ({ locals }) => ({
		permissions: locals.permissions,
		role: locals.viewerRole,
		tokenLength: locals.sessionToken.length,
	}),
	render: ({ permissions, role, tokenLength }) => (
		<div className="page" data-testid={getPageTestId('/patterns/locals')}>
			<header className="page-header">
				<h1 className="page-title">Locals in React</h1>
				<p className="page-lead">
					The first middleware stage provides the role. The second reads it to provide the permissions. The
					Layout shows the request id and role it gets from its props factory.
				</p>
			</header>
			<section className="page-section">
				<h2 className="section-title">Locals of this request</h2>
				<dl className="grid max-w-2xl grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm leading-6">
					<dt className="label leading-6">Role</dt>
					<dd data-testid="locals-role">{role}</dd>
					<dt className="label leading-6">Permissions</dt>
					<dd data-testid="locals-permissions">{permissions.join(', ')}</dd>
					<dt className="label leading-6">Session token</dt>
					<dd data-testid="locals-token">{`${tokenLength} characters, kept on the server`}</dd>
				</dl>
				<p className="page-lead">
					What <code>props</code> and the props factory of the Layout return is sent to the browser. Neither
					returns the token, so it is not in the HTML or the page data.
				</p>
				<p className="page-lead">
					The role comes from a request header anyone can send, because this is a demo. A real app reads it
					from a verified session.
				</p>
			</section>
			<section className="page-section">
				<h2 className="section-title">Hydrated counter</h2>
				<ReactCounter />
			</section>
			<section className="page-section">
				<h2 className="section-title">Guarded links</h2>
				<p className="page-lead">These open the guards Page through the React router.</p>
				<ul className="max-w-2xl space-y-1 text-sm leading-6">
					{guardCases.map(({ name, label }) => (
						<li key={name}>
							<a
								className="text-link"
								href={getGuardCaseHref(name)}
								data-testid={getRouteLinkTestId(getGuardCaseHref(name))}
							>
								{label}
							</a>
						</li>
					))}
				</ul>
			</section>
		</div>
	),
});
