type Notice = {
  category: string;
  source: string;
  happened: string;
  fresh: boolean;
};
export function dailyDigest<T extends Notice>(items: T[]) {
  const days = new Map<
    string,
    { label: string; entries: T[]; totals: Map<string, number>; fresh: number }
  >();
  const seen = new Set<string>();
  for (const item of items) {
    const id = item.category + "|" + item.source;
    if (seen.has(id)) continue;
    seen.add(id);
    const when = new Date(item.happened);
    const key = when.toDateString();
    const group = days.get(key) ?? {
      label: when.toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      }),
      entries: [] as T[],
      totals: new Map<string, number>(),
      fresh: 0,
    };
    group.entries.push(item);
    if (item.fresh) group.fresh++;
    group.totals.set(item.category, (group.totals.get(item.category) ?? 0) + 1);
    days.set(key, group);
  }
  return Array.from(days.values());
}
export async function retryRead<T>(
  read: () => PromiseLike<{ data: T | null; error: unknown }>,
  active: () => boolean,
  pause: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms)),
) {
  for (const delay of [0, 500, 2000]) {
    if (delay) await pause(delay);
    if (!active()) return null;
    try {
      const result = await read();
      if (!result.error) return result.data;
    } catch {
      if (!active()) return null;
    }
  }
  return null;
}
