/**
 * Session manager - handles session state initialization and injection
 */

import type { BrowserContext, Page } from "patchright";
import type { BrowserType, SessionConfig, DecryptedCookie, LocalStorageEntry } from "../types.js";
import {
  copySessionData,
  cleanupSession,
  createSessionConfig,
  generateLocalStorageInjectionScript,
  type SessionCopyResult,
} from "../storage/session-copier.js";
import { toPlaywrightCookies } from "../crypto/decryptor.js";
import { getDefaultUserDataDir, createWorkingDir } from "../utils/paths.js";

/**
 * Session state ready for injection
 */
export interface PreparedSession {
  config: SessionConfig;
  result: SessionCopyResult;
  workingDir: string;
}

/**
 * Prepare a session by copying data from source browser
 */
export async function prepareSession(
  userDataDir: string | undefined,
  browserType: BrowserType,
  profile: string = "Default",
  options: {
    inheritCookies?: boolean;
    inheritLocalStorage?: boolean;
    inheritIndexedDB?: boolean;
    inheritSessionStorage?: boolean;
  } = {}
): Promise<PreparedSession> {
  // Use provided userDataDir or get default
  const sourceDir = userDataDir || getDefaultUserDataDir(browserType);

  // Create working directory
  const workingDir = await createWorkingDir("patchright-mcp");

  // Create session config
  const config = createSessionConfig(sourceDir, browserType, {
    workingDir,
    profile,
    inheritCookies: options.inheritCookies ?? true,
    inheritLocalStorage: options.inheritLocalStorage ?? true,
    inheritIndexedDB: options.inheritIndexedDB ?? true,
    inheritSessionStorage: options.inheritSessionStorage ?? true,
  });

  // Copy session data
  const result = await copySessionData(config);

  return {
    config,
    result,
    workingDir,
  };
}

/**
 * Inject cookies into a browser context
 */
export async function injectCookies(
  context: BrowserContext,
  cookies: DecryptedCookie[]
): Promise<number> {
  if (cookies.length === 0) {
    return 0;
  }

  try {
    const playwrightCookies = toPlaywrightCookies(cookies);

    // Filter out invalid cookies
    const validCookies = playwrightCookies.filter((cookie) => {
      // Cookie must have name and domain
      if (!cookie.name || !cookie.domain) {
        return false;
      }
      // Expires should be a valid number (0 = session cookie is okay)
      if (cookie.expires < 0) {
        return false;
      }
      return true;
    });

    if (validCookies.length > 0) {
      await context.addCookies(validCookies);
    }

    return validCookies.length;
  } catch (error) {
    console.error(
      `Failed to inject cookies: ${error instanceof Error ? error.message : String(error)}`
    );
    return 0;
  }
}

/**
 * Inject LocalStorage into a page
 */
export async function injectLocalStorage(
  page: Page,
  entries: LocalStorageEntry[],
  targetOrigin?: string
): Promise<number> {
  if (entries.length === 0) {
    return 0;
  }

  try {
    const script = generateLocalStorageInjectionScript(entries, targetOrigin);

    if (script) {
      await page.evaluate(script);
    }

    return entries.length;
  } catch (error) {
    console.error(
      `Failed to inject LocalStorage: ${error instanceof Error ? error.message : String(error)}`
    );
    return 0;
  }
}

/**
 * Apply session state to a browser context and page
 */
export async function applySession(
  context: BrowserContext,
  page: Page,
  session: PreparedSession
): Promise<{
  cookiesInjected: number;
  localStorageInjected: number;
}> {
  // Inject cookies into context
  const cookiesInjected = await injectCookies(context, session.result.cookies.decrypted);

  // Get current page URL to determine which LocalStorage entries to inject
  const currentUrl = page.url();
  let targetOrigin: string | undefined;

  try {
    const url = new URL(currentUrl);
    targetOrigin = url.origin;
  } catch {
    // URL might not be valid yet (about:blank)
  }

  // Inject LocalStorage if we have a valid origin
  let localStorageInjected = 0;
  if (targetOrigin && targetOrigin !== "about:blank") {
    localStorageInjected = await injectLocalStorage(
      page,
      session.result.localStorage.entries,
      targetOrigin
    );
  }

  return {
    cookiesInjected,
    localStorageInjected,
  };
}

/**
 * Cleanup a prepared session
 */
export async function destroySession(session: PreparedSession): Promise<void> {
  await cleanupSession(session.workingDir);
}

/**
 * Get session statistics
 */
export function getSessionStats(session: PreparedSession): {
  cookies: number;
  localStorage: number;
  indexedDBDatabases: number;
  sessionStorage: number;
} {
  return {
    cookies: session.result.cookies.decrypted.length,
    localStorage: session.result.localStorage.total,
    indexedDBDatabases: session.result.indexedDB.databases.length,
    sessionStorage: session.result.sessionStorage.entryCount,
  };
}
