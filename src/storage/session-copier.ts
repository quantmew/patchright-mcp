/**
 * Session copier - orchestrates copying of all session data
 * (Cookies, LocalStorage, IndexedDB, Session Storage)
 */

import * as path from "path";
import * as fs from "fs/promises";
import type { BrowserType, SessionConfig, DecryptedCookie, LocalStorageEntry } from "../types.js";
import { extractCookies, getCookieCount } from "./cookie-extractor.js";
import { decryptCookies, toPlaywrightCookies } from "../crypto/decryptor.js";
import { readLocalStorage, groupByOrigin as groupLocalStorage } from "./localstorage-reader.js";
import { copyIndexedDB, listIndexedDBDatabases } from "./indexeddb-copier.js";
import { copySessionStorage, readSessionStorage } from "./sessionstorage-reader.js";
import {
  createWorkingDir,
  cleanupWorkingDir,
  copyFile,
  copyDirectory,
  getCookiesPath,
  getLocalStoragePath,
  validateUserDataDir,
} from "../utils/paths.js";
import { SessionCopyError, BrowserProfileError } from "../utils/errors.js";

/**
 * Session copy result
 */
export interface SessionCopyResult {
  workingDir: string;
  cookies: {
    total: number;
    decrypted: DecryptedCookie[];
  };
  localStorage: {
    total: number;
    entries: LocalStorageEntry[];
    byOrigin: Map<string, Record<string, string>>;
  };
  indexedDB: {
    copied: boolean;
    databases: string[];
  };
  sessionStorage: {
    copied: boolean;
    entryCount: number;
  };
}

/**
 * Copy all session data from source browser to working directory
 */
export async function copySessionData(config: SessionConfig): Promise<SessionCopyResult> {
  // Validate source directory
  if (!(await validateUserDataDir(config.sourceUserDataDir))) {
    throw new BrowserProfileError(
      "User data directory does not exist",
      config.sourceUserDataDir
    );
  }

  // Create working directory structure
  const workingDir = config.workingDir || (await createWorkingDir());
  const profileDir = path.join(workingDir, config.profile);
  await fs.mkdir(profileDir, { recursive: true });

  const result: SessionCopyResult = {
    workingDir,
    cookies: { total: 0, decrypted: [] },
    localStorage: { total: 0, entries: [], byOrigin: new Map() },
    indexedDB: { copied: false, databases: [] },
    sessionStorage: { copied: false, entryCount: 0 },
  };

  // Copy cookies
  if (config.inheritCookies) {
    try {
      const extractedCookies = await extractCookies(
        config.sourceUserDataDir,
        config.profile
      );
      result.cookies.total = extractedCookies.length;

      // Decrypt cookies
      result.cookies.decrypted = await decryptCookies(
        extractedCookies,
        config.sourceUserDataDir,
        config.browserType
      );

      console.error(`Extracted and decrypted ${result.cookies.decrypted.length} cookies`);
    } catch (error) {
      console.error(
        `Failed to extract cookies: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  // Copy LocalStorage
  if (config.inheritLocalStorage) {
    try {
      result.localStorage.entries = await readLocalStorage(
        config.sourceUserDataDir,
        config.profile
      );
      result.localStorage.total = result.localStorage.entries.length;
      result.localStorage.byOrigin = groupLocalStorage(result.localStorage.entries);

      // Copy LocalStorage directory to working directory
      const sourceLSPath = getLocalStoragePath(config.sourceUserDataDir, config.profile);
      const destLSPath = getLocalStoragePath(workingDir, config.profile);

      try {
        await copyDirectory(sourceLSPath, destLSPath);
      } catch {
        // LocalStorage copy failed, will inject via script instead
      }

      console.error(`Read ${result.localStorage.total} LocalStorage entries`);
    } catch (error) {
      console.error(
        `Failed to read LocalStorage: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  // Copy IndexedDB
  if (config.inheritIndexedDB) {
    try {
      const indexedDBResult = await copyIndexedDB(
        config.sourceUserDataDir,
        workingDir,
        config.profile
      );
      result.indexedDB = indexedDBResult;

      console.error(
        `Copied IndexedDB: ${indexedDBResult.databases.length} databases`
      );
    } catch (error) {
      console.error(
        `Failed to copy IndexedDB: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  // Copy Session Storage
  if (config.inheritSessionStorage) {
    try {
      const sessionStorageResult = await copySessionStorage(
        config.sourceUserDataDir,
        workingDir,
        config.profile
      );
      result.sessionStorage = sessionStorageResult;

      console.error(
        `Copied Session Storage: ${sessionStorageResult.entryCount} entries`
      );
    } catch (error) {
      console.error(
        `Failed to copy Session Storage: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  return result;
}

/**
 * Inject LocalStorage data into a page
 */
export function generateLocalStorageInjectionScript(
  entries: LocalStorageEntry[],
  targetOrigin?: string
): string {
  const filteredEntries = targetOrigin
    ? entries.filter((e) => e.origin.includes(targetOrigin))
    : entries;

  if (filteredEntries.length === 0) {
    return "";
  }

  const storageData = filteredEntries.map((e) => ({
    key: e.key,
    value: e.value,
  }));

  return `
    (function() {
      const data = ${JSON.stringify(storageData)};
      for (const item of data) {
        try {
          localStorage.setItem(item.key, item.value);
        } catch (e) {
          console.warn('Failed to set localStorage item:', item.key);
        }
      }
    })();
  `;
}

/**
 * Clean up a session's working directory
 */
export async function cleanupSession(workingDir: string): Promise<void> {
  await cleanupWorkingDir(workingDir);
}

/**
 * Create a minimal session config with defaults
 */
export function createSessionConfig(
  sourceUserDataDir: string,
  browserType: BrowserType,
  options: Partial<SessionConfig> = {}
): SessionConfig {
  return {
    sourceUserDataDir,
    workingDir: options.workingDir || "",
    browserType,
    profile: options.profile || "Default",
    inheritCookies: options.inheritCookies ?? true,
    inheritLocalStorage: options.inheritLocalStorage ?? true,
    inheritIndexedDB: options.inheritIndexedDB ?? true,
    inheritSessionStorage: options.inheritSessionStorage ?? true,
  };
}
