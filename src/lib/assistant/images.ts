import type { UIMessage } from "ai";

/** Image input helpers shared by the chat UI and the chat route. Pure, no server or browser imports. */
export const MAX_IMAGES = 4;
export const IMAGE_PLACEHOLDER = "[image]";

type Part = UIMessage["parts"][number];

const isImageFile = (p: Part) => p.type === "file" && typeof p.mediaType === "string" && p.mediaType.startsWith("image/");

/** Replace every image file part with a "[image]" text part (used for persistence and for older turns). */
export function stripImages(messages: UIMessage[]): UIMessage[] {
  return messages.map((m) =>
    m.parts.some(isImageFile)
      ? { ...m, parts: m.parts.map((p): Part => (isImageFile(p) ? { type: "text", text: IMAGE_PLACEHOLDER } : p)) }
      : m,
  );
}

/**
 * Keep image data only on the newest user message (capped at MAX_IMAGES); older turns keep a
 * placeholder so the request body stays small. Non-image files are dropped.
 */
export function imagesForLastTurnOnly(messages: UIMessage[]): UIMessage[] {
  let last = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      last = i;
      break;
    }
  }
  return messages.map((m, i) => {
    if (!m.parts.some((p) => p.type === "file")) return m;
    let kept = 0;
    return {
      ...m,
      parts: m.parts.map((p): Part => {
        if (p.type !== "file") return p;
        const ok = i === last && isImageFile(p) && p.url.startsWith("data:image/") && kept < MAX_IMAGES;
        if (ok) {
          kept++;
          return p;
        }
        return { type: "text", text: IMAGE_PLACEHOLDER };
      }),
    };
  });
}

export function countImages(message: UIMessage | undefined) {
  return message ? message.parts.filter(isImageFile).length : 0;
}
