import type { Page } from '@playwright/test';
import { test, expect } from './utils/componentConfigFixture';

function templatePicker(page: Page) {
  return page.getByRole('combobox').filter({
    has: page.getByRole('option', { name: 'Select entity template' }),
  });
}

function field(page: Page, path: string) {
  return page.getByRole('application').locator(`[data-id="schema-leaf-${path}"]`);
}

async function openPublication(page: Page) {
  // Wait for the initial File request to finish rendering before changing templates.
  await expect(field(page, 'Basic.DatasetGUID')).toBeAttached();
  await templatePicker(page).selectOption({ label: 'Publication' });
  await expect(field(page, 'publication.Journal')).toBeVisible();
}

test('Changing entity templates replaces the field graph, including when switching back', async ({ configPage: page }) => {
  await openPublication(page);
  const journal = field(page, 'publication.Journal');
  const tabularDate = field(page, 'Basic.pubDate');
  const datasetGuid = field(page, 'Basic.DatasetGUID');
  await expect(journal.getByText('string', { exact: true })).toBeVisible();
  await expect(datasetGuid).toHaveCount(0);

  await templatePicker(page).selectOption({ label: 'Tabular data' });
  await expect(tabularDate).toBeVisible();
  await expect(journal).toHaveCount(0);

  await templatePicker(page).selectOption({ label: 'File' });
  await expect(datasetGuid).toBeVisible();
  await expect(tabularDate).toHaveCount(0);
});

test('Field search finds paths regardless of case and recovers from an empty result', async ({ configPage: page }) => {
  await openPublication(page);
  const search = page.getByPlaceholder('Search fields...');
  const count = page.locator('.search-count');
  const clear = page.getByRole('button', { name: 'Clear search' });
  const journal = field(page, 'publication.Journal');

  await search.fill('PUBLICATION.JOURNAL');
  await expect(count).toHaveText('1/1');
  await expect(journal).toHaveClass(/\bselected\b/);
  await expect(journal).toBeInViewport();

  await search.fill('does-not-exist-playwright-field');
  await expect(count).toHaveText('0');
  await clear.click();
  await expect(search).toHaveValue('');
  await expect(clear).toHaveCount(0);
  await expect(count).toHaveCount(0);

  await search.fill('Journal');
  await expect(count).toHaveText('1/1');
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(count).toHaveCount(0);
});

test('Enter cycles through matching fields and returns to the first match', async ({ configPage: page }) => {
  await openPublication(page);
  const search = page.getByPlaceholder('Search fields...');
  const count = page.locator('.search-count');
  const selected = page.getByRole('application').locator('.svelte-flow__node.selected');
  await search.fill('title');
  await expect(count).toHaveText(/^1\/\d+$/);
  const total = Number((await count.innerText()).split('/')[1]);
  expect(total).toBeGreaterThan(1);
  const seen = new Set<string>();
  const firstId = await selected.getAttribute('data-id');

  for (let index = 1; index <= total; index++) {
    await expect(count).toHaveText(`${index}/${total}`);
    await expect(selected).toHaveAttribute('data-id', /title/i);
    seen.add((await selected.getAttribute('data-id'))!);
    await search.press('Enter');
  }
  expect(seen.size).toBe(total);
  await expect(count).toHaveText(`1/${total}`);
  await expect(selected).toHaveAttribute('data-id', firstId!);
});

test('Zoom, fit and reset change the canvas viewport', async ({ configPage: page }) => {
  await openPublication(page);
  const flow = page.getByRole('application');
  const viewport = flow.locator('.svelte-flow__viewport');
  const scale = () => viewport.evaluate(node => new DOMMatrix(getComputedStyle(node).transform).a);
  const zoomIn = flow.getByRole('button', { name: 'zoom in' });
  const zoomOut = flow.getByRole('button', { name: 'zoom out' });
  const fit = flow.getByRole('button', { name: 'fit view' });

  await fit.click();
  await expect(zoomOut).toBeDisabled();
  const fitted = await scale();
  await zoomIn.click();
  await expect.poll(scale).toBeGreaterThan(fitted);
  await zoomOut.click();
  await expect.poll(scale).toBeCloseTo(fitted);

  for (const control of [fit, page.getByTitle('Reset view to fit all nodes')]) {
    await zoomIn.click();
    await expect.poll(scale).toBeGreaterThan(fitted);
    await control.click();
    await expect.poll(scale).toBeCloseTo(fitted);
    await expect(zoomOut).toBeDisabled();
  }
});

test('Locking canvas interactivity disables and restores field connections', async ({ configPage: page }) => {
  await openPublication(page);
  const control = page.getByRole('button', { name: 'toggle interactivity' });
  const journal = field(page, 'publication.Journal');
  await expect(journal).toHaveClass(/\bconnectable\b/);
  await control.click();
  await expect(journal).not.toHaveClass(/\bconnectable\b/);
  await control.click();
  await expect(journal).toHaveClass(/\bconnectable\b/);
});
