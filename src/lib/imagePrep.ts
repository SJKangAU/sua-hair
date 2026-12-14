// imagePrep.ts
// Prepares a client's photo ON THEIR PHONE before it is sent: shrunk, re-drawn (which drops
// location and camera data) and, if asked, with the face painted over. With a cover on, the
// original never leaves the device. Needs a browser.

import { PHOTO_MAX_SIDE } from "./photos";
import { fitWithin } from "./siteImages";

/** A cover over the face, as fractions of the picture: centre and width. */
export interface FaceCover {
  x: number;
  y: number;
  size: number;
}

export const DEFAULT_COVER: FaceCover = { x: 0.5, y: 0.35, size: 0.35 };

export const loadImage = (file: Blob): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("That file could not be read as a picture. Please choose a JPEG or take a new photo."));
    };
    img.src = url;
  });

export const drawPhoto = (canvas: HTMLCanvasElement, img: HTMLImageElement, cover: FaceCover | null, maxSide = PHOTO_MAX_SIDE): void => {
  const { width, height } = fitWithin(img.naturalWidth, img.naturalHeight, maxSide);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot prepare pictures.");
  ctx.drawImage(img, 0, 0, width, height);
  if (cover) {
    // solid, not blurred: a blur can sometimes be undone
    ctx.fillStyle = "#777";
    ctx.beginPath();
    const rx = (cover.size * width) / 2;
    ctx.ellipse(cover.x * width, cover.y * height, rx, rx * 1.3, 0, 0, Math.PI * 2);
    ctx.fill();
  }
};

/** Where the browser can find a face for us (few can), a cover to start from. */
export const guessCover = async (img: HTMLImageElement): Promise<FaceCover | null> => {
  const Detector = (window as unknown as { FaceDetector?: new () => { detect: (i: HTMLImageElement) => Promise<{ boundingBox: DOMRectReadOnly }[]> } })
    .FaceDetector;
  if (!Detector) return null;
  try {
    const [face] = await new Detector().detect(img);
    if (!face) return null;
    const b = face.boundingBox;
    return {
      x: (b.x + b.width / 2) / img.naturalWidth,
      y: (b.y + b.height / 2) / img.naturalHeight,
      size: Math.min(1, (b.width * 1.2) / img.naturalWidth),
    };
  } catch {
    return null;
  }
};

/** The JPEG to send, as base64. */
export const preparePhoto = async (file: Blob, cover: FaceCover | null): Promise<string> => {
  const canvas = document.createElement("canvas");
  drawPhoto(canvas, await loadImage(file), cover);
  return canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
};
