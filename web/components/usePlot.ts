"use client";

// Draws an Observable Plot chart into a container and redraws it when the container's width
// changes, so charts fit a phone and a desktop alike.

import { useEffect, useRef, useState } from "react";

export function usePlot(build: (width: number) => (SVGSVGElement | HTMLElement) | null, deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el || width === 0) return;
    const chart = build(width);
    if (!chart) return;
    el.replaceChildren(chart);
    return () => chart.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, ...deps]);

  return ref;
}
