import { spacing, touchTargetSize } from '@bunny-talks/bunny-ui';

export const introductionColumnWidth = 480;
export const introductionActionInsets = {
  paddingHorizontal: spacing.xxl,
  paddingBottom: spacing.xl,
} as const;

export const welcomeActionsGap = spacing.sm;
export const welcomeActionsOverlap = spacing.xxl + spacing.sm;
// Text can grow beyond this reservation inside the scrollable page.
export const minimumWelcomeActionsHeight =
  2 * touchTargetSize +
  welcomeActionsGap +
  introductionActionInsets.paddingBottom -
  welcomeActionsOverlap;
