import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
/**
 * E2E test for marking a file reviewed on the Files tab: it collapses and
 * the next file's top is brought into view, so the reviewer doesn't have to
 * scroll back up to its start.
 */
import { chromium, Browser, Page } from 'playwright';

// Before the database import - see pr-workflow.test.ts.
process.env.DATABASE_DIR = global.__TEST_DB_DIR__;
process.env.DATABASE_PATH = `${global.__TEST_DB_DIR__}/test.db`;

import { closeDatabase, createPR } from '../../lib/database';

function git(args: string[], cwd: string): string {
  return execFileSync('git', args, { cwd, encoding: 'utf-8' }).trim();
}

const lines = (name: string) =>
  Array.from({ length: 60 }, (_, i) => `export const ${name}${i} = ${i};\n`).join('');

describe('Review scroll E2E Tests', () => {
  let browser: Browser;
  let page: Page;
  let prUuid: string;
  let repoDir: string;

  beforeAll(async () => {
    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
    // Short, so every file's diff is taller than the window.
    page = await browser.newPage({ viewport: { width: 1280, height: 600 } });

    repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-reviewer-e2e-scroll-'));
    git(['init', '-q'], repoDir);
    git(['config', 'user.email', 'e2e@test.local'], repoDir);
    git(['config', 'user.name', 'E2E Test'], repoDir);
    fs.writeFileSync(path.join(repoDir, 'README.md'), '# Scroll\n');
    git(['add', '.'], repoDir);
    git(['commit', '-q', '-m', 'initial'], repoDir);
    const base = git(['rev-parse', 'HEAD'], repoDir);
    for (const name of ['alpha', 'beta', 'gamma']) {
      fs.writeFileSync(path.join(repoDir, `${name}.ts`), lines(name));
    }
    git(['add', '.'], repoDir);
    git(['commit', '-q', '-m', 'Add three long files'], repoDir);
    const head = git(['rev-parse', 'HEAD'], repoDir);

    const diff = git(['diff', base, head], repoDir);
    prUuid = createPR(repoDir, 'Scroll PR', 'main', 'feature-scroll', base, head, diff, '');
    closeDatabase();
  });

  afterAll(async () => {
    if (browser) {
      await browser.close();
    }
    closeDatabase();
    if (repoDir) {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  // Waits for the page to have `selector`'s top 20px below the bottom of the
  // sticky .pr-tabbar (as scrollIntoMain leaves it), or to be scrolled as far
  // as it goes.
  const waitForScrolledTo = (selector: string) =>
    page.waitForFunction((sel) => {
      const tabbar = document.querySelector('.pr-tabbar')!;
      const el = document.querySelector(sel)!;
      const scroller = document.scrollingElement!;
      const want =
        scroller.scrollTop +
        el.getBoundingClientRect().top -
        tabbar.getBoundingClientRect().bottom -
        20;
      const reachable = Math.min(want, scroller.scrollHeight - scroller.clientHeight);
      return Math.abs(scroller.scrollTop - reachable) < 2;
    }, selector);

  test('marking a file reviewed jumps to the top of the next one', async () => {
    await page.goto(`${global.__BASE_URL__}/prs/${prUuid}`);
    const alpha = page.locator('#file-alpha-ts');
    await alpha.locator('.diff-content').waitFor({ timeout: 15000 });

    // Part-way down alpha, its header pinned.
    await page.evaluate(() => {
      const el = document.querySelector('#file-alpha-ts')!;
      window.scrollBy({ top: el.getBoundingClientRect().top + 400, behavior: 'instant' });
    });
    // The file header's button, not a change's "Mark reviewed" button in the diff.
    await alpha
      .getByRole('button', { name: 'Mark reviewed', description: 'Mark this file as reviewed' })
      .click();

    await alpha.locator('.diff-content').waitFor({ state: 'detached' });
    await waitForScrolledTo('#file-beta-ts');
    const tabbar = (await page.locator('.pr-tabbar').boundingBox())!;
    const beta = (await page.locator('#file-beta-ts').boundingBox())!;
    expect(Math.abs(beta.y - (tabbar.y + tabbar.height + 20))).toBeLessThan(2);
  });
});
