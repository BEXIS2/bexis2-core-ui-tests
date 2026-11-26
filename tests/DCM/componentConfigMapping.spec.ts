import type { Locator, Page } from '@playwright/test';
import { login } from '../shared';
import { expect, openComponentConfig, isolatedTest as test } from './utils/componentConfigFixture';

const widgetId = 'playwright-default-values';
const widget = {
  meta: { component_name: 'defaultValues_v1.0.0', component_ui_id: widgetId },
  globalSettings: { interaction_mode: 'edit', anchorpoint: '', globalsetting: [] },
  mode: { mode_name: 'Default Values', settings: { setting: [] }, variables: { variable: [] } },
};

test.beforeEach(async ({ page, configStore }) => {
  await login(page);
  await page.route('**/api/MetadataStructure/*', route => route.fulfill({
    json: {
      type: 'object',
      properties: {
        Record: { type: 'object', properties: { Title: { type: 'string' }, Summary: { type: 'string' } } },
      },
    },
  }));
  await page.route(/\/dcm\/componentconfig\/loadconfig\/?\?/i, route => {
    const params = new URL(route.request().url()).searchParams;
    const key = `${params.get('id')}/edit`;
    if (params.get('type') === 'edit' && !configStore.documents.has(key)) {
      configStore.documents.set(key, JSON.stringify({ components: [widget] }));
    }
    return route.fallback();
  });
  await openComponentConfig(page);
  await page.getByTitle('Reset view to fit all nodes').click();
});

async function center(handle: Locator) {
  return handle.evaluate(node => {
    const box = node.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  });
}

async function connectTitle(page: Page) {
  const flow = page.getByRole('application');
  const title = flow.locator('[data-id="schema-leaf-Record.Title"]');
  const component = flow.locator(`[data-id="${widgetId}"]`);
  const fieldHandle = title.locator('.svelte-flow__handle');
  const widgetHandle = component.locator('.svelte-flow__handle.source');
  await fieldHandle.hover();
  const from = await center(fieldHandle);
  const to = await center(widgetHandle);
  // The widget overlays its input/output handles. The editor resolves the target
  // while the pointer moves from the schema field onto the shared handle.
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();

  const edge = flow.getByRole('img', { name: `Edge from ${widgetId} to schema-leaf-Record.Title` });
  await expect(edge).toBeVisible();
  return { title, component, edge };
}

test('A field mapping updates validation, component placement and form visibility', async ({ page }) => {
  const { title, component } = await connectTitle(page);
  const sidebar = page.locator('.sidebar');
  await component.locator('.node-header').click();
  await sidebar.getByRole('button', { name: 'Edit Component' }).click();
  await sidebar.getByRole('button', { name: 'Config', exact: true }).click();
  await expect(sidebar.getByText('Connected: 1/1', { exact: true })).toBeVisible();

  const placement = sidebar.getByRole('combobox', { name: 'Component Placement:' });
  await expect(placement.locator('option')).toHaveText(['-- Select Anchorpoint --', 'Title (Record.Title)']);
  await title.getByTitle('Set as anchorpoint').click();
  await expect(placement).toHaveValue('Record.Title');
  await expect(title.getByTitle('Current anchorpoint')).toBeVisible();

  await title.getByTitle('Visible in form').click();
  await expect(title.getByTitle('Hidden in form')).toBeVisible();
  await title.getByTitle('Hidden in form').click();
  await expect(title.getByTitle('Visible in form')).toBeVisible();
});

test('Edge controls change mapping direction and remove the connection', async ({ page }) => {
  const { title, edge, component } = await connectTitle(page);
  const line = edge.locator('.svelte-flow__edge-path');
  await expect(line).toHaveAttribute('marker-start', /arrowclosed/);
  await expect(line).toHaveAttribute('marker-end', /arrowclosed/);
  await edge.locator('.svelte-flow__edge-interaction').click();
  const settings = edge.getByRole('button', { name: '⚙️' });
  await settings.click();
  await edge.getByTitle(/component to external/).click();
  await expect(line).not.toHaveAttribute('marker-end', /arrowclosed/);
  await expect(line).toHaveAttribute('marker-start', /arrowclosed/);

  await settings.click();
  await edge.getByTitle(/component to external/).click();
  await expect(line).toHaveAttribute('marker-end', /arrowclosed/);
  await settings.click();
  await edge.getByTitle(/external to component/).click();
  await expect(line).not.toHaveAttribute('marker-start', /arrowclosed/);
  await expect(line).toHaveAttribute('marker-end', /arrowclosed/);

  await settings.click();
  await edge.getByTitle('delete edge').click();
  await expect(edge).toHaveCount(0);
  await expect(title.getByTitle(/in form/)).toHaveCount(0);
  await component.locator('.node-header').click();
  const sidebar = page.locator('.sidebar');
  await sidebar.getByRole('button', { name: 'Edit Component' }).click();
  await sidebar.getByRole('button', { name: 'Config', exact: true }).click();
  await expect(sidebar.getByText('Connected: 0/1', { exact: true })).toBeVisible();
});

test('Saving and reopening a mapped field restores placement, visibility and validation', async ({ page, configStore }) => {
  const id = await page.locator('.top-bar_treeflow select').inputValue();
  const { title, component, edge } = await connectTitle(page);
  await title.getByTitle('Set as anchorpoint').click();
  await title.getByTitle('Visible in form').click();
  const sidebar = page.locator('.sidebar');
  async function openSettings() {
    await component.locator('.node-header').click();
    await sidebar.getByRole('button', { name: 'Edit Component' }).click();
    await sidebar.getByRole('button', { name: 'Config', exact: true }).click();
  }

  await openSettings();
  const variable = sidebar.getByRole('combobox', { name: 'Variable:' });
  await variable.selectOption('Field');
  const inputRegex = sidebar.getByPlaceholder(/Enter input regex pattern/);
  await inputRegex.fill('^[A-Z]+$');
  await sidebar.getByRole('button', { name: 'Apply Regex Validation' }).click();
  await sidebar.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Configuration saved successfully.', { exact: true })).toBeVisible();
  const request = configStore.requests.find(item => item.id === Number(id) && item.type === 'edit');
  expect(request).toBeDefined();
  expect(JSON.parse(request!.content).components).toMatchObject([{
    meta: { component_ui_id: widgetId },
    globalSettings: { anchorpoint: 'Record.Title' },
    mode: { variables: { variable: [{
      target_variable: 'Field', JSONPath: 'Record.Title', is_visible: false,
      is_input: true, is_output: true, input_regex: '^[A-Z]+$',
    }] } },
  }]);

  await openComponentConfig(page, id);
  await expect(edge).toBeVisible();
  await expect(title.getByTitle('Current anchorpoint')).toBeVisible();
  await expect(title.getByTitle('Hidden in form')).toBeVisible();
  await openSettings();
  await expect(sidebar.getByRole('combobox', { name: 'Component Placement:' })).toHaveValue('Record.Title');
  await expect(sidebar.getByText('Connected: 1/1', { exact: true })).toBeVisible();
  await variable.selectOption('Field');
  await expect(inputRegex).toHaveValue('^[A-Z]+$');
});
