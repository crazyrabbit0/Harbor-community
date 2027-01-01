import {
  homeAddonSubtitleUrl,
  isHomeAddonSubtitleUrl,
  isLocalAddonSubtitleUrl,
} from "@/lib/subtitles/provider-url";
import type { StreamSubtitle } from "./types";

export type StreamSubtitleSeed = {
  url: string;
  lang?: string;
  id?: string;
  trustedSource?: boolean;
  /** See SubResult.homeNetwork. */
  homeNetwork?: boolean;
};

function textOf(value: unknown): string | undefined {
  return typeof value === "string" || typeof value === "number" ? String(value) : undefined;
}

/**
 * Stream-attached subtitles keep the streaming addon's local trust: a
 * user-installed addon on a local address serves its own subtitles, while a
 * public addon never gains local reach and its subtitles stay
 * public-network-only.
 */
export function streamSubtitles(stream: {
  subtitles?: StreamSubtitle[];
  addonUrl?: string;
}): StreamSubtitleSeed[] | undefined {
  const { subtitles, addonUrl } = stream;
  // Addons send this list, so it can hold anything.
  if (!Array.isArray(subtitles)) return undefined;
  return subtitles
    .filter((s) => typeof s?.url === "string")
    .map((s) => {
      const url = addonUrl ? homeAddonSubtitleUrl(s.url, addonUrl) : s.url;
      return {
        url,
        lang: textOf(s.lang),
        id: textOf(s.id),
        ...(addonUrl && isLocalAddonSubtitleUrl(url, addonUrl)
          ? { trustedSource: true as const }
          : {}),
        ...(addonUrl && isHomeAddonSubtitleUrl(url, addonUrl)
          ? { homeNetwork: true as const }
          : {}),
      };
    });
}
