import { Buffer } from "buffer";

// @solana/web3.js and bs58 expect a Node-style Buffer in the browser.
if (typeof globalThis.Buffer === "undefined") {
  (globalThis as any).Buffer = Buffer;
}
