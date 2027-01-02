import assert from "node:assert/strict";
import test from "node:test";
import {
  configureSubSourceCache,
  gestdownSource,
  searchExtraSubSources,
} from "../src/lib/subtitles/autosync/sub-sources";

const SHOW = { shows: [{ id: "show1" }] };
const ROWS = {
  matchingSubtitles: [{ subtitleId: "1", completed: true, downloadUri: "/d/1", language: "en" }],
};

async function search(
  title: string,
  reply: (path: string) => Response | Promise<Response>,
  langs = ["en"],
  bypassCache = false,
  timeoutMs?: number,
) {
  const before = { fetch: globalThis.fetch, window: (globalThis as { window?: unknown }).window };
  const asked: string[] = [];
  Object.assign(globalThis, {
    window: { location: { hostname: "tauri.localhost" } },
    fetch: async (input: string | URL | Request) => {
      const path = new URL(input instanceof Request ? input.url : input).pathname;
      asked.push(path);
      return reply(path);
    },
  });
  try {
    const query = { title, type: "series" as const, season: 1, episode: 1, langs };
    const ctx = { userAgent: "Harbor", netAllowed: true, bypassCache, timeoutMs };
    const { all, degraded } = await searchExtraSubSources(query, ctx, [gestdownSource]);
    return { rows: all.length, degraded, asked: asked.length };
  } finally {
    Object.assign(globalThis, before);
  }
}

const down = () => {
  throw new TypeError("network down");
};
const isShow = (path: string) => path.startsWith("/shows/");

test("Gestdown that could not be asked is asked again and not kept as empty", async () => {
  const failures: Array<[string, (path: string) => Response]> = [
    ["no network", down],
    ["a broken server", () => new Response("", { status: 502 })],
    ["a page instead of data", () => new Response("<html>")],
    ["no network for the list", (path) => (isShow(path) ? Response.json(SHOW) : down())],
    [
      "a broken list",
      (path) => (isShow(path) ? Response.json(SHOW) : new Response("", { status: 500 })),
    ],
    ["an unreadable list", (path) => (isShow(path) ? Response.json(SHOW) : new Response("<p>"))],
  ];
  for (const [title, reply] of failures) {
    assert.deepEqual((await search(title, reply)).degraded, ["gestdown"], title);
    const again = await search(title, (path) => Response.json(isShow(path) ? SHOW : ROWS));
    assert.deepEqual([again.rows, again.degraded], [1, []], title);
  }
});

test("a show that Gestdown does not know is an answer", async () => {
  const unknown = () => Response.json("Couldn't find show", { status: 404 });
  const first = await search("Nobody Knows", unknown);
  assert.deepEqual([first.rows, first.degraded], [0, []]);
  assert.equal((await search("Nobody Knows", unknown)).asked, 0);
  const noEpisode = (path: string) => (isShow(path) ? Response.json(SHOW) : unknown());
  const missing = await search("No Such Episode", noEpisode);
  assert.deepEqual([missing.rows, missing.degraded], [0, []]);
});

test("a source that the user asks again is asked and keeps its rows when it fails", async () => {
  const title = "Asked Again";
  const unknown = () => Response.json("Couldn't find show", { status: 404 });
  const known = (path: string) => Response.json(isShow(path) ? SHOW : ROWS);
  assert.equal((await search(title, unknown)).rows, 0);
  assert.equal((await search(title, known)).asked, 0, "an automatic search takes the kept answer");
  assert.equal((await search(title, known, ["en"], true)).rows, 1);
  const failed = await search(title, down, ["en"], true);
  assert.deepEqual([failed.rows, failed.degraded], [1, []]);
  const gone = await search(title, unknown, ["en"], true);
  assert.deepEqual([gone.rows, gone.degraded], [0, []], "an empty answer is one too");
  assert.deepEqual((await search(title, down, ["en"], true)).degraded, ["gestdown"]);
});

test("Filipino is asked for by the code that Gestdown knows", async () => {
  const filipino = { matchingSubtitles: [{ ...ROWS.matchingSubtitles[0], language: "fil" }] };
  const reply = (path: string) => {
    if (isShow(path)) return Response.json(SHOW);
    return path.endsWith("/fil") ? Response.json(filipino) : new Response("", { status: 423 });
  };
  const { rows, degraded } = await search("Filipino", reply, ["tl"]);
  assert.deepEqual([rows, degraded], [1, []]);
  const both = await search("One Unknown", reply, ["xx", "tl"]);
  assert.deepEqual([both.rows, both.degraded], [1, []], "an unknown code costs no other language");
});

test("a language that fails at Gestdown costs no other one", async () => {
  const reply = (path: string) => {
    if (isShow(path)) return Response.json(SHOW);
    return path.endsWith("/en") ? Response.json(ROWS) : new Response("", { status: 500 });
  };
  const { rows, degraded } = await search("Two Languages", reply, ["de", "en"]);
  assert.deepEqual([rows, degraded], [1, []]);
});

test("a source that hangs when it is asked again keeps its rows too", async () => {
  const title = "Hangs";
  const known = (path: string) => Response.json(isShow(path) ? SHOW : ROWS);
  const silent = () => new Promise<Response>(() => {});
  const started = Date.now();
  assert.deepEqual((await search(title, silent, ["en"], true, 50)).degraded, ["gestdown"]);
  assert.ok(Date.now() - started < 4_000);
  assert.equal((await search(title, known)).rows, 1);
  const again = await search(title, silent, ["en"], true, 50);
  assert.deepEqual([again.rows, again.degraded], [1, []]);
});

test("a store that never answers does not hold a search up", async (t) => {
  configureSubSourceCache({ load: () => new Promise(() => {}) });
  t.after(() => configureSubSourceCache({}));
  const known = (path: string) => Response.json(isShow(path) ? SHOW : ROWS);
  assert.ok(await search("Stuck Store", known, ["en"], false, 50));
});
