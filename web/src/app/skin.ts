import { createContext, useContext } from "react";

export const skins = { 经典: "classic", 终末地: "endfield", "终末地 II": "endfield-ii" } as const;
type Skin = (typeof skins)[keyof typeof skins];
export function skinFor(name: string): Skin {
  return Object.hasOwn(skins, name) ? skins[name as keyof typeof skins] : "classic";
}

export const fonts = {
  跟随界面风格: "auto",
  "原版 · Geist": "geist",
  "终末地 · Saira": "saira",
  系统默认: "system",
} as const;

export function fontFor(name: string, skin: Skin) {
  const font = Object.hasOwn(fonts, name) ? fonts[name as keyof typeof fonts] : "auto";
  if (font !== "auto") return font;
  return skin === "classic" ? "geist" : "saira";
}

export const SkinContext = createContext<Skin>("classic");
export const useSkin = () => useContext(SkinContext);
