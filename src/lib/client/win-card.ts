"use client";

import { APP_NAME } from "@/lib/catalog";
import { plural } from "@/lib/format";

/**
 * The "I told you so" card, drawn on the device. The reason someone wrote never leaves it to become
 * a picture, and the phone's own fonts cover every language and emoji.
 */
export interface WinCard {
  quote: string;
  title: string;
  days: number;
  onTime: number;
  due: number;
  /** Day 1, written out. */
  signedOn: string;
  practice: boolean;
  /** Left out when the score isn't about the same kind of goals as this one. */
  score: { won: number; lost: number; rank: string } | null;
  /** The theme's color, for the glow. */
  accent: string;
  /** Its dark shade, for text: the bright one can't be read on a light card. */
  ink: string;
  gold: boolean;
}

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;
const PAD = 88;
const INNER = CARD_WIDTH - PAD * 2;
const GOLD = "#e3ac2f";
const GOLD_INK = "#7d5600";
const TEXT = "#16181a";
const MUTED = "#5b6066";

const isRtl = (text: string) => /^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text);

/** Breaks between words, or inside one that is wider than a line. */
export function wrap(text: string, width: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next) <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const letter of word) {
      if (line && measure(line + letter) > width) {
        lines.push(line);
        line = "";
      }
      line += letter;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function shorten(text: string, width: number, measure: (s: string) => number): string {
  if (measure(text) <= width) return text;
  const letters = [...text];
  while (letters.length > 1 && measure(`${letters.join("").trimEnd()}…`) > width) letters.pop();
  return `${letters.join("").trimEnd()}…`;
}

function drawLogo(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 32, size / 32);
  ctx.fillStyle = "#c6f135";
  ctx.beginPath();
  ctx.roundRect(0, 0, 32, 32, 9);
  ctx.fill();
  ctx.strokeStyle = "#0a0a0b";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 3.2;
  ctx.stroke(new Path2D("M8.5 16.5l4.5 4.5 10.5-11"));
  ctx.lineWidth = 2.4;
  ctx.stroke(new Path2D("M21 10h3.5v3.5"));
  ctx.restore();
}

export async function drawWinCard(card: WinCard): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't make pictures.");
  const family = getComputedStyle(document.body).fontFamily || "sans-serif";
  await document.fonts.ready.catch(() => undefined);
  const accent = card.gold ? GOLD : card.accent;
  const ink = card.gold ? GOLD_INK : card.ink;
  const measure = (s: string) => ctx.measureText(s).width;
  const font = (weight: number, size: number) => (ctx.font = `${weight} ${size}px ${family}`);
  const write = (text: string, y: number, color: string, side: "start" | "end" = "start") => {
    const rtl = isRtl(text);
    ctx.fillStyle = color;
    ctx.direction = rtl ? "rtl" : "ltr";
    const left = (side === "start") !== rtl;
    ctx.textAlign = left ? "left" : "right";
    ctx.fillText(text, left ? PAD : CARD_WIDTH - PAD, y);
  };

  ctx.fillStyle = "#f6f7f3";
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  const glow = ctx.createRadialGradient(CARD_WIDTH / 2, -120, 0, CARD_WIDTH / 2, -120, 1000);
  glow.addColorStop(0, `${accent}73`);
  glow.addColorStop(1, `${accent}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  if (card.gold) {
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(28, 28, CARD_WIDTH - 56, CARD_HEIGHT - 56, 44);
    ctx.stroke();
  }

  ctx.textBaseline = "middle";
  drawLogo(ctx, PAD, PAD, 60);
  ctx.fillStyle = TEXT;
  ctx.textAlign = "left";
  font(600, 38);
  ctx.fillText(APP_NAME, PAD + 78, PAD + 32);
  if (card.practice) {
    font(600, 30);
    write("Practice goal", PAD + 32, MUTED, "end");
  }

  ctx.textBaseline = "alphabetic";
  font(800, 104);
  write("I told you so.", 312, ink);

  // The reason gets the room between the headline and the result, as large as it fits.
  // Without a score line, everything below the reason moves down to where that line would be.
  const drop = card.score ? 0 : 112;
  const top = 372;
  const bottom = 882 + drop;
  const quote = `“${card.quote.trim()}”`;
  let size = 76;
  let lines: string[] = [];
  for (; ; size -= 4) {
    font(600, size);
    lines = wrap(quote, INNER, measure);
    if (lines.length * size * 1.28 <= bottom - top || size <= 32) break;
  }
  let y = top + size;
  for (const line of lines) {
    // Every line follows the quote's own direction, also one that starts with a number or a name.
    const rtl = isRtl(quote);
    ctx.fillStyle = TEXT;
    ctx.direction = rtl ? "rtl" : "ltr";
    ctx.textAlign = rtl ? "right" : "left";
    ctx.fillText(line, rtl ? CARD_WIDTH - PAD : PAD, y);
    y += size * 1.28;
  }

  font(700, 42);
  write("You, day 1", 958 + drop, ink);
  const signed = measure("You, day 1");
  font(400, 34);
  ctx.fillStyle = MUTED;
  ctx.fillText(card.signedOn, PAD + signed + 24, 957 + drop);

  ctx.fillStyle = "rgb(20 24 16 / 14%)";
  ctx.fillRect(PAD, 1006 + drop, INNER, 2);

  font(700, 44);
  write(shorten(card.title, INNER, measure), 1080 + drop, TEXT);
  font(400, 34);
  write(`${plural(card.days, "day")} done. ${card.onTime} of ${card.due} promises kept on time.`, 1134 + drop, MUTED);

  if (card.score) {
    font(700, 44);
    write(card.score.rank, 1246, ink);
    font(800, 72);
    const result = `${card.score.won} : ${card.score.lost}`;
    write(result, 1252, TEXT, "end");
    const width = measure(result);
    font(500, 32);
    ctx.fillStyle = MUTED;
    ctx.textAlign = "right";
    ctx.fillText("You vs. you", CARD_WIDTH - PAD - width - 28, 1246);
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("This browser can't make pictures."))), "image/png");
  });
}
