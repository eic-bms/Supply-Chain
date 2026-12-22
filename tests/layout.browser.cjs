// Run after npm run build with playwright-core and Chromium available locally.
// Serve only the compiled app from disk. No server, production data or sign-in needed.
const { chromium } = require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const dist = path.resolve(__dirname, '../dist');

test('portal glass, toolbar and action groups follow both languages and themes', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  page.setDefaultTimeout(4000);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://localhost') return route.abort();
    const file = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    return file.startsWith(dist + path.sep) ? route.fulfill({ path: file }) : route.abort();
  });
  await page.goto('http://localhost/');
  await page.locator('.login-card .ghost').click();
  await page.locator('.preview-controls select').first().selectOption('admin');
  const failures = [];
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark']) {
      await page.locator('.topright .icon-button').first().click();
      for (const lang of ['en', 'ar']) {
        if (await page.locator('html').getAttribute('lang') !== lang) await page.locator('.topbar .lang-button').click();
        await page.locator('html[lang="' + lang + '"][data-theme="' + theme + '"]').waitFor();
        const nav = page.locator('.sidebar nav button');
        for (const [index, count] of [[0, 0], [1, 3], [4, 2]]) {
          await nav.nth(index).click();
          const problems = await page.evaluate(({width, count}) => {
            const issues = [];
            const rect = node => node.getBoundingClientRect();
            const side = document.querySelector('.sidebar');
            const top = document.querySelector('.topbar');
            if (width > 760 && Math.abs(rect(side).top - rect(top).top) > 1) issues.push('misaligned top');
            if (document.documentElement.scrollWidth > document.documentElement.clientWidth) issues.push('overflow');
            if (width <= 760) {
              const center = box => (box.left + box.right) / 2;
              const iconTop = rect(side.querySelector('nav button .icon')).top;
              for (const tab of side.querySelectorAll('nav button')) {
                const icon = rect(tab.querySelector('.icon'));
                if (Math.abs(icon.top - iconTop) > 1 || Math.abs(center(icon) - center(rect(tab))) > 1) issues.push('misaligned nav icon');
                const range = document.createRange();
                range.selectNodeContents([...tab.childNodes].find(node => node.nodeType === Node.TEXT_NODE));
                for (const line of range.getClientRects()) {
                  if (Math.abs(center(line) - center(icon)) > 1 || line.top < icon.bottom || line.bottom > rect(tab).bottom) issues.push('misaligned label ' + range.toString());
                }
              }
            }
            if (!count) {
              const target = getComputedStyle(document.querySelector('.metric'));
              if (target.backgroundColor !== 'rgba(34, 197, 94, 0.07)' || target.backdropFilter === 'none') issues.push('missing glass tint or blur');
              for (const el of document.querySelectorAll('.sidebar,.topbar,.metric,.panel,.division-card')) {
                const style = getComputedStyle(el);
                if (style.background !== target.background || style.backdropFilter !== target.backdropFilter) issues.push(el.className + ' glass mismatch');
              }
            }
            const table = document.querySelector('.user-table');
            if (table && table.scrollWidth > table.clientWidth + 1) issues.push('team table overflow');
            for (const group of document.querySelectorAll('.account-actions')) {
              const [a,b] = [...group.querySelectorAll('button')].map(rect);
              if (Math.max(a.left-b.right, b.left-a.right) < 8 || Math.abs(a.top-b.top) > 1) issues.push('team buttons misaligned');
            }
            const actions = [...document.querySelectorAll('.page-actions button')];
            if (actions.length !== count) issues.push('missing actions');
            for (const [i, button] of actions.entries()) {
              const a = rect(button);
              if (a.left < 0 || a.right > width || button.scrollWidth > button.clientWidth + 1) issues.push('clipped button');
              for (const other of actions.slice(i+1)) {
                const b = rect(other);
                if (Math.max(a.left-b.right, b.left-a.right, a.top-b.bottom, b.top-a.bottom) < 7.9) issues.push('touching buttons');
                if (Math.abs(a.top-b.top) < 5 && Math.abs(a.bottom-b.bottom) > 1) issues.push('uneven row');
              }
            }
            return issues;
          }, {width, count});
          if (problems.length) failures.push({width, theme, lang, index, problems});
        }
      }
    }
  }
  assert.equal(failures.length, 0, JSON.stringify(failures.slice(0, 5)));
});
