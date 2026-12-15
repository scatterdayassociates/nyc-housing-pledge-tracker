import { geoArea } from "d3-geo";
import { describe, expect, it } from "vitest";
import shapes from "@/data/community-districts.json";
import { classBreaks, classLabels, classOf, rewindForD3 } from "@/lib/map";

// A small square near the city, counterclockwise as the GeoJSON standard runs exterior rings.
const ccw: GeoJSON.Feature<GeoJSON.Polygon, null> = {
  type: "Feature",
  properties: null,
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [-74, 40.7],
        [-73.99, 40.7],
        [-73.99, 40.71],
        [-74, 40.71],
        [-74, 40.7],
      ],
    ],
  },
};

describe("ring direction", () => {
  it("reverses a ring d3-geo would read as the whole globe but one square", () => {
    expect(geoArea(ccw)).toBeGreaterThan(2 * Math.PI);
    const fixed = rewindForD3(ccw);
    expect(geoArea(fixed)).toBeLessThan(1e-6);
    // Already the right way: kept as it is.
    expect(rewindForD3(fixed).geometry).toEqual(fixed.geometry);
  });

  it("leaves every community district small enough to draw", () => {
    const features = (shapes as unknown as GeoJSON.FeatureCollection<GeoJSON.MultiPolygon | GeoJSON.Polygon>).features;
    expect(features).toHaveLength(59);
    for (const f of features) expect(geoArea(rewindForD3(f))).toBeLessThan(1e-4);
  });
});

describe("shading classes", () => {
  it("splits districts with homes into groups of about equal size, with rounded bounds", () => {
    const values = [0, 0, 4, 49, 150, 204, 396, 663, 1296, 1340, 2022, 2761, 6005, 1618, 1969, 2270];
    const breaks = classBreaks(values);
    // 14 districts with homes: the 3rd, 6th, 9th and 12th smallest, rounded to two digits.
    expect(breaks).toEqual([150, 660, 1600, 2300, 6005]);
    expect(classOf(0, breaks)).toBe(-1);
    expect(classOf(4, breaks)).toBe(0);
    expect(classOf(150, breaks)).toBe(0);
    expect(classOf(151, breaks)).toBe(1);
    expect(classOf(6005, breaks)).toBe(4);
    expect(classLabels(breaks, String)).toEqual(["1 to 150", "151 to 660", "661 to 1600", "1601 to 2300", "2301 to 6005"]);
  });

  it("copes with no homes and with repeated values", () => {
    expect(classBreaks([0, 0])).toEqual([]);
    expect(classBreaks([5, 5, 5, 5])).toEqual([5]);
  });
});
