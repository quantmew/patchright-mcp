/**
 * macOS Keychain-based cookie decryption
 */

import * as crypto from "crypto";
import { execSync } from "child_process";
import type { BrowserType, CookieDecryptor } from "../types.js";
import { KeychainAccessError, CookieDecryptionError } from "../utils/errors.js";

// Service names for different browsers in Keychain
const KEYCHAIN_SERVICE_NAMES: Record<BrowserType, string> = {
  chrome: "Chrome Safe Storage",
  edge: "Microsoft Edge Safe Storage",
  chromium: "Chromium Safe Storage",
};

/**
 * macOS Cookie Decryptor implementation
 */
export class MacOSCookieDecryptor implements CookieDecryptor {
  private keyCache: Map<string, Buffer> = new Map();

  /**
   * Get the encryption key from macOS Keychain
   */
  async getEncryptionKey(userDataDir: string, browserType: BrowserType): Promise<Buffer> {
    const cacheKey = `${browserType}`;

    // Check cache first
    if (this.keyCache.has(cacheKey)) {
      return this.keyCache.get(cacheKey)!;
    }

    const serviceName = KEYCHAIN_SERVICE_NAMES[browserType];
    if (!serviceName) {
      throw new KeychainAccessError(`Unknown browser type: ${browserType}`);
    }

    try {
      // Use security command to get password from Keychain
      const result = execSync(
        `security find-generic-password -s "${serviceName}" -w 2>/dev/null`,
        { encoding: "utf-8" }
      );
      const password = result.trim();

      if (!password) {
        throw new KeychainAccessError(serviceName);
      }

      // Derive key using PBKDF2
      // Chrome uses 1003 iterations on macOS
      const key = crypto.pbkdf2Sync(password, "saltysalt", 1003, 16, "sha1");

      // Cache the key
      this.keyCache.set(cacheKey, key);

      return key;
    } catch (error) {
      if (error instanceof KeychainAccessError) {
        throw error;
      }
      throw new KeychainAccessError(
        `Failed to access ${serviceName}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Decrypt a cookie value encrypted by Chrome on macOS
   */
  decrypt(encryptedValue: Buffer, key: Buffer): string {
    if (encryptedValue.length === 0) {
      return "";
    }

    // Check for v10/v11 prefix (AES-256-GCM)
    const prefix = encryptedValue.subarray(0, 3).toString("utf-8");

    if (prefix === "v10" || prefix === "v11") {
      return this.decryptAesGcm(encryptedValue, key);
    }

    // Legacy AES-128-CBC decryption (older Chrome versions)
    return this.decryptAesCbc(encryptedValue, key);
  }

  /**
   * Decrypt using AES-256-GCM (Chrome 80+)
   * Structure: v10/v11 (3 bytes) + nonce (12 bytes) + ciphertext + tag (16 bytes)
   */
  private decryptAesGcm(encryptedValue: Buffer, key: Buffer): string {
    try {
      // For macOS with v10/v11, we still use AES-128-CBC with the PBKDF2 derived key
      // The v10 prefix on macOS indicates a different format than Windows

      // Remove v10/v11 prefix
      const data = encryptedValue.subarray(3);

      // macOS uses AES-128-CBC even with v10 prefix
      // IV is 16 bytes of spaces
      const iv = Buffer.alloc(16, " ");

      const decipher = crypto.createDecipheriv("aes-128-cbc", key, iv);
      decipher.setAutoPadding(true);

      let decrypted = decipher.update(data);
      decrypted = Buffer.concat([decrypted, decipher.final()]);

      // Chrome 130+ adds a 32-byte SHA256 hash prefix to cookie values
      // We need to remove it to get the actual value
      let result = decrypted.toString("utf-8");

      // Check if the result starts with binary data (non-printable characters)
      // If first 32 bytes contain non-printable characters, it's likely the hash prefix
      if (decrypted.length > 32) {
        const first32 = decrypted.subarray(0, 32);
        const hasNonPrintable = first32.some(
          (byte) => byte < 32 && byte !== 9 && byte !== 10 && byte !== 13
        );

        if (hasNonPrintable) {
          // Remove the 32-byte hash prefix
          result = decrypted.subarray(32).toString("utf-8");
        }
      }

      return result;
    } catch (error) {
      throw new CookieDecryptionError(
        `AES-GCM decryption failed: ${error instanceof Error ? error.message : String(error)}`,
        "darwin"
      );
    }
  }

  /**
   * Decrypt using AES-128-CBC (legacy)
   */
  private decryptAesCbc(encryptedValue: Buffer, key: Buffer): string {
    try {
      // IV is 16 bytes of spaces
      const iv = Buffer.alloc(16, " ");

      const decipher = crypto.createDecipheriv("aes-128-cbc", key, iv);
      decipher.setAutoPadding(true);

      let decrypted = decipher.update(encryptedValue);
      decrypted = Buffer.concat([decrypted, decipher.final()]);

      return decrypted.toString("utf-8");
    } catch (error) {
      throw new CookieDecryptionError(
        `AES-CBC decryption failed: ${error instanceof Error ? error.message : String(error)}`,
        "darwin"
      );
    }
  }
}
