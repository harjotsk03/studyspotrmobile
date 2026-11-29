import { API_BASE_URL } from "../constants/Api";

export type CommunityLink = {
  id: string;
  label: string;
  url: string;
  position: number;
};

export const MAX_LINK_LABEL = 40;
export const MAX_COMMUNITY_LINKS = 20;

function headers(token: string, json = false) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}

async function parse(res: Response) {
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(json?.error ?? `HTTP ${res.status}`);
  }
  return json;
}

const base = (communityId: string) =>
  `${API_BASE_URL}/api/v1/communities/${communityId}/links`;

export async function fetchCommunityLinks(token: string, communityId: string) {
  const json = await parse(await fetch(base(communityId), { headers: headers(token) }));
  return {
    links: (json?.links ?? []) as CommunityLink[],
    canManage: json?.can_manage === true,
  };
}

export async function createCommunityLink(
  token: string,
  communityId: string,
  input: { label: string; url: string },
) {
  const json = await parse(
    await fetch(base(communityId), {
      method: "POST",
      headers: headers(token, true),
      body: JSON.stringify(input),
    }),
  );
  return json.link as CommunityLink;
}

export async function updateCommunityLink(
  token: string,
  communityId: string,
  linkId: string,
  input: { label: string; url: string },
) {
  const json = await parse(
    await fetch(`${base(communityId)}/${linkId}`, {
      method: "PATCH",
      headers: headers(token, true),
      body: JSON.stringify(input),
    }),
  );
  return json.link as CommunityLink;
}

export async function deleteCommunityLink(
  token: string,
  communityId: string,
  linkId: string,
) {
  await parse(
    await fetch(`${base(communityId)}/${linkId}`, {
      method: "DELETE",
      headers: headers(token),
    }),
  );
}

export async function reorderCommunityLinks(
  token: string,
  communityId: string,
  ids: string[],
) {
  await parse(
    await fetch(`${base(communityId)}/order`, {
      method: "PUT",
      headers: headers(token, true),
      body: JSON.stringify({ ids }),
    }),
  );
}

/** Friendly host for a link, e.g. "discord.gg". */
export function linkHost(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
