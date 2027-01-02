import assert from "node:assert/strict";
import test from "node:test";
import type { Meta } from "../src/lib/cinemeta";
import { lookUpOtherTitles, otherTitlesOf } from "../src/lib/subtitles/other-titles";
import { streamHintsOf, streamTagsOf } from "../src/lib/subtitles/stream-hints";
import type { PlayerSrc } from "../src/lib/view";

const movie = { title: "Joy Ride", original_title: "Der Film" };
const show = { name: "Dark", original_name: "Finsternis" };

async function lookUp(
  meta: Partial<Meta> & { id: string },
  reply: (url: URL) => Response | Promise<Response>,
  imdbId: string | null = null,
  key = "key",
) {
  const before = { fetch: globalThis.fetch, window: (globalThis as { window?: unknown }).window };
  const asked: string[] = [];
  Object.assign(globalThis, {
    window: { location: { hostname: "tauri.localhost" } },
    fetch: async (input: string | URL | Request) => {
      const url = new URL(input instanceof Request ? input.url : input);
      asked.push(`${url.pathname.replace("/3/", "")} ${url.searchParams.get("language")}`);
      return reply(url);
    },
  });
  const full = { type: "movie", name: "Film", ...meta } as Meta;
  try {
    await lookUpOtherTitles(full, imdbId, key);
    return { asked, titles: otherTitlesOf(full), meta: full };
  } finally {
    Object.assign(globalThis, before);
  }
}

const found = () => Response.json({ movie_results: [movie], tv_results: [show] });

test("a title that was not opened from its page gets its other names looked up", async () => {
  const film = await lookUp({ id: "tt9000001" }, found);
  assert.deepEqual(film.asked, ["find/tt9000001 en-US"]);
  assert.deepEqual(film.titles, ["Joy Ride", "Der Film"]);
  const series = await lookUp({ id: "tt9000002", type: "series" }, found);
  assert.deepEqual(series.titles, ["Dark", "Finsternis"]);
  const byNumber = await lookUp({ id: "tmdb:tv:9000003", type: "series" }, () =>
    Response.json({ id: 9000003, ...show }),
  );
  assert.deepEqual(byNumber.asked, ["tv/9000003 en-US"]);
  assert.deepEqual(byNumber.titles, ["Dark", "Finsternis"]);
});

test("a word of the looked-up title is not taken for a tag of the release", async () => {
  const { meta } = await lookUp({ id: "tt9000005" }, () =>
    Response.json({ movie_results: [{ title: "The Web Remux", original_title: "Das Netz" }] }),
  );
  const streamRef = { resolvedFilename: "The.Web.Remux.2013.1080p.x264-GRP.mkv" };
  const hints = streamHintsOf({ url: "https://a.test/1", meta, streamRef } as unknown as PlayerSrc);
  assert.deepEqual(hints.otherTitles, ["The Web Remux", "Das Netz"]);
  assert.equal(streamTagsOf(hints).source, null);
});

test("other names are asked for only once and only when they are missing", async () => {
  await lookUp({ id: "tt9000006" }, found);
  assert.deepEqual((await lookUp({ id: "tt9000006" }, found)).asked, []);
  const known = await lookUp({ id: "tt9000007", alternateTitles: ["Der Film"] }, found);
  assert.deepEqual([known.asked, known.titles], [[], ["Der Film"]]);
  assert.deepEqual((await lookUp({ id: "tt9000008" }, found, null, "")).asked, []);
  assert.deepEqual((await lookUp({ id: "local:abc" }, found)).asked, []);
});

test("a lookup that fails or takes too long holds nothing up", async () => {
  const broken = await lookUp({ id: "tt9000009" }, () => new Response("", { status: 404 }));
  assert.equal(broken.titles, null);
  const odd = await lookUp({ id: "tt9000010" }, () =>
    Response.json({ movie_results: [{ title: 7, original_title: "  " }] }),
  );
  assert.deepEqual(odd.titles, []);
  const started = Date.now();
  const slow = await lookUp({ id: "tt9000011" }, () => new Promise<Response>(() => {}));
  assert.equal(slow.titles, null);
  assert.ok(Date.now() - started < 4_000);
});

test("a lookup that brought nothing is not repeated for a minute", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const { meta } = await lookUp({ id: "tt9000012" }, () => new Promise<Response>(() => {}));
  const waits = () => lookUpOtherTitles(meta, null, "key") !== null;
  assert.equal(waits(), false);
  t.mock.timers.tick(59_999);
  assert.equal(waits(), false);
  t.mock.timers.tick(1);
  assert.equal(waits(), true);
});

const titan = {
  data: {
    id: "1",
    attributes: {
      canonicalTitle: "Attack on Titan",
      titles: { en: "Attack on Titan", en_jp: "Shingeki no Kyojin" },
      abbreviatedTitles: ["AoT"],
    },
  },
};

test("an anime entry gets its names from Kitsu, without a key and without an IMDb id", async () => {
  const names = ["Attack on Titan", "Shingeki no Kyojin", "AoT"];
  const kitsu = (url: URL) =>
    url.pathname.startsWith("/api/edge/anime/") ? Response.json(titan) : Response.json({});
  const own = await lookUp({ id: "kitsu:9100001", type: "series" }, kitsu, null, "");
  assert.deepEqual(own.titles, names);
  for (const [id, source] of [
    ["mal:9100002", "myanimelist"],
    ["anilist:9100003", "anilist"],
    ["anidb:9100004", "anidb"],
  ]) {
    const mapped = await lookUp(
      { id, type: "series" },
      (url) =>
        url.searchParams.get("source") === source && url.searchParams.get("id") === id.split(":")[1]
          ? Response.json({ kitsu: 9100005 })
          : kitsu(url),
      null,
      "",
    );
    assert.deepEqual(mapped.titles, names, id);
  }
});

test("an anime entry that Kitsu does not know is looked up by a sure IMDb id", async () => {
  const reply = (url: URL) =>
    url.hostname.includes("kitsu") ? new Response("", { status: 404 }) : found();
  const anime = await lookUp({ id: "kitsu:9100006", type: "series" }, reply, "tt9100006");
  assert.deepEqual(anime.titles, ["Dark", "Finsternis"]);
  for (const [id, data] of [
    ["9100008", { id: "1" }],
    ["9100009", { id: "1", attributes: {} }],
  ] as const) {
    const odd = (url: URL) =>
      url.hostname.includes("kitsu")
        ? Response.json({ data })
        : Response.json({ tv_results: [show] });
    const entry = { id: `kitsu:${id}`, type: "series" } as const;
    assert.deepEqual((await lookUp(entry, odd, `tt${id}`)).titles, ["Dark", "Finsternis"], id);
  }
  const broken = await lookUp({ id: "mal:9100007", type: "series" }, () => {
    throw new TypeError("network down");
  });
  assert.equal(broken.titles, null);
});

test("a Kitsu that hangs does not keep TMDB's names away", async () => {
  const reply = (url: URL) =>
    url.hostname.includes("kitsu") ? new Promise<Response>(() => {}) : found();
  const anime = await lookUp({ id: "kitsu:9100010", type: "series" }, reply, "tt9100010");
  assert.deepEqual(anime.titles, ["Dark", "Finsternis"]);
});

test("the names of Kitsu and TMDB are kept together", async () => {
  const reply = (url: URL) => (url.hostname.includes("kitsu") ? Response.json(titan) : found());
  const anime = await lookUp({ id: "kitsu:9100012", type: "series" }, reply, "tt9100012");
  assert.deepEqual([...(anime.titles ?? [])].sort(), [
    "AoT",
    "Attack on Titan",
    "Dark",
    "Finsternis",
    "Shingeki no Kyojin",
  ]);
  const odd = async (url: URL) => {
    if (url.hostname.includes("kitsu")) return Response.json({ data: { id: "1" } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    return found();
  };
  const later = await lookUp({ id: "kitsu:9100013", type: "series" }, odd, "tt9100013");
  assert.deepEqual(later.titles, ["Dark", "Finsternis"], "a broken reply does not end the wait");
});

test("no anime site is asked while the built-in metadata is off", async () => {
  const store = { getItem: () => JSON.stringify({ addonOnlyMetadata: true }) };
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
  try {
    const off = await lookUp({ id: "mal:9100011", type: "series" }, found);
    assert.deepEqual([off.asked, off.titles], [[], null]);
  } finally {
    if (before) Object.defineProperty(globalThis, "localStorage", before);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
