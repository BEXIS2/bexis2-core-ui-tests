import type { Page } from '@playwright/test';
import { expect, test } from './utils/componentConfigFixture';

type Mode = 'EDIT' | 'VIEW';
type Widget = {
  title: string;
  component: string;
  variants: Record<Mode, Record<string, string[]>>;
};

const widgets: Widget[] = [
  {
    title: 'Date Range Checker', component: 'date_range_picker',
    variants: { EDIT: { range_selection: ['startDate', 'endDate'] }, VIEW: { 'Range Display': ['startDate', 'endDate'] } },
  },
  {
    title: 'Default Values Widget', component: 'defaultValues',
    variants: { EDIT: { 'Default Values': ['Field'] }, VIEW: {} },
  },
  {
    title: 'Horizontal Alignment Widget', component: 'horizontalAlignment',
    variants: {
      EDIT: { '2 Columns': ['Field_left', 'Field_right'], '3 Columns': ['Field_left', 'Field_mid', 'Field_right'] },
      VIEW: { '2 Columns View': ['Field_left', 'Field_right'], '3 Columns View': ['Field_left', 'Field_mid', 'Field_right'] },
    },
  },
  {
    title: 'Link View Widget', component: 'linkView',
    variants: { EDIT: {}, VIEW: { 'Link Display': ['field'] } },
  },
  {
    title: 'ORCID Widget', component: 'orcid',
    variants: { EDIT: { Search: ['orcid_field'], 'Search and fill 2nd field': ['orcid_field', 'orcid_id'] }, VIEW: {} },
  },
  {
    title: 'ROR Widget', component: 'ror',
    variants: { EDIT: { simple: ['ror_field'] }, VIEW: {} },
  },
  {
    title: 'Terminology Widget', component: 'terminology',
    variants: {
      EDIT: { simple: ['term_field'] },
      VIEW: { 'Linked Terminology Display': ['displayTerm'], 'Linked Terminology Display with Description': ['displayTerm'] },
    },
  },
  {
    title: 'Text Field Widget', component: 'textField',
    variants: { EDIT: { simple: ['text_field'] }, VIEW: {} },
  },
];

function cardFor(page: Page, title: string) {
  return page.locator('.component-card').filter({ has: page.getByText(title, { exact: true }) });
}

for (const widget of widgets) {
  test(`${widget.title} offers the expected variants and field slots in EDIT and VIEW`, async ({ configPage: page }) => {
    const nodes = page.locator('.svelte-flow__node-nodeWithItems');
    const card = cardFor(page, widget.title);
    for (const mode of ['EDIT', 'VIEW'] as const) {
      await test.step(mode, async () => {
        await page.getByRole('button', { name: mode, exact: true }).click();
        const add = card.getByRole('button', { name: 'Add Component', exact: true });
        const variants = Object.entries(widget.variants[mode]);
        await expect(card).toBeVisible();
        await expect(card.locator('.mode-name')).toHaveCount(variants.length);
        if (!variants.length) {
          await expect(card).toContainText(`No modes available for ${mode} mode`);
          await expect(add).toHaveCount(0);
          return;
        }

        for (const [variant, fields] of variants) {
          await test.step(variant, async () => {
            const option = card.locator('.mode-item').filter({ has: page.getByText(variant, { exact: true }) });
            await option.click();
            await expect(card.locator('.mode-item.selected .mode-name')).toHaveText(variant);
            const count = await nodes.count();
            await add.click();
            await expect(nodes).toHaveCount(count + 1);
            const added = nodes.last();
            await expect(added.locator('.node-title')).toHaveText(new RegExp(`^${widget.component}_v\\d`));
            await expect(added.locator('.mode-info')).toHaveText(`Mode: ${variant}`);
            await expect(added.locator('.item-label')).toHaveText(fields);
          });
        }
      });
    }
  });
}

test('Cancel keeps both instances and confirming deletes only the selected instance', async ({ configPage: page }) => {
  await page.getByRole('combobox').first().selectOption({ label: 'Publication' });
  await expect(page.locator('[data-id="schema-leaf-publication.Journal"]')).toBeAttached();
  const card = cardFor(page, 'Horizontal Alignment Widget');
  const nodes = page.locator('.svelte-flow__node-nodeWithItems');
  const initial = await nodes.count();
  await card.getByText('2 Columns', { exact: true }).click();
  const add = card.getByRole('button', { name: 'Add Component' });
  await add.click();
  await expect(nodes).toHaveCount(initial + 1);
  const firstId = await nodes.last().getAttribute('data-id');
  await add.click();
  await expect(nodes).toHaveCount(initial + 2);
  const secondId = await nodes.last().getAttribute('data-id');
  expect(firstId).toBeTruthy();
  expect(secondId).toBeTruthy();
  expect(secondId).not.toBe(firstId);
  const first = page.locator(`.svelte-flow__node[data-id="${firstId}"]`);
  const second = page.locator(`.svelte-flow__node[data-id="${secondId}"]`);
  await page.getByTitle('Reset view to fit all nodes').click();
  await second.locator('.node-title').click();
  const remove = page.getByRole('button', { name: 'Delete', exact: true });
  await remove.click();
  await expect(page.getByRole('heading', { name: 'Delete Component' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  await remove.click();
  await page.getByRole('button', { name: 'Yes, Delete', exact: true }).click();
  await expect(second).toHaveCount(0);
  await expect(first).toBeVisible();
  await expect(nodes).toHaveCount(initial + 1);
});
