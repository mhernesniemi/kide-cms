type Row = Record<string, unknown>;

/** The row as visitors see it: values saved after publishing are pending in the row, the live ones in `_published`. */
export const withPublishedValues = (row: Row): Row => {
  if (typeof row._published !== "string") return row;
  try {
    return { ...row, ...JSON.parse(row._published) };
  } catch {
    return row;
  }
};
