import type { StudioGender } from './maison-data';

export interface StudioInfluencer {
  id: string;
  gender: StudioGender;
  name: string;
  subtitle: string;
  imageUrl: string;
  /** True only for Sora whose look pieces already have exact high-res cutout masks */
  supportsInstantFemaleMasks?: boolean;
  /** True when the base photo already wears MAISON_DEFAULT_LOOKS[gender] */
  defaultLookMatchesImage?: boolean;
}

export const STUDIO_INFLUENCERS: StudioInfluencer[] = [
  {
    id: 'sora',
    gender: 'female',
    name: 'Sora',
    subtitle: 'Editorial Studio',
    imageUrl: '/assets/maison/base.webp',
    supportsInstantFemaleMasks: true,
    defaultLookMatchesImage: true,
  },
  {
    id: 'marcus',
    gender: 'male',
    name: 'Marcus',
    subtitle: 'LINØX Drop 01',
    imageUrl: '/assets/maison/male-base-linox.png',
    defaultLookMatchesImage: true,
  },
  {
    id: 'kofi',
    gender: 'male',
    name: 'Kofi',
    subtitle: 'Beyond Limits',
    imageUrl: '/assets/drop/model-beyond-limits-1080.webp',
  },
  {
    id: 'zion',
    gender: 'male',
    name: 'Zion',
    subtitle: 'Street Editorial',
    imageUrl: '/assets/model-5-640.webp',
  },
  {
    id: 'julian',
    gender: 'male',
    name: 'Julian',
    subtitle: 'Studio Minimal',
    imageUrl: '/assets/model-3-640.webp',
  },
  {
    id: 'devon',
    gender: 'male',
    name: 'Devon',
    subtitle: 'Archive Runway',
    imageUrl: '/assets/model-6-640.webp',
  },
];

export const DEFAULT_INFLUENCER_BY_GENDER: Record<StudioGender, string> = {
  female: 'sora',
  male: 'marcus',
};

export function getInfluencerById(id: string | undefined, gender: StudioGender): StudioInfluencer {
  const exact = STUDIO_INFLUENCERS.find((m) => m.id === id && m.gender === gender);
  if (exact) return exact;
  return (
    STUDIO_INFLUENCERS.find((m) => m.id === DEFAULT_INFLUENCER_BY_GENDER[gender]) ??
    STUDIO_INFLUENCERS[0]
  );
}
