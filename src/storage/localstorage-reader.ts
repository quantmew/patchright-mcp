/**
 * LocalStorage reader from Chrome's LevelDB database
 */

import { ClassicLevel } from "classic-level";
import * as path from "path";
import * as fs from "fs/promises";
import * as os from "os";
import type { LocalStorageEntry } from "../types.js";
import { getLocalStoragePath, copyDirectory, fileExists } from "../utils/paths.js";
import { DatabaseLockedError, BrowserProfileError } from "../utils/errors.js";

/**
 * Parse Chrome's LocalStorage key format
 * Keys are formatted as: META:<origin> or _<origin>\x00<key>
 */
function parseStorageKey(
  key: Buffer | string,
  value: Buffer | string
): LocalStorageEntry | null {
  const keyStr = Buffer.isBuffer(key) ? key.toString("utf-8") : key;
  const valueStr = Buffer.isBuffer(value) ? value.toString("utf-16le") : value;

  // Skip META keys
  if (keyStr.startsWith("META:")) {
    return null;
  }

  // Skip version keys
  if (keyStr.startsWith("VERSION")) {
    return null;
  }

  // Parse _<origin>\x00<key> format
  if (keyStr.startsWith("_")) {
    const nullIndex = keyStr.indexOf("\x00");
    if (nullIndex > 0) {
      const origin = keyStr.substring(1, nullIndex);
      const storageKey = keyStr.substring(nullIndex + 1);

      // Clean up the value (remove null bytes and extra whitespace)
      let cleanValue = valueStr;
      if (cleanValue.startsWith("\x01")) {
        cleanValue = cleanValue.substring(1);
      }
      cleanValue = cleanValue.replace(/\x00/g, "");

      return {
        origin,
        key: storageKey,
        value: cleanValue,
      };
    }
  }

  return null;
}

/**
 * Read LocalStorage entries from a browser's LevelDB database
 */
export async function readLocalStorage(
  userDataDir: string,
  profile: string = "Default"
): Promise<LocalStorageEntry[]> {
  const localStoragePath = getLocalStoragePath(userDataDir, profile);

  // Check if LocalStorage directory exists
  try {
    const stats = await fs.stat(localStoragePath);
    if (!stats.isDirectory()) {
      throw new BrowserProfileError("LocalStorage path is not a directory", localStoragePath);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return []; // No LocalStorage data
    }
    throw error;
  }

  // Copy to temp location to avoid lock issues
  const tempDir = path.join(os.tmpdir(), "patchright-mcp-localstorage", `ls-${Date.now()}`);

  try {
    await copyDirectory(localStoragePath, tempDir);
  } catch (error) {
    throw new DatabaseLockedError(localStoragePath);
  }

  const entries: LocalStorageEntry[] = [];

  try {
    // Open LevelDB
    const db = new ClassicLevel(tempDir, {
      createIfMissing: false,
      errorIfExists: false,
    });

    try {
      await db.open();

      // Iterate through all key-value pairs
      for await (const [key, value] of db.iterator()) {
        const entry = parseStorageKey(key, value);
        if (entry) {
          entries.push(entry);
        }
      }
    } finally {
      await db.close();
    }
  } catch (error) {
    // If we can't open the database, return empty array
    console.error(
      `Failed to read LocalStorage: ${error instanceof Error ? error.message : String(error)}`
    );
  } finally {
    // Clean up temp directory
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }

  return entries;
}

/**
 * Read LocalStorage entries for a specific origin
 */
export async function readLocalStorageForOrigin(
  userDataDir: string,
  origin: string,
  profile: string = "Default"
): Promise<LocalStorageEntry[]> {
  const allEntries = await readLocalStorage(userDataDir, profile);

  // Normalize origin for comparison
  const normalizedOrigin = origin.toLowerCase();

  return allEntries.filter((entry) => {
    const entryOrigin = entry.origin.toLowerCase();
    return entryOrigin === normalizedOrigin || entryOrigin.includes(normalizedOrigin);
  });
}

/**
 * Convert LocalStorage entries to a map grouped by origin
 */
export function groupByOrigin(
  entries: LocalStorageEntry[]
): Map<string, Record<string, string>> {
  const grouped = new Map<string, Record<string, string>>();

  for (const entry of entries) {
    if (!grouped.has(entry.origin)) {
      grouped.set(entry.origin, {});
    }
    grouped.get(entry.origin)![entry.key] = entry.value;
  }

  return grouped;
}
