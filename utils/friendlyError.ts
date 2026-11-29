export type FriendlyError = {
  title: string;
  message: string;
  offline: boolean;
};

const NETWORK_PATTERN =
  /network request failed|fetch failed|failed to fetch|network error|timed out|timeout|offline|internet|econn|enotfound|load failed/i;

/**
 * Turn raw error strings ("Network request failed", "fetch failed",
 * "HTTP 500") into copy a person would actually want to read.
 */
export function friendlyError(raw?: string | null): FriendlyError {
  const text = (raw ?? "").trim();

  if (!text || NETWORK_PATTERN.test(text)) {
    return {
      title: "Can't connect",
      message: "Check your internet connection and try again.",
      offline: true,
    };
  }

  if (/\b(5\d\d)\b|server error|bad gateway|unavailable/i.test(text)) {
    return {
      title: "Something went wrong on our end",
      message: "We're having trouble right now. Please try again in a moment.",
      offline: false,
    };
  }

  if (/\b(401|403)\b|unauthor|forbidden/i.test(text)) {
    return {
      title: "Session expired",
      message: "Please sign in again to continue.",
      offline: false,
    };
  }

  return {
    title: "Something went wrong",
    message: "We couldn't load this right now. Please try again.",
    offline: false,
  };
}
