import type { Browser, Page, BrowserContext } from "patchright";

// Browser instance tracking
export interface BrowserInstance {
  browser: Browser;
  context: BrowserContext;
  pages: Map<string, Page>;
  workingDir: string;
  sessionConfig?: SessionConfig;
}

// Session configuration for browser state inheritance
export interface SessionConfig {
  sourceUserDataDir: string;
  workingDir: string;
  browserType: BrowserType;
  profile: string;
  inheritCookies: boolean;
  inheritLocalStorage: boolean;
  inheritIndexedDB: boolean;
  inheritSessionStorage: boolean;
}

// Supported browser types
export type BrowserType = "chrome" | "edge" | "chromium";

// Extracted cookie structure
export interface ExtractedCookie {
  host_key: string;
  name: string;
  path: string;
  value: string;
  encrypted_value?: Buffer;
  expires_utc: number;
  is_secure: boolean;
  is_httponly: boolean;
  samesite: number;
  creation_utc: number;
  last_access_utc: number;
}

// Decrypted cookie ready for use
export interface DecryptedCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite: "Strict" | "Lax" | "None";
}

// LocalStorage entry
export interface LocalStorageEntry {
  origin: string;
  key: string;
  value: string;
}

// Session storage entry (same structure as LocalStorage)
export interface SessionStorageEntry {
  origin: string;
  key: string;
  value: string;
}

// Platform-specific decryptor interface
export interface CookieDecryptor {
  getEncryptionKey(userDataDir: string, browserType: BrowserType): Promise<Buffer>;
  decrypt(encryptedValue: Buffer, key: Buffer): string;
}

// MCP tool result
export interface ToolResult {
  content: Array<{
    type: "text" | "image";
    text?: string;
    data?: string;
    mimeType?: string;
  }>;
  isError?: boolean;
}

// Browser paths configuration
export interface BrowserPaths {
  chrome: string;
  edge: string;
  chromium: string;
}
