import { expect, test as base, type Page } from '@playwright/test';
import { gotoApp, login } from '../../shared';

export async function openComponentConfig(page: Page, templateId?: string) {
  const path = templateId ? `/dcm/componentconfig/?id=${encodeURIComponent(templateId)}` : '/dcm/componentconfig/';
  const loads = ['edit', 'view', 'positions'].map(type => page.waitForResponse(response => {
    const url = new URL(response.url());
    return /\/dcm\/componentconfig\/loadconfig\/?$/i.test(url.pathname) &&
      url.searchParams.get('type') === type &&
      (!templateId || url.searchParams.get('id') === templateId);
  }));
  const [responses] = await Promise.all([
    Promise.all(loads),
    gotoApp(page, path, '.component-library'),
  ]);
  const selected = await page.locator('.top-bar_treeflow select').inputValue();
  for (const response of responses) {
    expect(response.ok(), `${response.url()} returned HTTP ${response.status()}`).toBe(true);
    expect(new URL(response.url()).searchParams.get('id')).toBe(selected);
  }
  await expect(page.locator('.svelte-flow__node-leafNode').first()).toBeAttached({ timeout: 15_000 });
  return responses;
}

export async function panToEmptyCanvas(page: Page) {
  // New widgets appear at the viewport center. Pan beyond the fitted schema so its nodes cannot cover the widget.
  await page.getByTitle('Reset view to fit all nodes').click();
  const canvas = await page.getByRole('application').boundingBox();
  if (!canvas) throw new Error('The component canvas has no visible bounds');
  const y = canvas.y + canvas.height / 2;
  for (let pan = 0; pan < 2; pan++) {
    await page.mouse.move(canvas.x + canvas.width * 0.95, y);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(canvas.x + canvas.width * 0.05, y, { steps: 6 });
    await page.mouse.up({ button: 'middle' });
  }
}

export const test = base.extend<{ configPage: Page }>({
  configPage: async ({ page }, use) => {
    await login(page);
    await openComponentConfig(page);
    await use(page);
  },
});

type ConfigType = 'edit' | 'view' | 'positions';
type SaveRequest = { id: number; type: ConfigType; content: string };
type ConfigStore = {
  requests: SaveRequest[];
  documents: Map<string, string>;
  failNext?: ConfigType;
};

// The RC writes each configuration to a server-side file. Keep the three
// configuration documents in memory for the lifetime of one test.
export const isolatedTest = test.extend<{ configStore: ConfigStore }>({
  configStore: [async ({ page }, use) => {
    const store: ConfigStore = { requests: [], documents: new Map() };
    const unexpectedWrites: string[] = [];
    // Playwright checks later routes first. Catch renamed or additional write
    // endpoints here so a changed client cannot modify the shared RC template.
    await page.route(/\/dcm\/componentconfig(?:\/|[?#]|$)/i, async route => {
      const request = route.request();
      if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
        await route.fallback();
        return;
      }
      unexpectedWrites.push(`${request.method()} ${new URL(request.url()).pathname}`);
      await route.abort('blockedbyclient');
    });
    await page.route(/\/dcm\/componentconfig\/loadconfig\/?\?/i, async route => {
      const params = new URL(route.request().url()).searchParams;
      const type = params.get('type');
      const body = store.documents.get(`${params.get('id')}/${type}`);
      await route.fulfill({
        contentType: 'application/json',
        body: body ?? JSON.stringify({ id: '', content: '', components: [], type: '' }),
      });
    });
    await page.route(/\/dcm\/componentconfig\/savconfige\/?(?:\?|$)/i, async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      const data: SaveRequest = route.request().postDataJSON();
      store.requests.push(data);
      if (store.failNext === data.type) {
        store.failNext = undefined;
        await route.fulfill({ status: 500, body: 'Simulated save error' });
        return;
      }
      store.documents.set(`${data.id}/${data.type}`, data.content);
      await route.fulfill({ json: true });
    });
    await use(store);
    expect(unexpectedWrites, 'Unexpected component configuration write requests').toEqual([]);
  }, { auto: true }],
});

export { expect };
