import { expect, test } from "bun:test";
import { concatList, findFfmpeg, SHOTS, TAKES } from "./trailer.mjs";

test("the cut opens and closes on cards and covers the planned shots", () => {
  expect(SHOTS[0].card).toBe("title");
  expect(SHOTS.at(-1).card).toBe("end");
  expect(SHOTS.filter((s) => s.take).map((s) => s.take)).toEqual(["spawn", "gulshan", "monsoon", "aerial", "hatirjheel"]);
  for (const shot of SHOTS) if (shot.take) expect(TAKES[shot.take]).toBeDefined();
  // every caption is bilingual.
  for (const shot of SHOTS.filter((s) => s.caption)) expect(shot.caption[1]).toMatch(/[ঀ-৿]/);
  // the landing hero is a separate clean take, not part of the cut.
  expect(TAKES.hero.plain).toBe(true);
  // dusk at Hatirjheel, daylight elsewhere.
  expect(TAKES.hatirjheel.hour).toBeGreaterThan(18);
});

test("the planned trailer lands in the 45 to 60 second range", () => {
  const cards = SHOTS.filter((s) => s.card).reduce((sum, s) => sum + s.seconds, 0);
  // game-time waits in each take plus the fixed fades and caption timing (about 1.6 s).
  // monsoon and aerial include about two seconds of clicks; the measured dry run was within a second of this.
  const takes = { spawn: 3, gulshan: 9, monsoon: 9.6, aerial: 11.5, hatirjheel: 8.5 };
  const total = cards + Object.values(takes).reduce((sum, s) => sum + s + 1.6, 0);
  expect(total).toBeGreaterThan(45);
  expect(total).toBeLessThan(60);
});

test("frames hold until the next one and the last is repeated for the demuxer", () => {
  const list = concatList([{ file: "/a.jpg", t: 0 }, { file: "/b.jpg", t: 0.1 }, { file: "/c.jpg", t: 0.35 }]);
  expect(list).toBe("ffconcat version 1.0\nfile '/a.jpg'\nduration 0.1000\nfile '/b.jpg'\nduration 0.2500\n" +
    "file '/c.jpg'\nduration 0.0333\nfile '/c.jpg'\n");
});

test("a missing ffmpeg is reported with the FFMPEG hint", async () => {
  await expect(findFfmpeg(["/nonexistent/ffmpeg"])).rejects.toThrow(/Set FFMPEG/);
});
