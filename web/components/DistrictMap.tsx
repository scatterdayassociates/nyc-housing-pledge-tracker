// The 59 community districts, shaded by homes started, with the Fast Track districts outlined.
// Drawn on the server as plain SVG, so a phone downloads no map code. Each district links to its
// row in the table below, which holds every number the map shows.
//
// The shapes are the city's community district boundaries, simplified once with mapshaper to
// 4 percent of their points, borders shared (DECISIONS.md, milestone 7, part 2).

import { geoMercator, geoPath } from "d3-geo";
import shapes from "@/data/community-districts.json";
import { homes } from "@/lib/format";
import { districtLabel } from "@/lib/labels";
import { classBreaks, classLabels, classOf, rewindForD3 } from "@/lib/map";

export type MapDistrict = { communityDistrict: number; borough: number; fastTrack: boolean; homes: number };

const WIDTH = 720;
// Lightest to darkest, from the income-band ramp; districts with no homes take the light neutral.
const SHADES = ["var(--band-5)", "var(--band-4)", "var(--band-3)", "var(--band-2)", "var(--band-1)"];
const NONE = "var(--before-wash)";

type Shape = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, { community_district: number | string }>;
const FEATURES = (shapes as unknown as GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, { community_district: number | string }>).features.map(
  (f) => rewindForD3(f) as Shape,
);

export function mapLegend(districts: MapDistrict[]): { label: string; fill: string; count: number }[] {
  const breaks = classBreaks(districts.map((d) => d.homes));
  const labels = classLabels(breaks, homes);
  const counts = districts.reduce((acc, d) => acc.set(classOf(d.homes, breaks), (acc.get(classOf(d.homes, breaks)) ?? 0) + 1), new Map<number, number>());
  return [
    { label: "None", fill: NONE, count: counts.get(-1) ?? 0 },
    ...labels.map((label, i) => ({ label, fill: SHADES[i], count: counts.get(i) ?? 0 })),
  ];
}

export function DistrictMap({ districts, period }: { districts: MapDistrict[]; period: string }) {
  const byCode = new Map(districts.map((d) => [d.communityDistrict, d]));
  const breaks = classBreaks(districts.map((d) => d.homes));
  const collection: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: FEATURES };
  const projection = geoMercator().fitWidth(WIDTH, collection);
  const path = geoPath(projection).digits(1);
  const [[, y0], [, y1]] = path.bounds(collection);
  const height = Math.ceil(y1 - y0);
  projection.translate([projection.translate()[0], projection.translate()[1] - y0]);

  const drawn = FEATURES.flatMap((f) => {
    const code = Number(f.properties.community_district);
    const d = byCode.get(code);
    const shape = path(f);
    return d && shape ? [{ code, d, shape }] : [];
  });
  const title = (code: number, d: MapDistrict) =>
    `${districtLabel(code, d.borough)}${d.fastTrack ? ", a Fast Track district" : ""}: ${homes(d.homes)} ${d.homes === 1 ? "home" : "homes"} started in ${period}`;

  return (
    <svg viewBox={`0 0 ${WIDTH} ${height}`} className="district-map h-auto w-full" role="group" aria-label={`Homes started by community district, ${period}`}>
      {drawn.map(({ code, d, shape }) => (
        <a key={code} href={`#cd-${code}`} aria-label={title(code, d)} className="district-link">
          <title>{title(code, d)}</title>
          <path
            d={shape}
            fill={d.homes > 0 ? SHADES[classOf(d.homes, breaks)] : NONE}
            stroke="var(--surface)"
            strokeWidth={0.75}
            vectorEffect="non-scaling-stroke"
          />
        </a>
      ))}
      {/* Fast Track districts on top: a white ring, then the dark outline, so they stand out on any shade.
          Strokes keep their width in screen pixels, so the outline stays as clear on a phone. */}
      <g aria-hidden="true" pointerEvents="none" fill="none" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
        {drawn
          .filter(({ d }) => d.fastTrack)
          .map(({ code, shape }) => (
            <path key={`ring-${code}`} d={shape} stroke="var(--surface)" strokeWidth={4.5} vectorEffect="non-scaling-stroke" />
          ))}
        {drawn
          .filter(({ d }) => d.fastTrack)
          .map(({ code, shape }) => (
            <path key={`edge-${code}`} d={shape} stroke="var(--ink)" strokeWidth={2.25} vectorEffect="non-scaling-stroke" />
          ))}
      </g>
    </svg>
  );
}
