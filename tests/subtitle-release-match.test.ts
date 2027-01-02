// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import {
  detectGroup,
  groupInLabels,
  parseRelease,
  releaseAffinity,
} from "../src/lib/subtitles/release-match.ts";
import {
  compareSubtitleMatch,
  rankSubtitleCandidates,
  streamMatchDetail,
} from "../src/lib/subtitles/candidate-ranking.ts";
import { countedLikePlaying, subtitleSearchHints } from "../src/lib/subtitles/search-query.ts";
import { streamHintsOf, streamTagsOf } from "../src/lib/subtitles/stream-hints.ts";
import type { SubResult } from "../src/lib/subtitles/types.ts";
import type { PlayerSrc } from "../src/lib/view.tsx";

const bluray4k = parseRelease("Movie.2024.2160p.BluRay.REMUX-FraMeSToR");

test("a BluRay or REMUX subtitle ranks above a same-group WEB-DL subtitle", () => {
  const webdlSameGroup = releaseAffinity(bluray4k, "Movie.2024.2160p.WEB-DL.DV.HDR-FraMeSToR");
  const blurayDifferentGroup = releaseAffinity(
    bluray4k,
    "Movie.2024.2160p.BluRay.DV.HDR-OtherGroup",
  );

  assert.equal(webdlSameGroup.sourceRank, 1);
  assert.equal(blurayDifferentGroup.sourceRank, 2);
  assert.ok(
    blurayDifferentGroup.sourceRank > webdlSameGroup.sourceRank,
    "source family must outrank a matching release-group label",
  );
});

test("a compatible BluRay subtitle remains preferred for a REMUX stream", () => {
  const bluray = releaseAffinity(bluray4k, "Movie.2024.2160p.BluRay-HDS");
  const webdl = releaseAffinity(bluray4k, "Movie.2024.2160p.WEB-DL-FraMeSToR");

  assert.equal(bluray.sourceRank, 2);
  assert.equal(webdl.sourceRank, 1);
});

test("a WEB-DL subtitle remains visible but is not eligible for automatic BluRay matching", () => {
  const fallback = releaseAffinity(bluray4k, "Movie.2024.2160p.WEB-DL-FraMeSToR");

  assert.equal(fallback.sourceRank, 1);
  assert.equal(fallback.confidence, "incompatible");
});

test("episode matching rejects a subtitle for another episode", () => {
  const stream = parseRelease("Show.S01E02.1080p.WEB-DL-FLUX");
  const correct = releaseAffinity(stream, "Show.S01E02.1080p.WEB-DL-FLUX");
  const wrong = releaseAffinity(stream, "Show.S01E03.1080p.WEB-DL-FLUX");

  assert.equal(correct.confidence, "high");
  assert.equal(wrong.confidence, "incompatible");
  assert.ok(correct.score > wrong.score);
});

test("an episode contained in a subtitle pack remains compatible", () => {
  const stream = parseRelease("Show.S01E02.1080p.WEB-DL-FLUX");
  const pack = releaseAffinity(stream, "Show.S01E01-E03.1080p.WEB-DL-FLUX");

  assert.notEqual(pack.confidence, "incompatible");
  assert.match(pack.reasons.join(" "), /S1E2 matches/);
});

test("words of the title are not read as the release's source or cut", () => {
  const dvd = streamTagsOf({
    title: "Charlotte's Web",
    release: "Charlottes.Web.2006.DVDRip.XviD-GRP.avi",
  });
  assert.equal(dvd.source, "dvd");
  const row = releaseAffinity(dvd, "Charlotte's Web https://subs.test/Charlotte%27s-Web.srt");
  assert.equal(row.confidence, "low", "a row that names no source fits no worse");
  assert.equal(releaseAffinity(dvd, "Charlottes_Web 2006 WEB-DL").confidence, "incompatible");

  const gems = streamTagsOf({ title: "Uncut Gems", release: "Uncut.Gems.2019.1080p.BluRay.mkv" });
  assert.deepEqual(gems.edition, []);
  assert.doesNotMatch(releaseAffinity(gems, "Uncut Gems 2019 BluRay").reasons.join(), /uncut/);
});

test("a title of one word leaves the same word among the tags alone", () => {
  assert.equal(streamTagsOf({ title: "Web", release: "Web.2013.1080p.WEB.x264" }).source, "webdl");
  assert.equal(streamTagsOf({ title: "Web", release: "Web.2013.1080p.x264" }).source, null);
  assert.equal(streamTagsOf({ title: "We", release: "Webs.We.2013.WEB" }).source, "webdl");
  assert.equal(streamTagsOf({ title: "?!", release: "Movie.2013.WEB" }).source, "webdl");
  assert.equal(streamTagsOf({ title: "We", release: "Film.2013.WEB" }).source, "webdl");
  assert.equal(streamTagsOf({ title: "Ray", release: "Film.2004.BluRay" }).source, "bluray");
});

test("the title of the playing item is left out of its own release", () => {
  const src = {
    meta: { id: "tt0413895", name: "Charlotte's Web" },
    streamRef: { title: "Charlottes.Web.2006.DVDRip.XviD-GRP.avi" },
  } as unknown as PlayerSrc;
  assert.equal(streamTagsOf(streamHintsOf(src)).source, "dvd");
});

const titan = (season: number, episode: number, meta: object = {}) =>
  streamTagsOf(
    streamHintsOf({
      meta: {
        id: "tt2560140",
        name: "Attack on Titan",
        videos: [25, 12, 22].flatMap((count, i) =>
          Array.from({ length: count }, (_, n) => ({ season: i + 1, episode: n + 1 })),
        ),
        ...meta,
      },
      episode: { season, episode },
    } as unknown as PlayerSrc),
  );

test("a subtitle that counts through all seasons fits its episode", () => {
  const right = releaseAffinity(titan(2, 5), "Attack on Titan S02E30 Historia ind.srt");
  assert.notEqual(right.confidence, "incompatible");
  assert.match(right.reasons.join(" "), /S2E5 matches/);
  for (const other of ["S02E31", "S02E06", "S01E05", "S03E30", "S01E30"])
    assert.equal(
      releaseAffinity(titan(2, 5), `Attack on Titan ${other}`).confidence,
      "incompatible",
    );
});

test("a number the season has itself is never taken for a count through all seasons", () => {
  const second = releaseAffinity(titan(3, 1), "Attack on Titan S03E38");
  assert.notEqual(second.confidence, "incompatible");
  const videos = [7, 13].flatMap((count, i) =>
    Array.from({ length: count }, (_, n) => ({ season: i + 1, episode: n + 1 })),
  );
  const early = releaseAffinity(titan(2, 1, { videos }), "Breaking.Bad.S02E08.720p");
  assert.equal(early.confidence, "incompatible");
  assert.equal(
    releaseAffinity(titan(2, 5, { videos: undefined }), "Show S02E30").confidence,
    "incompatible",
    "without the episode list nothing is assumed",
  );
});

test("the resolution in the file name counts before the stream's label", () => {
  const release = "Movie.2024.1080p.WEB-DL.mkv";
  assert.equal(streamTagsOf({ release, resolution: "720p" }).resolution, "1080p");
  assert.equal(streamTagsOf({ release: "Movie.mkv", resolution: "4K" }).resolution, "2160p");
});

test("an episode without a number of the providers is judged by the one that was searched", () => {
  const src = (episode: object) =>
    ({ url: "", meta: { id: "kitsu:1", type: "series", name: "Show" }, episode }) as never;
  const of = (episode: object, searched?: object) => {
    const hints = streamHintsOf(src(episode), searched);
    return [hints.season, hints.episode];
  };
  const entry = { season: 1, episode: 5 };
  assert.deepEqual(of(entry), [1, 5]);
  assert.deepEqual(of(entry, { season: 2, episode: 5 }), [2, 5]);
  assert.deepEqual(of(entry, { episode: 1100 }), [null, 1100]);
  assert.deepEqual(of(entry, {}), [1, 5]);
  assert.deepEqual(of({ ...entry, imdbSeason: 21, imdbEpisode: 3 }, { episode: 1100 }), [21, 3]);
});

test("a title or an episode list that an addon sends broken is left out", () => {
  const release = "Movie.2024.1080p.WEB-DL";
  for (const title of [7, ["Movie"], {}, "x".repeat(100_000), "a ".repeat(50_000)] as string[])
    assert.equal(streamTagsOf({ release, title }).source, "webdl");
  const videos = [null, { season: 1, episode: 1 }, undefined, { season: 2, episode: 1 }];
  const src = { url: "", meta: { id: "tt1", type: "series", name: "Show", videos } };
  const hints = streamHintsOf({ ...src, episode: { season: 2, episode: 1 } } as never);
  assert.equal(hints.absoluteEpisode, 2);
  const meta = { ...src.meta, videos: "broken" };
  const unreadable = streamHintsOf({ ...src, meta, episode: { season: 2, episode: 1 } } as never);
  assert.equal(unreadable.absoluteEpisode, null);
});

const found = (release: string, more: Partial<SubResult> = {}): SubResult => ({
  id: release,
  url: "https://subs.test/download/file/195789",
  lang: "en",
  source: "addon",
  title: release,
  release,
  ...more,
});
const FILM = "Movie.2020.1080p.BluRay.x264";

test("the file's release comes first when its group is one Harbor does not list", () => {
  const hints = { title: "Movie", release: `${FILM}-CtrlHD.mkv` };
  const popular = found(`${FILM}-OTHERGRP`, { downloads: 9000 });
  for (const end of [
    "CtrlHD",
    "CtrlHD.en.srt",
    "ctrlhd.HI.srt",
    "CtrlHD_eng.srt",
    "CtrlHD [SET]",
  ]) {
    const own = found(`${FILM}-${end}`);
    assert.equal(streamMatchDetail(own, hints).confidence, "high", end);
    assert.deepEqual(
      [popular, own].sort((a, b) => compareSubtitleMatch(a, b, hints)),
      [own, popular],
    );
  }
  for (const end of ["CtrlHD2", "OTHERGRP", "OTHER.CtrlHD"])
    assert.equal(streamMatchDetail(found(`${FILM}-${end}`), hints).confidence, "medium", end);
});

test("a group that only the stream's labels name counts for a file without a name", () => {
  const src = (releaseGroup: string) =>
    ({
      meta: { id: "tt1", name: "Movie" },
      streamRef: { title: "Movie 2020 1080p", source: "BluRay", releaseGroup },
    }) as unknown as PlayerSrc;
  const own = streamMatchDetail(found(`${FILM}-CtrlHD`), streamHintsOf(src("CTRLHD")));
  assert.equal(own.confidence, "high");
  const anime = streamMatchDetail(
    found("[Erai-raws] Movie - 05 [1080p]"),
    streamHintsOf(src("ERAIRAWS")),
  );
  assert.equal(anime.confidence, "high");
  for (const tag of ["264", "DL", "HD"])
    assert.equal(streamTagsOf(streamHintsOf(src(tag))).group, null, tag);
  const playing = { release: "Movie 2020 BluRay 1080p", releaseGroup: "CTRLHD" };
  assert.equal(streamTagsOf(subtitleSearchHints({ title: "Movie" }, playing)).group, "CTRLHD");
});

test("a tag at the end of a file name is not taken for its release group", () => {
  const ends = ["WEB-DL.H.264", "BD-Rip", "Blu-Ray", "DVDRip-XviD", "XviD-CD1", "x264-ENG"];
  for (const end of [...ends, "WEB-S01E02", "Rip-2019", "x264-10bit", "WEB.Pilot", "HDTV-720p"])
    assert.equal(streamTagsOf({ release: `Movie.2020.${end}.mkv` }).group, null, end);
  const hints = { title: "Movie", release: "Movie.2020.1080p.WEB-DL.H.264.mkv" };
  const other = streamMatchDetail(found("Movie.2020.1080p.WEB-DL.H.264"), hints);
  assert.equal(other.confidence, "medium");
});

test("a file whose name is known is judged by it and not by the stream's title", () => {
  const hints = streamHintsOf({
    meta: { id: "tt1", name: "Movie" },
    streamRef: { resolvedFilename: `${FILM}-SPARKS.mkv`, title: "Movie (2020)" },
  } as unknown as PlayerSrc);
  const other = found("Movie.2020.1080p.WEB-DL-OTHERGRP", { downloads: 9000 });
  const own = found(`${FILM}-SPARKS`);
  assert.deepEqual(rankSubtitleCandidates([other, own], ["en"], hints), [own]);
});

test("an anime counted without seasons is judged by the season its file names", () => {
  const release = "[Grp] One Piece S21E108 1080p WEB-DL.mkv";
  const hints = { title: "One Piece", release, season: null, episode: 1000 };
  const fits = (name: string) => streamMatchDetail(found(name), hints).confidence;
  assert.equal(fits("One Piece S21E108 1080p WEB-DL"), "high");
  assert.notEqual(fits("One Piece S01E1000"), "incompatible");
  assert.notEqual(fits("One Piece S21E1000"), "incompatible");
  assert.notEqual(fits("One Piece - 1000 WEB-DL"), "incompatible");
  assert.equal(fits("One Piece S21E107 1080p WEB-DL"), "incompatible");
  assert.equal(fits("One Piece S01E1001"), "incompatible");
  assert.equal(fits("One Piece S20E1000"), "incompatible");

  const own = found("One Piece S21E108", { season: 21, episode: 108 });
  const counted = found("One Piece", { episode: 1000 });
  const others = [
    found("One Piece", { season: 21, episode: 107 }),
    found("One Piece", { season: 20, episode: 108 }),
    found("One Piece", { episode: 108 }),
  ];
  // A file without a season or number of its own keeps the number the providers count.
  const unnamed = { ...hints, release: "[Grp] One Piece - 1000.mkv" };
  assert.deepEqual(rankSubtitleCandidates([...others, counted, own], ["en"], unnamed), [counted]);
  const kept = rankSubtitleCandidates([...others, counted, own], ["en"], hints);
  assert.deepEqual(kept, [own, counted]);
});

test("a file name that spells its title another way is still rid of it", () => {
  for (const [title, name] of [
    ["South Park: Bigger, Longer & Uncut", "South.Park.Bigger.Longer.and.Uncut"],
    ["Bigger and Uncut", "Bigger.&.Uncut"],
    ["Bigger and Uncut", "Bigger.Uncut"],
    ["Extázis Uncut", "Extazis.Uncut"],
    ["Extazis Uncut", "Extázis.Uncut"],
    ["Extázis Uncut", "Extázis.Uncut".normalize("NFD")],
  ])
    assert.deepEqual(streamTagsOf({ title, release: `${name}.1999.BluRay` }).edition, [], name);
  const cut = streamTagsOf({ title: "Extázis", release: "Extazis.1999.Uncut.BluRay" });
  assert.deepEqual(cut.edition, ["uncut"]);
});

test("a row whose texts an addon sends in another type is judged without them", () => {
  const broken = { release: 7, title: { name: "Movie" }, url: ["x"] } as unknown as SubResult;
  assert.equal(streamMatchDetail(broken, { title: "Movie", release: FILM }).confidence, "low");
});

test("the stream's title fills in what the file name leaves out", () => {
  const title = "Oppenheimer (2023) [720p] [BluRay] IMAX HDR\n👤 90 ⚙️ Rarbg";
  const src = (resolvedFilename: string) =>
    ({
      meta: { id: "tt1", name: "Oppenheimer" },
      streamRef: { resolvedFilename, title },
    }) as unknown as PlayerSrc;
  const bare = streamTagsOf(streamHintsOf(src("Oppenheimer (2023).mkv")));
  assert.deepEqual(
    [bare.source, bare.resolution, bare.edition, bare.hdr, bare.group],
    ["bluray", "720p", ["imax"], ["hdr"], null],
  );
  const full = "Oppenheimer.2023.1080p.WEB-DL.Extended.DV-GROUP.mkv";
  const named = streamTagsOf(streamHintsOf(src(full)));
  assert.deepEqual(
    [named.source, named.resolution, named.edition, named.hdr, named.group],
    ["webdl", "1080p", ["extended"], ["dv"], "GROUP"],
  );
  const listed = streamTagsOf(
    subtitleSearchHints({ title: "Oppenheimer" }, { release: "Oppenheimer.mkv", labels: title }),
  );
  assert.equal(listed.source, "bluray");
  assert.equal(streamHintsOf(src("  ")).release, title);
});

test("a title full of short words is taken out without holding up the app", () => {
  const started = performance.now();
  streamTagsOf({ title: `${"a n d ".repeat(49)}z`, release: "and".repeat(98) });
  assert.ok(performance.now() - started < 1_000);
  for (const name of ["Tom.and.Andrew.Uncut", "Tom.Andrew.Uncut", "TomandAndrew.Uncut"])
    assert.deepEqual(
      streamTagsOf({ title: "Tom and Andrew Uncut", release: `${name}.BluRay` }).edition,
      [],
      name,
    );
});

test("season 1 stands for a count without seasons only at the playing episode", () => {
  const playing = { imdbId: "tt1", title: "Long", episode: 1000 };
  const season = (next: object) =>
    countedLikePlaying({ ...playing, season: 1, ...next }, playing).season;
  assert.equal(season({}), undefined);
  assert.equal(season({ episode: 5 }), 1);
  assert.equal(season({ imdbId: "tt2" }), 1);
  const untitled = { ...playing, imdbId: "" };
  assert.equal(countedLikePlaying({ ...untitled, title: "Other", season: 1 }, untitled).season, 1);
  assert.equal(countedLikePlaying({ ...untitled, season: 1 }, untitled).season, undefined);
});

test("a confirmed episode still goes before one that only names its season", () => {
  const hints = { title: "Show", release: "Show.S01E02.mkv", season: 1, episode: 2 };
  const named = found("Show", { id: "named", season: 1, episode: 2, downloads: 9000 });
  const confirmed = found("Show", { id: "confirmed", episode: 2, episodeConfirmed: true });
  assert.deepEqual(rankSubtitleCandidates([named, confirmed], ["en"], hints), [confirmed, named]);
});

const EPISODE = "Show.S03E02.1080p.WEB.h264";
const firstOf = (rows: SubResult[], hints: object) =>
  rankSubtitleCandidates(rows, ["en"], hints)[0]?.release;

test("the uploader's tag behind the group is not the release group", () => {
  const ends = ["[TGx].mkv", "[eztv.re].mkv", " [eztvx.to].mkv", "[rarbg].mkv", " EZTV", "[TGx]"];
  for (const group of ["EDITH", "NTb", "ETHEL", "CtrlHD"])
    for (const end of ends) {
      const release = `${EPISODE}-${group}${end}`;
      assert.equal(streamTagsOf({ release }).group, group.toUpperCase(), release);
      const tag = end.replace(".mkv", "");
      const other = found(`${EPISODE}-OTHERGRP${tag}`, { downloads: 9000 });
      const own = found(`${EPISODE}-${group}`);
      const hints = { title: "Show", season: 3, episode: 2, release };
      assert.equal(firstOf([other, own], hints), own.release, release);
    }
});

test("a tracker named in the stream's labels is not the release group", () => {
  const hints = (label: string, releaseGroup: string | null) => ({
    title: "Show",
    season: 3,
    episode: 2,
    release: label,
    labels: label,
    releaseGroup,
  });
  const other = found(`${EPISODE}-NTb[TGx]`, { downloads: 9000 });
  const own = found(`${EPISODE}-ETHEL`);
  for (const tracker of ["TGx", "EZTV", "RARBG"]) {
    const label = `${EPISODE}\n👤 90 💾 1 GB ⚙️ ${tracker}`;
    assert.equal(streamTagsOf(hints(label, "ETHEL")).group, "ETHEL", tracker);
    assert.equal(streamTagsOf(hints(label, null)).group, null, tracker);
    assert.equal(firstOf([other, own], hints(label, "ETHEL")), own.release);
    const named = `${EPISODE}-ETHEL[eztv.re].mkv\n👤 90 ⚙️ ${tracker}`;
    for (const read of ["EZTVRE", "RARTV", "SOMESITE"])
      assert.equal(streamTagsOf(hints(named, read)).group, "ETHEL", read);
  }
});

test("a word of the episode title is not the release group", () => {
  for (const word of ["Joy", "Kings", "Elite", "Don", "Wiki", "Tommy", "Edith"]) {
    const name = `Show.S03E02.${word}.1080p.WEB.h264`;
    const hints = { title: "Show", season: 3, episode: 2, release: `${name}-ETHEL.mkv` };
    assert.equal(streamTagsOf(hints).group, "ETHEL", word);
    assert.equal(streamTagsOf({ ...hints, release: `${name}.mkv` }).group, null, word);
    const other = found(`${name}-OTHER`, { downloads: 9000 });
    assert.equal(firstOf([other, found(`${name}-ETHEL`)], hints), `${name}-ETHEL`, word);
    const own = { ...hints, release: `${name}-${word}.mkv` };
    assert.equal(firstOf([other, found(`${name}-${word}`)], own), `${name}-${word}`, word);
  }
});

test("a listed group is still found where no dash names one", () => {
  for (const [release, group] of [
    ["Movie (2020) [1080p] [BluRay] [5.1] [YTS.MX].mp4", "YTS"],
    ["Movie.2020.1080p.BluRay.x264.YIFY.mp4", "YIFY"],
    ["Movie (2020) (1080p BluRay x265 10bit Tigole).mkv", "TIGOLE"],
    ["Movie.2020.1080p.BluRay.H264.AAC.RARBG.mp4", "RARBG"],
    ["Movie.2020.1080p.BluRay.H264.AAC-RARBG.mp4", "RARBG"],
    ["Movie.2020.720p.BluRay.800MB.x264-GalaxyRG[TGx].mkv", "GALAXYRG"],
    ["Movie.2020.1080p.BluRay.x264-SPARKS-Obfuscated.mkv", "SPARKS"],
    ["Movie.2020.1080p.BluRay.x264-SPARKS-sample.mkv", "SPARKS"],
    ["Movie.2020.1080p.BluRay.x264-FGT-Rakuvfinhel.mkv", "FGT"],
  ])
    assert.equal(streamTagsOf({ title: "Movie", release }).group, group, release);
  assert.equal(streamTagsOf({ release: "Movie 2020", releaseGroup: "YTSMX" }).group, "YTS");
  const hints = { title: "Movie", release: "Movie.2020.1080p.BluRay.x264.YIFY.mp4" };
  for (const name of ["Movie.2020.BluRay.YIFY.en", "Movie YIFY", "Movie.2020.x264.YIFY-Dutch"])
    assert.match(streamMatchDetail(found(name), hints).reasons.join(), /group YIFY/, name);
});

test("more tags at the end of a name are not taken for a group", () => {
  const ends = [
    "DLRip",
    "ESub",
    "ESubs",
    "SCREENER",
    "Sample",
    "DVDSCR",
    "MSubs",
    "HDTVRip",
    "HDMA",
    "SBS",
  ];
  for (const end of ends)
    assert.equal(streamTagsOf({ release: `Movie.2020.WEB-${end}.avi` }).group, null, end);
  const hints = { title: "Movie", release: "Movie.2020.WEB-DLRip.avi", releaseGroup: "NEWGRP" };
  const other = found("Movie.2020.WEB-DLRip.x264-OTHER", { downloads: 9000 });
  const own = found("Movie.2020.WEB-DLRip.x264-NEWGRP");
  assert.equal(streamMatchDetail(other, hints).confidence, "medium");
  assert.equal(firstOf([other, own], hints), own.release);
});

test("a show counted without seasons is matched by its number where the file names no season", () => {
  const release = "[Grp] One Piece - 1000 [1080p].mkv";
  const hints = { title: "One Piece", release, season: null, episode: 1000 };
  const of = (name: string) => streamMatchDetail(found(name), hints);
  assert.equal(of("One Piece S01E0999").confidence, "incompatible");
  assert.notEqual(of("One Piece S01E1000").confidence, "incompatible");
  assert.notEqual(of("One Piece S21E108").confidence, "incompatible", "its number is not known");
  for (const right of ["One Piece S01E1000", "[Other] One Piece - 1000v2 [720p]"]) {
    assert.match(of(right).reasons.join(), /episode 1000 matches/, right);
    for (const wrong of ["One Piece S01E0999", "[Other] One Piece - 999 [720p]"])
      assert.equal(firstOf([found(wrong, { downloads: 9000 }), found(right)], hints), right);
  }
});

test("the season's own number goes before the one counted through the show", () => {
  const hints = { title: "Show", release: "Show.S02E02.720p.WEB-GRP.mkv", season: 2, episode: 2 };
  const counted = found("Show.S02E22.720p.WEB-GRP", { downloads: 9000 });
  const literal = found("Show.S02E02.720p.WEB-OTHER");
  const both = { ...hints, absoluteEpisode: 22 };
  assert.deepEqual(rankSubtitleCandidates([counted, literal], ["en"], both), [literal, counted]);
  assert.notEqual(streamMatchDetail(counted, both).confidence, "incompatible");
  const plain = { ...both, release: "Show.S02E02.1080p-GRP.mkv" };
  const bare = found("Show.S02E02-OTHER");
  assert.deepEqual(
    [counted, bare].sort((a, b) => compareSubtitleMatch(a, b, plain)),
    [bare, counted],
    "the group and source of the counted one do not lift it over the season's own",
  );
  assert.deepEqual(rankSubtitleCandidates([counted, bare], ["en"], plain), [bare, counted]);
  for (const release of ["Show.S02E22.720p.WEB-GRP.mkv", "[GRP] Show - 22 [720p].mkv"]) {
    const counts = { ...both, release, releaseGroup: "GRP" };
    const ranked = rankSubtitleCandidates([literal, counted], ["en"], counts);
    assert.deepEqual(ranked, [counted, literal], `${release} counts through the show itself`);
  }
  const percent = streamMatchDetail(literal, hints).score;
  assert.equal(percent, 80 + 45 + 8, "nothing changes where no count through the show is known");
});

test("a file named in another language than the title is rid of its own title", () => {
  const release = "Charlottes.Web.2006.720p.x264-GRP";
  for (const name of ["شبكة شارلوت", "Wilbur und Charlotte"]) {
    const src = {
      meta: { id: "tt0413895", name, alternateTitles: [name, "Web", "Charlotte's Web"] },
      streamRef: { resolvedFilename: `${release}.mkv` },
    } as unknown as PlayerSrc;
    const hints = streamHintsOf(src);
    assert.equal(streamTagsOf(hints).source, null, name);
    const row = streamMatchDetail(found("Charlottes.Web.2006.BluRay"), hints);
    assert.notEqual(row.confidence, "incompatible", name);
    const searched = subtitleSearchHints({ title: name }, hints);
    assert.equal(streamTagsOf(searched).source, null, name);
  }
  const broken = { title: "Movie", otherTitles: [7, null, {}] as unknown as string[] };
  assert.equal(streamTagsOf({ ...broken, release: "Movie.2013.WEB" }).source, "webdl");
  const text = { ...broken, otherTitles: "Movie" as unknown as string[] };
  assert.equal(streamTagsOf({ ...text, release: "Movie.2013.WEB" }).source, "webdl");
  const short = { title: "Der Film", otherTitles: ["Web"], release: "Der.Film.2013.WEB" };
  assert.equal(streamTagsOf(short).source, "webdl", "one title was found, so the tag stays");
});

test("names made to hold up the search are read quickly", () => {
  const started = performance.now();
  for (const release of [
    "-aa[bb]".repeat(20_000),
    `-aa${" .".repeat(50_000)}`,
    "-aa".repeat(40_000),
  ])
    streamTagsOf({ release: `1080p ${release}!` });
  assert.ok(performance.now() - started < 1_000);
});

test("a re-poster's name behind a listed group is not the group", () => {
  const groupOfFile = (release: string) => streamTagsOf({ release }).group;
  for (const poster of ["GEROV", "4Planet", "Chamele0n"]) {
    const name = `Show.S01E01.1080p.WEB.h264-NTb-${poster}`;
    assert.equal(groupOfFile(name), "NTB", poster);
    assert.equal(groupOfFile(`${name}.mkv`), "NTB", poster);
  }
  for (const [end, group] of [
    ["FLUX-RGB", "FLUX"],
    ["TEPES-SUBITA", "TEPES"],
    ["NTb.DUAL-Tars", "NTB"],
    ["EVO-RARBG", "EVO"],
    ["RARBG", "RARBG"],
  ])
    assert.equal(groupOfFile(`Film.2024.1080p.WEB-DL.H.264-${end}.mkv`), group, end);
  assert.equal(groupOfFile("Film.BrRip-AVI-720X360[CBCS][h33t].avi"), null);
  assert.equal(groupOfFile("The.Elite-Joy-Film.2020.1080p.WEB-GRP.mkv"), "GRP");
  assert.equal(groupOfFile("Ocean-Joy-Ride.mkv"), "RIDE", "no tag stands before the listed name");
});

test("only a line that reads like a release gives a stream its group", () => {
  for (const line of [
    "🌐 Multi-Language",
    "ENG-ITA",
    "Audio: Hindi-Tamil",
    "⚙️ Jackett-TorrentLeech",
    "👤 2041 ⚙️ RARBG",
    "1080p ENG-ITA",
    "1080p Multi-Language",
  ]) {
    const title = `Show S01E02\n${line}`;
    const stated = { release: title, labels: title, releaseGroup: "ETHEL" };
    assert.equal(streamTagsOf(stated).group, "ETHEL", line);
  }
  for (const title of [
    "Show S01E01-E08\nShow.S01E02.1080p.WEB.x265-ETHEL.mkv",
    "Show S01 1080p E01-E08\nShow.S01E02.1080p.WEB.x265-ETHEL.mkv",
    "Show S01 Dual-Lat\nShow.S01E02.1080p.WEB.x265-ETHEL.mkv",
    "Show.S01.1080p.WEB.H264-MIXED[TGx]\nShow.S01E02.1080p.WEB.H264-ETHEL.mkv",
  ])
    assert.equal(streamTagsOf({ release: title, labels: title }).group, "ETHEL", title);
  const named = "Show\nShow.S01E02.1080p.WEB.h264-ETHEL\n⚙️ RARBG";
  assert.equal(streamTagsOf({ release: named, labels: named }).group, "ETHEL");
});

test("names of the hard kind give the group or none", () => {
  for (const [release, group] of [
    ["1 TH_MTRX_1999_UHD-BDRip_HDR_BT2020_x265_2160P -BLUEBIRD.mkv", "BLUEBIRD"],
    ["Ocean-Ride[2].mkv", null],
    ["Show.2019.S03E02.Joy.1080p.WEB.h264.mkv", null],
    ["Show.S03E02.1080p.WEB.h264 [EZTV].mkv", null],
    ["Show.S03E02.1080p.WEB.h264-EZTVx.mkv", null],
    ["Show.S03E02.1080p.WEB.h264-RARTV.mkv", null],
  ] as const) {
    assert.equal(streamTagsOf({ release, labels: release }).group, group, release);
    assert.equal(streamTagsOf({ release }).group, group, release);
  }
});

test("only the first other titles are looked for", () => {
  const otherTitles = [...Array.from({ length: 8 }, (_, i) => `Other Title ${i}`), "Charlotte Web"];
  const release = "Charlotte.Web.2006.720p.x264-GRP.mkv";
  assert.equal(streamTagsOf({ title: "Film", otherTitles, release }).source, "webdl");
  const sooner = otherTitles.slice(1);
  assert.equal(streamTagsOf({ title: "Film", otherTitles: sooner, release }).source, null);
});

test("a label line with an older source tag names the group too", () => {
  for (const [line, group] of [
    ["The.Godfather.PAL.DVDr-LotM", "LOTM"],
    ["Movie.2024.HDRip.AC3-EVO", "EVO"],
    ["Movie.2024.HDCAM-C1NEM4", "C1NEM4"],
    ["Show.S01E02.TVRip-GRP", "GRP"],
    ["Movie.DVD9-GRP", "GRP"],
  ])
    assert.equal(groupInLabels(`${line}\n👤 12 💾 1.2 GB ⚙️ TGx`), group, line);
  assert.equal(groupInLabels("The Movie-Night\n⚙️ TGx"), null);
});

test("an episode's title or a part's number behind a dash is no group", () => {
  for (const name of [
    "Breaking Bad S1E01-Pilot.mp4",
    "Show.S01E10-Finale.mkv",
    "The-Godfather-III.mkv",
    "Rocky-VII.mkv",
  ])
    assert.equal(detectGroup(name), null, name);
  assert.equal(detectGroup("Show.S01E01.Pilot.1080p.WEB.h264-ETHEL.mkv"), "ETHEL");
});
