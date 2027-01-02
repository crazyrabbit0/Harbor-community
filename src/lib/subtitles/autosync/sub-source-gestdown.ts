import { safeFetch } from "@/lib/safe-fetch";
import { normalizeLang } from "@/lib/subtitles/language";
import type { SubSearchQuery } from "@/lib/subtitles/types";
import {
  isSeries,
  wantedLangs,
  markRateLimited,
  type ProviderCtx,
  type SourceSubCandidate,
  type SubSource,
} from "./sub-sources";

const BASE = "https://api.gestdown.info";
/** Codes that Gestdown writes in another way. It answers 423 for one it does not know. */
const OWN_CODES: Record<string, string> = { tl: "fil" };

type GestSub = {
  subtitleId?: string;
  version?: string;
  language?: string;
  downloadUri?: string;
  completed?: boolean;
  hearingImpaired?: boolean;
};

/** Throws when Gestdown gave no answer, which is not the same as a show it does not know. */
async function resolveShowId(q: SubSearchQuery, ctx: ProviderCtx): Promise<string | null> {
  const tvdb = (q as { tvdbId?: number | string }).tvdbId;
  const path = tvdb
    ? `/shows/external/tvdb/${encodeURIComponent(String(tvdb))}`
    : q.title
      ? `/shows/search/${encodeURIComponent(q.title)}`
      : null;
  if (!path) return null;
  const res = await safeFetch(`${BASE}${path}`, {
    headers: { "User-Agent": ctx.userAgent, Accept: "application/json" },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Gestdown returned ${res.status}`);
  const data = (await res.json()) as {
    shows?: Array<{ id?: string }>;
    id?: string;
  } | null;
  return data?.id ?? data?.shows?.[0]?.id ?? null;
}

export const gestdownSource: SubSource = {
  id: "gestdown",
  supportsHash: false,
  supportsMovie: false,
  supportsTv: true,
  async search(q: SubSearchQuery, ctx: ProviderCtx): Promise<SourceSubCandidate[] | null> {
    if (!isSeries(q) || q.season == null || q.episode == null) return [];
    const showId = await resolveShowId(q, ctx);
    if (!showId) return [];
    const idConfirmed = (q as { tvdbId?: unknown }).tvdbId != null;
    const codes = wantedLangs(q);
    const out: SourceSubCandidate[] = [];
    let unanswered = false;
    for (const code of codes.length ? codes : ["en"]) {
      const url = `${BASE}/subtitles/get/${showId}/${q.season}/${q.episode}/${encodeURIComponent(OWN_CODES[code] ?? code)}`;
      let res: Response;
      try {
        res = await safeFetch(url, {
          headers: { "User-Agent": ctx.userAgent, Accept: "application/json" },
        });
      } catch {
        unanswered = true;
        continue;
      }
      if (res.status === 429) {
        markRateLimited("gestdown", 30);
        return null;
      }
      const data = (res.ok ? await res.json().catch(() => null) : null) as {
        matchingSubtitles?: GestSub[];
      } | null;
      if (!data && res.status !== 404) unanswered = true;
      const rows = Array.isArray(data?.matchingSubtitles)
        ? (data as { matchingSubtitles: GestSub[] }).matchingSubtitles
        : [];
      for (const r of rows) {
        if (r.completed !== true || !r.downloadUri) continue;
        out.push({
          provider: "gestdown",
          id: r.subtitleId ?? r.downloadUri,
          url: `${BASE}${r.downloadUri}`,
          pageUrl: null,
          lang: normalizeLang(r.language ?? code),
          release: r.version ?? null,
          format: "srt",
          hearingImpaired: r.hearingImpaired === true,
          foreignOnly: false,
          machineTranslated: false,
          fps: null,
          downloads: 0,
          fromTrusted: true,
          hashMatched: false,
          langConfirmed: true,
          episodeConfirmed: true,
          idConfirmed,
          matchScore: 0,
        });
      }
    }
    return unanswered && out.length === 0 ? null : out;
  },
};
