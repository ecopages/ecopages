/** @jsxImportSource react */
import type { LayoutProps } from '@ecopages/core';
import { useState, type ReactNode } from 'react';
import { getRouteLinkTestId } from '@/data/primary-links';

/** The outer tier both notebook Pages share. It holds the draft note, so the note lasts while the tier is mounted. */
export function NotebookLayout({ children, section }: LayoutProps<ReactNode> & { section?: string }) {
	const [note, setNote] = useState('');

	return (
		<div className="space-y-6" data-testid="notebook-layout">
			<div className="max-w-2xl space-y-3 text-sm leading-6">
				<p>
					Outer Layout, section: <span data-testid="notebook-section">{section}</span>
				</p>
				<nav aria-label="Notebook" className="flex flex-wrap gap-4">
					<a
						className="text-link"
						href="/nested-layouts/reading/"
						data-testid={getRouteLinkTestId('/nested-layouts/reading')}
					>
						Reading
					</a>
					<a
						className="text-link"
						href="/nested-layouts/editing/"
						data-testid={getRouteLinkTestId('/nested-layouts/editing')}
					>
						Editing
					</a>
				</nav>
				<label className="flex flex-wrap items-center gap-3">
					Draft note
					<input
						className="min-w-0 rounded-md border border-border bg-background px-3 py-1.5"
						data-testid="notebook-note"
						value={note}
						onChange={(event) => setNote(event.target.value)}
					/>
				</label>
				<p className="text-muted" data-testid="notebook-note-length">
					{`${note.length} characters in the state of the outer Layout`}
				</p>
			</div>
			{children}
		</div>
	);
}

export function ReadingLayout({ children, minutes }: LayoutProps<ReactNode> & { minutes?: number }) {
	return (
		<div className="space-y-6" data-testid="reading-layout">
			<p className="text-sm leading-6" data-testid="reading-layout-props">
				{`Inner Layout for reading, ${minutes} minutes`}
			</p>
			{children}
		</div>
	);
}

export function EditingLayout({ children, wordGoal }: LayoutProps<ReactNode> & { wordGoal?: number }) {
	return (
		<div className="space-y-6" data-testid="editing-layout">
			<p className="text-sm leading-6" data-testid="editing-layout-props">
				{`Inner Layout for editing, goal of ${wordGoal} words`}
			</p>
			{children}
		</div>
	);
}
