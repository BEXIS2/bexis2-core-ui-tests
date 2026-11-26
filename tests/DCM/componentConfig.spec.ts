import type { Locator, Page } from '@playwright/test';
import { expect, isolatedTest as test, openComponentConfig, panToEmptyCanvas, test as liveTest } from './utils/componentConfigFixture';

const configTypes = ['edit', 'view', 'positions'] as const;
const nodes = (page: Page) => page.locator('.svelte-flow__node-nodeWithItems');
const picker = (page: Page) => page.locator('.top-bar_treeflow select');
const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true });
const success = (page: Page) => page.getByText('Configuration saved successfully.', { exact: true });

async function addComponent(page: Page, title: string, variant: string) {
  const card = page.locator('.component-card').filter({ has: page.getByText(title, { exact: true }) });
  await card.getByText(variant, { exact: true }).click();
  const count = await nodes(page).count();
  await card.getByRole('button', { name: 'Add Component' }).click();
  await expect(nodes(page)).toHaveCount(count + 1);
  return nodes(page).last();
}

async function position(node: Locator) {
  return node.evaluate(element => {
    const matrix = new DOMMatrix(getComputedStyle(element).transform);
    return { x: Math.round(matrix.e), y: Math.round(matrix.f) };
  });
}

for (const [index, mode] of ['EDIT', 'VIEW'].entries()) {
  liveTest(`A template deep link displays its saved ${mode} components from the server`, async ({ configPage: page }) => {
    const tabular = picker(page).getByRole('option', { name: 'Tabular data', exact: true });
    const id = (await tabular.getAttribute('value'))!;
    const responses = await openComponentConfig(page, id);
    const config = await responses[index].json();
    await page.getByRole('button', { name: mode, exact: true }).click();
    const ids: string[] = config.components.map(component => component.meta.component_ui_id);
    await expect.poll(
      () => nodes(page).evaluateAll(elements => elements.map(el => el.getAttribute('data-id')).sort()),
      { message: `Saved ${mode} component IDs should match the components rendered on the canvas` },
    ).toEqual(ids.sort());
  });
}

test('Save serializes each layout and restores component positions after reopening the template', async ({ configPage: page, configStore }) => {
  const id = await picker(page).inputValue();
  await panToEmptyCanvas(page);
  const edit = await addComponent(page, 'Default Values Widget', 'Default Values');
  const editId = (await edit.getAttribute('data-id'))!;
  const initialPosition = await position(edit);
  const header = edit.locator('.node-title');
  await header.hover();
  const box = await header.boundingBox();
  if (!box) throw new Error('The widget title has no visible bounds');
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 70, box.y + box.height / 2 + 40, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => position(edit)).not.toEqual(initialPosition);
  const editPosition = await position(edit);
  await save(page).click();
  await expect(success(page)).toBeVisible();
  await page.getByRole('button', { name: 'VIEW', exact: true }).click();
  const view = await addComponent(page, 'Link View Widget', 'Link Display');
  const viewId = (await view.getAttribute('data-id'))!;
  const viewPosition = await position(view);
  await save(page).click();
  await expect.poll(() => configStore.requests.length).toBe(6);
  expect(configStore.requests.map(item => item.type)).toEqual([...configTypes, ...configTypes]);
  for (const request of configStore.requests) expect(request.id).toBe(Number(id));

  for (const [mode, nodeId, variant] of [['edit', editId, 'Default Values'], ['view', viewId, 'Link Display']]) {
    const document = JSON.parse(configStore.documents.get(`${id}/${mode}`)!);
    expect(document.components).toEqual([expect.objectContaining({
      meta: expect.objectContaining({ component_ui_id: nodeId }),
      globalSettings: expect.objectContaining({ interaction_mode: mode }),
      mode: expect.objectContaining({ mode_name: variant }),
    })]);
  }
  expect(JSON.parse(configStore.documents.get(`${id}/positions`)!)).toMatchObject({
    [editId]: editPosition, [viewId]: viewPosition,
  });

  await openComponentConfig(page, id);
  await expect(nodes(page)).toHaveCount(1);
  await expect(nodes(page)).toHaveAttribute('data-id', editId);
  await expect.poll(() => position(nodes(page))).toEqual(editPosition);
  await page.getByRole('button', { name: 'VIEW', exact: true }).click();
  await expect(nodes(page)).toHaveCount(1);
  await expect(nodes(page)).toHaveAttribute('data-id', viewId);
  await expect.poll(() => position(nodes(page))).toEqual(viewPosition);
});

for (const scenario of [
  { initial: 'EDIT', other: 'VIEW', title: 'Default Values Widget', variant: 'Default Values' },
  { initial: 'VIEW', other: 'EDIT', title: 'Link View Widget', variant: 'Link Display' },
]) {
  test(`Saving from ${scenario.other} retains a newly added ${scenario.initial} widget`, async ({ configPage: page }) => {
    const id = await picker(page).inputValue();
    await page.getByRole('button', { name: scenario.initial, exact: true }).click();
    const widget = await addComponent(page, scenario.title, scenario.variant);
    const widgetId = await widget.getAttribute('data-id');
    await page.getByRole('button', { name: scenario.other, exact: true }).click();
    await save(page).click();
    await expect(success(page)).toBeVisible();
    await openComponentConfig(page, id);
    await page.getByRole('button', { name: scenario.initial, exact: true }).click();
    await expect(nodes(page), `The saved ${scenario.initial} layout should still contain its widget`).toHaveCount(1);
    await expect(nodes(page)).toHaveAttribute('data-id', widgetId!);
  });
}

for (const [index, type] of configTypes.entries()) {
  test(`A failed ${type} save reports the error and lets the user retry`, async ({ configPage: page, configStore }) => {
    const widget = await addComponent(page, 'Default Values Widget', 'Default Values');
    const widgetId = await widget.getAttribute('data-id');
    configStore.failNext = type;
    await save(page).click();
    await expect(page.getByText('Failed to save configuration. Please try again.', { exact: true })).toBeVisible();
    await expect(success(page)).toBeHidden();
    expect(configStore.requests.map(request => request.type)).toEqual(configTypes.slice(0, index + 1));
    await expect(nodes(page)).toHaveAttribute('data-id', widgetId!);

    await save(page).click();
    await expect(success(page)).toBeVisible();
    expect(configStore.requests.map(request => request.type)).toEqual([...configTypes.slice(0, index + 1), ...configTypes]);
    const [retriedEdit] = configStore.requests.slice(-3);
    expect(JSON.parse(retriedEdit.content).components[0].meta.component_ui_id).toBe(widgetId);
  });
}

test('Save blocks an inactive layout with a mapped field missing its anchorpoint', async ({ configPage: page, configStore }) => {
  const id = await picker(page).inputValue();
  configStore.documents.set(`${id}/view`, JSON.stringify({
    components: [{
      meta: { component_name: 'linkView_v1.0.0', component_ui_id: 'link-without-anchor' },
      globalSettings: { interaction_mode: 'view', anchorpoint: '', globalsetting: [] },
      mode: { mode_name: 'Link Display', settings: { setting: [] }, variables: {
        variable: [{ target_variable: 'field', JSONPath: 'Basic.DatasetGUID', is_input: true, is_output: false }],
      } },
    }],
  }));
  await openComponentConfig(page, id);
  await save(page).click();
  const modal = page.locator('.modal').filter({ has: page.getByRole('heading', { name: 'Missing Anchorpoint' }) });
  await expect(modal.getByRole('listitem')).toHaveText(['linkView_v1.0.0 (view)']);
  await modal.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(modal).toBeHidden();
  expect(configStore.requests).toHaveLength(0);
});
