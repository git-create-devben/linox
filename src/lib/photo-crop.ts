/** Photos of rail pieces without a picture of their own: the store cuts them from one sheet. */

/** One picture on a sheet of ten, in two rows of five. `index` is 0 to 9. */
export interface PhotoCrop {
  sheet: string;
  index: number;
}

/** The sheet repeats, as it does in the store. */
const onSheet = (index: number) => ((index % 10) + 10) % 10;

export const photoCrop = (sheet: string, index: number): PhotoCrop => ({
  sheet,
  index: onSheet(index),
});

/**
 * The size and place of a sheet inside a tile that shows one picture and cuts off the rest. The
 * same picture as `spriteBgStyle` in the store, given for an image and not for a background.
 */
export function cropStyle(index: number) {
  const safeIndex = onSheet(index);
  return {
    width: '500%',
    height: '256.6%',
    left: `${(safeIndex % 5) * -100}%`,
    top: safeIndex < 5 ? '-15.0962%' : '-132.0764%',
  };
}

/**
 * The picture of an ordered rail piece, from its bag id. A browser sends that id, so only the last
 * digit of the number is used: a longer one could be a phone number.
 */
export function railCropOfItem(itemId: string, sheet: string): PhotoCrop | undefined {
  const number = /^rail-[a-z]+-(\d+)-/i.exec(itemId)?.[1];
  return number ? photoCrop(sheet, Number(number.slice(-1))) : undefined;
}
