import type { IconName } from "./visual";

/** What a picture is, said on the picture itself: a drawing of a plan must never pass for a photo of something built. */
export type PictureKind = "rendering" | "photo" | "plan" | "map";
export const PICTURE_KINDS: Record<PictureKind, { label: string; form: string; icon: IconName }> = {
  rendering: { label: "Drawing, not a photo", form: "Drawing or computer rendering", icon: "Palette" },
  photo: { label: "Photo", form: "Photo", icon: "Image" },
  plan: { label: "Plan", form: "Site plan or elevation", icon: "ScrollText" },
  map: { label: "Map or aerial", form: "Map or aerial image", icon: "Map" },
};
