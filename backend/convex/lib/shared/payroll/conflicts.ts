// Overlapping shifts on one date count once. Port of SharingComputeCore.conflictAnalysis
// and the app's ConflictExclusion.

export type ConflictCandidate = {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  gross: number;
};

export type ConflictAnalysis = {
  /** Shifts left out of totals: every shift in an overlapping group except its lowest-paid one. */
  excludedIds: Set<string>;
  /** Shifts that overlap at least one other shift. */
  conflictingIds: Set<string>;
  /** Dates holding a conflict. */
  conflictDates: Set<string>;
};

/** Swift's `String <`, which orders ASCII text by code unit. */
export function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Hours and minutes of "HH:mm" or "HH:mm:ss", as SharingComputeCore reads them. Unreadable times count as 00:00. */
function clockMinutes(value: string): number {
  const parts = value
    .split(":")
    .filter((part) => /^[+-]?\d+$/.test(part))
    .map(Number);
  return parts.length >= 2 ? parts[0]! * 60 + parts[1]! : 0;
}

/** A shift that ends at or before its start runs past midnight. */
function overlaps(a: ConflictCandidate, b: ConflictCandidate): boolean {
  const aStart = clockMinutes(a.startTime);
  const aEnd = clockMinutes(a.endTime);
  const bStart = clockMinutes(b.startTime);
  const bEnd = clockMinutes(b.endTime);
  return aStart < (bEnd <= bStart ? bEnd + 1440 : bEnd) && bStart < (aEnd <= aStart ? aEnd + 1440 : aEnd);
}

export function conflictAnalysis(candidates: ConflictCandidate[]): ConflictAnalysis {
  const excludedIds = new Set<string>();
  const conflictingIds = new Set<string>();
  const conflictDates = new Set<string>();
  const ordered = [...candidates].sort(
    (a, b) =>
      compareCodeUnits(a.date, b.date) || compareCodeUnits(a.startTime, b.startTime) || compareCodeUnits(a.id, b.id),
  );
  const byDate = new Map<string, ConflictCandidate[]>();
  for (const candidate of ordered) byDate.set(candidate.date, [...(byDate.get(candidate.date) ?? []), candidate]);

  for (const [date, onDate] of byDate) {
    const parent = new Map<string, string>();
    for (const candidate of onDate) if (!parent.has(candidate.id)) parent.set(candidate.id, candidate.id);
    const find = (id: string): string => {
      const ancestor = parent.get(id);
      if (ancestor === undefined || ancestor === id) return id;
      const root = find(ancestor);
      parent.set(id, root);
      return root;
    };
    for (let first = 0; first < onDate.length; first++) {
      for (let second = first + 1; second < onDate.length; second++) {
        if (overlaps(onDate[first]!, onDate[second]!)) {
          parent.set(find(onDate[first]!.id), find(onDate[second]!.id));
        }
      }
    }
    const clusters = new Map<string, ConflictCandidate[]>();
    for (const candidate of onDate) {
      const root = find(candidate.id);
      clusters.set(root, [...(clusters.get(root) ?? []), candidate]);
    }
    for (const cluster of clusters.values()) {
      if (cluster.length < 2) continue;
      conflictDates.add(date);
      for (const candidate of cluster) conflictingIds.add(candidate.id);
      const ranked = cluster
        .map((candidate, offset) => ({ candidate, offset }))
        .sort((a, b) => a.candidate.gross - b.candidate.gross || a.offset - b.offset);
      for (const { candidate } of ranked.slice(1)) excludedIds.add(candidate.id);
    }
  }
  return { excludedIds, conflictingIds, conflictDates };
}
