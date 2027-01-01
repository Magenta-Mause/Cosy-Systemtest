import { expect, runsOnlyWithInstall, test } from '@fixtures/index';
import { REFRESH_COOKIE_NAME, resolveBaseURL, USERS_API_PATH, WS_MESSAGE_TIMEOUT_MS } from '@helpers/constants';
import { HomePage, LoginPage } from '@pages/index';

/**
 * Feature: token-transport — how the credentials travel. The identity token is accepted
 * only in the `Authorization` header (a token in a URL ends up in proxy logs), except
 * for the WebSocket handshake, which cannot send headers. The refresh cookie is
 * HttpOnly, and `Secure` exactly when Cosy is served over HTTPS.
 *
 * Unlike the other specs this one asserts on HTTP responses: the guarantee is about
 * requests the UI never sends, so the UI cannot prove it. The token is still taken from
 * a real browser login.
 */
test.describe('@extended token-transport', () => {
  runsOnlyWithInstall();

  test('tokens travel only in the header and in a protected cookie', async ({ page, adminCreds }) => {
    const login = new LoginPage(page);

    // STOMP answers CONNECTED only after the handshake was accepted. Listen from the moment
    // the socket opens, because the answer arrives within milliseconds.
    const liveConnection = new Promise<void>((resolve) => {
      page.on('websocket', (ws) => {
        if (!ws.url().includes('authToken=')) return;
        ws.on('framereceived', (frame) => {
          if (String(frame.payload).includes('CONNECTED')) resolve();
        });
      });
    });
    const authorized = page.waitForRequest((r) => !!r.headers().authorization);
    await test.step('Given: a browser login', async () => {
      await login.navigate();
      await login.login(adminCreds.username, adminCreds.password);
    });
    const authorization = (await authorized).headers().authorization;
    const token = authorization.replace(/^Bearer /, '');

    await test.step('Then: the live connection accepts the token from its URL', async () => {
      await expect(
        Promise.race([
          liveConnection.then(() => 'connected'),
          page.waitForTimeout(WS_MESSAGE_TIMEOUT_MS).then(() => 'no live connection'),
        ]),
      ).resolves.toBe('connected');
    });

    await test.step('Then: the API accepts the token in the header but not in the URL', async () => {
      const viaHeader = await page.request.get(USERS_API_PATH, { headers: { authorization } });
      expect(viaHeader.status()).toBe(200);
      const viaUrl = await page.request.get(USERS_API_PATH, { params: { authToken: token } });
      expect(viaUrl.status()).toBe(401);
    });

    await test.step('Then: the refresh cookie is HttpOnly, and Secure exactly with HTTPS', async () => {
      const cookie = (await page.context().cookies(new URL('/api/auth/token', resolveBaseURL()).href))
        .find((c) => c.name === REFRESH_COOKIE_NAME);
      // Only the flags, so that a failure does not print the cookie's value.
      const flags = cookie && {
        httpOnly: cookie.httpOnly,
        sameSite: cookie.sameSite,
        secure: cookie.secure,
      };
      expect(flags).toEqual({
        httpOnly: true,
        sameSite: 'Strict',
        secure: resolveBaseURL().startsWith('https:'),
      });
    });

    await test.step('Then: the cookie keeps the session across a reload, and logout clears it', async () => {
      const home = new HomePage(page);
      await page.reload();
      await home.expectAuthenticated();
      await home.logout();
      await page.reload();
      await home.expectLoggedOut();
    });
  });
});
