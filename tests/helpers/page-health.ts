import type { Page } from '@playwright/test';

/**
 * Collects what a user would experience as "the page is broken" even when the element
 * a test looks for happens to render: uncaught exceptions, `console.error` output and
 * HTTP 5xx responses. Start it BEFORE the first navigation.
 *
 * "Failed to load resource" console lines are ignored: Chrome logs them for every 4xx,
 * including the expected 401 of an anonymous visitor's token refresh. Real server
 * errors are still caught through the response status.
 */
export class PageHealth {
  private readonly found: string[] = [];

  constructor(page: Page) {
    page.on('pageerror', (error) => this.found.push(`uncaught: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      if (message.text().startsWith('Failed to load resource')) return;
      // Tokens must not end up in a published report.
      const text = message.text().replace(/authToken=[^&\s']+/g, 'authToken=<redacted>');
      this.found.push(`console.error: ${text}`);
    });
    page.on('response', (response) => {
      if (response.status() >= 500) {
        // Without the query string: it can carry a token.
        const url = new URL(response.url());
        this.found.push(`HTTP ${response.status()}: ${url.pathname}`);
      }
    });
  }

  /** Everything collected since the last call. */
  takeProblems(): string[] {
    return this.found.splice(0);
  }
}
