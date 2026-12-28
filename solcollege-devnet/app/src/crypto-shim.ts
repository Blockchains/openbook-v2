import { sha256 } from "@noble/hashes/sha256";
import { Buffer } from "buffer";
export function createHash(_alg: string) {
  const chunks: Uint8Array[] = [];
  return {
    update(data: string | Uint8Array) {
      chunks.push(typeof data === "string" ? new TextEncoder().encode(data) : data);
      return this;
    },
    digest() {
      const total = chunks.reduce((a, b) => a + b.length, 0);
      const merged = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) { merged.set(c, off); off += c.length; }
      return Buffer.from(sha256(merged));
    }
  };
}
export default { createHash };
