/**
 * Custom error classes for the Patchright MCP server
 */

export class BrowserProfileError extends Error {
  constructor(
    message: string,
    public path: string
  ) {
    super(`Browser profile error: ${message} (path: ${path})`);
    this.name = "BrowserProfileError";
  }
}

export class CookieDecryptionError extends Error {
  constructor(
    message: string,
    public platform: string
  ) {
    super(`Cookie decryption failed on ${platform}: ${message}`);
    this.name = "CookieDecryptionError";
  }
}

export class DatabaseLockedError extends Error {
  constructor(dbPath: string) {
    super(`Database is locked (browser may be running): ${dbPath}`);
    this.name = "DatabaseLockedError";
  }
}

export class KeychainAccessError extends Error {
  constructor(service: string) {
    super(`Failed to access keychain for service: ${service}`);
    this.name = "KeychainAccessError";
  }
}

export class UnsupportedPlatformError extends Error {
  constructor(platform: string) {
    super(`Unsupported platform: ${platform}`);
    this.name = "UnsupportedPlatformError";
  }
}

export class BrowserInstanceNotFoundError extends Error {
  constructor(browserId: string) {
    super(`Browser instance not found: ${browserId}`);
    this.name = "BrowserInstanceNotFoundError";
  }
}

export class PageNotFoundError extends Error {
  constructor(pageId: string) {
    super(`Page not found: ${pageId}`);
    this.name = "PageNotFoundError";
  }
}

export class SessionCopyError extends Error {
  constructor(
    message: string,
    public source: string,
    public destination: string
  ) {
    super(`Session copy error: ${message} (from: ${source}, to: ${destination})`);
    this.name = "SessionCopyError";
  }
}

/**
 * Format error for MCP tool response
 */
export function formatErrorResponse(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }
  return String(error);
}
