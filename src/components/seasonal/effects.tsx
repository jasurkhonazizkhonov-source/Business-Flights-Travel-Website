import type { ReactNode } from "react";
import type { EffectId } from "@/data/seasonal-calendar";

// What each effect looks like: small shapes drawn here (no image files, nothing fetched from elsewhere), their colours, and how they move.

export type Motion = "fall" | "rise" | "twinkle";
export type ShapeName = "leaf" | "snowflake" | "petal" | "mote" | "sparkle" | "heart" | "shamrock" | "egg" | "plane" | "pumpkin" | "light";

export interface Piece {
  shape: ShapeName;
  color: string;
  /** Overrides the effect's motion for this piece (the Christmas lights twinkle while the snow falls). */
  motion?: Motion;
}

export interface Effect {
  motion: Motion;
  /** Used in turn by the pieces on screen. */
  pieces: Piece[];
}

const piece = (shape: ShapeName, color: string, motion?: Motion): Piece => ({ shape, color, motion });

// Mid-tones on purpose: they have to be visible on both the cream and the navy parts of the pages (white snow would vanish on cream).
export const EFFECTS: Record<EffectId, Effect> = {
  leaves: { motion: "fall", pieces: [piece("leaf", "#b5651d"), piece("leaf", "#c98a2b"), piece("leaf", "#98502f"), piece("leaf", "#a8782a")] },
  snow: { motion: "fall", pieces: [piece("snowflake", "#8fabcb"), piece("mote", "#a9c0da"), piece("snowflake", "#9db6d2")] },
  petals: { motion: "fall", pieces: [piece("petal", "#e39ab0"), piece("petal", "#efbac8"), piece("petal", "#d9a0c4")] },
  sunlight: { motion: "rise", pieces: [piece("mote", "#e3b876"), piece("mote", "#efcd8c"), piece("sparkle", "#d9a95c")] },
  sparkles: { motion: "twinkle", pieces: [piece("sparkle", "#d29c4a"), piece("sparkle", "#e3b876"), piece("mote", "#d9ab62")] },
  hearts: { motion: "rise", pieces: [piece("heart", "#c75d73"), piece("heart", "#dd8c9d")] },
  shamrocks: { motion: "fall", pieces: [piece("shamrock", "#3f8f5a"), piece("shamrock", "#66a87c")] },
  eggs: { motion: "fall", pieces: [piece("egg", "#8fb8dc"), piece("egg", "#dca3c8"), piece("egg", "#9cc58e"), piece("egg", "#e2c56a")] },
  earth: { motion: "fall", pieces: [piece("leaf", "#4f8a5b"), piece("leaf", "#76a563"), piece("mote", "#4d7fb3")] },
  blossoms: { motion: "fall", pieces: [piece("petal", "#e39ab0"), piece("heart", "#e6a8b6"), piece("petal", "#efbac8")] },
  patriotic: { motion: "twinkle", pieces: [piece("sparkle", "#b23a48"), piece("sparkle", "#4d7fb3"), piece("sparkle", "#a9bdd6")] },
  "paper-planes": { motion: "rise", pieces: [piece("plane", "#4d7fb3"), piece("plane", "#8fabcb")] },
  halloween: { motion: "fall", pieces: [piece("pumpkin", "#d27a26"), piece("leaf", "#98502f"), piece("leaf", "#7a5a8c"), piece("leaf", "#c98a2b")] },
  harvest: { motion: "fall", pieces: [piece("leaf", "#b5651d"), piece("leaf", "#a23f2d"), piece("leaf", "#c98a2b"), piece("leaf", "#8a6a2c")] },
  festive: {
    motion: "fall",
    pieces: [piece("snowflake", "#8fabcb"), piece("light", "#d29c4a", "twinkle"), piece("snowflake", "#9db6d2"), piece("light", "#b23a48", "twinkle"), piece("mote", "#a9c0da"), piece("light", "#3f8f5a", "twinkle")],
  },
};

const PATHS: Record<ShapeName, ReactNode> = {
  leaf: <path d="M20.5 3.5C10 3 4 8.5 4.5 15.5c.1 1 .3 1.900.7 2.7L3 21l1 .9 2.4-2.9c.8.5 1.8.9 2.900 1C16.500 21 21 14 20.500 3.500Z" />,
  snowflake: <path d="M12 2v20M3.4 7l17.2 10M3.4 17 20.600 7M9.500 3.800 12 6l2.500-2.200M9.500 20.200 12 18l2.500 2.200" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />,
  petal: <path d="M12 2.500c5.500 3.500 7.500 9 4.500 13.500-1.400 2.100-3 3.800-4.500 5.500-1.500-1.700-3.100-3.400-4.500-5.500-3-4.500-1-10 4.500-13.500Z" />,
  mote: <circle cx="12" cy="12" r="5.500" />,
  sparkle: <path d="M12 2l2.100 7.900L22 12l-7.900 2.100L12 22l-2.100-7.900L2 12l7.900-2.100Z" />,
  heart: <path d="M12 20.500S4 15.600 4 9.800a4.300 4.300 0 0 1 8-2.300 4.300 4.300 0 0 1 8 2.300c0 5.800-8 10.700-8 10.700Z" />,
  shamrock: (
    <>
      <circle cx="12" cy="7.500" r="4.500" />
      <circle cx="7.300" cy="13.500" r="4.500" />
      <circle cx="16.700" cy="13.500" r="4.500" />
      <path d="M11 13h2l1.500 9h-2Z" />
    </>
  ),
  egg: (
    <>
      <path d="M12 2.500c4.200 0 7.500 6.800 7.500 11.500a7.500 7.500 0 0 1-15 0C4.500 9.300 7.800 2.500 12 2.500Z" />
      <path d="M5.500 13.500l3.200-2 3.300 2 3.300-2 3.200 2" fill="none" stroke="#fbf9f5" strokeWidth="1.600" />
    </>
  ),
  plane: <path d="M2 10.500 22 3l-6 17.500-4.500-6.500Z" />,
  pumpkin: (
    <>
      <path d="M11 3h2.500l-.500 4h-2Z" fill="#4f7a45" />
      <ellipse cx="12" cy="14" rx="10" ry="7.500" />
      <ellipse cx="12" cy="14" rx="4.500" ry="7.500" fill="none" stroke="#a85a14" strokeWidth="1.200" />
    </>
  ),
  light: (
    <>
      <circle cx="12" cy="12" r="9" opacity="0.280" />
      <circle cx="12" cy="12" r="4.500" />
    </>
  ),
};

export function Shape({ name }: { name: ShapeName }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" focusable="false">
      {PATHS[name]}
    </svg>
  );
}
