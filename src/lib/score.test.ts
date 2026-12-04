import { describe, expect, it } from "vitest";
import { validateScore } from "./score";

describe("validateScore", () => {
  it.each([
    [6, 0], [6, 3], [6, 5], [0, 6], [5, 6],
  ])("%i:%i 유효", (a, b) => {
    expect(validateScore(a, b).ok).toBe(true);
  });

  it.each([
    [6, 6], [7, 5], [5, 4], [0, 0], [6, -1], [-1, 6], [6.5, 3], [6, 3.0001],
  ])("%d:%d 무효", (a, b) => {
    expect(validateScore(a, b).ok).toBe(false);
  });

  describe("슈퍼타이", () => {
    it.each([
      [10, 0], [10, 8], [8, 10], [11, 9], [14, 12], [12, 14], [18, 16],
    ])("%i:%i 유효", (a, b) => {
      expect(validateScore(a, b, { superTie: true }).ok).toBe(true);
    });

    it.each([
      [10, 9], [10, 10], [9, 7], [6, 4], [11, 8], [14, 11], [12, 12], [10, -1], [10.5, 8], [101, 99],
    ])("%d:%d 무효", (a, b) => {
      expect(validateScore(a, b, { superTie: true }).ok).toBe(false);
    });
  });

  it("숫자가 아닌 값 거부", () => {
    expect(validateScore("6", 4).ok).toBe(false);
    expect(validateScore(null, 4).ok).toBe(false);
    expect(validateScore(6, undefined).ok).toBe(false);
  });
});
