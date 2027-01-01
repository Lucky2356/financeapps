// Long histories can contain thousands of quotes. Give a brief overview
// including both endpoints without formatting the entire series on every render.
export function describeChart<T>(
  hidden: boolean,
  points: readonly T[],
  describe: (point: T) => string
): string | undefined {
  if (hidden || !points.length) return undefined;
  if (points.length <= 12) return points.map(describe).join(". ");
  const start = points.slice(0, 2).map(describe).join(". ");
  const end = points.slice(-3).map(describe).join(". ");
  return `${start} … ${end}`;
}
