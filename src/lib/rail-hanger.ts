import type { RailCategoryKey } from '@/types/catalog';

export type HangerKind = 'clip' | 'tank' | 'shoulder' | 'tracksuit';

/** Hanger drawn above photos uploaded in the admin, by clothing category. */
const CATEGORY_HANGER: Record<RailCategoryKey, HangerKind> = {
  shirts: 'shoulder',
  outerwear: 'shoulder',
  hoodies: 'tracksuit',
  tracksuits: 'tracksuit',
  trousers: 'clip',
  jorts: 'clip',
};

export function isUploadedPhoto(url: string | undefined): boolean {
  return Boolean(url?.startsWith('/api/studio/assets/'));
}

/** Which hanger to draw above a garment, or undefined when its photo already shows one. */
export function resolveHangerKind(
  faceUrl: string | undefined,
  categoryKey: RailCategoryKey,
  photoHasHanger = false
): HangerKind | undefined {
  if (isUploadedPhoto(faceUrl)) return photoHasHanger ? undefined : CATEGORY_HANGER[categoryKey];

  const hasPhotoHanger =
    !faceUrl ||
    faceUrl.includes('cartoon-cap-tee') ||
    faceUrl.includes('sleeveless-tee') ||
    faceUrl.includes('crewneck-sweatshirt') ||
    faceUrl.includes('/drop/body-hug/') ||
    faceUrl.includes('heavyweight-pullover-hoodie') ||
    faceUrl.includes('contrast-zip-hoodie') ||
    faceUrl.includes('waffle-knit-henley') ||
    faceUrl.includes('relaxed-graphic-back-tee') ||
    faceUrl.includes('relaxed-beyond-limit-tee') ||
    faceUrl.includes('linox-vintage-washed-tee') ||
    faceUrl.includes('raw-hem-flare-sweatpants') ||
    faceUrl.includes('beyond-the-limit-globe-tee') ||
    faceUrl.includes('globe-heart-womens-tank') ||
    faceUrl.includes('contrast-stripe-jersey') ||
    faceUrl.includes('campaign-black-sunburst-tee') ||
    faceUrl.includes('campaign-white-sunburst-tee') ||
    faceUrl.includes('ribbed-knit-crop-vest') ||
    faceUrl.includes('studded-ribbed-tank');

  if (!hasPhotoHanger && faceUrl.includes('/drop/')) {
    if (
      categoryKey === 'tracksuits' ||
      faceUrl.includes('/drop/tracksuits/') ||
      faceUrl.includes('heavyweight-zip-hoodie') ||
      faceUrl.includes('balaclava-zip-hoodie') ||
      faceUrl.includes('asymmetric-charm-hoodie') ||
      faceUrl.includes('tribal-flame-hoodie') ||
      faceUrl.includes('brush-calligraphy-hoodie')
    ) {
      return 'tracksuit';
    }
    const isTank =
      faceUrl.includes('womens-tank') ||
      faceUrl.includes('studded-ribbed-tank') ||
      faceUrl.includes('ribbed-knit-crop-vest') ||
      faceUrl.includes('ringer-tank') ||
      faceUrl.includes('rib-tank');
    if (categoryKey === 'jorts' || categoryKey === 'trousers') return 'clip';
    return isTank ? 'tank' : 'shoulder';
  }
  return undefined;
}
