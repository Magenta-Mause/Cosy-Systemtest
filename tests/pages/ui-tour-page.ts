import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { HUMAN_CLICK_MS, UI_ACTION_TIMEOUT_MS, UI_FLOW_TIMEOUT_MS } from '@helpers/constants';

export interface TourStop {
  name: string;
  path: string;
  /** An element only this page renders, so a blank or wrong page cannot pass. */
  marker: Locator;
}

/** Every route of the app, plus the widgets that are shared between pages. */
export class UiTourPage {
  constructor(private readonly page: Page) {}

  stops(serverUuid: string): TourStop[] {
    const server = `/server/${serverUuid}`;
    // TODO(testid): settings headings and the users page have no testid.
    const heading = (name: string): Locator => this.page.getByText(name, { exact: true });
    return [
      { name: 'home', path: '/', marker: this.page.getByTestId('create-server-plot') },
      { name: 'users', path: '/users', marker: heading('Invite User') },
      { name: 'overview', path: server, marker: this.page.getByTestId('time-range-dropdown') },
      { name: 'console', path: `${server}/console`, marker: this.page.getByTestId('console-log-list') },
      { name: 'metrics', path: `${server}/metrics`, marker: this.page.locator('.recharts-surface') },
      { name: 'files', path: `${server}/files`, marker: this.page.getByRole('button', { name: 'Upload Archive' }) },
      { name: 'settings-general', path: `${server}/settings/general`, marker: heading('General Server Settings') },
      { name: 'settings-design', path: `${server}/settings/design`, marker: heading('Server Design') },
      { name: 'settings-private-dashboard', path: `${server}/settings/private-dashboard`, marker: heading('Private Dashboard Settings') },
      { name: 'settings-public-dashboard', path: `${server}/settings/public-dashboard`, marker: heading('Public Dashboard Settings') },
      { name: 'settings-rcon', path: `${server}/settings/rcon`, marker: heading('RCON Configuration') },
      { name: 'settings-metrics', path: `${server}/settings/metrics`, marker: heading('Metrics Settings') },
      { name: 'settings-webhooks', path: `${server}/settings/webhooks`, marker: heading('Webhook Settings') },
      { name: 'settings-access-management', path: `${server}/settings/access-management`, marker: this.page.getByRole('heading', { name: 'Access Management' }) },
    ];
  }

  async visit(stop: TourStop): Promise<void> {
    await this.page.goto(stop.path);
    await expect(stop.marker.filter({ visible: true }).first(), `page "${stop.name}"`).toBeVisible({
      timeout: UI_FLOW_TIMEOUT_MS,
    });
    // The page renders behind a full-screen loading overlay that fades out.
    // TODO(testid): add data-testid="loading-screen" to LoadingScreen
    await expect(this.page.getByRole('heading', { name: 'Loading...' })).toHaveCount(0, {
      timeout: UI_ACTION_TIMEOUT_MS,
    });
  }

  /** Context menu with a submenu: right-click the yard → Theme. */
  private async openThemeMenu(): Promise<void> {
    await this.page.getByTestId('create-server-plot').waitFor();
    // The bottom left corner is always empty ground. Houses and the construction plot have
    // context menus of their own, and where they stand depends on the number of servers.
    const viewport = this.page.viewportSize() ?? { width: 1280, height: 720 };
    // Hold the button as long as a person does: near the edge the menu opens under the
    // cursor, and an instant release would already select an entry.
    await this.page.mouse.click(20, viewport.height - 20, {
      button: 'right',
      delay: HUMAN_CLICK_MS,
    });
    await this.page.getByRole('menuitem', { name: 'Theme' }).click();
  }

  private themeOption(theme: 'Day' | 'Night'): Locator {
    return this.page.getByRole('menuitemradio', { name: theme });
  }

  async switchTheme(theme: 'Day' | 'Night'): Promise<void> {
    await this.openThemeMenu();
    await this.themeOption(theme).click();
    await expect(this.page.getByRole('menu')).toHaveCount(0);
  }

  async expectTheme(theme: 'Day' | 'Night'): Promise<void> {
    await this.openThemeMenu();
    await expect(this.themeOption(theme)).toBeChecked({ timeout: UI_ACTION_TIMEOUT_MS });
    // One Escape closes the submenu and its parent.
    await this.page.keyboard.press('Escape');
    await expect(this.page.getByRole('menu')).toHaveCount(0);
  }

  /** Popover inside the options banner. */
  async switchToGerman(): Promise<void> {
    await this.page.getByTestId('options-banner').click();
    await this.page.getByRole('button', { name: 'Select Language' }).click();
    await this.page.getByRole('button', { name: 'Deutsch' }).click();
  }

  async expectGerman(): Promise<void> {
    await expect(this.page.getByRole('button', { name: 'Sprache auswählen' })).toBeVisible({
      timeout: UI_ACTION_TIMEOUT_MS,
    });
  }

  private get timeRange(): Locator {
    return this.page.getByTestId('time-range-dropdown');
  }

  /** Dropdown menu. */
  async choosePresetRange(option: string): Promise<void> {
    await this.timeRange.click();
    await this.page.getByTestId(`time-range-option-${option}`).click();
    await expect(this.page.getByRole('menu')).toHaveCount(0);
  }

  /** Dropdown menu → dialog → calendar, with today as a one-day range. */
  async chooseTodayAsCustomRange(): Promise<void> {
    await this.timeRange.click();
    await this.page.getByTestId('time-range-option-custom').click();
    const dialog = this.page.getByRole('dialog', { name: 'Select Date Range' });
    await dialog.getByRole('button', { name: /^Today, / }).click();
    await dialog.getByTestId('date-picker-apply').click();
    await expect(dialog).toBeHidden({ timeout: UI_ACTION_TIMEOUT_MS });
  }

  async expectTimeRange(label: RegExp): Promise<void> {
    await expect(this.timeRange).toHaveText(label, { timeout: UI_ACTION_TIMEOUT_MS });
  }
}
