// /.well-known/security.txt (RFC 9116), written by tools/build.mjs: where to report a
// security problem with the game, its site, its api or its pitch server (the security
// scan of 2026-12-04). The contact is the support page, never an address: the one
// address the site shows stays on the support pages (SUPPORT_EMAIL in site.mjs).
// Expires is a year from the build, so every deploy keeps it current.
export const SECURITY_TXT_PATH = ".well-known/security.txt";
const YEAR_MS = 365 * 24 * 3600 * 1000;

export function securityTxt(origin, now = Date.now()) {
  const expires = new Date(now + YEAR_MS)
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z");
  return [
    `Contact: ${origin}/support/`,
    `Expires: ${expires}`,
    "Preferred-Languages: en",
    `Canonical: ${origin}/${SECURITY_TXT_PATH}`,
    "",
  ].join("\n");
}
