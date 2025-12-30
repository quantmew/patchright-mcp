import * as path from "path";
import * as os from "os";
import * as fs from "fs/promises";
import type { BrowserType, BrowserPaths } from "../types.js";

// Default browser user data directory paths for each platform
const DEFAULT_PATHS: Record<NodeJS.Platform, BrowserPaths> = {
  darwin: {
    chrome: path.join(os.homedir(), "Library/Application Support/Google/Chrome"),
    edge: path.join(os.homedir(), "Library/Application Support/Microsoft Edge"),
    chromium: path.join(os.homedir(), "Library/Application Support/Chromium"),
  },
  win32: {
    chrome: path.join(process.env.LOCALAPPDATA || "", "Google/Chrome/User Data"),
    edge: path.join(process.env.LOCALAPPDATA || "", "Microsoft/Edge/User Data"),
    chromium: path.join(process.env.LOCALAPPDATA || "", "Chromium/User Data"),
  },
  linux: {
    chrome: path.join(os.homedir(), ".config/google-chrome"),
    edge: path.join(os.homedir(), ".config/microsoft-edge"),
    chromium: path.join(os.homedir(), ".config/chromium"),
  },
  // Fallback for other platforms
  aix: { chrome: "", edge: "", chromium: "" },
  freebsd: { chrome: "", edge: "", chromium: "" },
  openbsd: { chrome: "", edge: "", chromium: "" },
  sunos: { chrome: "", edge: "", chromium: "" },
  android: { chrome: "", edge: "", chromium: "" },
  cygwin: { chrome: "", edge: "", chromium: "" },
  netbsd: { chrome: "", edge: "", chromium: "" },
  haiku: { chrome: "", edge: "", chromium: "" },
};

/**
 * Get the default user data directory for a browser type
 */
export function getDefaultUserDataDir(browserType: BrowserType): string {
  const platform = process.platform;
  const paths = DEFAULT_PATHS[platform];

  if (!paths) {
    throw new Error(`Unsupported platform: ${platform}`);
  }

  const userDataDir = paths[browserType];
  if (!userDataDir) {
    throw new Error(`No default path for ${browserType} on ${platform}`);
  }

  return userDataDir;
}

/**
 * Get the path to Cookies SQLite database
 */
export function getCookiesPath(userDataDir: string, profile: string = "Default"): string {
  return path.join(userDataDir, profile, "Cookies");
}

/**
 * Get the path to Local State file (contains encryption key on Windows)
 */
export function getLocalStatePath(userDataDir: string): string {
  return path.join(userDataDir, "Local State");
}

/**
 * Get the path to LocalStorage LevelDB directory
 */
export function getLocalStoragePath(userDataDir: string, profile: string = "Default"): string {
  return path.join(userDataDir, profile, "Local Storage", "leveldb");
}

/**
 * Get the path to IndexedDB directory
 */
export function getIndexedDBPath(userDataDir: string, profile: string = "Default"): string {
  return path.join(userDataDir, profile, "IndexedDB");
}

/**
 * Get the path to Session Storage directory
 */
export function getSessionStoragePath(userDataDir: string, profile: string = "Default"): string {
  return path.join(userDataDir, profile, "Session Storage");
}

/**
 * Validate that a user data directory exists and is accessible
 */
export async function validateUserDataDir(userDataDir: string): Promise<boolean> {
  try {
    const stats = await fs.stat(userDataDir);
    return stats.isDirectory();
  } catch {
    return false;
  }
}

/**
 * Check if a file exists
 */
export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Create a temporary working directory for session data
 */
export async function createWorkingDir(prefix: string = "patchright-mcp"): Promise<string> {
  const tempDir = path.join(os.tmpdir(), prefix, `session-${Date.now()}`);
  await fs.mkdir(tempDir, { recursive: true });
  return tempDir;
}

/**
 * Clean up a working directory
 */
export async function cleanupWorkingDir(workingDir: string): Promise<void> {
  try {
    await fs.rm(workingDir, { recursive: true, force: true });
  } catch (error) {
    console.error(`Failed to cleanup working directory: ${workingDir}`, error);
  }
}

/**
 * Copy a file to a new location
 */
export async function copyFile(src: string, dest: string): Promise<void> {
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.copyFile(src, dest);
}

/**
 * Copy a directory recursively
 */
export async function copyDirectory(src: string, dest: string): Promise<void> {
  await fs.mkdir(dest, { recursive: true });

  const entries = await fs.readdir(src, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    // Skip LOCK files to avoid database lock issues
    if (entry.name === "LOCK") {
      continue;
    }

    if (entry.isDirectory()) {
      await copyDirectory(srcPath, destPath);
    } else {
      await fs.copyFile(srcPath, destPath);
    }
  }
}
