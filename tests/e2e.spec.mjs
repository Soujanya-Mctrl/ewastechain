import { expect, test } from '@playwright/test';

async function openReviewWindow(page) {
  for (const action of [
    'Register device',
    'Confirm collection',
    'Submit recycling evidence',
    'Open independent review',
  ]) {
    await page.getByRole('button', { name: action, exact: true }).click();
  }
  await expect(page.getByRole('region', { name: 'Claim #1' })).toContainText('Under review');
}

async function expectNoHorizontalOverflow(page) {
  await expect.poll(() => page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    if (overflow <= 0) return [];
    const offenders = Array.from(document.querySelectorAll('body *'))
      .filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1)
      .slice(0, 8)
      .map((element) => `${element.tagName}.${element.classList.value}`);
    return [`${overflow}px overflow`, ...offenders];
  }), { message: 'Page content fits within the viewport width' }).toEqual([]);
}

test('a phone user can finish the practice claim and reset it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?mode=demo');
  await expect(page.getByRole('heading', { name: 'Recycling workspace' })).toBeVisible();
  await expect(page.getByRole('note')).toContainText('simulated');
  await expectNoHorizontalOverflow(page);

  await openReviewWindow(page);
  await expect(page.getByRole('button', { name: 'Mint passport to wallet' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Accept after review window' }).press('Enter');
  await page.getByRole('button', { name: 'Mint passport to wallet' }).click();

  const claim = page.getByRole('region', { name: 'Claim #1' });
  await expect(claim).toContainText('In owner wallet');
  await expect(claim).toContainText('The practice flow is complete.');
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: 'Reset demo' }).click();
  await expect(page.getByRole('heading', { name: 'Start a claim' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Practice flow reset.');
});

test('a dispute blocks minting until corrected evidence is reviewed', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/?mode=demo');
  await openReviewWindow(page);

  const claim = page.getByRole('region', { name: 'Claim #1' });
  await page.getByRole('button', { name: 'Raise a concern instead' }).click();
  await expect(claim).toContainText('Disputed');
  await expect(page.getByRole('status')).toContainText('Finalisation is paused');
  await expect(page.getByRole('button', { name: 'Accept after review window' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mint passport to wallet' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Mark claim invalid' }).click();
  await expect(claim).toContainText('Invalid');

  await page.getByRole('button', { name: 'Submit corrected evidence' }).click();
  await expect(claim.getByText('v2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open independent review' }).click();
  await expect(claim.getByText('v2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Accept after review window' }).click();
  await page.getByRole('button', { name: 'Mint passport to wallet' }).click();
  await expect(claim.getByText('v2', { exact: true })).toBeVisible();
  await expect(claim).toContainText('In owner wallet');
  await expectNoHorizontalOverflow(page);
});

test('configured live landing opens Privy email sign-in from a role choice', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /follow your device.*after handover/i })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
  await signIn.click();
  const roleSelection = page.getByRole('dialog', { name: 'Choose your role' });
  await expect(roleSelection.getByRole('radio')).toHaveCount(5);
  await expect(roleSelection.getByRole('radio', { name: /^device owner/i })).toBeChecked();
  await roleSelection.getByRole('radio', { name: /^reviewer/i }).click();
  await expect(roleSelection.getByRole('radio', { name: /^reviewer/i })).toBeChecked();
  await roleSelection.getByRole('button', { name: 'Continue as Reviewer' }).click();
  await expect(roleSelection).toHaveCount(0);
  await expect(page.locator('input[type="email"]')).toBeVisible({ timeout: 15_000 });
});

test('public preview denies relay, faucet, vote, and device video writes', async ({ request }) => {
  const health = await request.get('/api/health');
  expect(health.ok()).toBeTruthy();
  expect(await health.json()).toMatchObject({ ok: true, service: 'ewastechain-backend' });
  for (const endpoint of ['/api/role-action', '/api/faucet', '/api/votes', '/api/videos', '/api/videos/link']) {
    const result = await request.post(endpoint, { data: {} });
    expect(result.status(), `${endpoint} should reject requests before parsing write details`).toBe(403);
  }
  const video = await request.get('/api/videos/1');
  expect(video.status(), 'Public preview must deny access to device video').toBe(403);
});
