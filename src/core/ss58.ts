import { blake2b } from "@noble/hashes/blake2.js";

const SS58_PREFIX = new TextEncoder().encode("SS58PRE");
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP = new Map<string, number>();
for (let i = 0; i < BASE58_ALPHABET.length; i++) {
  BASE58_MAP.set(BASE58_ALPHABET[i], i);
}

function encodeBase58(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;

  let num = 0n;
  for (let i = 0; i < bytes.length; i++) {
    num = (num << 8n) | BigInt(bytes[i]);
  }
  const chars: string[] = [];
  while (num > 0n) {
    const rem = Number(num % 58n);
    num /= 58n;
    chars.push(BASE58_ALPHABET[rem]);
  }
  for (let i = 0; i < zeros; i++) chars.push("1");
  chars.reverse();
  return chars.join("");
}

const MAX_SS58_STRING_LENGTH = 64;

function decodeBase58(str: string): Uint8Array {
  if (typeof str !== "string" || str.length === 0) {
    throw new Error("Empty Base58 string");
  }
  if (str.length > MAX_SS58_STRING_LENGTH) {
    throw new Error(`SS58 Base58 string too long: ${str.length}`);
  }
  let zeros = 0;
  while (zeros < str.length && str[zeros] === "1") zeros++;

  let num = 0n;
  for (let i = 0; i < str.length; i++) {
    const val = BASE58_MAP.get(str[i]);
    if (val === undefined) {
      throw new Error(`Invalid Base58 character '${str[i]}' at index ${i}`);
    }
    num = num * 58n + BigInt(val);
  }
  const body: number[] = [];
  while (num > 0n) {
    body.push(Number(num & 0xffn));
    num >>= 8n;
  }
  body.reverse();
  const out = new Uint8Array(zeros + body.length);
  out.set(body, zeros);
  return out;
}

function prefixBytes(networkPrefix: number): Uint8Array {
  if (!Number.isInteger(networkPrefix) || networkPrefix < 0 || networkPrefix > 16383) {
    throw new Error(`SS58 prefix out of range: ${networkPrefix}`);
  }
  if (networkPrefix === 46 || networkPrefix === 47) {
    throw new Error(`SS58 prefix ${networkPrefix} is reserved`);
  }
  if (networkPrefix < 64) {
    return Uint8Array.of(networkPrefix);
  }
  const ident = networkPrefix & 0x3fff;
  const first = ((ident & 0xfc) >> 2) | 0x40;
  const second = (ident >> 8) | ((ident & 0x03) << 6);
  return Uint8Array.of(first, second);
}

function ss58Checksum(payload: Uint8Array): Uint8Array {
  const input = new Uint8Array(SS58_PREFIX.length + payload.length);
  input.set(SS58_PREFIX, 0);
  input.set(payload, SS58_PREFIX.length);
  return blake2b(input, { dkLen: 64 }).slice(0, 2);
}

export function encodeSS58(pubkey: Uint8Array, networkPrefix = 42): string {
  if (!(pubkey instanceof Uint8Array)) {
    throw new Error("SS58 expects Uint8Array AccountId");
  }
  if (pubkey.length !== 32) {
    throw new Error(`SS58 expects 32-byte AccountId, got ${pubkey.length}`);
  }
  const pre = prefixBytes(networkPrefix);
  const payload = new Uint8Array(pre.length + 32);
  payload.set(pre, 0);
  payload.set(pubkey, pre.length);
  const check = ss58Checksum(payload);
  const full = new Uint8Array(payload.length + 2);
  full.set(payload, 0);
  full.set(check, payload.length);
  return encodeBase58(full);
}

export function decodeSS58(address: string): { prefix: number; pubkey: Uint8Array } {
  const raw = decodeBase58(address);
  if (raw.length < 35 || raw.length > 36) {
    throw new Error(`Invalid SS58 payload length: ${raw.length} bytes`);
  }
  if ((raw[0] & 0x80) !== 0) {
    throw new Error(`Invalid SS58 reserved prefix byte: 0x${raw[0].toString(16)}`);
  }
  let preLen = 1;
  let prefix = raw[0];
  if ((raw[0] & 0x40) !== 0) {
    preLen = 2;
    const b0 = raw[0];
    const b1 = raw[1];
    prefix = ((b0 & 0x3f) << 2) | (b1 >> 6) | ((b1 & 0x3f) << 8);
    if (prefix < 64) {
      throw new Error(`Non-canonical 2-byte SS58 prefix: ${prefix}`);
    }
  }
  if (prefix === 46 || prefix === 47) {
    throw new Error(`SS58 prefix ${prefix} is reserved`);
  }
  if (raw.length !== preLen + 32 + 2) {
    throw new Error(`Invalid SS58 payload length: ${raw.length}`);
  }
  const payload = raw.slice(0, preLen + 32);
  const providedCheck = raw.slice(preLen + 32);
  const expectedCheck = ss58Checksum(payload);
  if (((providedCheck[0] ^ expectedCheck[0]) | (providedCheck[1] ^ expectedCheck[1])) !== 0) {
    throw new Error("Invalid SS58 blake2b checksum");
  }
  return {
    prefix,
    pubkey: raw.slice(preLen, preLen + 32)
  };
}

export function shortSS58(address: string, head = 6, tail = 5): string {
  if (typeof address !== "string" || !address) return "";
  if (address.length <= head + tail + 2) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}
