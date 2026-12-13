import { expect, test } from "bun:test";
import { burst, JoinWindows, joinRecords, joinsPerMinute, spend } from "./limits.js";

test("a socket may burst 24 messages, then holds 20 per second", () => {
  const player = { credits: burst, updated: 0 };
  let sent = 0;
  while (spend(player, 0)) sent++;
  expect(sent).toBe(burst);
  // a steady 20 hz stream never runs out.
  const steady = { credits: 1, updated: 0 };
  for (let t = 50; t <= 10_000; t += 50) expect(spend(steady, t)).toBe(true);
  // 40 hz drains the burst within a couple of seconds.
  const flood = { credits: burst, updated: 0 };
  let ok = 0;
  for (let t = 25; t <= 5_000 && spend(flood, t); t += 25) ok++;
  expect(ok).toBeLessThan(60);
});

test("each guest may join ten times a minute, and the table stays bounded", () => {
  const joins = new JoinWindows();
  for (let i = 0; i < joinsPerMinute; i++) expect(joins.admit("a", 1000)).toBe(true);
  expect(joins.admit("a", 1000)).toBe(false);
  expect(joins.admit("b", 1000)).toBe(true);
  expect(joins.admit("a", 61_001)).toBe(true);
  const crowd = new JoinWindows();
  for (let i = 0; i < joinRecords; i++) expect(crowd.admit("g" + i, 0)).toBe(true);
  expect(crowd.admit("late", 1)).toBe(false);
  expect(crowd.admit("late", 60_001)).toBe(true);
});
