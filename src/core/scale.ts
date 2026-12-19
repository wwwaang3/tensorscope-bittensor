export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith("0x") || hex.startsWith("0X") ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0) {
    throw new Error(`Invalid hex string length: ${clean.length}`);
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) {
      throw new Error(`Invalid hex byte at index ${i * 2}`);
    }
    out[i] = byte;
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
    this.bytes = typeof input === "string" ? hexToBytes(input) : input;
    this.offset = 0;
  }

  get remaining(): number {
    return this.bytes.length - this.offset;
  }

  private ensure(n: number): void {
    if (this.offset + n > this.bytes.length) {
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
      return BigInt(((first | (b1 << 8)) >>> 2));
    }
    if (mode === 2) {
      this.ensure(3);
      const b1 = this.bytes[this.offset++];
      const b2 = this.bytes[this.offset++];
      const b3 = this.bytes[this.offset++];
      const combined = ((first | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 2);
      return BigInt(combined);
    }
    const len = (first >> 2) + 4;
    this.ensure(len);
    let val = 0n;
    for (let i = len - 1; i >= 0; i--) {
      val = (val << 8n) | BigInt(this.bytes[this.offset + i]);
    }
    this.offset += len;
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
    return this.readFixedBytes(len);
  }

  readString(): string {
    return utf8Decoder.decode(this.readBytesVec());
  }

  readCompactU8VecString(): string {
    const len = this.readCompactNumber();
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      out[i] = this.readCompactNumber() & 0xff;
    }
    return utf8Decoder.decode(out);
  }

  readOption<T>(readInner: (r: ScaleReader) => T): T | null {
    const tag = this.readU8();
    if (tag === 0) return null;
    if (tag === 1) return readInner(this);
    throw new Error(`Invalid SCALE Option tag 0x${tag.toString(16)} at offset ${this.offset - 1}`);
  }

  readVec<T>(readItem: (r: ScaleReader) => T): T[] {
    const len = this.readCompactNumber();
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
