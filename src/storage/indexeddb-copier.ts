/**
 * IndexedDB directory copier
 * IndexedDB data is stored as a directory structure that can be copied directly
 */

import * as path from "path";
import * as fs from "fs/promises";
import { getIndexedDBPath, copyDirectory, fileExists } from "../utils/paths.js";
import { SessionCopyError } from "../utils/errors.js";

/**
 * Copy IndexedDB data from source to destination
 */
export async function copyIndexedDB(
  sourceUserDataDir: string,
  destUserDataDir: string,
  profile: string = "Default"
): Promise<{ copied: boolean; databases: string[] }> {
  const sourcePath = getIndexedDBPath(sourceUserDataDir, profile);
  const destPath = getIndexedDBPath(destUserDataDir, profile);

  // Check if source exists
  try {
    const stats = await fs.stat(sourcePath);
    if (!stats.isDirectory()) {
      return { copied: false, databases: [] };
    }
  } catch {
    return { copied: false, databases: [] };
  }

  try {
    // Copy the entire IndexedDB directory
    await copyDirectory(sourcePath, destPath);

    // List the databases that were copied
    const databases = await listIndexedDBDatabases(destPath);

    return { copied: true, databases };
  } catch (error) {
    throw new SessionCopyError(
      `Failed to copy IndexedDB: ${error instanceof Error ? error.message : String(error)}`,
      sourcePath,
      destPath
    );
  }
}

/**
 * List IndexedDB databases in a directory
 */
export async function listIndexedDBDatabases(indexedDBPath: string): Promise<string[]> {
  const databases: string[] = [];

  try {
    const entries = await fs.readdir(indexedDBPath, { withFileTypes: true });

    for (const entry of entries) {
      if (entry.isDirectory()) {
        // IndexedDB databases are stored in subdirectories
        // Format: <origin>_<number> or just origin name
        databases.push(entry.name);
      }
    }
  } catch {
    // Directory might not exist or be readable
  }

  return databases;
}

/**
 * Get IndexedDB size for a profile
 */
export async function getIndexedDBSize(
  userDataDir: string,
  profile: string = "Default"
): Promise<number> {
  const indexedDBPath = getIndexedDBPath(userDataDir, profile);

  try {
    return await getDirectorySize(indexedDBPath);
  } catch {
    return 0;
  }
}

/**
 * Calculate total size of a directory
 */
async function getDirectorySize(dirPath: string): Promise<number> {
  let totalSize = 0;

  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });

    for (const entry of entries) {
      const entryPath = path.join(dirPath, entry.name);

      if (entry.isDirectory()) {
        totalSize += await getDirectorySize(entryPath);
      } else {
        const stats = await fs.stat(entryPath);
        totalSize += stats.size;
      }
    }
  } catch {
    // Ignore errors for inaccessible files
  }

  return totalSize;
}
