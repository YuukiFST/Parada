/**
 * Regression: the logo was published under the file names of the placeholder icon, and /icons/* is
 * cached for 7 days, so a phone that had seen the placeholder installed the app without the logo.
 * Each install icon is named after its content: a new drawing cannot reuse a cached URL.
 */
import { createHash } from 'node:crypto';
import { expect, PROD_URL, test } from '../support/app.ts';

test.use({ baseURL: PROD_URL });

test('a changed install icon gets a new URL, so a cached old icon is never installed', async ({
  request,
}) => {
  const manifest = (await (await request.get('/manifest.webmanifest')).json()) as {
    icons: { src: string }[];
  };
  expect(manifest.icons.length).toBeGreaterThan(0);
  for (const { src } of manifest.icons) {
    const res = await request.get(`/${src}`);
    // A missing file would be answered with index.html and 200.
    expect(res.headers()['content-type'], src).toBe('image/png');
    const hash = createHash('sha256')
      .update(await res.body())
      .digest('hex')
      .slice(0, 8);
    expect(src).toContain(`-${hash}.png`);
  }
});
