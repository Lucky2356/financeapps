"use client";

import { useMediaQuery } from "@/hooks/use-media-query";

// Recharts uses JavaScript animation, beyond the reach of CSS reduced motion.
export function useChartMotion() {
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  return { isAnimationActive: !reduced, animationDuration: 420 };
}
