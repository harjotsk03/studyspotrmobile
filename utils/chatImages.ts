/**
 * Photos in chat ride inside the message body as `[[image:<path>]]`, the same
 * way shared spots use `[[share:…]]`. The server swaps each path for a
 * short-lived signed link in `message.images`.
 */
const IMAGE_TOKEN_RE = /\[\[image:([A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+)\]\]/g;

export function encodeImageToken(path: string): string {
  return `[[image:${path}]]`;
}

/** Removes photo tokens and reports how many there were. */
export function extractImagesFromBody(body: string): { count: number; text: string } {
  if (typeof body !== "string" || !body.includes("[[image:")) {
    return { count: 0, text: body ?? "" };
  }
  let count = 0;
  const text = body.replace(IMAGE_TOKEN_RE, () => {
    count += 1;
    return "";
  });
  return { count, text: text.replace(/\n{2,}/g, "\n").trim() };
}

/** "Photo" / "2 photos" in place of raw tokens, for previews and reply snippets. */
export function describeImagesInBody(body: string): string {
  const { count, text } = extractImagesFromBody(body);
  if (count === 0) return body;
  if (text) return text;
  return count === 1 ? "Photo" : `${count} photos`;
}
