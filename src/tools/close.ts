/**
 * Close tool - Close browser and cleanup resources
 */

import { z } from "zod";
import type { ToolResult } from "../types.js";
import { closeBrowser, getBrowserInfo, getActiveBrowserIds } from "../browser/manager.js";
import { formatErrorResponse } from "../utils/errors.js";

/**
 * Close tool parameter schema
 */
export const closeSchema = {
  browserId: z.string().describe("Browser ID to close"),
  cleanupWorkingDir: z
    .boolean()
    .default(true)
    .describe("Remove temporary working directory"),
};

/**
 * Close tool implementation
 */
export async function close(params: {
  browserId: string;
  cleanupWorkingDir: boolean;
}): Promise<ToolResult> {
  try {
    // Get browser info before closing
    let browserInfo;
    try {
      browserInfo = getBrowserInfo(params.browserId);
    } catch {
      return {
        content: [
          {
            type: "text",
            text: `Browser ${params.browserId} not found or already closed`,
          },
        ],
      };
    }

    // Close the browser
    await closeBrowser(params.browserId, params.cleanupWorkingDir);

    // Get remaining browsers
    const remainingBrowsers = getActiveBrowserIds();

    return {
      content: [
        {
          type: "text",
          text: `Successfully closed browser: ${params.browserId}
Pages closed: ${browserInfo.pageCount}
Working directory ${params.cleanupWorkingDir ? "cleaned up" : "preserved"}: ${browserInfo.workingDir || "N/A"}
Session data ${browserInfo.hasSession ? (params.cleanupWorkingDir ? "cleaned up" : "preserved") : "N/A"}
Remaining active browsers: ${remainingBrowsers.length}`,
        },
      ],
    };
  } catch (error) {
    return {
      content: [
        {
          type: "text",
          text: `Failed to close browser: ${formatErrorResponse(error)}`,
        },
      ],
      isError: true,
    };
  }
}

/**
 * List tool parameter schema (bonus tool)
 */
export const listSchema = {};

/**
 * List all active browsers
 */
export async function listBrowsers(): Promise<ToolResult> {
  try {
    const browserIds = getActiveBrowserIds();

    if (browserIds.length === 0) {
      return {
        content: [
          {
            type: "text",
            text: "No active browsers",
          },
        ],
      };
    }

    const browserInfos = browserIds.map((id) => {
      const info = getBrowserInfo(id);
      return `- ${id}
  Pages: ${info.pageCount}
  Has Session: ${info.hasSession}
  Working Dir: ${info.workingDir || "N/A"}`;
    });

    return {
      content: [
        {
          type: "text",
          text: `Active browsers (${browserIds.length}):

${browserInfos.join("\n\n")}`,
        },
      ],
    };
  } catch (error) {
    return {
      content: [
        {
          type: "text",
          text: `Failed to list browsers: ${formatErrorResponse(error)}`,
        },
      ],
      isError: true,
    };
  }
}
