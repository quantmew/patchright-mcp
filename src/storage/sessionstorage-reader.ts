/**
 * Session Storage reader and copier
 * Note: Session Storage is typically cleared when the browser closes,
 * so this is mainly useful for copying data from a running browser session
 */

import { ClassicLevel } from "classic-level";
import * as path from "path";
import * as fs from "fs/promises";
import * as os from "os";
import type { SessionStorageEntry } from "../types.js";
import { getSessionStoragePath, copyDirectory, fileExists } from "../utils/paths.js";
import { DatabaseLockedError, BrowserProfileError } from "../utils/errors.js";

/**
 * Parse Session Storage key format (similar to LocalStorage)
 */
function parseStorageKey(
  key: Buffer | string,
  value: Buffer | string
): SessionStorageEntry | null {
  const keyStr = Buffer.isBuffer(key) ? key.toString("utf-8") : key;
  const valueStr = Buffer.isBuffer(value) ? value.toString("utf-16le") : value;

  // Skip META and VERSION keys
  if (keyStr.startsWith("META:") || keyStr.startsWith("VERSION")) {
    return null;
  }

  // Parse namespace:tabId:origin\x00key format for session storage
  // Or _<origin>\x00<key> format
  if (keyStr.startsWith("_")) {
    const nullIndex = keyStr.indexOf("\x00");
    if (nullIndex > 0) {
      const origin = keyStr.substring(1, nullIndex);
      const storageKey = keyStr.substring(nullIndex + 1);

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
 * Read Session Storage entries from a browser's LevelDB database
 */
export async function readSessionStorage(
  userDataDir: string,
  profile: string = "Default"
): Promise<SessionStorageEntry[]> {
  const sessionStoragePath = getSessionStoragePath(userDataDir, profile);

  // Check if Session Storage directory exists
  try {
    const stats = await fs.stat(sessionStoragePath);
    if (!stats.isDirectory()) {
      return [];
    }
  } catch {
    return []; // No Session Storage data
  }

  // Copy to temp location to avoid lock issues
  const tempDir = path.join(os.tmpdir(), "patchright-mcp-sessionstorage", `ss-${Date.now()}`);

  try {
    await copyDirectory(sessionStoragePath, tempDir);
  } catch (error) {
    // Session storage may be empty or locked
    return [];
  }

  const entries: SessionStorageEntry[] = [];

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
    // Session storage might be empty or inaccessible
    console.error(
      `Failed to read Session Storage: ${error instanceof Error ? error.message : String(error)}`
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
 * Copy Session Storage from source to destination
 */
export async function copySessionStorage(
  sourceUserDataDir: string,
  destUserDataDir: string,
  profile: string = "Default"
): Promise<{ copied: boolean; entryCount: number }> {
  const sourcePath = getSessionStoragePath(sourceUserDataDir, profile);
  const destPath = getSessionStoragePath(destUserDataDir, profile);

  // Check if source exists
  try {
    const stats = await fs.stat(sourcePath);
    if (!stats.isDirectory()) {
      return { copied: false, entryCount: 0 };
    }
  } catch {
    return { copied: false, entryCount: 0 };
  }

  try {
    // Copy the directory
    await copyDirectory(sourcePath, destPath);

    // Count entries
    const entries = await readSessionStorage(destUserDataDir, profile);

    return { copied: true, entryCount: entries.length };
  } catch (error) {
    console.error(
      `Failed to copy Session Storage: ${error instanceof Error ? error.message : String(error)}`
    );
    return { copied: false, entryCount: 0 };
  }
}

/**
 * Group Session Storage entries by origin
 */
export function groupByOrigin(
  entries: SessionStorageEntry[]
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
