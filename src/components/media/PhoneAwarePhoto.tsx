import { getImageProps } from "next/image";

// A photograph filling its (positioned) frame that asks phones for a lighter file: below 640 px the same photograph at quality 55, above it the usual 75. Card photographs
// are small on a phone and sit under a gradient, where the difference is not visible, but a phone that scrolls through them downloads about a fifth less.
// Same optimiser, sizes hint and source widths as next/image (both qualities are on its allow-list, next.config.ts); only the choice of quality depends on the screen.
export const PHONE_MEDIA = "(max-width: 639.98px)";
export const PHONE_QUALITY = 55;

export function PhoneAwarePhoto({ src, alt, sizes, className, eager = false }: { src: string; alt: string; sizes: string; className?: string; eager?: boolean }) {
  const common = { src, alt, sizes, fill: true as const };
  const {
    props: { srcSet: phoneSources },
  } = getImageProps({ ...common, quality: PHONE_QUALITY });
  const { props } = getImageProps({ ...common, loading: eager ? "eager" : "lazy", ...(eager ? { fetchPriority: "high" as const } : {}) });
  return (
    <picture>
      <source media={PHONE_MEDIA} srcSet={phoneSources} sizes={sizes} />
      {/* The props come from next/image's getImageProps, so this is the same optimised image. */}
      <img {...props} alt={alt} className={className} />
    </picture>
  );
}
