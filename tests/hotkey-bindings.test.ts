// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import {
  HOTKEYS,
  bindingsOverlap,
  effectiveBinding,
  eventToBinding,
  eventToUnshiftedBinding,
  findHotkeyMatch,
  sharesKeys,
} from "../src/lib/hotkeys.ts";

function key(k: string, init: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return {
    key: k,
    code: "",
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    isComposing: false,
    target: null,
    ...init,
  } as KeyboardEvent;
}

test("Shift is part of a letter binding and Caps Lock is not", () => {
  assert.equal(eventToBinding(key("k")), "k");
  assert.equal(eventToBinding(key("K", { shiftKey: true })), "shift+k");
  assert.equal(eventToBinding(key("K")), "k", "Caps Lock alone gives an uppercase key");
  assert.equal(eventToBinding(key("S", { ctrlKey: true, shiftKey: true })), "ctrl+shift+s");
  assert.equal(eventToUnshiftedBinding(key("Z", { shiftKey: true })), "z");
});

test("a letter and its Shift form reach different actions", () => {
  assert.equal(findHotkeyMatch(key("s"), {}, "Player"), "playerSubtitleCycle");
  assert.equal(
    findHotkeyMatch(key("S", { shiftKey: true }), {}, "Player"),
    "playerSubtitleCycleBack",
  );
  assert.equal(findHotkeyMatch(key("i"), {}, "Player"), "playerStats");
  assert.equal(findHotkeyMatch(key("I", { shiftKey: true }), {}, "Player"), "playerLoopStart");
  assert.equal(findHotkeyMatch(key("O", { shiftKey: true }), {}, "Player"), "playerLoopEnd");
  assert.equal(findHotkeyMatch(key("L", { shiftKey: true }), {}, "Player"), "playerLoopClear");
});

test("a Shift letter default also matches on a non-Latin layout", () => {
  const russianShiftS = key("Ы", { code: "KeyS", shiftKey: true });
  assert.equal(findHotkeyMatch(russianShiftS, {}, "Player"), "playerSubtitleCycleBack");
});

test("a key the user gave another action is not also claimed by a default", () => {
  const overrides = { playerScreenshot: "shift+s" };
  assert.equal(effectiveBinding("playerScreenshot", overrides), "shift+s");
  assert.equal(effectiveBinding("playerSubtitleCycleBack", overrides), "");
  assert.equal(effectiveBinding("playerSubtitleCycleBack", {}), "shift+s");
  assert.equal(
    findHotkeyMatch(key("S", { shiftKey: true }), overrides, "Player"),
    "playerScreenshot",
  );
  assert.equal(effectiveBinding("mangaMatch", { playerSubtitleCycleAlt: "x" }), "c");
});

test("the new Shift defaults collide with no live default", () => {
  const added = ["playerSubtitleCycleBack", "playerLoopStart", "playerLoopEnd", "playerLoopClear"];
  for (const id of added) {
    const def = HOTKEYS.find((h) => h.id === id);
    assert.ok(def, id);
    const clashes = HOTKEYS.filter(
      (h) =>
        h.id !== id && h.defaultBinding === def.defaultBinding && sharesKeys(h.scope, def.scope),
    );
    assert.deepEqual(clashes, [], id);
  }
});

test("Undo skip and Anime4K on/off sit on Shift and Alt letters", () => {
  assert.equal(findHotkeyMatch(key("K", { shiftKey: true }), {}, "Player"), "playerUndoSkip");
  assert.equal(findHotkeyMatch(key("k"), {}, "Player"), "playerSkipSegment");
  assert.equal(findHotkeyMatch(key("a", { altKey: true }), {}, "Player"), "playerAnime4kOn");
  assert.equal(findHotkeyMatch(key("A", { shiftKey: true }), {}, "Player"), "playerAnime4kOff");
  assert.equal(findHotkeyMatch(key("a"), {}, "Player"), "playerAnime4kToggle");
  assert.equal(findHotkeyMatch(key("1", { ctrlKey: true }), {}, "Player"), null);
  assert.equal(findHotkeyMatch(key("0", { ctrlKey: true }), {}, "Player"), null);
});

test("a saved binding keeps working after its default moves", () => {
  const saved = { playerUndoSkip: "alt+k", playerAnime4kOn: "ctrl+1", playerAnime4kOff: "ctrl+0" };
  assert.equal(findHotkeyMatch(key("k", { altKey: true }), saved, "Player"), "playerUndoSkip");
  assert.equal(findHotkeyMatch(key("1", { ctrlKey: true }), saved, "Player"), "playerAnime4kOn");
  assert.equal(findHotkeyMatch(key("0", { ctrlKey: true }), saved, "Player"), "playerAnime4kOff");
  assert.equal(findHotkeyMatch(key("K", { shiftKey: true }), saved, "Player"), null);
});

test("a key the user set wins over a moved default", () => {
  const overrides = { playerScreenshot: "shift+k", playerStats: "alt+a" };
  assert.equal(effectiveBinding("playerUndoSkip", overrides), "");
  assert.equal(effectiveBinding("playerAnime4kOn", overrides), "");
  assert.equal(
    findHotkeyMatch(key("K", { shiftKey: true }), overrides, "Player"),
    "playerScreenshot",
  );
  assert.equal(findHotkeyMatch(key("a", { altKey: true }), overrides, "Player"), "playerStats");
});

test("C saves a clip and no longer also cycles subtitles", () => {
  assert.equal(effectiveBinding("playerSubtitleCycleAlt", {}), "");
  assert.equal(findHotkeyMatch(key("c"), {}, "Player"), "playerClipRecord");
  assert.equal(
    findHotkeyMatch(
      key("c"),
      { playerSubtitleCycleAlt: "c", playerClipRecord: "ctrl+c" },
      "Player",
    ),
    "playerSubtitleCycleAlt",
  );
});

test("no two live defaults share a key press", () => {
  const live = HOTKEYS.filter((h) => h.defaultBinding);
  const clashes: string[] = [];
  for (const [i, a] of live.entries()) {
    for (const b of live.slice(i + 1)) {
      if (!sharesKeys(a.scope, b.scope)) continue;
      // Room keys are off while the player is open, so they never meet a Player key.
      const room = (h: typeof a) => h.id.startsWith("globalRoom");
      if ((room(a) && b.scope === "Player") || (room(b) && a.scope === "Player")) continue;
      if (bindingsOverlap(a.id, a.defaultBinding, b.id, b.defaultBinding)) {
        clashes.push(`${a.id} / ${b.id}`);
      }
    }
  }
  assert.deepEqual(clashes, []);
});
