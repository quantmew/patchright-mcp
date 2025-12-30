/**
 * Cookie extractor from Chrome/Edge SQLite database
 */

import Database from "better-sqlite3";
import * as path from "path";
import * as fs from "fs/promises";
import * as os from "os";
import type { ExtractedCookie, BrowserType } from "../types.js";
import { getCookiesPath, copyFile, fileExists } from "../utils/paths.js";
import { DatabaseLockedError, BrowserProfileError } from "../utils/errors.js";

/**
 * Extract cookies from a browser's Cookies SQLite database
 */
export async function extractCookies(
  userDataDir: string,
  profile: string = "Default"
): Promise<ExtractedCookie[]> {
  const cookiesPath = getCookiesPath(userDataDir, profile);

  // Check if cookies file exists
  if (!(await fileExists(cookiesPath))) {
    throw new BrowserProfileError("Cookies database not found", cookiesPath);
  }

  // Copy to temp location to avoid database lock issues
  // (browser may have the database locked)
  const tempDir = path.join(os.tmpdir(), "patchright-mcp-cookies");
  await fs.mkdir(tempDir, { recursive: true });

  const tempCookiesPath = path.join(tempDir, `cookies-${Date.now()}.db`);

  try {
    await copyFile(cookiesPath, tempCookiesPath);
  } catch (error) {
    throw new DatabaseLockedError(cookiesPath);
  }

  try {
    // Open the SQLite database
    const db = new Database(tempCookiesPath, { readonly: true });

    try {
      // Query all cookies
      // Chrome's Cookies table schema:
      // creation_utc, host_key, top_frame_site_key, name, value, encrypted_value,
      // path, expires_utc, is_secure, is_httponly, last_access_utc, has_expires,
      // is_persistent, priority, samesite, source_scheme, source_port, last_update_utc
      const stmt = db.prepare(`
        SELECT
          host_key,
          name,
          path,
          value,
          encrypted_value,
          expires_utc,
          is_secure,
          is_httponly,
          samesite,
          creation_utc,
          last_access_utc
        FROM cookies
        ORDER BY host_key, name
      `);

      const rows = stmt.all() as Array<{
        host_key: string;
        name: string;
        path: string;
        value: string;
        encrypted_value: Buffer;
        expires_utc: number;
        is_secure: number;
        is_httponly: number;
        samesite: number;
        creation_utc: number;
        last_access_utc: number;
      }>;

      // Convert to ExtractedCookie format
      const cookies: ExtractedCookie[] = rows.map((row) => ({
        host_key: row.host_key,
        name: row.name,
        path: row.path,
        value: row.value || "",
        encrypted_value: row.encrypted_value,
        expires_utc: Number(row.expires_utc),
        is_secure: Boolean(row.is_secure),
        is_httponly: Boolean(row.is_httponly),
        samesite: row.samesite,
        creation_utc: Number(row.creation_utc),
        last_access_utc: Number(row.last_access_utc),
      }));

      return cookies;
    } finally {
      db.close();
    }
  } finally {
    // Clean up temp file
    try {
      await fs.unlink(tempCookiesPath);
    } catch {
      // Ignore cleanup errors
    }
  }
}

/**
 * Extract cookies for a specific domain
 */
export async function extractCookiesForDomain(
  userDataDir: string,
  domain: string,
  profile: string = "Default"
): Promise<ExtractedCookie[]> {
  const allCookies = await extractCookies(userDataDir, profile);

  // Filter by domain (handle both with and without leading dot)
  return allCookies.filter((cookie) => {
    const cookieDomain = cookie.host_key.startsWith(".")
      ? cookie.host_key.substring(1)
      : cookie.host_key;
    const targetDomain = domain.startsWith(".") ? domain.substring(1) : domain;

    return (
      cookieDomain === targetDomain ||
      cookieDomain.endsWith(`.${targetDomain}`) ||
      targetDomain.endsWith(`.${cookieDomain}`)
    );
  });
}

/**
 * Get cookie count for quick status check
 */
export async function getCookieCount(
  userDataDir: string,
  profile: string = "Default"
): Promise<number> {
  const cookiesPath = getCookiesPath(userDataDir, profile);

  if (!(await fileExists(cookiesPath))) {
    return 0;
  }

  // Copy to temp to avoid lock
  const tempDir = path.join(os.tmpdir(), "patchright-mcp-cookies");
  await fs.mkdir(tempDir, { recursive: true });
  const tempCookiesPath = path.join(tempDir, `cookies-count-${Date.now()}.db`);

  try {
    await copyFile(cookiesPath, tempCookiesPath);
    const db = new Database(tempCookiesPath, { readonly: true });

    try {
      const result = db.prepare("SELECT COUNT(*) as count FROM cookies").get() as { count: number };
      return result.count;
    } finally {
      db.close();
    }
  } finally {
    try {
      await fs.unlink(tempCookiesPath);
    } catch {
      // Ignore cleanup errors
    }
  }
}
