import { expect, it } from 'vitest';
import {
  resolveLookAvatarLayers,
  type AvatarLayerManifest,
} from '../studio-avatar-layers';

it('resolves pre-baked avatar overlay URLs per slot for matching influencer', () => {
  const manifest: AvatarLayerManifest = {
    marcus: {
      'linox-tracksuit-white-blue-jacket': '/assets/studio-layers/marcus/linox-tracksuit-white-blue-jacket.webp',
      'linox-camo-zip-cargo-jorts': '/assets/studio-layers/marcus/linox-camo-zip-cargo-jorts.webp',
    },
    sora: {
      'linox-body-hug-womens-soft-pink': '/assets/studio-layers/sora/linox-body-hug-womens-soft-pink.webp',
    },
  };

  expect(
    resolveLookAvatarLayers(manifest, 'marcus', {
      t: 'linox-tracksuit-white-blue-jacket',
      k: 'linox-camo-zip-cargo-jorts',
      s: 'ms1',
      g: 'mg1',
    })
  ).toEqual({
    t: '/assets/studio-layers/marcus/linox-tracksuit-white-blue-jacket.webp',
    k: '/assets/studio-layers/marcus/linox-camo-zip-cargo-jorts.webp',
  });

  expect(
    resolveLookAvatarLayers(manifest, 'sora', {
      t: 'linox-tracksuit-white-blue-jacket',
      k: 'k1',
      s: 's1',
      g: 'g1',
    })
  ).toEqual({});

  expect(
    resolveLookAvatarLayers(undefined, 'marcus', {
      t: 'mt1',
      k: 'mk1',
      s: 'ms1',
      g: 'mg1',
    })
  ).toEqual({});
});
