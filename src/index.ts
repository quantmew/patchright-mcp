/**
 * Patchright MCP Server
 * A Model Context Protocol server for browser automation with session inheritance
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import * as path from "path";
import * as fs from "fs/promises";
import * as os from "os";

// Import tools
import {
  browse,
  browseSchema,
  interact,
  interactSchema,
  extract,
  extractSchema,
  navigate,
  navigateSchema,
  close,
  closeSchema,
  listBrowsers,
} from "./tools/index.js";

// Import browser manager for cleanup
import { closeAllBrowsers } from "./browser/manager.js";

// Create temp directory for screenshots
const TEMP_DIR = path.join(os.tmpdir(), "patchright-mcp");

// Ensure temp directory exists
async function ensureTempDir() {
  try {
    await fs.mkdir(TEMP_DIR, { recursive: true });
    console.error(`Temp directory created at: ${TEMP_DIR}`);
  } catch (error) {
    console.error(`Error creating temp directory: ${error}`);
  }
}

// Initialize temp directory
ensureTempDir();

// Create MCP server
const server = new McpServer({
  name: "patchright-mcp",
  version: "1.0.0",
});

// Tool 1: Browse - Launch browser and navigate to URL with session inheritance
server.tool(
  "browse",
  "Launch browser and navigate to URL. Supports inheriting cookies/localStorage from Chrome/Edge/Chromium.",
  browseSchema,
  async (params) => {
    const result = await browse({
      url: params.url,
      headless: params.headless,
      waitFor: params.waitFor,
      userDataDir: params.userDataDir,
      browser: params.browser,
      profile: params.profile,
      inheritSession: params.inheritSession,
    });
    return {
      content: result.content.map((c) => ({
        type: "text" as const,
        text: c.text || "",
      })),
      isError: result.isError,
    };
  }
);

// Tool 2: Interact - Perform page interactions
server.tool(
  "interact",
  "Perform interactions on a page (click, fill, select, scroll, hover, press, wait)",
  interactSchema,
  async (params) => {
    const result = await interact({
      browserId: params.browserId,
      pageId: params.pageId,
      action: params.action,
      selector: params.selector,
      value: params.value,
      options: params.options,
    });
    return {
      content: result.content.map((c) => ({
        type: "text" as const,
        text: c.text || "",
      })),
      isError: result.isError,
    };
  }
);

// Tool 3: Extract - Get content from page
server.tool(
  "extract",
  "Extract content from page (text, html, screenshot, cookies, localStorage, elements)",
  extractSchema,
  async (params) => {
    const result = await extract({
      browserId: params.browserId,
      pageId: params.pageId,
      type: params.type,
      selector: params.selector,
      options: params.options,
    });
    return {
      content: result.content.map((c) => ({
        type: "text" as const,
        text: c.text || "",
      })),
      isError: result.isError,
    };
  }
);

// Tool 4: Navigate - Navigation actions
server.tool(
  "navigate",
  "Navigate within browser session (goto, back, forward, reload)",
  navigateSchema,
  async (params) => {
    const result = await navigate({
      browserId: params.browserId,
      pageId: params.pageId,
      action: params.action,
      url: params.url,
      waitUntil: params.waitUntil,
      timeout: params.timeout,
    });
    return {
      content: result.content.map((c) => ({
        type: "text" as const,
        text: c.text || "",
      })),
      isError: result.isError,
    };
  }
);

// Tool 5: Close - Close browser and cleanup
server.tool(
  "close",
  "Close browser and cleanup resources",
  closeSchema,
  async (params) => {
    const result = await close({
      browserId: params.browserId,
      cleanupWorkingDir: params.cleanupWorkingDir,
    });
    return {
      content: result.content.map((c) => ({
        type: "text" as const,
        text: c.text || "",
      })),
      isError: result.isError,
    };
  }
);

// Tool 6: List - List active browsers
server.tool(
  "list_browsers",
  "List all active browser instances",
  {},
  async () => {
    const result = await listBrowsers();
    return {
      content: result.content.map((c) => ({
        type: "text" as const,
        text: c.text || "",
      })),
      isError: result.isError,
    };
  }
);

// Cleanup on exit
async function cleanup() {
  console.error("Cleaning up browsers...");
  await closeAllBrowsers();
  console.error("Cleanup complete");
}

// Handle process signals
process.on("SIGINT", async () => {
  await cleanup();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  await cleanup();
  process.exit(0);
});

// Main function
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Patchright MCP Server running on stdio");
}

main().catch((error) => {
  console.error("Fatal error in main():", error);
  process.exit(1);
});
