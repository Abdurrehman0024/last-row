import { describe, expect, test } from "vitest";
import { clipFile, clipFor, clipsByFix } from "../lib/clips";

describe('"Hear Waqas do it": the clip for each fix', () => {
  test("one clip per fix, picked by code from content/clips.json", () => {
    expect(clipsByFix()).toEqual({
      structure: { id: "structure", title: "I have two opinions on this", lectureTime: "01:34:59", seconds: 18 },
      pauses: { id: "pauses", title: "Pause midway", lectureTime: "01:56:25", seconds: 21 },
      none: { id: "none", title: "Add two more seconds", lectureTime: "01:59:53", seconds: 14 },
    });
  });

  test("the screen gets no file path or transcript text", () => {
    expect(Object.keys(clipFor("structure")!)).toEqual(["id", "title", "lectureTime", "seconds"]);
  });

  test("only the clips the screen shows are served; vocal variety stays hidden", () => {
    expect(clipFile("structure")).toBe("structure.m4a");
    expect(clipFile("none")).toBe("none.m4a");
    expect(clipFile("emphasis")).toBeNull(); // vocal variety is hidden (decide.ts ORDER)
    expect(clipFile("structure-b")).toBeNull(); // a second clip, not shown
    expect(clipFile("../recordings/x")).toBeNull();
  });
});
