import type { ImageSourcePropType } from 'react-native';

// Add one year-stamped entry when new artwork is supplied. The calendar selects
// by these exact filenames, so holiday and monthly art need no route changes.
const HOME_CARD_ASSETS: Record<string, ImageSourcePropType> = {
  'home-card-default-2026.webp': require('../assets/images/seasonal/home-card-default-2026.webp'),
  'home-card-thanksgiving-2026.webp': require('../assets/images/seasonal/home-card-thanksgiving-2026.webp'),
};

export const HOME_CARD_ASSET_FILENAMES = Object.keys(HOME_CARD_ASSETS);

export function getHomeCardAsset(filename: string | undefined): ImageSourcePropType {
  return HOME_CARD_ASSETS[filename ?? ''] ?? HOME_CARD_ASSETS['home-card-default-2026.webp'];
}
