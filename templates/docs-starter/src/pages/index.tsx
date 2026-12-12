import { eco, toPagePath } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { RuiButton } from '@ecopages/radiant-ui/button';
import { RuiHeading, RuiHeadingDescription, RuiHeadingEyebrow, RuiHeadingTitle } from '@ecopages/radiant-ui/heading';
import { CodeTabs } from '@ecopages/docs-kit/code-tabs';
import { docsBaseLayout } from '@ecopages/docs-kit/layouts';
import { entries } from 'ecopages:content/docs';
import { docs } from '@/docs.config';
import { HOME_CODE_TABS } from '@/lib/docs/home-code';
import './index.css';

const docsNav = docs.nav(entries);
const pages = docsNav.sections.flatMap((section) => section.items);
const docsIndexPath = pages[0]?.href ?? toPagePath('/docs/getting-started/introduction');
const writingPath = pages.find((page) => /\/writing\/?$/u.test(page.href))?.href ?? toPagePath('/docs/guides/writing');

export default eco.page<{}, JsxRenderable>({
	layout: docsBaseLayout(docs),
	metadata: () => ({
		title: docs.site.title,
		description: docs.site.description,
		url: '/',
	}),
	render: () => (
		<div class="home-layout">
			<header class="home-hero">
				<div class="home-hero__text">
					<RuiHeading size="xl" class="home-hero__heading">
						<RuiHeadingEyebrow>Documentation starter</RuiHeadingEyebrow>
						<RuiHeadingTitle as="h1">
							MDX docs with a sidebar, table of contents, and a theme toggle.
						</RuiHeadingTitle>
						<RuiHeadingDescription>
							Author pages under <code>src/content/docs</code>. One catch-all route renders every entry
							with breadcrumbs, copy-for-LLM, and previous/next pagination.
						</RuiHeadingDescription>
					</RuiHeading>
					<div class="home-hero__actions">
						<RuiButton href={docs.urls.href(docsIndexPath)}>Read introduction</RuiButton>
						<RuiButton href={docs.urls.href(writingPath)} variant="outline">
							See prose
						</RuiButton>
					</div>
				</div>
				<CodeTabs
					class="home-hero__code"
					name="home-wiring"
					label="How this site is built"
					tabs={HOME_CODE_TABS.map(({ id, label, code }) => ({ id, label, code }))}
					defaultSelectedKey="docs-config"
				/>
			</header>

			<section class="home-path" aria-label="Start here">
				<RuiHeading as="header" size="sm">
					<RuiHeadingEyebrow>In this starter</RuiHeadingEyebrow>
					<RuiHeadingTitle as="h2">Start here</RuiHeadingTitle>
				</RuiHeading>
				<ol class="home-path__list">
					<li>Open a docs page and switch the colour scheme with the toggle in the header.</li>
					<li>
						Add MDX under <code>src/content/docs/&lt;section&gt;/&lt;slug&gt;.mdx</code>.
					</li>
					<li>
						Add a section to <code>sections</code> in <code>src/docs.config.ts</code>; its key order is the
						sidebar order.
					</li>
					<li>
						Set the title, logo and header links, and turn features on or off, in the same file, the one
						docs config the build, the Html and the Pages share.
					</li>
				</ol>
				<div class="home-cards">
					{docsNav.sections.flatMap((section) =>
						section.items.map((page) => (
							<a href={docs.urls.href(page.href)} class="home-card">
								<p class="home-card__section">{section.title}</p>
								<p class="home-card__title">{page.title}</p>
								<p class="home-card__description">{page.description}</p>
							</a>
						)),
					)}
				</div>
			</section>
		</div>
	),
});
