import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser } from '@playwright/test';

async function signIn(browser: Browser, email: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Demo-pass-2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('table')).toBeVisible();
  return page;
}

test('a report travels from the citizen to staff and back live', async ({ browser }) => {
  const title = `Traffic light stuck on red ${Date.now()}`;
  const citizen = await signIn(browser, 'citizen@example.com');
  await citizen.getByRole('link', { name: 'Report a problem' }).click();
  await citizen.getByLabel('What is wrong').fill(title);
  await citizen.getByLabel('Category').selectOption({ label: 'Street lighting' });
  await citizen.getByLabel('Street and house number').fill('Abylai Khan Ave and Gogol St junction');
  await citizen.getByLabel('District').selectOption('Almaly');
  await citizen.getByLabel('Details').fill('It has been red in all directions since morning.');
  await citizen.getByRole('button', { name: 'Send request' }).click();
  await expect(citizen.getByRole('heading', { name: title })).toBeVisible();

  const staff = await signIn(browser, 'staff@example.com');
  await staff.getByRole('link', { name: title }).click();
  await staff.getByRole('button', { name: 'Take this request' }).click();
  await staff.getByRole('button', { name: 'Start work' }).click();

  await staff.getByRole('button', { name: 'Sign out' }).click();
  await expect(staff.getByRole('button', { name: 'Sign in' })).toBeVisible();

  // The citizen's page was not reloaded: the change arrived over Server-Sent Events.
  await expect(citizen.getByText('New to In progress')).toBeVisible();
});

test('registration explains the password rules and works on a phone screen', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Your name').fill('Test Person');
  await page.getByLabel('Email').fill('test.person@gmail.com');
  await page.getByLabel('Password', { exact: true }).fill('short');
  await page.getByLabel('Repeat password').fill('different');
  await expect(page.getByText('The passwords do not match.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Password rules' })).toContainText('At least 10 characters: not yet');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
});

test('the navigation link clears the search box', async ({ browser }) => {
  const page = await signIn(browser, 'staff@example.com');
  const box = page.getByLabel('Search title or address');
  await box.fill('abai');
  await expect(page).toHaveURL(/q=abai/);
  await page.getByRole('link', { name: 'Requests', exact: true }).click();
  await expect(box).toHaveValue('');
});

test('the main pages have no detectable accessibility violations', async ({ browser }) => {
  const page = await signIn(browser, 'admin@example.com');
  const check = async () => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await check();
  await page.getByRole('table').getByRole('link').first().click();
  await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
  await check();
  await page.getByRole('link', { name: 'Manage' }).click();
  await expect(page.getByRole('heading', { name: 'People and roles' })).toBeVisible();
  await check();
});

test('an idle session is warned about and then signed out', async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await signIn(browser, 'citizen@example.com');
  await expect(page.getByRole('alertdialog')).toBeVisible({ timeout: 50_000 });
  await page.getByRole('button', { name: 'Stay signed in' }).click();
  await expect(page.getByRole('alertdialog')).toBeHidden();
  // Now nobody touches the page.
  await expect(page.getByText('signed out after a period of inactivity')).toBeVisible({ timeout: 75_000 });
});
