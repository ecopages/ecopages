import { expect, type Page, type TestType } from '@playwright/test';
import { collectReports } from '../../../e2e/utils/client-reports.ts';
import { waitForReactHydration } from '../../../e2e/utils/react-hydration.ts';
import { getPageTestId, getRouteLinkTestId } from '../src/data/primary-links';

const readingPath = '/nested-layouts/reading/';
const editingPath = '/nested-layouts/editing/';

/** Expects the Page and its own inner Layout, with the props each Layout tier declares for it. */
async function expectReading(page: Page): Promise<void> {
	await expect(page.getByTestId(getPageTestId(readingPath))).toBeVisible();
	await expect(page.getByTestId('notebook-section')).toHaveText('Reading');
	await expect(page.getByTestId('reading-layout-props')).toHaveText('Inner Layout for reading, 4 minutes');
	await expect(page.getByTestId('editing-layout')).toHaveCount(0);
}

async function expectEditing(page: Page): Promise<void> {
	await expect(page.getByTestId(getPageTestId(editingPath))).toBeVisible();
	await expect(page.getByTestId('notebook-section')).toHaveText('Editing');
	await expect(page.getByTestId('editing-layout-props')).toHaveText('Inner Layout for editing, goal of 500 words');
	await expect(page.getByTestId('reading-layout')).toHaveCount(0);
}

/** The assertions that hold for the nested Layouts pages in development and in a built app. */
export function defineNestedLayoutsTests(test: TestType<{ page: Page }, object>) {
	for (const { name, path, expectPage } of [
		{ name: 'reading', path: readingPath, expectPage: expectReading },
		{ name: 'editing', path: editingPath, expectPage: expectEditing },
	]) {
		test(`hydrates the ${name} Page with the props of each Layout tier`, async ({ page }) => {
			const reports = collectReports(page);
			await page.goto(path);

			await waitForReactHydration(page.getByTestId('notebook-note'));

			await expectPage(page);
			expect(reports).toEqual([]);
		});
	}

	test('keeps the state of the outer Layout while the inner Layout changes', async ({ page }) => {
		const reports = collectReports(page);
		await page.goto(readingPath);
		const note = page.getByTestId('notebook-note');
		const expectNoteToBeKept = async () => {
			await expect(note).toHaveValue('Buy lanterns');
			await expect(page.getByTestId('notebook-note-length')).toHaveText(
				'12 characters in the state of the outer Layout',
			);
		};
		await waitForReactHydration(note);
		await note.fill('Buy lanterns');
		await expectNoteToBeKept();

		await page.getByTestId(getRouteLinkTestId(editingPath)).click();
		await expectEditing(page);
		await expectNoteToBeKept();

		await page.getByTestId(getRouteLinkTestId(readingPath)).click();
		await expectReading(page);
		await expectNoteToBeKept();
		expect(reports).toEqual([]);
	});
}
