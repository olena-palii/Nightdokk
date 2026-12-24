export const LABEL_SPACING = 8;

export interface AxisRow {
  width: number;
  columns: number;
  gap: number;
}

export interface LabelBox {
  index: number;
  left: number;
  right: number;
}

const pitch = ({ width, columns, gap }: AxisRow) => (width - gap * (columns - 1)) / columns + gap;

export function labelStep(row: AxisRow, labelWidth: number) {
  if (row.columns <= 1 || row.width <= 0 || labelWidth <= 0) return 1;
  return Math.max(1, Math.ceil((labelWidth + LABEL_SPACING) / pitch(row)));
}

export const isLabelShown = (index: number, columns: number, step: number) => (columns - 1 - index) % step === 0;

export function labelBoxes(row: AxisRow, labelWidths: readonly number[]): LabelBox[] {
  const step = labelStep(row, Math.max(0, ...labelWidths));
  if (row.width <= 0) return labelWidths.map((_, index) => ({ index, left: 0, right: 0 }));
  const columnWidth = pitch(row) - row.gap;
  return labelWidths.flatMap((labelWidth, index) => {
    if (!isLabelShown(index, row.columns, step)) return [];
    const centre = index * pitch(row) + columnWidth / 2;
    return [{ index, left: centre - labelWidth / 2, right: centre + labelWidth / 2 }];
  });
}

export const clearOfEachOther = (boxes: readonly LabelBox[]) =>
  boxes.every((box, index) => index === 0 || box.left >= (boxes[index - 1]?.right ?? Number.POSITIVE_INFINITY));

export interface TextBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const collide = (a: TextBox, b: TextBox) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

export function clearFromTheLast(boxes: readonly TextBox[]) {
  const kept = new Map<number, TextBox>();
  for (let index = boxes.length - 1; index >= 0; index -= 1) {
    const box = boxes[index];
    if (box && ![...kept.values()].some((other) => collide(box, other))) kept.set(index, box);
  }
  return new Set(kept.keys());
}
