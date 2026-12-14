import type { StudySpot } from "../context/SpotsContext";

// The old S3 bucket was deleted, so links into it will never load again.
const DEAD_PHOTO_HOSTS = ["studyspotimages.s3.us-east-2.amazonaws.com"];

/** The spot's cover photo URL, or null when it has none or it's a dead link. */
export function spotCoverUrl(spot: Pick<StudySpot, "image_url"> | null | undefined): string | null {
  const url = typeof spot?.image_url === "string" ? spot.image_url.trim() : "";
  if (!url) return null;
  if (DEAD_PHOTO_HOSTS.some((host) => url.includes(host))) return null;
  return url;
}
