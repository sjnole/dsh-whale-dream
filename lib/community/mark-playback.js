// Playback for the two supplied 512 px particle animations only. Each original
// frame is independent (transparent, restore to background). The files end
// with a second GIF header and spend part of each cycle almost fully blank.
// Use the visible portion, reversing at the ends to keep the movement smooth.
// Preserve the frame bytes and timings. No runtime drawing or animation timer.
const sources = new Map();
export function markPlayback(source, still = false) {
  // The two different palettes can share the same file tail.
  const cached = sources.get(source)?.[+still];
  if (cached) return cached;
  try {
    const data = atob(source.slice(source.indexOf(",") + 1));
    const byte = offset => data.charCodeAt(offset);
    const paletteSize = flags => flags & 128 ? 6 << (flags & 7) : 0;
    let cursor = 13 + paletteSize(byte(10));
    const skipBlocks = () => {
      while (byte(cursor) > 0) cursor += byte(cursor) + 1;
      if (byte(cursor++) !== 0) throw Error("Invalid GIF block");
    };
    let start = -1;
    const frames = [];
    while (cursor < data.length) {
      if (byte(cursor) === 0x21) {
        if (byte(cursor + 1) === 0xf9) {
          if (byte(cursor + 3) !== 9) return source;
          start = cursor;
        }
        cursor += 2;
        skipBlocks();
      } else if (byte(cursor) === 0x2c && start >= 0) {
        cursor += 11 + paletteSize(byte(cursor + 9));
        skipBlocks();
        frames.push({ start, end: cursor });
        start = -1;
      } else break;
    }
    if (frames.length !== 103) return source;
    const header = data.slice(0, frames[0].start);
    const visible = still ? [frames[43]] : frames.slice(25, 77);
    const cycle = still ? visible : visible.concat(visible.slice(1, -1).reverse());
    const encoded = btoa(header + cycle.map(({start, end}) => data.slice(start, end)).join("") + ";");
    const result = "data:image/gif;base64," + encoded;
    if (!sources.has(source)) sources.set(source, []);
    sources.get(source)[+still] = result;
    return result;
  } catch {
    return source;
  }
}
