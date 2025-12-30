/**
 * Extract tool - Get content from page
 */

import { z } from "zod";
import * as path from "path";
import * as os from "os";
import type { ToolResult } from "../types.js";
import { getPage, getBrowserInstance } from "../browser/manager.js";
import { formatErrorResponse } from "../utils/errors.js";

const TEMP_DIR = path.join(os.tmpdir(), "patchright-mcp");

/**
 * Extract tool parameter schema
 */
export const extractSchema = {
  browserId: z.string().describe("Browser ID from a previous browse operation"),
  pageId: z.string().describe("Page ID from a previous browse operation"),
  type: z
    .enum(["text", "html", "screenshot", "cookies", "localStorage", "elements"])
    .describe("Type of content to extract"),
  selector: z.string().optional().describe("CSS selector for element-specific extraction"),
  options: z
    .object({
      fullPage: z.boolean().optional().describe("Full page screenshot"),
      format: z.enum(["png", "jpeg"]).optional().describe("Screenshot format"),
    })
    .optional(),
};

/**
 * Extract tool implementation
 */
export async function extract(params: {
  browserId: string;
  pageId: string;
  type: "text" | "html" | "screenshot" | "cookies" | "localStorage" | "elements";
  selector?: string;
  options?: {
    fullPage?: boolean;
    format?: "png" | "jpeg";
  };
}): Promise<ToolResult> {
  try {
    const page = getPage(params.browserId, params.pageId);
    const instance = getBrowserInstance(params.browserId);
    let extractedContent = "";
    let screenshotPath = "";

    switch (params.type) {
      case "text":
        if (params.selector) {
          // Extract text from specific element
          extractedContent = await page.locator(params.selector).textContent() || "";
        } else {
          // Get all visible text
          extractedContent = (await page.evaluate(`
            Array.from(document.querySelectorAll('body, body *'))
              .filter(element => {
                const style = window.getComputedStyle(element);
                return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
              })
              .map(element => element.textContent)
              .filter(text => text && text.trim().length > 0)
              .join('\\n')
          `)) as string;
        }
        break;

      case "html":
        if (params.selector) {
          // Get HTML of specific element
          extractedContent = await page.locator(params.selector).innerHTML();
        } else {
          // Get full page HTML
          extractedContent = await page.content();
        }
        break;

      case "screenshot":
        screenshotPath = path.join(
          TEMP_DIR,
          `screenshot-${params.pageId}-${Date.now()}.${params.options?.format || "png"}`
        );
        await page.screenshot({
          path: screenshotPath,
          fullPage: params.options?.fullPage,
          type: params.options?.format,
        });
        extractedContent = `Screenshot saved to: ${screenshotPath}`;
        break;

      case "cookies":
        const cookies = await instance.context.cookies();
        extractedContent = JSON.stringify(
          cookies.map((c) => ({
            name: c.name,
            domain: c.domain,
            path: c.path,
            value: c.value.substring(0, 50) + (c.value.length > 50 ? "..." : ""),
            expires: c.expires,
            httpOnly: c.httpOnly,
            secure: c.secure,
            sameSite: c.sameSite,
          })),
          null,
          2
        );
        break;

      case "localStorage":
        const localStorageData = await page.evaluate(`
          (function() {
            const items = {};
            for (let i = 0; i < localStorage.length; i++) {
              const key = localStorage.key(i);
              if (key) {
                const value = localStorage.getItem(key) || "";
                items[key] = value.substring(0, 100) + (value.length > 100 ? "..." : "");
              }
            }
            return items;
          })()
        `) as Record<string, string>;
        extractedContent = JSON.stringify(localStorageData, null, 2);
        break;

      case "elements":
        if (!params.selector) {
          throw new Error("Selector is required for elements extraction");
        }
        const elements = await page.locator(params.selector).all();
        const elementInfo = await Promise.all(
          elements.map(async (el, index) => {
            const tagName = await el.evaluate((e) => e.tagName.toLowerCase());
            const text = (await el.textContent())?.substring(0, 100) || "";
            const attributes = await el.evaluate((e) => {
              const attrs: Record<string, string> = {};
              for (const attr of e.attributes) {
                attrs[attr.name] = attr.value;
              }
              return attrs;
            });
            return { index, tagName, text, attributes };
          })
        );
        extractedContent = JSON.stringify(elementInfo, null, 2);
        break;
    }

    // Format output
    if (params.type === "text" || params.type === "screenshot") {
      return {
        content: [
          {
            type: "text",
            text:
              extractedContent.substring(0, 2000) +
              (extractedContent.length > 2000 ? "..." : ""),
          },
        ],
      };
    } else if (params.type === "html") {
      return {
        content: [
          {
            type: "text",
            text: `Extracted HTML content (${extractedContent.length} characters).

First 500 characters:
${extractedContent.substring(0, 500)}...`,
          },
        ],
      };
    } else {
      return {
        content: [
          {
            type: "text",
            text: extractedContent,
          },
        ],
      };
    }
  } catch (error) {
    return {
      content: [
        {
          type: "text",
          text: `Failed to extract content: ${formatErrorResponse(error)}`,
        },
      ],
      isError: true,
    };
  }
}
