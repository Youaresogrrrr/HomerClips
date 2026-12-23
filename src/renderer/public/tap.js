// Sends what it hears, as stereo blocks.
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.reset(); }
  reset() { this.block = new Float32Array(1024 * 2); this.at = 0; }
  process([input]) {
    for (let i = 0; i < 128; i++) {
      const left = input[0]?.[i] ?? 0;
      this.block[this.at++] = left;
      this.block[this.at++] = input[1]?.[i] ?? left;
    }
    if (this.at === this.block.length) { this.port.postMessage(this.block.buffer, [this.block.buffer]); this.reset(); }
    return true;
  }
}
registerProcessor('tap', Tap);
