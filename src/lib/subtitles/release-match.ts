export type SourceClass = "remux" | "bluray" | "webdl" | "webrip" | "hdtv" | "dvd" | "cam";

export type ReleaseTags = {
  group: string | null;
  source: SourceClass | null;
  resolution: string | null;
  hdr: string[];
  edition: string[];
  season: number | null;
  episode: number | null;
  episodeEnd: number | null;
  proper: boolean;
  repack: boolean;
};

/** What the playing file is known to be, for comparing subtitles with it. */
export type StreamTags = ReleaseTags & {
  title?: string | null;
  otherTitles?: readonly string[] | null;
  /** The episode counted through all seasons, only where its own season has no episode of that number. */
  absoluteEpisode?: number | null;
  /** False where the file's own name counts through the show too, so both numbers are equally good. */
  ownNumberFirst?: boolean;
  /** The episode's number where the providers count the whole show without seasons. */
  seasonlessEpisode?: number | null;
};

export type SubtitleMatchConfidence = "exact" | "high" | "medium" | "low" | "incompatible";

export function subtitleConfidenceRank(confidence: SubtitleMatchConfidence): number {
  switch (confidence) {
    case "exact":
      return 5;
    case "high":
      return 4;
    case "medium":
      return 3;
    case "low":
      return 2;
    case "incompatible":
      return 0;
  }
}

function clampPercent(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * Turns release evidence into a stable, absolute compatibility estimate.
 * The confidence bands deliberately do not overlap, so a weak best result
 * cannot look stronger than a well-supported source/cut match.
 */
export function releaseCompatibilityPercent(
  confidence: SubtitleMatchConfidence,
  score: number,
): number {
  const evidence = Math.max(0, score);
  switch (confidence) {
    case "exact":
      return 100;
    case "high":
      return clampPercent(75 + (Math.min(evidence, 240) / 240) * 24, 75, 99);
    case "medium":
      return clampPercent(50 + (Math.min(evidence, 120) / 120) * 24, 50, 74);
    case "low":
      return clampPercent(20 + (Math.min(evidence, 100) / 100) * 29, 20, 49);
    case "incompatible":
      return clampPercent((Math.min(evidence, 100) / 100) * 19, 0, 19);
  }
}

const KNOWN_GROUPS = [
  "EVO",
  "RARBG",
  "YTS",
  "YIFY",
  "FGT",
  "PSA",
  "TBS",
  "GALAXYRG",
  "GALAXYTV",
  "MEGUSTA",
  "ION10",
  "EZTV",
  "NTB",
  "FLUX",
  "TEPES",
  "KOGI",
  "SMURF",
  "RZEROX",
  "D3G",
  "TGX",
  "SPARKS",
  "AMIABLE",
  "GECKOS",
  "DRONES",
  "CMRG",
  "PAHE",
  "QXR",
  "TIGOLE",
  "JOY",
  "FRAMESTOR",
  "HDMANIACS",
  "WIKI",
  "DON",
  "EBP",
  "BLURANIUM",
  "3L",
  "BMF",
  "TRUFFLE",
  "SICFOI",
  "PMTP",
  "KINGS",
  "CAKES",
  "SUCCESSFULCRAB",
  "ELITE",
  "TOMMY",
  "MZABI",
  "PLAYWEB",
  "XEBEC",
  "SEV",
  "NOSIVID",
  "TVSMASH",
  "MINX",
  "EDITH",
  "TEAMHD",
].map((group) => ({ group, pattern: new RegExp(`(^|[^A-Z0-9])${group}([^A-Z0-9]|$)`) }));

const SOURCE_PATTERNS: Array<[SourceClass, RegExp]> = [
  ["remux", /\bremux\b/i],
  ["bluray", /\b(blu-?ray|bd-?rip|br-?rip|bd(?:25|50)|bdmv)\b/i],
  ["webrip", /\bweb-?rip\b/i],
  ["webdl", /\b(web-?dl|webdl|web|amzn|dsnp|hmax|atvp|nflx|pcok|itunes)\b/i],
  ["hdtv", /\b(hdtv|pdtv|dsr)\b/i],
  ["dvd", /\b(dvd-?rip|dvd-?r|dvd5|dvd9)\b/i],
  ["cam", /\b(hd-?cam|hd-?ts|telesync|telecine|screener|\bcamrip\b)\b/i],
];

const EDITIONS: Array<[string, RegExp]> = [
  ["extended", /\bextended\b/i],
  ["directors", /\b(director'?s?[. _-]?cut|dc)\b/i],
  ["uncut", /\buncut\b/i],
  ["unrated", /\bunrated\b/i],
  ["theatrical", /\btheatrical\b/i],
  ["imax", /\bimax\b/i],
  ["criterion", /\bcriterion\b/i],
  ["remastered", /\bremaster(?:ed)?\b/i],
  ["finalcut", /\bfinal[. _-]?cut\b/i],
];

const HDR_TAGS: Array<[string, RegExp]> = [
  ["dv", /\b(dv|dovi|dolby[. _-]?vision)\b/i],
  ["hdr10plus", /\b(hdr10\+|hdr10plus)\b/i],
  ["hdr", /\bhdr(?!10\+)\b/i],
  ["hlg", /\bhlg\b/i],
  ["sdr", /\bsdr\b/i],
];

const COMPAT: Partial<Record<SourceClass, Partial<Record<SourceClass, number>>>> = {
  remux: { bluray: 0.85, webdl: 0.25 },
  bluray: { remux: 0.85, webdl: 0.25 },
  webdl: { webrip: 0.75, bluray: 0.25, remux: 0.25 },
  webrip: { webdl: 0.75 },
  hdtv: {},
  dvd: {},
  cam: {},
};

/** What ends a file name after a dash without being a group. */
const NO_GROUP =
  /^(?:(?:WEB|HD|TV|SAT|DVD)?DLRIP|(?:HDTV|TV|SAT|CAM)RIP|[EM]?SUBS?|(?:DVD|BD|WEB)?SCR|SCREENER|SAMPLE|HDCAM|CAM|HDTS|HD(?:MA|HRA)|H?SBS|H?OU|3D|TELESYNC|(?:TRUE)?FRENCH|GERMAN|ITALIAN|SPANISH|RUSSIAN|DUTCH|HINDI|LATINO|VOSTFR|\d+[PI]?|\d+X\d+|S\d+E\d+|E\d+|LANGUAGES?|LAT|ITA|FRA|FRE|GER|DEU|SPA|ESP|POR|RUS|JPN|KOR|HIN|TAMIL|TELUGU|KOREAN|JAPANESE|CHINESE|POLISH|TURKISH|[XH]26[45]|HEVC|AVC|AV1|XVID|DIVX|\d+BIT|HDR\w*|SDR|HLG|DOVI|AAC\d*|E?AC3|DDP?\d*|DTS\w*|TRUEHD|ATMOS|FLAC|OPUS|MP[34]|MKV|AVI|SRT|ASS|SSA|VTT|SUBS?|WEB(?:DL|RIP)?|DL|RIP|HD|HI|RAY|BLURAY|BDRIP|BRRIP|HDRIP|DVD\d?|DVDRIP|HDTV|REMUX|(?:CD|DVD|DISC|PART)\d|PILOT|FINALE|V?I{2,3}|PROPER|REPACK|INTERNAL|EXTENDED|UNCUT|UNRATED|THEATRICAL|REMASTERED|IMAX|MULTI|DUAL|AUDIO|VIDEO|DUBBED|SDH|ENG|ENGLISH)$/;

/** Sites that put their name into the releases of others, with the end of their address. */
const UPLOADER = /^(?:EZTVX?(?:[A-Z]{2})?|TGX|RARTV|RARBG(?:TO|COM))$/;
const YTS_ADDRESS = /^YTS(?:MX|AM|AG|LT|BZ|GG)$/;

/** The form a group has in ReleaseTags, or null for a tag that is no group. */
export function groupOf(name: string | null | undefined): string | null {
  const group = (name ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (YTS_ADDRESS.test(group)) return "YTS";
  return group.length < 2 || NO_GROUP.test(group) || UPLOADER.test(group) ? null : group;
}

const EPISODE_MARK = /(?:^|[^a-z0-9])(?:s\d{1,2}[ ._-]*e\d{1,4}|\d{1,2}x\d{1,3})(?!\d)/i;
const TAG =
  /(?<![a-z0-9])(?:\d{3,4}[pi]|4k|uhd|web(?:-?(?:dl|rip))?|blu-?ray|b[dr]-?rip|hd-?(?:tv|rip|cam|ts)|(?:tv|sat|cam)-?rip|dvd-?(?:rip|[r59])?|remux|[xh][. ]?26[45]|hevc|xvid)(?![a-z0-9])/i;
const FIRST_TAG = new RegExp(`(?<![a-z0-9])(?:19|20)\\d\\d(?![a-z0-9])|${TAG.source}`, "i");

/** A file name from its first tag on. Before it, a listed group can also be a word of the episode's title. */
function tagsPart(text: string): string | null {
  const mark = EPISODE_MARK.exec(text);
  const rest = mark ? text.slice(mark.index + mark[0].length) : text;
  const start = rest.search(FIRST_TAG);
  return start < 0 ? null : rest.slice(start);
}

const AFTER_GROUP =
  /(-[a-z0-9]{2,20})((?:[\s._]*\[[^\]\s]{2,30}\]|[\s._]+(?:eztv|tgx|rarbg)(?![a-z0-9])|-(?:obfuscated|scrambled|sample|postbot|xpost|nzbgeek|buymore|asrequested|whiterev|rakuv[a-z0-9]*))+)(?=(?:\.[a-z0-9]{2,4})?\s*$)/i;

/** Long enough for a group and what follows it. A whole text could be made to take long. */
const NAME_END = 200;

/** The name without what uploaders put behind its group: "-ETHEL[eztv.re]", "-ETHEL EZTV", "-ETHEL-Obfuscated". */
function withoutUploader(text: string): string {
  const from = Math.max(0, text.length - NAME_END);
  const found = AFTER_GROUP.exec(text.slice(from));
  if (!found || !FIRST_TAG.test(text.slice(0, from + found.index))) return text;
  const end = from + found.index + found[1].length;
  return text.slice(0, end) + text.slice(end + found[2].length);
}

export function detectGroup(text: string | null | undefined): string | null {
  if (!text) return null;
  const name = withoutUploader(text);
  const tags = tagsPart(name)?.toUpperCase();
  // Whoever posts a release again can put a name behind its group: "-NTb-GEROV", "-NTb.DUAL-Tars".
  const dashed = [...(tags ?? "").matchAll(/-([A-Z0-9]{2,20})(?![A-Z0-9])/g)]
    .map((found) => groupOf(found[1]))
    .find((group) => group && KNOWN_GROUPS.some((known) => known.group === group));
  if (dashed) return dashed;
  // After a dot stand languages, parts and episode titles far more often than an unlisted group.
  const last = groupOf(name.match(/-([A-Za-z0-9]{3,20})(?:\.[a-z0-9]{2,4})?\s*$/)?.[1]);
  if (last) return last;
  if (!tags) return null;
  const listed = KNOWN_GROUPS.find(({ group, pattern }) => groupOf(group) && pattern.test(tags));
  return listed?.group ?? null;
}

/** The group a stream's labels name. They also name trackers, so only a line that reads like a release counts. */
export function groupInLabels(labels: string): string | null {
  const isFile = (line: string) => /\.(?:mkv|mp4|m4v|avi|webm|m2ts|ts)\s*$/i.test(line);
  // A pack's stream names the pack first and then the playing file.
  const lines = labels.split("\n").sort((a, b) => Number(isFile(b)) - Number(isFile(a)));
  for (const line of lines) {
    const group = TAG.test(line) ? detectGroup(line) : null;
    if (group) return group;
  }
  return null;
}

/** Whether a subtitle's text names the group, also where a language or "HI" follows it. */
function namesGroup(text: string, group: string): boolean {
  const places = /^\s*\[([^\]]{2,30})\]|-([A-Za-z0-9]{2,20})/g;
  if ([...text.matchAll(places)].some((found) => groupOf(found[1] ?? found[2]) === group))
    return true;
  const known = KNOWN_GROUPS.find((entry) => entry.group === group);
  const name = withoutUploader(text);
  return known != null && known.pattern.test((tagsPart(name) ?? name).toUpperCase());
}

export function detectSource(text: string | null | undefined): SourceClass | null {
  if (!text) return null;
  for (const [cls, rx] of SOURCE_PATTERNS) if (rx.test(text)) return cls;
  return null;
}

const MAX_TITLE_LENGTH = 300;
const BETWEEN_WORDS = "(?:%[0-9a-f]{2}|[^\\p{L}\\p{N}])*";

const withoutAccents = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "");

type TitlePlace = { place: RegExp; oneWord: boolean };
const titlePlaces = new Map<string, TitlePlace | null>();
const MAX_TITLE_PLACES = 200;
const MAX_OTHER_TITLES = 8;

/** Where a title stands in a file name, worked out once for all the rows of a search. */
function titlePlaceOf(title: unknown): TitlePlace | null {
  // Addons send the title, so it can be anything.
  if (typeof title !== "string" || title.length > MAX_TITLE_LENGTH) return null;
  const known = titlePlaces.get(title);
  if (known !== undefined) return known;
  const found = readTitlePlace(title);
  if (titlePlaces.size >= MAX_TITLE_PLACES) titlePlaces.clear();
  titlePlaces.set(title, found);
  return found;
}

/** The text without the title, whose words can look like tags: "Charlotte's Web", "Uncut Gems". */
export function withoutTitle(
  text: string,
  title: string | null | undefined,
  otherTitles?: readonly string[] | null,
): string {
  const others = Array.isArray(otherTitles) ? otherTitles.slice(0, MAX_OTHER_TITLES) : [];
  const places = [title, ...others].map(titlePlaceOf).filter((found) => found !== null);
  if (places.length === 0) return text;
  const plain = withoutAccents(text);
  // One word can also be a tag, so such a title counts only where none of several words was found.
  const order = [...places].sort((a, b) => Number(a.oneWord) - Number(b.oneWord));
  let rest = plain;
  for (const { place, oneWord } of order)
    if (!oneWord || rest === plain) rest = rest.replace(place, " ");
  return rest;
}

function readTitlePlace(title: string): TitlePlace | null {
  const all = withoutAccents(title.toLowerCase()).match(/[\p{L}\p{N}]+/gu);
  if (!all) return null;
  // A file name writes "&" as "and" or leaves it out.
  const named = all.filter((word) => word !== "and");
  const words = named.length > 0 ? named : all;
  // The lookahead leaves one way to read "and", since two at every word would take forever.
  const phrase = words.reduce(
    (start, word) => `${start}${BETWEEN_WORDS}(?:(?!${word})and${BETWEEN_WORDS})?${word}`,
  );
  // A title of one word may stand among the tags too, so only its first place is the title.
  const flags = words.length > 1 ? "giu" : "iu";
  const place = new RegExp(`(?<![\\p{L}\\p{N}])${phrase}(?![\\p{L}\\p{N}])`, flags);
  return { place, oneWord: words.length === 1 };
}

export function parseRelease(text: string | null | undefined): ReleaseTags {
  const s = text ?? "";
  const res = s.match(/\b(2160p|1080p|720p|576p|480p)\b/i);
  const fourK = /\b(4k|uhd)\b/i.test(s) && !res;
  const episode = parseEpisodeRange(s);
  return {
    group: detectGroup(s),
    source: detectSource(s),
    resolution: res ? res[1].toLowerCase() : fourK ? "2160p" : null,
    hdr: HDR_TAGS.filter(([, rx]) => rx.test(s)).map(([k]) => k),
    edition: EDITIONS.filter(([, rx]) => rx.test(s)).map(([k]) => k),
    season: episode?.season ?? null,
    episode: episode?.episode ?? null,
    episodeEnd: episode?.episodeEnd ?? null,
    proper: /\bproper\b/i.test(s),
    repack: /\brepack\b/i.test(s),
  };
}

function parseEpisodeRange(
  text: string,
): { season: number; episode: number; episodeEnd: number } | null {
  const standard = text.match(
    /(?:^|[^a-z0-9])s(\d{1,2})[ ._-]*e(\d{1,4})(?:(?:[ ._-]*-?[ ._-]*e?)(\d{1,3}))?(?:[^a-z0-9]|$)/i,
  );
  const alternate = text.match(
    /(?:^|[^a-z0-9])(\d{1,2})x(\d{1,3})(?:[ ._-]*-?[ ._-]*(\d{1,3}))?(?:[^a-z0-9]|$)/i,
  );
  const match = standard ?? alternate;
  if (!match) return null;
  const season = Number.parseInt(match[1], 10);
  const episode = Number.parseInt(match[2], 10);
  const parsedEnd = match[3] ? Number.parseInt(match[3], 10) : episode;
  if (![season, episode, parsedEnd].every(Number.isSafeInteger)) return null;
  return { season, episode, episodeEnd: Math.max(episode, parsedEnd) };
}

export function sourceAffinity(want: SourceClass | null, got: SourceClass | null): number {
  if (!want || !got) return 0;
  if (want === got) return 1;
  return COMPAT[want]?.[got] ?? 0;
}

export type AffinityResult = {
  score: number;
  reasons: string[];
  /**
   * Source family is a stronger timing signal than a release-group label.
   * Keep fallbacks at rank 1 so a WEB-DL subtitle is still usable when no
   * BluRay/REMUX candidate exists.
   */
  sourceRank: 1 | 2 | 3;
  confidence: Exclude<SubtitleMatchConfidence, "exact">;
};

function sourceRank(want: SourceClass | null, got: SourceClass | null): 1 | 2 | 3 {
  if (!want || !got) return 1;
  const affinity = sourceAffinity(want, got);
  if (affinity >= 1) return 3;
  if (affinity >= 0.75) return 2;
  return 1;
}

/** The number in a fansub name such as "[Group] One Piece - 1000v2 [720p]". */
export function numberAfterDash(text: string): number | null {
  const found = /(?:^|[\s_.])-[\s_.]*(\d{1,4})(?:v\d)?(?=[\s_.([]|$)/i.exec(text);
  return found ? Number(found[1]) : null;
}

/** Less than any fitting subtitle with the season's own number gets. */
const COUNTED_AT_MOST = 20;

/** `subText` can be several texts about one subtitle, each of which may name the title. */
export function releaseAffinity(
  stream: StreamTags,
  subText: string | readonly string[],
): AffinityResult {
  // Addons send these texts, so they can be anything.
  const texts = (typeof subText === "string" ? [subText] : subText)
    .filter((text) => typeof text === "string")
    .map((text) => withoutTitle(text, stream.title, stream.otherTitles));
  const sub = parseRelease(texts.join(" "));
  const { group } = stream;
  const groupMatch = !!group && texts.some((text) => namesGroup(text, group));
  const reasons: string[] = [];
  let score = 0;
  // The same release has the same source, also where the subtitle's name leaves it out.
  const matchSourceRank = groupMatch && !sub.source ? 3 : sourceRank(stream.source, sub.source);
  let incompatible = false;
  let episodeMatch = false;
  // A number counted through the show can also be a wrong guess.
  let countedOnly = false;
  let editionMatch = false;

  if (
    stream.season != null &&
    stream.episode != null &&
    sub.season != null &&
    sub.episode != null
  ) {
    const subEnd = sub.episodeEnd ?? sub.episode;
    const { episode: first, season } = sub;
    const covers = (n: number | null | undefined) => n != null && n >= first && n <= subEnd;
    const ownNumber =
      ((season === 1 || season === stream.season) && covers(stream.seasonlessEpisode)) ||
      (season === stream.season && covers(stream.episode));
    if (ownNumber || (season === stream.season && covers(stream.absoluteEpisode))) {
      score += 80;
      countedOnly = !ownNumber && stream.ownNumberFirst !== false;
      episodeMatch = true;
      reasons.push(`S${stream.season}E${stream.episode} matches`);
    } else {
      score -= 300;
      incompatible = true;
      reasons.push(`subtitle is for S${sub.season}E${sub.episode}`);
    }
  } else if (stream.seasonlessEpisode != null) {
    const number = stream.seasonlessEpisode;
    // Another season than 1 counts its own episodes, whose place in the show is not known here.
    const counted = sub.season === 1 && sub.episode != null;
    const inRange = counted && number >= sub.episode! && number <= (sub.episodeEnd ?? sub.episode!);
    if (inRange || (sub.season == null && texts.some((text) => numberAfterDash(text) === number))) {
      score += 80;
      episodeMatch = true;
      reasons.push(`episode ${number} matches`);
    } else if (counted) {
      score -= 300;
      incompatible = true;
      reasons.push(`subtitle is for S${sub.season}E${sub.episode}`);
    }
  }

  if (groupMatch) {
    score += 120;
    reasons.push(`same release group ${group}`);
  }

  if (stream.source && sub.source) {
    const aff = sourceAffinity(stream.source, sub.source);
    if (aff >= 1) {
      score += 45;
      reasons.push(`${sub.source} matches the stream`);
    } else if (aff >= 0.75) {
      score += Math.round(45 * aff);
      reasons.push(`${sub.source} is close to ${stream.source}`);
    } else {
      score -= 30;
      incompatible = true;
      reasons.push(`${sub.source} timing differs from ${stream.source}`);
    }
  } else if (stream.source && !sub.source) {
    score += 2;
  }

  if (stream.resolution && sub.resolution) {
    if (stream.resolution === sub.resolution) {
      score += 8;
      reasons.push(`${sub.resolution}`);
    } else {
      score -= 4;
      reasons.push(`subtitle is ${sub.resolution}, video is ${stream.resolution}`);
    }
  }

  if (stream.hdr.length && sub.hdr.length) {
    const shared = sub.hdr.filter((h) => stream.hdr.includes(h));
    if (shared.length) {
      score += 10;
      reasons.push(shared.join(" "));
    }
  }

  const streamEd = stream.edition.filter((e) => e !== "remastered");
  const subEd = sub.edition.filter((e) => e !== "remastered");
  if (streamEd.length && subEd.length) {
    const shared = subEd.filter((e) => streamEd.includes(e));
    if (shared.length) {
      score += 25;
      editionMatch = true;
      reasons.push(`${shared[0]} edition`);
    } else {
      score -= 25;
      incompatible = true;
      reasons.push(`different edition (${subEd[0]})`);
    }
  } else if (streamEd.length && !subEd.length) {
    score -= 10;
  } else if (!streamEd.length && subEd.length) {
    score -= 15;
    reasons.push(`${subEd[0]} cut, stream is not`);
  }

  if (stream.proper === sub.proper && stream.proper) {
    score += 6;
  } else if (sub.proper !== stream.proper) {
    score -= 3;
  }
  if (stream.repack === sub.repack && stream.repack) score += 4;

  if (countedOnly && !incompatible) {
    score = Math.min(score, COUNTED_AT_MOST);
    return { score, reasons, sourceRank: 1, confidence: "low" };
  }
  const corroboratedSource = matchSourceRank === 3 && (episodeMatch || editionMatch);
  const confidence: Exclude<SubtitleMatchConfidence, "exact"> = incompatible
    ? "incompatible"
    : groupMatch || corroboratedSource
      ? "high"
      : matchSourceRank >= 2
        ? "medium"
        : "low";

  return { score, reasons, sourceRank: matchSourceRank, confidence };
}

export function describeTags(t: ReleaseTags): string {
  const episode = t.season != null && t.episode != null ? `S${t.season}E${t.episode}` : null;
  const parts = [episode, t.source, t.resolution, ...t.hdr, ...t.edition, t.group].filter(Boolean);
  return parts.join(" ") || "unknown release";
}
