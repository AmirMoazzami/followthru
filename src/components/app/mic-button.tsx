"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/client/api";
import { useConfig } from "@/lib/client/hooks";
import { haptic } from "@/lib/client/native";
import { canRecord, MAX_RECORDING_SECONDS, startRecording, type Recording } from "@/lib/client/voice";

/** Tap to talk, tap again to turn it into text. Hidden where talking isn't available. */
export function MicButton({ onText, big = false, disabled = false }: { onText: (text: string) => void; big?: boolean; disabled?: boolean }) {
  const { data: config } = useConfig();
  const [state, setState] = useState<"idle" | "listening" | "writing">("idle");
  const [seconds, setSeconds] = useState(0);
  const recording = useRef<Recording | null>(null);
  const gone = useRef(false);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      recording.current?.cancel();
    };
  }, []);

  const finish = async () => {
    const current = recording.current;
    if (!current) return;
    recording.current = null;
    setState("writing");
    try {
      const text = await current.finish();
      if (!gone.current) onText(text);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setState("idle");
    }
  };
  const latest = useRef(finish);
  useEffect(() => {
    latest.current = finish;
  });

  useEffect(() => {
    if (state !== "listening") return;
    const started = Date.now();
    const timer = setInterval(() => {
      const passed = Math.floor((Date.now() - started) / 1000);
      setSeconds(passed);
      if (passed >= MAX_RECORDING_SECONDS) void latest.current();
    }, 250);
    return () => clearInterval(timer);
  }, [state]);

  const start = async () => {
    try {
      const next = await startRecording();
      if (gone.current) return next.cancel();
      recording.current = next;
      setSeconds(0);
      setState("listening");
      void haptic("light");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  if (!config?.voiceEnabled || !canRecord()) return null;
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const icon = state === "writing" ? <Loader2 className="animate-spin" /> : state === "listening" ? <Square className="fill-current" /> : <Mic />;
  return (
    <Button
      type="button"
      size={big ? "xl" : "default"}
      variant={state === "listening" ? "destructive" : "secondary"}
      className={big ? "w-full" : "h-10 px-3"}
      disabled={disabled || state === "writing"}
      onClick={() => void (state === "listening" ? finish() : start())}
    >
      {icon} {state === "writing" ? "Writing it down…" : state === "listening" ? `Stop ${time}` : "Talk"}
    </Button>
  );
}
