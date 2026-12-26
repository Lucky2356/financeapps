// The server accepts a 32 MiB JSON envelope. Leave the v1 JSON payload
// unchanged for every book that fits, including old clients' local copies.
// Only oversized books use gzip INSIDE the authenticated ciphertext.
const threshold = 24 * 1024 * 1024 - 512;
const maxInflated = 256 * 1024 * 1024;

export async function packBook(data: Uint8Array<ArrayBuffer>) {
  if (
    data.length < threshold ||
    data.length > maxInflated ||
    typeof CompressionStream === "undefined" ||
    typeof DecompressionStream === "undefined"
  )
    return data;
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream("gzip"));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  return compressed.length < data.length ? compressed : data;
}

export async function unpackBook(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder();
  // JSON encoded as UTF-8 cannot begin with the gzip magic.
  if (bytes[0] !== 31 || bytes[1] !== 139) return decoder.decode(bytes);
  const reader = new Blob([buffer])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"))
    .getReader();
  const parts: string[] = [];
  let size = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > maxInflated) {
      await reader.cancel();
      throw new RangeError("Book exceeds supported size");
    }
    parts.push(decoder.decode(chunk.value, { stream: true }));
  }
  parts.push(decoder.decode());
  return parts.join("");
}
