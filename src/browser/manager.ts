/**
 * Browser manager - handles browser instance lifecycle
 */

import { chromium, Browser, Page, BrowserContext } from "patchright";
import { randomUUID } from "crypto";
import type { BrowserInstance, BrowserType, SessionConfig } from "../types.js";
import {
  prepareSession,
  applySession,
  destroySession,
  injectLocalStorage,
  type PreparedSession,
} from "./session.js";
import {
  BrowserInstanceNotFoundError,
  PageNotFoundError,
} from "../utils/errors.js";

// Global browser instance storage
const browserInstances = new Map<string, BrowserInstance>();

// Session data associated with browser instances
const browserSessions = new Map<string, PreparedSession>();

/**
 * Launch a new browser with optional session inheritance
 */
export async function launchBrowser(options: {
  headless?: boolean;
  userDataDir?: string;
  browserType?: BrowserType;
  profile?: string;
  inheritSession?: boolean;
  inheritCookies?: boolean;
  inheritLocalStorage?: boolean;
  inheritIndexedDB?: boolean;
  inheritSessionStorage?: boolean;
}): Promise<{
  browserId: string;
  pageId: string;
  session?: PreparedSession;
}> {
  const browserId = randomUUID();
  const pageId = randomUUID();

  // Prepare session if inheriting from another browser
  let session: PreparedSession | undefined;

  if (options.inheritSession !== false && options.userDataDir) {
    try {
      session = await prepareSession(
        options.userDataDir,
        options.browserType || "chrome",
        options.profile || "Default",
        {
          inheritCookies: options.inheritCookies,
          inheritLocalStorage: options.inheritLocalStorage,
          inheritIndexedDB: options.inheritIndexedDB,
          inheritSessionStorage: options.inheritSessionStorage,
        }
      );
      console.error(
        `Session prepared: ${session.result.cookies.decrypted.length} cookies, ${session.result.localStorage.total} localStorage entries`
      );
    } catch (error) {
      console.error(
        `Failed to prepare session: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  // Launch browser with stealth settings
  const browser = await chromium.launch({
    headless: options.headless ?? false,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-accelerated-2d-canvas",
      "--no-first-run",
      "--no-zygote",
      "--disable-gpu",
    ],
  });

  // Create context with stealth settings
  const context = await browser.newContext({
    viewport: null, // Avoid detection by not using default viewport
  });

  // Inject cookies into context if we have session data
  if (session) {
    try {
      const cookiesInjected = await injectCookiesIntoContext(
        context,
        session.result.cookies.decrypted
      );
      console.error(`Injected ${cookiesInjected} cookies into browser context`);
    } catch (error) {
      console.error(
        `Failed to inject cookies: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  // Create initial page
  const page = await context.newPage();

  // Store browser instance
  browserInstances.set(browserId, {
    browser,
    context,
    pages: new Map([[pageId, page]]),
    workingDir: session?.workingDir || "",
    sessionConfig: session?.config,
  });

  // Store session for later use
  if (session) {
    browserSessions.set(browserId, session);
  }

  return { browserId, pageId, session };
}

/**
 * Inject cookies into a browser context
 */
async function injectCookiesIntoContext(
  context: BrowserContext,
  cookies: Array<{
    name: string;
    value: string;
    domain: string;
    path: string;
    expires: number;
    httpOnly: boolean;
    secure: boolean;
    sameSite: "Strict" | "Lax" | "None";
  }>
): Promise<number> {
  if (cookies.length === 0) {
    return 0;
  }

  // Filter and validate cookies
  const validCookies = cookies
    .filter((cookie) => {
      // Must have name and domain
      if (!cookie.name || !cookie.domain) {
        return false;
      }
      // Name and value must not contain invalid characters
      if (cookie.name.includes(";") || cookie.name.includes("=")) {
        return false;
      }
      // Expires should be valid
      if (cookie.expires < 0) {
        return false;
      }
      // Value should be a string
      if (typeof cookie.value !== "string") {
        return false;
      }
      return true;
    })
    .map((cookie) => ({
      name: cookie.name,
      value: cookie.value || "",
      domain: cookie.domain,
      path: cookie.path || "/",
      expires: cookie.expires > 0 ? cookie.expires : undefined,
      httpOnly: cookie.httpOnly,
      secure: cookie.secure,
      sameSite: cookie.sameSite,
    }));

  if (validCookies.length > 0) {
    // Inject cookies in batches to avoid overwhelming the browser
    const batchSize = 100;
    let injected = 0;

    for (let i = 0; i < validCookies.length; i += batchSize) {
      const batch = validCookies.slice(i, i + batchSize);
      try {
        await context.addCookies(batch);
        injected += batch.length;
      } catch (error) {
        // Try injecting one by one if batch fails
        for (const cookie of batch) {
          try {
            await context.addCookies([cookie]);
            injected++;
          } catch {
            // Skip invalid cookies
          }
        }
      }
    }

    return injected;
  }

  return 0;
}

/**
 * Get a browser instance by ID
 */
export function getBrowserInstance(browserId: string): BrowserInstance {
  const instance = browserInstances.get(browserId);
  if (!instance) {
    throw new BrowserInstanceNotFoundError(browserId);
  }
  return instance;
}

/**
 * Get a page from a browser instance
 */
export function getPage(browserId: string, pageId: string): Page {
  const instance = getBrowserInstance(browserId);
  const page = instance.pages.get(pageId);
  if (!page) {
    throw new PageNotFoundError(pageId);
  }
  return page;
}

/**
 * Navigate a page to a URL
 */
export async function navigateTo(
  browserId: string,
  pageId: string,
  url: string,
  options?: {
    waitUntil?: "load" | "domcontentloaded" | "networkidle";
    timeout?: number;
  }
): Promise<void> {
  const page = getPage(browserId, pageId);
  await page.goto(url, options);

  // Inject LocalStorage after navigation if we have session data
  const session = browserSessions.get(browserId);
  if (session && session.result.localStorage.entries.length > 0) {
    try {
      const url = new URL(page.url());
      await injectLocalStorage(page, session.result.localStorage.entries, url.origin);
    } catch (error) {
      // Ignore LocalStorage injection errors
    }
  }
}

/**
 * Create a new page in an existing browser
 */
export async function createPage(
  browserId: string,
  url?: string
): Promise<{ pageId: string }> {
  const instance = getBrowserInstance(browserId);
  const pageId = randomUUID();

  const page = await instance.context.newPage();

  if (url) {
    await page.goto(url);

    // Inject LocalStorage after navigation
    const session = browserSessions.get(browserId);
    if (session && session.result.localStorage.entries.length > 0) {
      try {
        const pageUrl = new URL(page.url());
        await injectLocalStorage(page, session.result.localStorage.entries, pageUrl.origin);
      } catch {
        // Ignore errors
      }
    }
  }

  instance.pages.set(pageId, page);

  return { pageId };
}

/**
 * Close a specific page
 */
export async function closePage(browserId: string, pageId: string): Promise<void> {
  const instance = getBrowserInstance(browserId);
  const page = instance.pages.get(pageId);

  if (page) {
    await page.close();
    instance.pages.delete(pageId);
  }
}

/**
 * Close a browser and clean up resources
 */
export async function closeBrowser(
  browserId: string,
  cleanupSession: boolean = true
): Promise<void> {
  const instance = browserInstances.get(browserId);

  if (instance) {
    // Close the browser
    await instance.browser.close();

    // Clean up session data
    if (cleanupSession) {
      const session = browserSessions.get(browserId);
      if (session) {
        await destroySession(session);
        browserSessions.delete(browserId);
      }
    }

    // Remove from instances
    browserInstances.delete(browserId);
  }
}

/**
 * Get all active browser IDs
 */
export function getActiveBrowserIds(): string[] {
  return Array.from(browserInstances.keys());
}

/**
 * Get browser info
 */
export function getBrowserInfo(browserId: string): {
  pageCount: number;
  workingDir: string;
  hasSession: boolean;
} {
  const instance = getBrowserInstance(browserId);
  const session = browserSessions.get(browserId);

  return {
    pageCount: instance.pages.size,
    workingDir: instance.workingDir,
    hasSession: !!session,
  };
}

/**
 * Close all browsers and clean up
 */
export async function closeAllBrowsers(): Promise<void> {
  const browserIds = getActiveBrowserIds();

  for (const browserId of browserIds) {
    try {
      await closeBrowser(browserId, true);
    } catch (error) {
      console.error(
        `Failed to close browser ${browserId}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }
}
