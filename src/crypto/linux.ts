/**
 * Linux libsecret/keyring-based cookie decryption
 */

import * as crypto from "crypto";
import type { BrowserType, CookieDecryptor } from "../types.js";
import { KeychainAccessError, CookieDecryptionError } from "../utils/errors.js";

// Service names for different browsers on Linux
const KEYRING_SCHEMA: Record<BrowserType, { application: string }> = {
  chrome: { application: "chrome" },
  edge: { application: "edge" },
  chromium: { application: "chromium" },
};

// Fallback password used by older Chrome versions on Linux
const FALLBACK_PASSWORD = "peanuts";

/**
 * Linux Cookie Decryptor implementation
 * Uses libsecret (via keytar) or falls back to hardcoded password
 */
export class LinuxCookieDecryptor implements CookieDecryptor {
  private keyCache: Map<string, Buffer> = new Map();
  private keytar: any = null;

  constructor() {
    this.loadKeytar();
  }

  private async loadKeytar(): Promise<void> {
    try {
      // Try to dynamically import keytar
      const keytarModule = await import("keytar");
      this.keytar = keytarModule.default || keytarModule;
    } catch {
      console.error("keytar module not available. Will use fallback password for decryption.");
    }
  }

  /**
   * Get the encryption key from Linux keyring or use fallback
   */
  async getEncryptionKey(userDataDir: string, browserType: BrowserType): Promise<Buffer> {
    const cacheKey = `${browserType}`;

    // Check cache first
    if (this.keyCache.has(cacheKey)) {
      return this.keyCache.get(cacheKey)!;
    }

    let password: string | null = null;

    // Try to get password from keyring
    if (this.keytar) {
      try {
        const schema = KEYRING_SCHEMA[browserType];
        if (schema) {
          // Try different service name formats
          const serviceName = `${browserType === "chrome" ? "Chrome" : browserType === "edge" ? "Microsoft Edge" : "Chromium"} Safe Storage`;

          password = await this.keytar.getPassword(serviceName, schema.application);

          // Try alternate format if first attempt fails
          if (!password) {
            password = await this.keytar.getPassword(
              `${browserType} Safe Storage`,
              browserType
            );
          }
        }
      } catch (error) {
        console.error(
          `Failed to get password from keyring: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }

    // Fall back to hardcoded password if keyring access fails
    if (!password) {
      console.error(`Using fallback password for ${browserType} on Linux`);
      password = FALLBACK_PASSWORD;
    }

    // Derive key using PBKDF2
    // Linux uses 1 iteration (unlike macOS which uses 1003)
    const key = crypto.pbkdf2Sync(password, "saltysalt", 1, 16, "sha1");

    // Cache the key
    this.keyCache.set(cacheKey, key);

    return key;
  }

  /**
   * Decrypt a cookie value encrypted by Chrome on Linux
   */
  decrypt(encryptedValue: Buffer, key: Buffer): string {
    if (encryptedValue.length === 0) {
      return "";
    }

    // Check for v10/v11 prefix
    const prefix = encryptedValue.subarray(0, 3).toString("utf-8");

    if (prefix === "v10" || prefix === "v11") {
      return this.decryptAesCbc(encryptedValue.subarray(3), key);
    }

    // No prefix - try direct decryption
    return this.decryptAesCbc(encryptedValue, key);
  }

  /**
   * Decrypt using AES-128-CBC
   * Linux Chrome uses AES-128-CBC with a fixed IV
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
        "linux"
      );
    }
  }
}
