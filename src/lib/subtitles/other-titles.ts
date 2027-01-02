import { lruSet } from "@/lib/cache";
import type { Meta } from "@/lib/cinemeta";
import { addonOnlyMetadata } from "@/lib/metadata-policy";
import { externalToKitsu } from "@/lib/providers/anime-mapping";
import { kitsuAnime } from "@/lib/providers/kitsu";
import { get } from "@/lib/providers/tmdb/tmdb-client";
import { withSubtitleTimeout } from "./autoload";

type OpenedTitle = Pick<Meta, "id" | "type" | "alternateTitles">;
type Names = Partial<Record<"title" | "name" | "original_title" | "original_name", unknown>>;
type Answer = Names & { movie_results?: Names[]; tv_results?: Names[] };

const LOOKUP_WAIT_MS = 1_500;
const ASK_AGAIN_MS = 60_000;
const MAX_TITLES = 200;
const ANIME_SITES: Record<string, string> = {
  mal: "myanimelist",
  anilist: "anilist",
  anidb: "anidb",
};
const ANIME_ID = /^(kitsu|mal|anilist|anidb):(\d+)/;
const lookedUp = new Map<string, readonly string[]>();
const missedAt = new Map<string, number>();

/** A title's names in other languages, from its own page or from the lookup below. */
export function otherTitlesOf(meta: OpenedTitle): readonly string[] | null {
  return meta.alternateTitles?.length ? meta.alternateTitles : (lookedUp.get(meta.id) ?? null);
}

/** Only a title's own page passes its other names on, so every other start asks for them. Null without a question. */
export function lookUpOtherTitles(
  meta: OpenedTitle,
  imdbId: string | null,
  tmdbKey: string,
): Promise<void> | null {
  const path = tmdbKey ? titlePath(meta, imdbId) : null;
  const anime = addonOnlyMetadata() ? null : ANIME_ID.exec(meta.id);
  if ((!path && !anime) || otherTitlesOf(meta)) return null;
  if (Date.now() - (missedAt.get(meta.id) ?? -ASK_AGAIN_MS) < ASK_AGAIN_MS) return null;
  return withSubtitleTimeout(ask(meta, anime, path, tmdbKey), LOOKUP_WAIT_MS, undefined).then(
    () => {
      if (!lookedUp.has(meta.id)) lruSet(missedAt, meta.id, Date.now(), MAX_TITLES);
    },
  );
}

function titlePath(meta: OpenedTitle, imdbId: string | null): string | null {
  const own = /^tmdb:(?:(movie|tv|series):)?(\d+)/.exec(meta.id);
  if (own) return `${(own[1] ?? meta.type) === "movie" ? "movie" : "tv"}/${own[2]}`;
  const imdb = /^tt\d+/.exec(meta.id) ?? /^tt\d+/.exec(imdbId ?? "");
  return imdb && `find/${imdb[0]}`;
}

async function ask(
  meta: OpenedTitle,
  anime: RegExpExecArray | null,
  path: string | null,
  tmdbKey: string,
): Promise<void> {
  const keep = (names: readonly string[] | null) => {
    if (!names) return;
    lruSet(
      lookedUp,
      meta.id,
      [...new Set([...(lookedUp.get(meta.id) ?? []), ...names])],
      MAX_TITLES,
    );
  };
  await Promise.all([
    anime && animeNames(anime).then(keep, () => {}),
    path && tmdbNames(meta, path, tmdbKey).then(keep),
  ]);
}

/** Kitsu needs no key and knows the Japanese name in Latin letters that most files carry. */
async function animeNames([, site, id]: RegExpExecArray): Promise<string[] | null> {
  const kitsu =
    site === "kitsu" ? Number(id) : await externalToKitsu(ANIME_SITES[site], Number(id));
  const names = kitsu == null ? null : (await kitsuAnime(kitsu))?.altTitles;
  return names?.length ? names : null;
}

async function tmdbNames(
  meta: OpenedTitle,
  path: string,
  tmdbKey: string,
): Promise<string[] | null> {
  const byImdb = path.startsWith("find/");
  const answer = await get<Answer>(tmdbKey, path, {
    language: "en-US",
    ...(byImdb ? { external_source: "imdb_id" } : {}),
  });
  if (!answer) return null;
  const [movie, show] = [answer.movie_results?.[0], answer.tv_results?.[0]];
  const hit = !byImdb ? answer : meta.type === "movie" ? (movie ?? show) : (show ?? movie);
  return [hit?.title, hit?.name, hit?.original_title, hit?.original_name].filter(
    (name): name is string => typeof name === "string" && name.trim().length > 0,
  );
}
