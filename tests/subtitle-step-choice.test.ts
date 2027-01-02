import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import ts from "typescript";
import { subtitleRowKey } from "../src/lib/subtitles/result-rows";
import type { SubResult } from "../src/lib/subtitles/types";

const rows: SubResult[] = ["one", "two"].map((server) => ({
  id: "my-addon-1",
  url: `https://${server}.test/1.srt`,
  lang: "en",
  source: "addon",
  title: "My addon",
  release: server,
}));

/** Renders a subtitle step with two rows that carry the same id and returns what it starts with. */
async function startWith(file: string, name: string, bestRow: number, press?: number) {
  const dom = new JSDOM("<!doctype html><div id='root'></div>", { pretendToBeVisual: true });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const nothing = () => null;
  const t = (text: string) => text;
  const choices = {
    loading: false,
    error: false,
    results: rows,
    groups: [{ langKey: "English", langDisplay: "English", items: rows }],
    bestKey: subtitleRowKey(rows[bestRow]),
  };
  const known: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    "@/lib/subtitles/result-rows": { subtitleRowKey },
    "@/lib/subtitles/language": { languageName: () => "English" },
    "@/lib/subtitles/provider-label": { subtitleLoadMetadataOf: (row: SubResult) => row },
    "@/lib/subtitles/classification-labels": { subtitleClassificationLabels: () => [] },
    "@/lib/i18n": { useT: () => t },
    "./bp-i18n": { useBpT: () => t },
    "@/lib/context-menu": { useContextMenu: () => ({ open() {} }) },
    "@/lib/sfx": { SFX: { click() {}, close() {} } },
    "./bp-back": { pushBpBack: () => nothing },
    "./use-bp-focus": { currentBpFocus: nothing, setBpFocus: nothing },
  };
  const other = new Proxy({}, { get: (_, key) => (key === "__esModule" ? true : nothing) });
  const hook = { useSubtitleChoices: () => choices };
  const code = ts.transpileModule(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports: Record<string, React.ElementType> = {};
  new Function("require", "exports", code)(
    (id: string) => (id.endsWith("/use-subtitle-choices") ? hook : (known[id] ?? other)),
    exports,
  );
  const root = createRoot(document.getElementById("root")!);
  let started: { subtitlePreselect?: { url?: string } } | null = null;
  const src = { url: "https://cdn.test/1", meta: { id: "tt1", name: "Movie", type: "movie" } };
  const buttons = (text: string) =>
    [...document.querySelectorAll("button")].filter((b) => b.textContent?.includes(text));
  try {
    await React.act(async () =>
      root.render(
        React.createElement(exports[name], {
          src,
          onCancel: nothing,
          onStart: (next: typeof started) => (started = next),
        }),
      ),
    );
    if (press != null) await React.act(async () => buttons("My addon")[press].click());
    const marked = buttons("My addon").map((b) => b.getAttribute("aria-pressed"));
    await React.act(async () => buttons("Start playback").at(-1)!.click());
    return { url: (started as any)?.subtitlePreselect?.url, marked };
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
  }
}

for (const [file, name] of [
  ["src/views/play-picker/subtitle-select-step.tsx", "SubtitleSelectStep"],
  ["src/views/big-picture/bp-subtitle-step.tsx", "BpSubtitleStep"],
])
  test(`${name} starts with the chosen one of two addons that share a name`, async () => {
    assert.equal((await startWith(file, name, 1)).url, rows[1].url, "the best match");
    const picked = await startWith(file, name, 0, 1);
    assert.equal(picked.url, rows[1].url, "a picked row");
    if (name === "BpSubtitleStep") assert.deepEqual(picked.marked, ["false", "true"]);
  });
