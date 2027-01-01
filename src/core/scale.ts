const MAX_HEX_CHARS = 64 * 1024 * 1024; // 32 MiB decoded payload ceiling
const MAX_VEC_LENGTH = 1_000_000;
const HEX_RE = /^[0-9a-fA-F]*$/;

export function hexToBytes(hex: string): Uint8Array {
  if (typeof hex !== "string") {
    throw new Error(`Invalid hex input type: ${typeof hex}`);
  }
  const clean = hex.startsWith("0x") || hex.startsWith("0X") ? hex.slice(2) : hex;
  if (clean.length > MAX_HEX_CHARS) {
    throw new Error(`Hex payload exceeds maximum length: ${clean.length}`);
  }
  if (clean.length % 2 !== 0) {
    throw new Error(`Invalid hex string length: ${clean.length}`);
  }
  if (!HEX_RE.test(clean)) {
    throw new Error("Invalid hex byte character in payload");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "0x";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function encodeU16LE(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new Error(`u16 out of range: ${value}`);
  }
  const lo = value & 0xff;
  const hi = (value >> 8) & 0xff;
  return `0x${lo.toString(16).padStart(2, "0")}${hi.toString(16).padStart(2, "0")}`;
}

export function encodeCompact(value: number | bigint): Uint8Array {
  if (typeof value === "number" && (!Number.isInteger(value) || !Number.isSafeInteger(value))) {
    throw new Error(`Compact integer must be a safe integer or bigint: ${value}`);
  }
  const v = BigInt(value);
  if (v < 0n) throw new Error(`Compact integer cannot be negative: ${v}`);
  if (v <= 63n) {
    return Uint8Array.of(Number(v << 2n));
  }
  if (v <= 16383n) {
    const enc = Number((v << 2n) | 1n);
    return Uint8Array.of(enc & 0xff, (enc >> 8) & 0xff);
  }
  if (v <= 1073741823n) {
    const enc = Number((v << 2n) | 2n);
    return Uint8Array.of(
      enc & 0xff,
      (enc >> 8) & 0xff,
      (enc >> 16) & 0xff,
      (enc >> 24) & 0xff
    );
  }
  const bytes: number[] = [];
  let rem = v;
  while (rem > 0n) {
    bytes.push(Number(rem & 0xffn));
    rem >>= 8n;
  }
  if (bytes.length < 4 || bytes.length > 67) {
    throw new Error(`Compact big-int length out of range: ${bytes.length}`);
  }
  const prefix = ((bytes.length - 4) << 2) | 3;
  return Uint8Array.of(prefix, ...bytes);
}

const utf8Decoder = new TextDecoder("utf-8", { fatal: false });

export class ScaleReader {
  public readonly bytes: Uint8Array;
  public offset: number;

  constructor(input: Uint8Array | string) {
    if (typeof input === "string") {
      this.bytes = hexToBytes(input);
    } else if (input instanceof Uint8Array) {
      this.bytes = input;
    } else {
      throw new Error(`ScaleReader expects Uint8Array or hex string, got ${typeof input}`);
    }
    this.offset = 0;
  }

  get remaining(): number {
    return this.bytes.length - this.offset;
  }

  private ensure(n: number): void {
    if (!Number.isSafeInteger(n) || n < 0) {
      throw new Error(`Invalid SCALE read length: ${n}`);
    }
    if (n > this.bytes.length - this.offset) {
      throw new Error(
        `SCALE EOF: need ${n} byte(s) at offset ${this.offset}, length ${this.bytes.length}`
      );
    }
  }

  readU8(): number {
    this.ensure(1);
    return this.bytes[this.offset++];
  }

  readBool(): boolean {
    const b = this.readU8();
    if (b === 0) return false;
    if (b === 1) return true;
    throw new Error(`Invalid SCALE bool byte 0x${b.toString(16)} at offset ${this.offset - 1}`);
  }

  readU16(): number {
    this.ensure(2);
    const val = this.bytes[this.offset] | (this.bytes[this.offset + 1] << 8);
    this.offset += 2;
    return val >>> 0;
  }

  readU32(): number {
    this.ensure(4);
    const val =
      (this.bytes[this.offset] |
        (this.bytes[this.offset + 1] << 8) |
        (this.bytes[this.offset + 2] << 16) |
        (this.bytes[this.offset + 3] << 24)) >>>
      0;
    this.offset += 4;
    return val;
  }

  readU64(): bigint {
    this.ensure(8);
    let val = 0n;
    for (let i = 7; i >= 0; i--) {
      val = (val << 8n) | BigInt(this.bytes[this.offset + i]);
    }
    this.offset += 8;
    return val;
  }

  readU128(): bigint {
    this.ensure(16);
    let val = 0n;
    for (let i = 15; i >= 0; i--) {
      val = (val << 8n) | BigInt(this.bytes[this.offset + i]);
    }
    this.offset += 16;
    return val;
  }

  readI128(): bigint {
    const u = this.readU128();
    const signBit = 1n << 127n;
    return (u & signBit) !== 0n ? u - (1n << 128n) : u;
  }

  readI96F32(): { raw: bigint; value: number } {
    const raw = this.readI128();
    // 2^32 = 4294967296
    const value = Number(raw) / 4294967296;
    return { raw, value };
  }

  readFixedBytes(n: number): Uint8Array {
    this.ensure(n);
    const slice = this.bytes.slice(this.offset, this.offset + n);
    this.offset += n;
    return slice;
  }

  readCompact(): bigint {
    this.ensure(1);
    const first = this.bytes[this.offset++];
    const mode = first & 0x03;
    if (mode === 0) {
      return BigInt(first >> 2);
    }
    if (mode === 1) {
      this.ensure(1);
      const b1 = this.bytes[this.offset++];
      const val = (first | (b1 << 8)) >>> 2;
      if (val < 64) {
        throw new Error(`Non-canonical SCALE compact mode-1 value ${val} at offset ${this.offset - 2}`);
      }
      return BigInt(val);
    }
    if (mode === 2) {
      this.ensure(3);
      const b1 = this.bytes[this.offset++];
      const b2 = this.bytes[this.offset++];
      const b3 = this.bytes[this.offset++];
      const combined = (first | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 2;
      if (combined < 16384) {
        throw new Error(
          `Non-canonical SCALE compact mode-2 value ${combined} at offset ${this.offset - 4}`
        );
      }
      return BigInt(combined);
    }
    const len = (first >> 2) + 4;
    this.ensure(len);
    const msb = this.bytes[this.offset + len - 1];
    if (len > 4 && msb === 0) {
      throw new Error(`Non-canonical SCALE compact mode-3 trailing zero byte at offset ${this.offset - 1}`);
    }
    let val = 0n;
    for (let i = len - 1; i >= 0; i--) {
      val = (val << 8n) | BigInt(this.bytes[this.offset + i]);
    }
    this.offset += len;
    if (val < 1073741824n) {
      throw new Error(`Non-canonical SCALE compact mode-3 value ${val} at offset ${this.offset - len - 1}`);
    }
    return val;
  }

  readCompactNumber(): number {
    const v = this.readCompact();
    if (v > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error(`Compact integer exceeds MAX_SAFE_INTEGER: ${v}`);
    }
    return Number(v);
  }

  readBytesVec(): Uint8Array {
    const len = this.readCompactNumber();
    if (len > MAX_VEC_LENGTH) {
      throw new Error(`SCALE byte vector exceeds max length: ${len}`);
    }
    return this.readFixedBytes(len);
  }

  readString(): string {
    return utf8Decoder.decode(this.readBytesVec());
  }

  readCompactU8VecString(): string {
    const len = this.readCompactNumber();
    if (len > MAX_VEC_LENGTH) {
      throw new Error(`SCALE Compact<u8> vector exceeds max length: ${len}`);
    }
    if (len > this.remaining) {
      throw new Error(
        `SCALE EOF: need ${len} Compact<u8> element(s) at offset ${this.offset}, remaining ${this.remaining}`
      );
    }
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      const b = this.readCompactNumber();
      if (b > 0xff) {
        throw new Error(`SCALE Compact<u8> value out of range: ${b}`);
      }
      out[i] = b;
    }
    return utf8Decoder.decode(out);
  }

  readOption<T>(readInner: (r: ScaleReader) => T): T | null {
    const tag = this.readU8();
    if (tag === 0) return null;
    if (tag === 1) return readInner(this);
    throw new Error(`Invalid SCALE Option tag 0x${tag.toString(16)} at offset ${this.offset - 1}`);
  }

  readVec<T>(readItem: (r: ScaleReader) => T, minItemBytes = 1): T[] {
    const len = this.readCompactNumber();
    if (len > MAX_VEC_LENGTH) {
      throw new Error(`SCALE vector exceeds max length: ${len}`);
    }
    if (!Number.isSafeInteger(minItemBytes) || minItemBytes < 0) {
      throw new Error(`Invalid minItemBytes: ${minItemBytes}`);
    }
    if (minItemBytes > 0 && len > Math.floor(this.remaining / minItemBytes)) {
      throw new Error(
        `SCALE EOF: need at least ${len * minItemBytes} byte(s) for Vec of length ${len}, remaining ${this.remaining}`
      );
    }
    const out: T[] = [];
    for (let i = 0; i < len; i++) {
      out.push(readItem(this));
    }
    return out;
  }

  assertConsumed(): void {
    if (this.offset !== this.bytes.length) {
      throw new Error(
        `SCALE trailing bytes: consumed ${this.offset} of ${this.bytes.length} (${this.remaining} leftover)`
      );
    }
  }
}
