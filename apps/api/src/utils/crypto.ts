import crypto from "node:crypto";
import { env } from "../config/env.js";

export interface EncryptedPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
}

export interface Ed25519KeyPair {
  publicKey: string;
  privateKey: string;
}

function getEncryptionKeyBuffer(): Buffer {
  const raw = env.ENCRYPTION_KEY.trim();
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }
  const b64 = Buffer.from(raw, "base64");
  if (b64.length === 32) {
    return b64;
  }
  throw new Error(
    "ENCRYPTION_KEY must be a 32-byte hex (64 chars) or base64 string",
  );
}

export function encryptSecret(plaintext: string): EncryptedPayload {
  const key = getEncryptionKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
  };
}

export function decryptSecret(payload: EncryptedPayload): string {
  const key = getEncryptionKeyBuffer();
  const iv = Buffer.from(payload.iv, "base64");
  const authTag = Buffer.from(payload.authTag, "base64");
  const ciphertext = Buffer.from(payload.ciphertext, "base64");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

function encodeOpenSshString(buf: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(buf.length, 0);
  return Buffer.concat([len, buf]);
}

export function generateEd25519KeyPair(comment = "sre-ai"): Ed25519KeyPair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "der" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  // Ed25519 SPKI DER ends with the 32-byte raw public key
  const rawPublicKey = publicKey.subarray(-32);
  const keyType = Buffer.from("ssh-ed25519", "utf8");
  const wireFormat = Buffer.concat([
    encodeOpenSshString(keyType),
    encodeOpenSshString(rawPublicKey),
  ]);

  return {
    publicKey: `ssh-ed25519 ${wireFormat.toString("base64")} ${comment}`,
    privateKey,
  };
}
