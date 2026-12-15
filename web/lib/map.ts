// Helpers for the community district map: ring direction for d3-geo and the shading classes.

import { geoArea } from "d3-geo";

// The GeoJSON types come with d3-geo's own types, as the global GeoJSON namespace.
type Polygon = GeoJSON.Polygon;
type MultiPolygon = GeoJSON.MultiPolygon;
type Position = GeoJSON.Position;
type Feature<G extends GeoJSON.Geometry, P> = GeoJSON.Feature<G, P>;

/**
 * d3-geo reads polygons on a sphere, so a ring that runs the other way encloses everything except
 * the district, and the map fills the whole frame. Files that follow the GeoJSON standard
 * (exterior rings counterclockwise) run that way. A polygon whose area covers more than half the
 * sphere has each of its rings reversed; one that already runs the way d3-geo expects is kept.
 */
export function rewindForD3<P>(feature: Feature<Polygon | MultiPolygon, P>): Feature<Polygon | MultiPolygon, P> {
  const fix = (rings: Position[][]): Position[][] =>
    geoArea({ type: "Polygon", coordinates: rings }) > 2 * Math.PI ? rings.map((ring) => [...ring].reverse()) : rings;
  const geometry: Polygon | MultiPolygon =
    feature.geometry.type === "Polygon"
      ? { type: "Polygon", coordinates: fix(feature.geometry.coordinates) }
      : { type: "MultiPolygon", coordinates: feature.geometry.coordinates.map(fix) };
  return { ...feature, geometry };
}

/** Two significant digits: 1,234 becomes 1,200 and 87 stays 87. */
function roundNice(value: number): number {
  if (value < 100) return Math.round(value);
  const step = 10 ** (Math.floor(Math.log10(value)) - 1);
  return Math.round(value / step) * step;
}

/**
 * Upper bounds for shading the districts with any homes into `classes` groups of about equal size,
 * rounded to two significant digits. Districts with no homes get their own shade, outside these.
 * Repeated bounds are dropped, so a small or uneven set can give fewer groups.
 */
export function classBreaks(values: number[], classes = 5): number[] {
  const positive = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (positive.length === 0) return [];
  const bounds: number[] = [];
  for (let k = 1; k < classes; k++) {
    const at = positive[Math.min(positive.length - 1, Math.ceil((k / classes) * positive.length) - 1)];
    const bound = roundNice(at);
    if (bound > 0 && bound < positive.at(-1)! && !bounds.includes(bound)) bounds.push(bound);
  }
  return [...bounds, positive.at(-1)!];
}

/** The class of a value: -1 for none, otherwise the first bound it doesn't exceed. */
export function classOf(value: number, breaks: number[]): number {
  if (value <= 0) return -1;
  const i = breaks.findIndex((b) => value <= b);
  return i === -1 ? breaks.length - 1 : i;
}

/** "1 to 400", "401 to 1,200" and so on, for the legend. */
export function classLabels(breaks: number[], format: (n: number) => string): string[] {
  return breaks.map((b, i) => `${format(i === 0 ? 1 : breaks[i - 1] + 1)} to ${format(b)}`);
}
