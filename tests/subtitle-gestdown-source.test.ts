import assert from "node:assert/strict";
import test from "node:test";
import { gestdownSource, searchExtraSubSources } from "../src/lib/subtitles/autosync/sub-sources";

const SHOW = { shows: [{ id: "show1" }] };
const ROWS = {
  matchingSubtitles: [{ subtitleId: "1", completed: true, downloadUri: "/d/1", language: "en" }],
};

async function search(title: string, reply: (path: string) => Response, langs = ["en"]) {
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
    const ctx = { userAgent: "Harbor", netAllowed: true };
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
});

test("a language that fails at Gestdown costs no other one", async () => {
  const reply = (path: string) => {
    if (isShow(path)) return Response.json(SHOW);
    return path.endsWith("/en") ? Response.json(ROWS) : new Response("", { status: 500 });
  };
  const { rows, degraded } = await search("Two Languages", reply, ["de", "en"]);
  assert.deepEqual([rows, degraded], [1, []]);
});
