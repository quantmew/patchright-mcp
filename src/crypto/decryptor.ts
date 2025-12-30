/**
 * Unified cookie decryptor interface
 * Automatically selects the appropriate platform-specific implementation
 */

import type { BrowserType, CookieDecryptor, ExtractedCookie, DecryptedCookie } from "../types.js";
import { UnsupportedPlatformError, CookieDecryptionError } from "../utils/errors.js";
import { MacOSCookieDecryptor } from "./macos.js";
import { WindowsCookieDecryptor } from "./windows.js";
import { LinuxCookieDecryptor } from "./linux.js";

/**
 * Get the appropriate cookie decryptor for the current platform
 */
export function getCookieDecryptor(): CookieDecryptor {
  switch (process.platform) {
    case "darwin":
      return new MacOSCookieDecryptor();
    case "win32":
      return new WindowsCookieDecryptor();
    case "linux":
      return new LinuxCookieDecryptor();
    default:
      throw new UnsupportedPlatformError(process.platform);
  }
}

/**
 * Convert samesite integer value to string
 */
function sameSiteToString(value: number): "Strict" | "Lax" | "None" {
  switch (value) {
    case 0:
      return "None";
    case 1:
      return "Lax";
    case 2:
      return "Strict";
    default:
      return "None";
  }
}

/**
 * Convert Chrome timestamp (microseconds since 1601-01-01) to Unix timestamp
 */
function chromeTimeToUnix(chromeTime: number): number {
  // Chrome timestamp is microseconds since 1601-01-01
  // Unix timestamp is seconds since 1970-01-01
  // Difference: 11644473600 seconds

  if (chromeTime === 0) {
    return 0; // Session cookie
  }

  // Convert microseconds to seconds and adjust epoch
  return Math.floor(chromeTime / 1000000) - 11644473600;
}

/**
 * Decrypt a batch of cookies
 */
export async function decryptCookies(
  cookies: ExtractedCookie[],
  userDataDir: string,
  browserType: BrowserType
): Promise<DecryptedCookie[]> {
  const decryptor = getCookieDecryptor();
  const key = await decryptor.getEncryptionKey(userDataDir, browserType);

  const decryptedCookies: DecryptedCookie[] = [];

  for (const cookie of cookies) {
    try {
      let value: string;

      // Try to use plain value first if available
      if (cookie.value && cookie.value.length > 0) {
        value = cookie.value;
      } else if (cookie.encrypted_value && cookie.encrypted_value.length > 0) {
        // Ensure encrypted_value is a Buffer
        const encryptedBuffer = Buffer.isBuffer(cookie.encrypted_value)
          ? cookie.encrypted_value
          : Buffer.from(cookie.encrypted_value);

        // Decrypt the encrypted value
        value = decryptor.decrypt(encryptedBuffer, key);
      } else {
        value = "";
      }

      // Clean up domain (remove leading dot for Playwright compatibility)
      let domain = cookie.host_key;
      if (domain.startsWith(".")) {
        domain = domain.substring(1);
      }

      decryptedCookies.push({
        name: cookie.name,
        value,
        domain,
        path: cookie.path,
        expires: chromeTimeToUnix(cookie.expires_utc),
        httpOnly: cookie.is_httponly,
        secure: cookie.is_secure,
        sameSite: sameSiteToString(cookie.samesite),
      });
    } catch (error) {
      // Log but continue with other cookies
      console.error(
        `Failed to decrypt cookie ${cookie.name}@${cookie.host_key}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  return decryptedCookies;
}

/**
 * Convert decrypted cookies to Playwright cookie format
 */
export function toPlaywrightCookies(
  cookies: DecryptedCookie[]
): Array<{
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite: "Strict" | "Lax" | "None";
}> {
  return cookies.map((cookie) => ({
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain,
    path: cookie.path,
    expires: cookie.expires,
    httpOnly: cookie.httpOnly,
    secure: cookie.secure,
    sameSite: cookie.sameSite,
  }));
}
