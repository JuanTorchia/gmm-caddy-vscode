import { Catalog, DirectiveInfo } from '../catalog/catalog';
import { BlockContext } from '../catalog/context';

/**
 * Returns one conservative typo correction from the current Caddy catalog.
 * Plugin-style identifiers (including Unicode and hyphens) are deliberately
 * left alone because they may belong to a custom build.
 */
export function suggestDirective(name: string, catalog: Catalog, where: BlockContext): string | undefined {
  if (!/^[a-z][a-z0-9_]*$/.test(name)) return undefined;
  const limit = maximumDistance(name.length);
  if (limit === 0) return undefined;

  let best: string | undefined;
  let bestDistance = limit + 1;
  let tied = false;
  for (const candidate of catalog.directives()) {
    if (!validInContext(candidate, where)) continue;
    const distance = damerauLevenshtein(name, candidate.name, limit);
    if (distance < bestDistance) {
      best = candidate.name;
      bestDistance = distance;
      tied = false;
    } else if (distance === bestDistance) {
      tied = true;
    }
  }
  return bestDistance <= limit && !tied ? best : undefined;
}

function maximumDistance(length: number): number {
  if (length < 4) return 0;
  return length < 8 ? 1 : 2;
}

function validInContext(candidate: DirectiveInfo, where: BlockContext): boolean {
  if (candidate.deprecated || candidate.name.length < 4) return false;
  if (where.kind === 'handle_response') return candidate.ordered;
  if (where.kind === 'route') return candidate.ordered && candidate.only === undefined;
  return where.kind === 'site' && candidate.only === undefined;
}

/** Optimal-string-alignment Damerau-Levenshtein distance, capped for cheap rejection. */
function damerauLevenshtein(left: string, right: string, limit: number): number {
  if (Math.abs(left.length - right.length) > limit) return limit + 1;
  const previousPrevious = new Array<number>(right.length + 1).fill(0);
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = new Array<number>(right.length + 1).fill(0);
    current[0] = leftIndex;
    let rowMinimum = current[0];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitution = previous[rightIndex - 1] + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1);
      current[rightIndex] = Math.min(previous[rightIndex] + 1, current[rightIndex - 1] + 1, substitution);
      if (
        leftIndex > 1
        && rightIndex > 1
        && left[leftIndex - 1] === right[rightIndex - 2]
        && left[leftIndex - 2] === right[rightIndex - 1]
      ) {
        current[rightIndex] = Math.min(current[rightIndex], previousPrevious[rightIndex - 2] + 1);
      }
      rowMinimum = Math.min(rowMinimum, current[rightIndex]);
    }
    if (rowMinimum > limit) return limit + 1;
    for (let index = 0; index < previous.length; index += 1) previousPrevious[index] = previous[index];
    previous = current;
  }
  return previous[right.length];
}
