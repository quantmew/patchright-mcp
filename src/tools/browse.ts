/**
 * Browse tool - Launch browser and navigate to URL
 */

import { z } from "zod";
import * as path from "path";
import * as fs from "fs/promises";
import * as os from "os";
import type { ToolResult, BrowserType } from "../types.js";
import { launchBrowser, navigateTo, getPage } from "../browser/manager.js";
import { formatErrorResponse } from "../utils/errors.js";

// Temp directory for screenshots
const TEMP_DIR = path.join(os.tmpdir(), "patchright-mcp");

// Ensure temp directory exists
(async () => {
  try {
    await fs.mkdir(TEMP_DIR, { recursive: true });
  } catch {
    // Ignore
  }
})();

/**
 * Browse tool parameter schema
 */
export const browseSchema = {
  url: z.string().url().describe("The URL to navigate to"),
  headless: z.boolean().default(false).describe("Run browser in headless mode"),
  waitFor: z.number().default(1000).describe("Wait time after page load (milliseconds)"),
  userDataDir: z
    .string()
    .optional()
    .describe("Source browser User Data Directory path for session inheritance"),
  browser: z
    .enum(["chrome", "edge", "chromium"])
    .default("chrome")
    .describe("Source browser type for session inheritance"),
  profile: z.string().default("Default").describe("Browser profile name"),
  inheritSession: z
    .boolean()
    .default(true)
    .describe("Whether to inherit cookies/localStorage from source browser"),
};

/**
 * Browse tool implementation
 */
export async function browse(params: {
  url: string;
  headless: boolean;
  waitFor: number;
  userDataDir?: string;
  browser: BrowserType;
  profile: string;
  inheritSession: boolean;
}): Promise<ToolResult> {
  try {
    // Launch browser with session inheritance
    const { browserId, pageId, session } = await launchBrowser({
      headless: params.headless,
      userDataDir: params.userDataDir,
      browserType: params.browser,
      profile: params.profile,
      inheritSession: params.inheritSession,
    });

    // Navigate to URL
    const page = getPage(browserId, pageId);
    await page.goto(params.url);
    await page.waitForTimeout(params.waitFor);

    // Get page title
    const title = await page.title();

    // Extract visible text
    const visibleText = (await page.evaluate(`
      Array.from(document.querySelectorAll('body, body *'))
        .filter(element => {
          const style = window.getComputedStyle(element);
          return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
        })
        .map(element => element.textContent)
        .filter(text => text && text.trim().length > 0)
        .join('\\n')
    `)) as string;

    // Take screenshot
    const screenshotPath = path.join(TEMP_DIR, `screenshot-${pageId}.png`);
    await page.screenshot({ path: screenshotPath });

    // Build session info
    let sessionInfo = "";
    if (session) {
      sessionInfo = `\nSession Inherited:
- Cookies: ${session.result.cookies.decrypted.length}
- LocalStorage entries: ${session.result.localStorage.total}
- IndexedDB databases: ${session.result.indexedDB.databases.length}
- SessionStorage entries: ${session.result.sessionStorage.entryCount}`;
    }

    return {
      content: [
        {
          type: "text",
          text: `Successfully browsed to: ${params.url}

Page Title: ${title}

Visible Text Preview:
${visibleText.substring(0, 1500)}${visibleText.length > 1500 ? "..." : ""}
${sessionInfo}
Browser ID: ${browserId}
Page ID: ${pageId}
Screenshot saved to: ${screenshotPath}`,
        },
      ],
    };
  } catch (error) {
    return {
      content: [
        {
          type: "text",
          text: `Failed to browse: ${formatErrorResponse(error)}`,
        },
      ],
      isError: true,
    };
  }
}
