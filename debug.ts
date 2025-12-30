/**
 * Debug script to check GitHub cookies
 */

import { extractCookies } from "./src/storage/cookie-extractor.js";
import { decryptCookies } from "./src/crypto/decryptor.js";
import { getDefaultUserDataDir } from "./src/utils/paths.js";

async function main() {
  const userDataDir = getDefaultUserDataDir("chrome");
  console.log(`Chrome User Data Dir: ${userDataDir}\n`);

  // Extract all cookies
  console.log("Extracting cookies...");
  const allCookies = await extractCookies(userDataDir, "Default");
  console.log(`Total cookies: ${allCookies.length}\n`);

  // Filter GitHub cookies
  const githubCookies = allCookies.filter(
    (c) => c.host_key.includes("github")
  );
  console.log(`GitHub cookies found: ${githubCookies.length}`);

  // Show GitHub cookie names
  console.log("\nGitHub cookies:");
  for (const cookie of githubCookies) {
    const hasEncrypted = cookie.encrypted_value && cookie.encrypted_value.length > 0;
    const hasPlain = cookie.value && cookie.value.length > 0;
    console.log(`  - ${cookie.name}@${cookie.host_key}`);
    console.log(`    Plain value: ${hasPlain ? `"${cookie.value.substring(0, 30)}..."` : "(none)"}`);
    console.log(`    Encrypted: ${hasEncrypted ? `${cookie.encrypted_value.length} bytes` : "(none)"}`);
  }

  // Try to decrypt GitHub cookies
  console.log("\n\nDecrypting GitHub cookies...");
  try {
    const decrypted = await decryptCookies(githubCookies, userDataDir, "chrome");
    console.log(`Successfully decrypted: ${decrypted.length}`);

    console.log("\nDecrypted GitHub cookies:");
    for (const cookie of decrypted) {
      console.log(`  - ${cookie.name}@${cookie.domain}`);
      console.log(`    Value: "${cookie.value.substring(0, 50)}${cookie.value.length > 50 ? '...' : ''}"`);
    }
  } catch (error) {
    console.error("Decryption failed:", error);
  }
}

main().catch(console.error);
