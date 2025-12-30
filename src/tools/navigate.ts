/**
 * Navigate tool - Navigation actions within browser
 */

import { z } from "zod";
import type { ToolResult } from "../types.js";
import { getPage, navigateTo } from "../browser/manager.js";
import { formatErrorResponse } from "../utils/errors.js";

/**
 * Navigate tool parameter schema
 */
export const navigateSchema = {
  browserId: z.string().describe("Browser ID from a previous browse operation"),
  pageId: z.string().describe("Page ID from a previous browse operation"),
  action: z
    .enum(["goto", "back", "forward", "reload"])
    .describe("Navigation action to perform"),
  url: z.string().optional().describe("URL for goto action"),
  waitUntil: z
    .enum(["load", "domcontentloaded", "networkidle"])
    .optional()
    .describe("When to consider navigation complete"),
  timeout: z.number().optional().describe("Maximum time to wait (milliseconds)"),
};

/**
 * Navigate tool implementation
 */
export async function navigate(params: {
  browserId: string;
  pageId: string;
  action: "goto" | "back" | "forward" | "reload";
  url?: string;
  waitUntil?: "load" | "domcontentloaded" | "networkidle";
  timeout?: number;
}): Promise<ToolResult> {
  try {
    const page = getPage(params.browserId, params.pageId);
    let actionResult = "";

    switch (params.action) {
      case "goto":
        if (!params.url) {
          throw new Error("URL is required for goto action");
        }
        await navigateTo(params.browserId, params.pageId, params.url, {
          waitUntil: params.waitUntil,
          timeout: params.timeout,
        });
        actionResult = `Navigated to: ${params.url}`;
        break;

      case "back":
        await page.goBack({
          waitUntil: params.waitUntil,
          timeout: params.timeout,
        });
        actionResult = "Navigated back";
        break;

      case "forward":
        await page.goForward({
          waitUntil: params.waitUntil,
          timeout: params.timeout,
        });
        actionResult = "Navigated forward";
        break;

      case "reload":
        await page.reload({
          waitUntil: params.waitUntil,
          timeout: params.timeout,
        });
        actionResult = "Page reloaded";
        break;
    }

    // Get current page info
    const currentUrl = page.url();
    const title = await page.title();

    return {
      content: [
        {
          type: "text",
          text: `${actionResult}

Current URL: ${currentUrl}
Page Title: ${title}`,
        },
      ],
    };
  } catch (error) {
    return {
      content: [
        {
          type: "text",
          text: `Failed to navigate: ${formatErrorResponse(error)}`,
        },
      ],
      isError: true,
    };
  }
}
