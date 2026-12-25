/**
 * Android's block on screenshots of a preview not paid for (registers/market.v1.json previews.screenshots): while this is
 * on screen, the window it is in can't be captured. YuhShi's own small module (`modules/yuh-no-screenshots`); a build
 * without it, and an iPhone, simply have the mark.
 */
import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { ComponentType } from 'react';
import { Platform, type ViewProps } from 'react-native';

const NAME = 'YuhNoScreenshots';
const Native: ComponentType<ViewProps> | null = Platform.OS === 'android' && requireOptionalNativeModule(NAME) ? requireNativeView<ViewProps>(NAME) : null;

export function NoScreenshots() {
  return Native ? <Native pointerEvents="none" style={{ position: 'absolute', width: 0, height: 0 }} importantForAccessibility="no-hide-descendants" /> : null;
}
