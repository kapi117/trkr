// AES-256-GCM for secrets at rest (e.g. Garmin tokens). Key: TRKR_ENCRYPTION_KEY (base64, 32 bytes).
async function key() {
  const raw = process.env.TRKR_ENCRYPTION_KEY;
  if (!raw) throw new Error("TRKR_ENCRYPTION_KEY is not set");
  return crypto.subtle.importKey("raw", Buffer.from(raw, "base64"), "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encrypt(plain: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), new TextEncoder().encode(plain));
  return `${Buffer.from(iv).toString("base64url")}.${Buffer.from(data).toString("base64url")}`;
}

export async function decrypt(blob: string) {
  const [iv, data] = blob.split(".");
  const out = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: Buffer.from(iv, "base64url") },
    await key(),
    Buffer.from(data, "base64url"),
  );
  return new TextDecoder().decode(out);
}
