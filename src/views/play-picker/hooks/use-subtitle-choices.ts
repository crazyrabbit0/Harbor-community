import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import type { Addon } from "@/lib/addons";
import { gatherSubtitleAddons } from "@/lib/subtitles/addon-source";
import { languageName } from "@/lib/subtitles/language";
import { subtitleStreamFilename } from "@/lib/subtitles/provider-label";
import { subtitleFileQuery } from "@/lib/subtitles/file-hints";
import {
  deduplicateAndRankSubtitleResults,
  rankSubtitleCandidates,
  searchSubtitles,
} from "@/lib/subtitles/search";
import { lookUpOtherTitles } from "@/lib/subtitles/other-titles";
import { subtitleRowKey } from "@/lib/subtitles/result-rows";
import { streamHintsOf } from "@/lib/subtitles/stream-hints";
import { resolveAnimeSearchCoords } from "@/lib/subtitles/anime-numbering";
import type { SubResult } from "@/lib/subtitles/types";
import { useSettings } from "@/lib/settings";
import { buildStreamIds } from "@/lib/streams/stream-ids";
import type { PlayerSrc } from "@/lib/view";

export type SubtitleLangGroup = { langKey: string; langDisplay: string; items: SubResult[] };

function isAnimeSrc(src: PlayerSrc): boolean {
  return (
    !!src.meta.id?.startsWith("kitsu:") ||
    !!src.meta.id?.startsWith("mal:") ||
    (src.meta.genres ?? []).some((g) => g.toLowerCase() === "anime")
  );
}

function isJapanese(lang: string): boolean {
  const l = lang.trim().toLowerCase();
  return l === "ja" || l === "jpn" || l === "jp" || l === "japanese";
}

export function useSubtitleChoices(src: PlayerSrc) {
  const { settings } = useSettings();
  const { authKey } = useAuth();
  const [results, setResults] = useState<SubResult[] | null>(null);
  const [searched, setSearched] = useState<{ season?: number; episode?: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const preferredLangs = useMemo(() => {
    const primary = settings.preferredSubLangs?.length
      ? settings.preferredSubLangs
      : (settings.preferredLanguages ?? []);
    const base = primary.length > 0 ? primary : ["English"];
    return isAnimeSrc(src) ? base : base.filter((l) => !isJapanese(l));
  }, [settings.preferredSubLangs, settings.preferredLanguages, src.meta.id]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    setResults(null);
    void (async () => {
      const otherTitles = lookUpOtherTitles(
        src.meta,
        src.imdbIdVerified === true ? (src.imdbId ?? null) : null,
        settings.tmdbKey,
      );
      let addons: Addon[] = [];
      try {
        addons = await gatherSubtitleAddons(authKey);
      } catch {
        addons = [];
      }
      const enabled = settings.subProvidersEnabled ?? {};
      const candidateIds = buildStreamIds(
        src.meta.id,
        src.episode,
        src.imdbId ?? null,
        src.meta.behaviorHints?.defaultVideoId ?? null,
      );
      const animeIds = candidateIds.some((i) => i.startsWith("kitsu:") || i.startsWith("mal:"));
      const imdbEpAligned =
        !animeIds ||
        src.episode?.imdbEpisode == null ||
        src.episode.episode === src.episode.imdbEpisode;
      try {
        const coords = await resolveAnimeSearchCoords({
          isAnime: isAnimeSrc(src),
          metaId: src.meta.id,
          imdbId: src.imdbId ?? (src.meta.id?.startsWith("tt") ? src.meta.id : undefined),
          imdbVerified: src.imdbIdVerified === true || !!src.meta.id?.startsWith("tt"),
          episode: src.episode,
        });
        const number = {
          season: coords
            ? coords.season
            : imdbEpAligned
              ? (src.episode?.imdbSeason ?? src.episode?.season)
              : src.episode?.season,
          episode: coords
            ? coords.episode
            : imdbEpAligned
              ? (src.episode?.imdbEpisode ?? src.episode?.episode)
              : src.episode?.episode,
        };
        const found = await searchSubtitles(
          {
            imdbId: src.imdbId ?? (src.meta.id?.startsWith("tt") ? src.meta.id : undefined),
            stremioId: src.meta.id,
            candidateIds,
            title: src.meta.name,
            type: src.meta.type === "series" ? "series" : "movie",
            ...number,
            langs: preferredLangs,
            filename: subtitleStreamFilename(src),
            ...subtitleFileQuery(src.streamRef),
          },
          {
            timeoutMs: 7_000,
            providers: {
              wyzie: enabled.wyzie === true,
              addons: enabled.addons !== false,
              opensubtitles: enabled.opensubtitles !== false,
            },
            wyzieApiKey: settings.wyzieApiKey || null,
            addons,
            preferredLangs,
            streamHints: streamHintsOf(src, number),
            extra: {
              userAgent: "Harbor",
              netAllowed: true,
              subdlApiKey: settings.subdlApiKey || null,
              subsourceApiKey: settings.subsourceApiKey || null,
              enabled: {
                subdl: enabled.subdl === true,
                subsource: enabled.subsource === true,
              },
            },
          },
        );
        await otherTitles;
        if (!cancelled) {
          setSearched(number);
          setResults(
            otherTitles
              ? deduplicateAndRankSubtitleResults(found, preferredLangs, streamHintsOf(src, number))
              : found,
          );
          setLoading(false);
        }
      } catch {
        if (!cancelled) {
          setError(true);
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    src.url,
    authKey,
    preferredLangs,
    settings.subProvidersEnabled,
    settings.subdlApiKey,
    settings.subsourceApiKey,
  ]);

  const groups = useMemo<SubtitleLangGroup[]>(() => {
    if (!results) return [];
    const m = new Map<string, SubResult[]>();
    for (const r of results) {
      const key = languageName(r.lang);
      const arr = m.get(key) ?? [];
      arr.push(r);
      m.set(key, arr);
    }
    return [...m.entries()].map(([langDisplay, items]) => ({
      langKey: langDisplay,
      langDisplay,
      items,
    }));
  }, [results]);

  const bestKey = useMemo(() => {
    if (!results?.length) return null;
    const ranked = rankSubtitleCandidates(results, preferredLangs, streamHintsOf(src, searched));
    return ranked[0] ? subtitleRowKey(ranked[0]) : null;
  }, [results, preferredLangs, src, searched]);

  return { loading, error, results, groups, bestKey };
}
