import { expect, runsOnlyWithInstall, test } from '@fixtures/index';
import { PageHealth } from '@helpers/page-health';
import { UiTourPage } from '@pages/index';

/**
 * Feature: ui-smoke — every page renders, and the shared widgets (context menu,
 * popover, dropdown, dialog, calendar) work, without a single uncaught exception,
 * `console.error` or HTTP 5xx. Meant as the safety net for dependency updates, which
 * tend to break pages that no feature spec happens to open.
 *
 * A screenshot of every page is attached to the report, to compare two builds by eye.
 */
test.describe('@extended ui-smoke', () => {
  runsOnlyWithInstall();

  test.describe.configure({ timeout: 360_000 });

  test('every page renders without errors', async ({
    loggedInPage: page,
    apiClient,
    sharedServer,
  }, testInfo) => {
    const health = new PageHealth(page);
    const tour = new UiTourPage(page);

    await test.step('Given: a running server with a metric layout', async () => {
      await apiClient.ensureRunning(sharedServer.uuid);
      await apiClient.setMetricLayout(sharedServer.uuid, [
        { size: 'MEDIUM', metric_type: 'CPU_PERCENT' },
        { size: 'MEDIUM', metric_type: 'MEMORY_PERCENT' },
      ]);
    });

    for (const stop of tour.stops(sharedServer.uuid)) {
      await test.step(`When: opening "${stop.name}", Then: it renders without errors`, async () => {
        await tour.visit(stop);
        const path = testInfo.outputPath(`${stop.name}.png`);
        await page.screenshot({ path });
        await testInfo.attach(stop.name, { path, contentType: 'image/png' });
        expect.soft(health.takeProblems(), `problems on "${stop.name}"`).toEqual([]);
      });
    }
  });

  test('menus, dialogs and the calendar work', async ({
    loggedInPage: page,
    apiClient,
    sharedServer,
  }) => {
    const health = new PageHealth(page);
    const tour = new UiTourPage(page);

    await test.step('When: switching the theme in the context menu, Then: it applies', async () => {
      await tour.switchTheme('Night');
      await tour.expectTheme('Night');
      await tour.switchTheme('Day');
      await tour.expectTheme('Day');
    });

    await test.step('When: picking time ranges, Then: the selector shows them', async () => {
      await apiClient.ensureRunning(sharedServer.uuid);
      await page.goto(`/server/${sharedServer.uuid}/metrics`);
      await tour.choosePresetRange('7-day');
      await tour.expectTimeRange(/7/);
      await tour.chooseTodayAsCustomRange();
      await tour.expectTimeRange(/\w{3} \d{2}, \d{4} - \w{3} \d{2}, \d{4}/);
    });

    await test.step('When: switching the language, Then: the UI is German', async () => {
      await page.goto('/');
      await tour.switchToGerman();
      await tour.expectGerman();
    });

    expect(health.takeProblems()).toEqual([]);
  });
});
