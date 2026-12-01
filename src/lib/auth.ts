/** Passcode-based access control for a single-user self-hosted deployment (APP_PASSCODE). */
export async function authToken(passcode: string) {
  const data = new TextEncoder().encode("mandarin-lab:" + passcode + ":" + (process.env.AUTH_SECRET || ""));
  const h = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
