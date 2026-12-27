import { useWindowDimensions } from 'react-native';

export interface ResponsiveInfo {
  width: number;
  height: number;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isWideDesktop: boolean;
  horizontalPadding: number;
  contentMaxWidth: number;
}

export const BREAKPOINT_TABLET = 600;
export const BREAKPOINT_DESKTOP = 1024;
export const BREAKPOINT_WIDE = 1440;

export function useResponsive(): ResponsiveInfo {
  const { width, height } = useWindowDimensions();
  const isMobile = width < BREAKPOINT_TABLET;
  const isTablet = width >= BREAKPOINT_TABLET && width < BREAKPOINT_DESKTOP;
  const isDesktop = width >= BREAKPOINT_DESKTOP;
  const isWideDesktop = width >= BREAKPOINT_WIDE;

  return {
    width,
    height,
    isMobile,
    isTablet,
    isDesktop,
    isWideDesktop,
    horizontalPadding: isDesktop ? 28 : isTablet ? 20 : 16,
    contentMaxWidth: isWideDesktop ? 1360 : 1200,
  };
}
