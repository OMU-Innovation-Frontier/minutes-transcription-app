export const MAX_SUMMARY_MATERIALS = 3;
export const MAX_SUMMARY_MATERIAL_CHARS = 2_000;

export interface SummaryMaterial {
  text: string;
}

/** This endpoint accepts only bounded, plain text, never files, links or evidence IDs. */
export function parseSummaryMaterials(value: unknown): SummaryMaterial[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_SUMMARY_MATERIALS) {
    throw new Error('invalid summary materials');
  }
  return value.map((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)
      || Object.keys(item).length !== 1 || !Object.hasOwn(item, 'text')) {
      throw new Error('invalid summary material');
    }
    const { text } = item as Record<string, unknown>;
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_SUMMARY_MATERIAL_CHARS) {
      throw new Error('invalid summary material text');
    }
    return { text: text.trim() };
  });
}
