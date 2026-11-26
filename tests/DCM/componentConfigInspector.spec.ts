import type { Page } from '@playwright/test';

import { test, expect, panToEmptyCanvas } from './utils/componentConfigFixture';

async function openNewComponent(page: Page, widget = 'Default Values Widget', mode = 'Default Values') {
  const sidebar = page.locator('.sidebar');
  const card = sidebar.locator('.component-card').filter({ has: page.getByText(widget, { exact: true }) });
  const nodes = page.locator('.svelte-flow__node-nodeWithItems').filter({
    has: page.getByText(`Mode: ${mode}`, { exact: true }),
  });
  await panToEmptyCanvas(page);
  const count = await nodes.count();
  await card.getByRole('button', { name: new RegExp(`^${mode} `) }).click();
  await card.getByRole('button', { name: 'Add Component' }).click();
  await expect(nodes).toHaveCount(count + 1);
  const node = nodes.last();
  await node.locator('.node-header').click();
  await expect(sidebar.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await expect(sidebar.getByText(mode, { exact: true })).toBeVisible();
  await sidebar.getByRole('button', { name: 'Edit Component' }).click();
  await expect(sidebar.getByRole('radio', { name: new RegExp(`^${mode} `) })).toBeChecked();
  return sidebar;
}

test('Changing a layout mode updates the canvas and the variables in its preview', async ({ configPage: page }) => {
  const sidebar = await openNewComponent(page, 'Horizontal Alignment Widget', '2 Columns');
  const twoColumns = sidebar.getByRole('radio', { name: /^2 Columns / });
  const threeColumns = sidebar.getByRole('radio', { name: /^3 Columns / });
  const apply = sidebar.getByRole('button', { name: 'Apply Mode Change' });
  await expect(apply).toBeDisabled();
  await threeColumns.check();
  await apply.click();
  const warning = sidebar.locator('.modal').filter({ has: page.getByRole('heading', { name: 'Mode Change Warning' }) });
  await warning.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(twoColumns).toBeChecked();
  await expect(apply).toBeDisabled();

  await threeColumns.check();
  await apply.click();
  await warning.getByRole('button', { name: 'Yes, Change Mode' }).click();
  await expect(page.getByRole('application').getByText('Mode: 3 Columns', { exact: true }).last()).toBeVisible();
  await sidebar.getByRole('button', { name: 'Preview' }).click();
  await expect(sidebar.getByRole('heading', { name: 'Default Values (mode: 3 Columns)', exact: true })).toBeVisible();
  await expect(sidebar.locator('.variable-name')).toHaveText(['Field_left', 'Field_mid', 'Field_right']);
});

test('Configuration explains settings and identifies an unconnected field', async ({ configPage: page }) => {
  const sidebar = await openNewComponent(page);
  await sidebar.getByRole('button', { name: 'Config', exact: true }).click();
  await expect(sidebar.getByText('Connected: 0/1', { exact: true })).toBeVisible();
  await expect(sidebar.getByText('Missing Connections', { exact: true })).toBeVisible();
  const field = sidebar.locator('.parameter-item').filter({ has: page.getByText('Field', { exact: true }) });
  await expect(field).toContainText('Type: string');
  await expect(field).toContainText('IN/OUT');
  await expect(field).toContainText('Not Connected');

  const help = sidebar.getByText('Disable the text field', { exact: true });
  await expect(help).toBeHidden();
  await sidebar.getByRole('button', { name: 'Show setting descriptions' }).click();
  await expect(help).toBeVisible();
  await sidebar.getByRole('button', { name: 'Hide setting descriptions' }).click();
  await expect(help).toBeHidden();
});

test('Global and mode settings survive tab changes and can be reset together', async ({ configPage: page }) => {
  const sidebar = await openNewComponent(page);
  const config = sidebar.getByRole('button', { name: 'Config', exact: true });
  await config.click();
  const globalSettings = sidebar.locator('.section').filter({ has: page.getByRole('heading', { name: 'Global Settings' }) });
  const description = globalSettings.getByRole('textbox', { name: 'Description:' });
  const defaultValue = sidebar.getByRole('textbox', { name: 'Default Values:' });
  const disabled = sidebar.getByRole('checkbox', { name: 'Disable', exact: true });
  await description.fill('Field instructions');
  await defaultValue.fill('Example value');
  await disabled.check();
  await sidebar.getByRole('button', { name: 'Preview' }).click();
  await config.click();
  await expect(description).toHaveValue('Field instructions');
  await expect(defaultValue).toHaveValue('Example value');
  await expect(disabled).toBeChecked();

  const reset = sidebar.getByRole('button', { name: 'Back to Default' });
  const confirmation = sidebar.locator('.modal').filter({ has: page.getByRole('heading', { name: 'Reset to Defaults' }) });
  await reset.click();
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(defaultValue).toHaveValue('Example value');
  await expect(disabled).toBeChecked();
  await reset.click();
  await confirmation.getByRole('button', { name: 'Yes, Reset' }).click();
  await expect(description).toHaveValue('');
  await expect(defaultValue).toHaveValue('');
  await expect(disabled).not.toBeChecked();
});

test('Reset restores defaults on the first edit of a newly added widget', async ({ configPage: page }) => {
  const sidebar = await openNewComponent(page);
  await sidebar.getByRole('button', { name: 'Config', exact: true }).click();
  const defaultValue = sidebar.getByRole('textbox', { name: 'Default Values:' });
  await expect(defaultValue).toHaveValue('');
  await defaultValue.fill('Temporary value');
  await defaultValue.press('Tab');
  await sidebar.getByRole('button', { name: 'Back to Default' }).click();
  await sidebar.getByRole('button', { name: 'Yes, Reset' }).click();
  await expect(defaultValue).toHaveValue('');
});

test('Input and output regex patterns are retained for their selected variable', async ({ configPage: page }) => {
  const sidebar = await openNewComponent(page);
  const config = sidebar.getByRole('button', { name: 'Config', exact: true });
  await config.click();
  const variable = sidebar.getByRole('combobox', { name: 'Variable:' });
  await variable.selectOption('Field');
  const apply = sidebar.getByRole('button', { name: 'Apply Regex Validation' });
  const input = sidebar.getByPlaceholder(/Enter input regex pattern/);
  const output = sidebar.getByPlaceholder(/Enter output regex pattern/);
  await expect(apply).toBeDisabled();
  await input.fill('^[A-Z]+$');
  await output.fill('^[a-z]+$');
  await apply.click();

  await sidebar.getByRole('button', { name: 'Modes' }).click();
  await config.click();
  await variable.selectOption('Field');
  await expect(input).toHaveValue('^[A-Z]+$');
  await expect(output).toHaveValue('^[a-z]+$');
  await expect(sidebar.locator('.current-regex-info .input code')).toHaveText('^[A-Z]+$');
  await expect(sidebar.locator('.current-regex-info .output code')).toHaveText('^[a-z]+$');
});

test('Canceling an edit can keep or discard unsaved settings', async ({ configPage: page }) => {
  const sidebar = await openNewComponent(page);
  const config = sidebar.getByRole('button', { name: 'Config', exact: true });
  const cancel = sidebar.getByRole('button', { name: 'Cancel', exact: true });
  const value = sidebar.getByRole('textbox', { name: 'Default Values:' });
  await config.click();
  await expect(value).toHaveValue('');
  await value.fill('Unsaved value');
  await cancel.click();
  await page.getByRole('button', { name: 'No, Keep Editing' }).click();
  await expect(value).toHaveValue('Unsaved value');
  await cancel.click();
  await page.getByRole('button', { name: 'Yes, Cancel' }).click();
  await expect(sidebar.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await sidebar.getByRole('button', { name: 'Edit Component' }).click();
  await config.click();
  await expect(value).toHaveValue('');
});

test('Switching interaction mode while editing requires confirmation', async ({ configPage: page }) => {
  const sidebar = await openNewComponent(page);
  const view = page.getByRole('button', { name: 'VIEW', exact: true });
  const warning = page.locator('.modal').filter({ has: page.getByRole('heading', { name: 'Switch Interaction Mode' }) });
  await view.click();
  await warning.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(sidebar.getByRole('heading', { name: 'Available Modes' })).toBeVisible();
  await view.click();
  await warning.getByRole('button', { name: 'Yes, Switch Mode' }).click();
  await expect(sidebar.getByRole('heading', { name: 'Component Library' })).toBeVisible();
  await expect(sidebar.getByRole('button', { name: /^Link Display / })).toBeVisible();
});

test('View layouts retain an enumerated separator and show when a variable has no regex support', async ({ configPage: page }) => {
  await page.getByRole('button', { name: 'VIEW', exact: true }).click();
  const sidebar = await openNewComponent(page, 'Horizontal Alignment Widget', '2 Columns View');
  const config = sidebar.getByRole('button', { name: 'Config', exact: true });
  await config.click();
  const separator = sidebar.getByRole('combobox', { name: 'Separator:' });
  await expect(separator).toHaveValue(' ');
  await separator.selectOption(' - ');
  await sidebar.getByRole('button', { name: 'Preview' }).click();
  await config.click();
  await expect(separator).toHaveValue(' - ');
  await expect(sidebar.getByText('No variables with regex support available.')).toBeVisible();
  await expect(sidebar.getByRole('combobox', { name: 'Variable:' })).toHaveCount(0);
  await expect(sidebar.getByRole('button', { name: 'Apply Regex Validation' })).toHaveCount(0);
});

test('Link display offers only input regex validation for its read-only field', async ({ configPage: page }) => {
  await page.getByRole('button', { name: 'VIEW', exact: true }).click();
  const sidebar = await openNewComponent(page, 'Link View Widget', 'Link Display');
  await sidebar.getByRole('button', { name: 'Config', exact: true }).click();
  await sidebar.getByRole('combobox', { name: 'Variable:' }).selectOption('field');
  await expect(sidebar.getByPlaceholder(/Enter input regex pattern/)).toBeVisible();
  await expect(sidebar.getByPlaceholder(/Enter output regex pattern/)).toHaveCount(0);
  const apply = sidebar.getByRole('button', { name: 'Apply Regex Validation' });
  await expect(apply).toBeDisabled();
  await sidebar.getByPlaceholder(/Enter input regex pattern/).fill('^https://');
  await expect(apply).toBeEnabled();
});
