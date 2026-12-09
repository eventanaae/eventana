import { test, expect, type Page } from '@playwright/test';

/**
 * Customer booking — smoke + the four 2026-10-18 checkout fixes.
 *
 * READ-ONLY and STOPS BEFORE PAYMENT: it never taps Pay, so no real booking or
 * customer record is created. Synthetic test data only.
 *
 * NOTE: these selectors are written against the live SPA as observed on
 * 2026-10-18. They may need tuning on the first CI run (there is no local Node
 * to dry-run them). Keep them text/role based so copy changes are easy to track.
 */

const TEST = { name: 'QA Test Booking', email: 'qa-test@eventanauae.com', phone: '0501234567' };

/** First visit shows an onboarding name gate — skip it if present. */
async function skipOnboarding(page: Page) {
  const skip = page.getByRole('button', { name: /skip for now/i });
  if (await skip.isVisible().catch(() => false)) await skip.click();
}

/** Dismiss the welcome-discount popup if it is up. */
async function dismissPromo(page: Page) {
  // The popup mounts a moment after the page (it reads sessionStorage in an
  // effect), so wait briefly for it instead of checking once and racing it.
  const close = page.getByRole('button', { name: 'close' });
  await close.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  if (await close.isVisible().catch(() => false)) await close.click();
}

test.describe('Customer website — booking journey', () => {
  test('home loads and the WELCOME10 welcome popup shows (fix #1)', async ({ page }) => {
    await page.goto('/');
    await skipOnboarding(page);
    // The per-session welcome popup advertises the WELCOME10 code.
    await expect(page.getByText('WELCOME10').first()).toBeVisible();
    await expect(page.getByText(/10% off/i).first()).toBeVisible();
  });

  test('package booking keeps its package + progress when adding a catalogue item (fixes #2, #3, #4)', async ({ page }) => {
    await page.goto('/');
    await skipOnboarding(page);
    await dismissPromo(page);

    // Pick a package → castle colour → theme → checkout.
    await page.getByText('Golden Birthday Package').first().click();
    // Some packages need a bouncy-castle colour before continuing.
    // Packages with a bouncy castle need a colour first (the continue button
    // stays disabled until one is picked). Pick whichever offered colour shows.
    // `.first()`: the same colour name can appear more than once on the page, and a
    // strict-mode locator with 2+ matches made isVisible() throw → no colour was picked →
    // the button stayed "Choose a castle colour to continue" (red since 21 Nov).
    const continueBtn = page.getByRole('button', { name: /choose theme|continue/i }).first();
    // Castle colour: click the first option card (data-testid), falling back to colour names
    // for builds deployed before the test id existed.
    // Wait for the package screen to render first: the old loop checked visibility
    // immediately, before the colours existed (race → nothing clicked).
    await page.getByRole('button', { name: /choose a castle colour|choose theme|continue/i }).first().waitFor();
    const opt = page.getByTestId('castle-option').first();
    if (await opt.count() > 0) {
      await opt.click();
    } else if (await page.getByText(/castle colou?r/i).first().isVisible().catch(() => false)) {
      await page.getByText('Lime', { exact: true }).first().click();
    }
    await expect(continueBtn).toBeEnabled();
    await page.getByRole('button', { name: /choose theme/i }).first().click();

    await page.getByText('Barbie', { exact: true }).first().click();
    await page.getByRole('button', { name: /this theme/i }).click();
    await page.getByRole('button', { name: /review|pay/i }).first().click();

    // Step 1 → fill the wizard up to the add-ons step.
    await expect(page.getByText(/step 1 of 6/i)).toBeVisible();
    // Step 1 asks for the child's name and age before Next is enabled.
    const s1 = page.locator('input:visible');
    await s1.nth(0).fill('QA Test');
    await s1.nth(1).fill('6');
    await page.getByRole('button', { name: /next/i }).click();

    // Step 2 — emirate + "pin later".
    await page.getByRole('button', { name: 'Dubai', exact: true }).click();
    await page.getByText(/pin the exact location later/i).click();
    await page.getByRole('button', { name: /next/i }).click();

    // Step 3 — pick a date far from real bookings: manual bookings now reserve their
    // equipment too (owner task 8), so the prefilled near date can rightly be taken.
    const far = new Date(Date.now() + 75 * 86_400_000).toISOString().slice(0, 10);
    await page.locator('input[type="date"]').first().fill(far);
    await page.getByRole('button', { name: '5:00 PM' }).click();
    await page.getByRole('button', { name: /next/i }).click();

    // Step 4 — guest contact details.
    await page.getByPlaceholder(/first and last name|full name/i).fill(TEST.name);
    await page.getByPlaceholder(/^email/i).fill(TEST.email);
    await page.getByPlaceholder(/mobile number \*/i).fill(TEST.phone);
    await page.getByRole('button', { name: /next/i }).click();

    // Step 5 — the "Add more items" button must be present for a package booking.
    await expect(page.getByText(/step 5 of 6/i)).toBeVisible();
    const addMore = page.getByRole('button', { name: /add more items from the catalogue/i });
    await expect(addMore).toBeVisible();
    await addMore.click();

    // It must land on Build Your Own WITH the package intact (not the intake).
    await expect(page.getByText(/build your own/i)).toBeVisible();

    // Add a food station (needs a kiosk colour), then return to checkout.
    await page.getByText('Corn Station').first().scrollIntoViewIfNeeded();
    // The "+" add control sits in the Corn Station row; add it, pick a colour, confirm.
    await page.getByRole('button', { name: /^add corn station$/i }).first().click();
    const pink = page.getByRole('button', { name: 'pink', exact: true });
    if (await pink.isVisible().catch(() => false)) await pink.click();
    const addToParty = page.getByRole('button', { name: /add to my party/i });
    if (await addToParty.isVisible().catch(() => false)) await addToParty.click();
    await page.getByRole('button', { name: /continue — review/i }).click();

    // FIX #3 — back on step 5, NOT thrown to step 1.
    await expect(page.getByText(/step 5 of 6/i)).toBeVisible();

    // Advance to the review step.
    await page.getByRole('button', { name: /next/i }).click();
    await expect(page.getByText(/step 6 of 6/i)).toBeVisible();

    // FIX #4 — the package survived and the added item is present.
    await expect(page.getByText('Golden Birthday Package')).toBeVisible();
    await expect(page.getByText('Corn Station')).toBeVisible();

    // FIX #2 — the available-code hint shows above the discount field.
    await expect(page.getByText(/you have code\s*WELCOME10/i)).toBeVisible();

    // FIX #3 — typed contact details survived the catalogue round-trip.
    await page.getByRole('button', { name: /back/i }).click(); // → step 5
    await page.getByRole('button', { name: /back/i }).click(); // → step 4
    await expect(page.getByPlaceholder(/first and last name|full name/i)).toHaveValue(TEST.name);
    await expect(page.getByPlaceholder(/^email/i)).toHaveValue(TEST.email);

    // Hard stop: never proceed to payment.
  });
});
