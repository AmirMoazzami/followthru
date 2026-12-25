"use client";

import { Capacitor } from "@capacitor/core";
import { nativePlatform } from "./native";

/** "unavailable" on an Android app from before it could share. */
export type Shared = "shared" | "cancelled" | "saved" | "unavailable";

/** Android's web view has no share sheet of its own, so there the app opens it. iPhones and browsers use the web's. */
const onAndroid = () => nativePlatform() === "android";
const androidCanShare = () => Capacitor.isPluginAvailable("Share") && Capacitor.isPluginAvailable("Filesystem");

/** Closing the share sheet is a choice, not an error. */
function cancelled(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || /cancell?ed/i.test(error.message));
}

async function quietly(share: () => Promise<unknown>): Promise<Shared> {
  try {
    await share();
    return "shared";
  } catch (error) {
    if (cancelled(error)) return "cancelled";
    throw error;
  }
}

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error ?? new Error("Couldn't read the picture."));
    reader.readAsDataURL(blob);
  });
}

export function savePicture(picture: Blob, name: string) {
  const url = URL.createObjectURL(picture);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Opens the share sheet with a picture, or saves it where there is none. Call it straight from a tap. */
export async function sharePicture(picture: Blob, name: string): Promise<Shared> {
  if (onAndroid()) {
    if (!androidCanShare()) return "unavailable";
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/share")]);
    const { uri } = await Filesystem.writeFile({ path: name, data: await base64(picture), directory: Directory.Cache });
    return quietly(() => Share.share({ files: [uri] }));
  }
  const files = [new File([picture], name, { type: picture.type })];
  if (navigator.canShare?.({ files })) return quietly(() => navigator.share({ files }));
  savePicture(picture, name);
  return "saved";
}

export function canShareLink(): boolean {
  return onAndroid() ? Capacitor.isPluginAvailable("Share") : typeof navigator !== "undefined" && "share" in navigator;
}

export async function shareLink(url: string): Promise<Shared> {
  if (!onAndroid()) return quietly(() => navigator.share({ url }));
  const { Share } = await import("@capacitor/share");
  return quietly(() => Share.share({ url }));
}
