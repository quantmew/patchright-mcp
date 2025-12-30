/**
 * Windows DPAPI-based cookie decryption
 */

import * as crypto from "crypto";
import * as fs from "fs/promises";
import type { BrowserType, CookieDecryptor } from "../types.js";
import { CookieDecryptionError, KeychainAccessError } from "../utils/errors.js";
import { getLocalStatePath } from "../utils/paths.js";

// DPAPI module type (loaded dynamically on Windows)
interface DpapiModule {
  unprotectDataSync(data: Buffer): Buffer;
}

/**
 * Windows Cookie Decryptor implementation
 * Uses DPAPI to decrypt the master key, then AES-256-GCM for cookies
 */
export class WindowsCookieDecryptor implements CookieDecryptor {
  private keyCache: Map<string, Buffer> = new Map();
  private dpapi: DpapiModule | null = null;
  private dpapiLoaded: boolean = false;

  constructor() {
    // DPAPI will be loaded lazily when needed
  }

  private async loadDpapi(): Promise<void> {
    if (this.dpapiLoaded) {
      return;
    }
    this.dpapiLoaded = true;

    if (process.platform !== "win32") {
      return;
    }

    try {
      // Try to dynamically require DPAPI
      // Using createRequire to load optional dependency
      const { createRequire } = await import("module");
      const require = createRequire(import.meta.url);
      const dpapiModule = require("@aspect-build/dpapi") as DpapiModule;
      this.dpapi = dpapiModule;
    } catch {
      // DPAPI module not installed, which is expected on non-Windows platforms
      if (process.platform === "win32") {
        console.error("DPAPI module not available. Install @aspect-build/dpapi for cookie decryption on Windows.");
      }
    }
  }

  /**
   * Get the AES encryption key from Local State file using DPAPI
   */
  async getEncryptionKey(userDataDir: string, browserType: BrowserType): Promise<Buffer> {
    const cacheKey = `${userDataDir}:${browserType}`;

    // Check cache first
    if (this.keyCache.has(cacheKey)) {
      return this.keyCache.get(cacheKey)!;
    }

    if (!this.dpapi) {
      // Reload DPAPI in case it wasn't loaded yet
      await this.loadDpapi();
      if (!this.dpapi) {
        throw new KeychainAccessError("DPAPI module is not available on this system");
      }
    }

    try {
      // Read Local State file
      const localStatePath = getLocalStatePath(userDataDir);
      const localStateContent = await fs.readFile(localStatePath, "utf-8");
      const localState = JSON.parse(localStateContent);

      // Get encrypted key
      const encryptedKeyBase64 = localState?.os_crypt?.encrypted_key;
      if (!encryptedKeyBase64) {
        throw new KeychainAccessError("No encrypted key found in Local State");
      }

      // Decode from base64
      const encryptedKey = Buffer.from(encryptedKeyBase64, "base64");

      // Remove "DPAPI" prefix (5 bytes)
      if (encryptedKey.subarray(0, 5).toString("utf-8") !== "DPAPI") {
        throw new CookieDecryptionError("Invalid key format: missing DPAPI prefix", "win32");
      }

      const keyWithoutPrefix = encryptedKey.subarray(5);

      // Decrypt using DPAPI
      const decryptedKey = this.dpapi.unprotectDataSync(keyWithoutPrefix);

      // Cache the key
      this.keyCache.set(cacheKey, decryptedKey);

      return decryptedKey;
    } catch (error) {
      if (error instanceof KeychainAccessError || error instanceof CookieDecryptionError) {
        throw error;
      }
      throw new KeychainAccessError(
        `Failed to get encryption key: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Decrypt a cookie value encrypted by Chrome on Windows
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

    // Legacy DPAPI decryption
    return this.decryptDpapi(encryptedValue);
  }

  /**
   * Decrypt using AES-256-GCM (Chrome 80+)
   * Structure: v10/v11 (3 bytes) + nonce (12 bytes) + ciphertext + tag (16 bytes)
   */
  private decryptAesGcm(encryptedValue: Buffer, key: Buffer): string {
    try {
      // Remove prefix
      const data = encryptedValue.subarray(3);

      // Extract components
      const nonce = data.subarray(0, 12); // 12 bytes nonce/IV
      const ciphertext = data.subarray(12, data.length - 16); // ciphertext
      const authTag = data.subarray(data.length - 16); // 16 bytes auth tag

      // Decrypt using AES-256-GCM
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, nonce);
      decipher.setAuthTag(authTag);

      let decrypted = decipher.update(ciphertext);
      decrypted = Buffer.concat([decrypted, decipher.final()]);

      return decrypted.toString("utf-8");
    } catch (error) {
      throw new CookieDecryptionError(
        `AES-GCM decryption failed: ${error instanceof Error ? error.message : String(error)}`,
        "win32"
      );
    }
  }

  /**
   * Decrypt using DPAPI (legacy Chrome versions)
   */
  private decryptDpapi(encryptedValue: Buffer): string {
    if (!this.dpapi) {
      throw new CookieDecryptionError("DPAPI module not available", "win32");
    }

    try {
      const decrypted = this.dpapi.unprotectDataSync(encryptedValue);
      return decrypted.toString("utf-8");
    } catch (error) {
      throw new CookieDecryptionError(
        `DPAPI decryption failed: ${error instanceof Error ? error.message : String(error)}`,
        "win32"
      );
    }
  }
}
