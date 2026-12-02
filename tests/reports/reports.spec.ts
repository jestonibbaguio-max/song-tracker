import { test, expect, Page } from '@playwright/test';

function groupPicker(page: Page) {
  return page.getByRole('complementary').getByRole('combobox');
}

async function today(page: Page): Promise<string> {
  return page.evaluate(() => {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  });
}

test.describe('Reports', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Reports', exact: true }).click();
  });

  test('All Groups hides every panel and disables saving', async ({ page }) => {
    await groupPicker(page).selectOption('');
    await expect(page.getByText('Select a group to start making the report.')).toBeVisible();
    await expect(page.locator('.reports-layout')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Save report', exact: true })).toBeDisabled();
    await groupPicker(page).selectOption('1');
    await expect(page.locator('.reports-layout')).toBeVisible();
    await expect(page.locator('.reports-layout .panel')).toHaveCount(5);
    await expect(page.getByRole('button', { name: 'Save report', exact: true })).toBeEnabled();
  });

  test('saves every panel and draft, restores after reload, and updates the same report', async ({ page }) => {
    await groupPicker(page).selectOption('1');
    await page.getByLabel('WFH', { exact: true }).fill('3');
    await page.getByLabel('WFH EIDs').fill('one, two, three');
    await page.getByLabel('Newly onboarded entry', { exact: true }).fill('onboarded.eid');
    await page.getByRole('button', { name: 'Add a newly onboarded resource' }).click();
    await page.getByLabel('Newly onboarded entry', { exact: true }).fill('pending.eid');
    await page.getByLabel('Deployment status entry', { exact: true }).fill('Ready for deployment');
    await page.getByRole('button', { name: 'Add deployment status', exact: true }).click();
    await page.getByLabel('Deployment status entry', { exact: true }).fill('Pending deployment');

    for (const chart of ['summary', 'details']) {
      await page.getByRole('button', { name: `Edit report ${chart} chart` }).click();
      await page.getByLabel('X-axis title', { exact: true }).fill(`${chart} weeks`);
      await page.getByLabel('Y-axis title', { exact: true }).fill(`${chart} progress`);
      await page.getByLabel('Point 1: X-axis label', { exact: true }).fill('First week');
      await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    }

    const date = await today(page);
    await page.getByRole('button', { name: 'Save report', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Update report', exact: true })).toBeEnabled();
    await expect(page.getByText(`Editing report for ${date}.`, { exact: false })).toBeVisible();
    const report = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), `reports:1:${date}`);
    expect(report).toMatchObject({
      group: '1', date,
      onboardedEntry: 'pending.eid', onboardedEntries: ['onboarded.eid'],
      deploymentEntry: 'Pending deployment', deploymentEntries: ['Ready for deployment'],
      charts: {
        summary: { xTitle: 'summary weeks', yTitle: 'summary progress' },
        details: { xTitle: 'details weeks', yTitle: 'details progress' }
      }
    });
    expect(report.attendance).toHaveLength(6);
    expect(report.attendance[0]).toEqual({ label: 'WFH', count: 3, eids: 'one, two, three' });
    expect(report.charts.summary.points).toHaveLength(5);
    expect(report.charts.details.points[0].label).toBe('First week');

    await page.reload();
    await expect(page.getByRole('button', { name: 'Update report', exact: true })).toBeVisible();
    await expect(page.getByLabel('WFH', { exact: true })).toHaveValue('3');
    await expect(page.getByLabel('WFH EIDs')).toHaveValue('one, two, three');
    await expect(page.getByLabel('Newly onboarded entry', { exact: true })).toHaveValue('pending.eid');
    await expect(page.getByLabel('Deployment status entry', { exact: true })).toHaveValue('Pending deployment');
    await expect(page.getByRole('list', { name: 'Newly onboarded entries', exact: true })).toContainText('onboarded.eid');
    await expect(page.getByRole('list', { name: 'Deployment status entries', exact: true })).toContainText('Ready for deployment');
    await page.getByRole('button', { name: 'Edit report summary chart' }).click();
    await expect(page.getByLabel('X-axis title', { exact: true })).toHaveValue('summary weeks');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByLabel('WFH', { exact: true }).fill('4');
    await page.getByRole('button', { name: 'Update report', exact: true }).click();
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).attendance[0].count, `reports:1:${date}`)).toBe(4);

    await groupPicker(page).selectOption('2');
    await expect(page.getByLabel('WFH', { exact: true })).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Save report', exact: true })).toBeVisible();
    await groupPicker(page).selectOption('1');
    await expect(page.getByLabel('WFH', { exact: true })).toHaveValue('4');
  });

  test('adds and updates previous-day reports through date search and calendar without changing today', async ({ page }) => {
    await groupPicker(page).selectOption('1');
    await page.getByLabel('WFH', { exact: true }).fill('2');
    await page.getByRole('button', { name: 'Save report', exact: true }).click();
    const date = await today(page);
    await page.getByLabel('Report date', { exact: true }).fill(' 2025-01-15 ');
    await expect(page.getByText('No saved report found for 2025-01-15.', { exact: false })).toBeVisible();
    await expect(page.getByLabel('WFH', { exact: true })).toHaveValue('');
    await page.getByLabel('WFH', { exact: true }).fill('7');
    await page.getByRole('button', { name: 'Save report', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Update report', exact: true })).toBeEnabled();
    await expect(page.getByLabel('Report date', { exact: true })).toHaveValue('2025-01-15');
    expect(await page.evaluate(() => {
      const report = JSON.parse(localStorage.getItem('reports:1:2025-01-15')!);
      return { group: report.group, date: report.date, count: report.attendance[0].count };
    })).toEqual({ group: '1', date: '2025-01-15', count: 7 });
    await page.reload();
    await expect(page.getByLabel('WFH', { exact: true })).toHaveValue('7');
    await page.getByLabel('WFH', { exact: true }).fill('8');
    await page.getByRole('button', { name: 'Update report', exact: true }).click();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('reports:1:2025-01-15')!).date)).toBe('2025-01-15');
    await page.getByRole('button', { name: 'Clear date', exact: true }).click();
    await expect(page.getByLabel('WFH', { exact: true })).toHaveValue('2');
    await page.getByLabel('Report date', { exact: true }).fill('2025-02-31');
    await expect(page.getByRole('button', { name: 'Update report', exact: true })).toBeDisabled();
    await page.getByLabel('Report date', { exact: true }).fill('2025-01-14');
    await expect(page.getByText('No saved report found', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save report', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Open calendar', exact: true }).click();
    await page.getByRole('button', { name: '2025-01-15', exact: true }).click();
    await expect(page.getByLabel('WFH', { exact: true })).toHaveValue('8');
    await page.getByRole('button', { name: 'Open calendar', exact: true }).click();
    await page.getByRole('button', { name: '2025-01-14', exact: true }).click();
    await page.getByLabel('WFH', { exact: true }).fill('6');
    await page.getByRole('button', { name: 'Save report', exact: true }).click();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('reports:1:2025-01-14')!).attendance[0].count)).toBe(6);
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).attendance[0].count, `reports:1:${date}`)).toBe(2);
  });

  test('storage failures show an error, preserve input, and allow retry; malformed data is not overwritten', async ({ page }) => {
    await groupPicker(page).selectOption('1');
    await page.getByLabel('WFH', { exact: true }).fill('9');
    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        Storage.prototype.setItem = original;
        throw new DOMException('Storage is full', 'QuotaExceededError');
      };
    });
    await page.getByRole('button', { name: 'Save report', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Your changes have not been saved');
    await expect(page.getByRole('button', { name: 'Save report', exact: true })).toBeEnabled();
    await expect(page.getByLabel('WFH', { exact: true })).toHaveValue('9');
    await page.getByRole('button', { name: 'Save report', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Update report', exact: true })).toBeEnabled();
    await page.reload();
    const date = await today(page);
    await page.evaluate(key => localStorage.setItem(key, '{invalid'), `reports:1:${date}`);
    await page.reload();
    await expect(page.getByRole('alert')).toContainText('Unable to load the saved report');
    await expect(page.getByRole('button', { name: 'Save report', exact: true })).toBeDisabled();
    expect(await page.evaluate(key => localStorage.getItem(key), `reports:1:${date}`)).toBe('{invalid');
  });
});
