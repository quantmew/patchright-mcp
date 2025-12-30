/**
 * Interact tool - Perform page interactions
 */

import { z } from "zod";
import * as path from "path";
import * as os from "os";
import type { ToolResult } from "../types.js";
import { getPage } from "../browser/manager.js";
import { formatErrorResponse } from "../utils/errors.js";

const TEMP_DIR = path.join(os.tmpdir(), "patchright-mcp");

/**
 * Interact tool parameter schema
 */
export const interactSchema = {
  browserId: z.string().describe("Browser ID from a previous browse operation"),
  pageId: z.string().describe("Page ID from a previous browse operation"),
  action: z
    .enum(["click", "fill", "select", "scroll", "hover", "press", "wait"])
    .describe("The type of interaction to perform"),
  selector: z.string().optional().describe("CSS selector for the element to interact with"),
  value: z.string().optional().describe("Value for fill/select/press actions"),
  options: z
    .object({
      delay: z.number().optional().describe("Delay between key presses (for fill)"),
      timeout: z.number().optional().describe("Timeout for waiting for element"),
      button: z.enum(["left", "right", "middle"]).optional().describe("Mouse button for click"),
      clickCount: z.number().optional().describe("Number of clicks"),
      position: z
        .object({
          x: z.number(),
          y: z.number(),
        })
        .optional()
        .describe("Position to scroll to"),
    })
    .optional(),
};

/**
 * Interact tool implementation
 */
export async function interact(params: {
  browserId: string;
  pageId: string;
  action: "click" | "fill" | "select" | "scroll" | "hover" | "press" | "wait";
  selector?: string;
  value?: string;
  options?: {
    delay?: number;
    timeout?: number;
    button?: "left" | "right" | "middle";
    clickCount?: number;
    position?: { x: number; y: number };
  };
}): Promise<ToolResult> {
  try {
    const page = getPage(params.browserId, params.pageId);
    let actionResult = "";

    switch (params.action) {
      case "click":
        if (!params.selector) {
          throw new Error("Selector is required for click action");
        }
        await page.click(params.selector, {
          button: params.options?.button,
          clickCount: params.options?.clickCount,
          timeout: params.options?.timeout,
        });
        actionResult = `Clicked on element: ${params.selector}`;
        break;

      case "fill":
        if (!params.selector) {
          throw new Error("Selector is required for fill action");
        }
        if (params.value === undefined) {
          throw new Error("Value is required for fill action");
        }
        await page.fill(params.selector, params.value, {
          timeout: params.options?.timeout,
        });
        actionResult = `Filled element ${params.selector} with value: ${params.value}`;
        break;

      case "select":
        if (!params.selector) {
          throw new Error("Selector is required for select action");
        }
        if (!params.value) {
          throw new Error("Value is required for select action");
        }
        await page.selectOption(params.selector, params.value, {
          timeout: params.options?.timeout,
        });
        actionResult = `Selected option ${params.value} in element: ${params.selector}`;
        break;

      case "scroll":
        if (params.options?.position) {
          await page.evaluate(
            `window.scrollTo(${params.options.position.x}, ${params.options.position.y})`
          );
          actionResult = `Scrolled to position (${params.options.position.x}, ${params.options.position.y})`;
        } else if (params.selector) {
          await page.locator(params.selector).scrollIntoViewIfNeeded();
          actionResult = `Scrolled element ${params.selector} into view`;
        } else {
          // Scroll down by default
          await page.evaluate("window.scrollBy(0, 500)");
          actionResult = "Scrolled down 500 pixels";
        }
        break;

      case "hover":
        if (!params.selector) {
          throw new Error("Selector is required for hover action");
        }
        await page.hover(params.selector, {
          timeout: params.options?.timeout,
        });
        actionResult = `Hovered over element: ${params.selector}`;
        break;

      case "press":
        if (!params.value) {
          throw new Error("Value (key) is required for press action");
        }
        if (params.selector) {
          await page.locator(params.selector).press(params.value);
          actionResult = `Pressed key ${params.value} on element: ${params.selector}`;
        } else {
          await page.keyboard.press(params.value);
          actionResult = `Pressed key: ${params.value}`;
        }
        break;

      case "wait":
        const waitTime = params.value ? parseInt(params.value, 10) : 1000;
        await page.waitForTimeout(waitTime);
        actionResult = `Waited for ${waitTime}ms`;
        break;
    }

    // Wait a moment for any results of the interaction
    await page.waitForTimeout(500);

    // Take a screenshot
    const screenshotPath = path.join(TEMP_DIR, `screenshot-${params.pageId}-${Date.now()}.png`);
    await page.screenshot({ path: screenshotPath });

    // Get current URL
    const currentUrl = page.url();

    return {
      content: [
        {
          type: "text",
          text: `Successfully performed action.

${actionResult}

Current URL: ${currentUrl}

Screenshot saved to: ${screenshotPath}`,
        },
      ],
    };
  } catch (error) {
    return {
      content: [
        {
          type: "text",
          text: `Failed to interact with page: ${formatErrorResponse(error)}`,
        },
      ],
      isError: true,
    };
  }
}
