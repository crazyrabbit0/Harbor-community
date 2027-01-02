import { absoluteNumberPastSeason } from "@/lib/episode-absolute";
import type { PlayerSrc } from "@/lib/view";
import { otherTitlesOf } from "./other-titles";
import {
  detectSource,
  groupInLabels,
  groupOf,
  numberAfterDash,
  parseRelease,
  withoutTitle,
  type StreamTags,
} from "./release-match";

export type StreamHints = {
  title?: string | null;
  /** The title in other languages, since the file's name may be in one of them. */
  otherTitles?: readonly string[] | null;
  release?: string | null;
  /** The group the stream's labels name, for a release text that names none. */
  releaseGroup?: string | null;
  /** The stream's title, for what its file name leaves out. */
  labels?: string | null;
  source?: string | null;
  resolution?: string | null;
  season?: number | null;
  episode?: number | null;
  /** See StreamTags.absoluteEpisode. */
  absoluteEpisode?: number | null;
};

/** `searched` is the number the search asked for, used when the episode itself has none of the providers. */
export function streamHintsOf(
  src: PlayerSrc,
  searched?: { season?: number; episode?: number } | null,
): StreamHints {
  const { meta, episode, streamRef } = src;
  const own = {
    season: episode?.imdbSeason ?? episode?.season,
    episode: episode?.imdbEpisode ?? episode?.episode,
  };
  const labels = streamRef?.title ?? streamRef?.parsedTitle ?? null;
  const number = searched?.episode != null && episode?.imdbEpisode == null ? searched : own;
  return {
    title: meta.name ?? null,
    otherTitles: otherTitlesOf(meta),
    release: streamRef?.resolvedFilename?.trim() || labels,
    releaseGroup: streamRef?.releaseGroup ?? null,
    labels,
    source: streamRef?.source ?? null,
    resolution: streamRef?.resolution ?? null,
    season: number.season ?? null,
    episode: number.episode ?? null,
    absoluteEpisode: absoluteNumberPastSeason(meta.videos, episode?.season, episode?.episode),
  };
}

export function streamTagsOf(hints: StreamHints): StreamTags {
  const untitled = (text: string | null | undefined) =>
    withoutTitle(text ?? "", hints.title, hints.otherTitles);
  const release = untitled(hints.release);
  const parsed = parseRelease(release);
  const stated = groupOf(hints.releaseGroup);
  const isLabel = hints.release != null && hints.release === hints.labels;
  // Its group is left out, since such a title often names the tracker too.
  const labels = parseRelease(untitled(hints.labels));
  // A number without a season counts through the show, so it never goes with the season of a file name.
  const seasonless = hints.season == null ? (hints.episode ?? null) : null;
  const episode = seasonless == null ? hints.episode : null;
  const numberInName = parsed.episode ?? numberAfterDash(release);
  return {
    ...parsed,
    group: isLabel ? (groupInLabels(release) ?? stated) : (parsed.group ?? stated),
    seasonlessEpisode: seasonless,
    title: hints.title,
    otherTitles: hints.otherTitles,
    absoluteEpisode: hints.absoluteEpisode,
    ownNumberFirst: numberInName == null || numberInName !== hints.absoluteEpisode,
    // The release name is more specific than the addon's broad source badge.
    // For example, a stream may be labelled "BluRay" while its release name
    // identifies it as a REMUX. Do not discard that stronger timing evidence.
    source: parsed.source ?? labels.source ?? detectSource(hints.source),
    resolution: parsed.resolution ?? labels.resolution ?? normalizeResolution(hints.resolution),
    edition: parsed.edition.length > 0 ? parsed.edition : labels.edition,
    hdr: parsed.hdr.length > 0 ? parsed.hdr : labels.hdr,
    season: hints.season ?? parsed.season,
    episode: episode ?? parsed.episode,
    episodeEnd: episode ?? parsed.episodeEnd,
  };
}

function normalizeResolution(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const value = raw.toLowerCase();
  if (value === "4k" || value === "uhd" || value.includes("2160")) return "2160p";
  const match = value.match(/(2160|1080|720|576|480)/);
  return match ? `${match[1]}p` : null;
}
