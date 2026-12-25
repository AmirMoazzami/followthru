"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, RotateCcw, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/client/api";
import { useConfig } from "@/lib/client/hooks";
import { haptic } from "@/lib/client/native";
import { canRecord, MAX_RECORDING_SECONDS, startRecording, type Recording } from "@/lib/client/voice";

interface Props {
  /** Gets everything at the end, or part by part while talking when `live`. */
  onText: (text: string) => void;
  /** For text fields that outlive this button: the words show up while they are said, and stay when the screen changes. */
  live?: boolean;
  /** Gets the words when the screen changes in the middle of talking. Without it, and without `live`, they are dropped. */
  onLeave?: (text: string) => void;
  big?: boolean;
  disabled?: boolean;
}

/** Tap to talk, tap again to turn it into text. Hidden where talking isn't available. */
export function MicButton({ onText, live = false, onLeave, big = false, disabled = false }: Props) {
  const { data: config } = useConfig();
  const [state, setState] = useState<"idle" | "listening" | "writing" | "stuck">("idle");
  const [seconds, setSeconds] = useState(0);
  const recording = useRef<Recording | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const said = useRef<string[]>([]);
  const gone = useRef(false);
  const props = useRef({ onText, onLeave, live });
  useEffect(() => {
    props.current = { onText, onLeave, live };
  });

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      const current = recording.current;
      const leave = props.current.onLeave;
      if (!current) return;
      if (!props.current.live && !leave) return current.cancel();
      void current
        .finish()
        .then(({ problem }) => problem && toast.error(problem), (error) => toast.error(errorMessage(error)))
        .then(() => !props.current.live && said.current.length > 0 && leave?.(said.current.join(" ")));
    };
  }, []);

  const finish = async () => {
    const current = recording.current;
    if (!current) return;
    setState("writing");
    try {
      const { problem } = await current.finish();
      if (gone.current) return;
      recording.current = null;
      setState("idle");
      if (problem) toast.error(problem);
      else if (said.current.length === 0) toast.error("I didn't hear any words. Try again a little closer to the phone.");
      if (!live && said.current.length > 0) onText(said.current.join(" "));
    } catch (error) {
      if (gone.current) return;
      setState("stuck");
      toast.error(errorMessage(error));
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
      if (passed >= MAX_RECORDING_SECONDS) toast("That's an hour. Tap Talk to go on.");
      // On another tab of the same screen nothing would show that the microphone is still on.
      const hidden = button.current?.getClientRects().length === 0;
      if (hidden || passed >= MAX_RECORDING_SECONDS || recording.current?.stopped()) {
        clearInterval(timer);
        void latest.current();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [state]);

  useEffect(() => {
    if (state === "idle") return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", ask);
    return () => removeEventListener("beforeunload", ask);
  }, [state]);

  const start = async () => {
    try {
      said.current = [];
      const next = await startRecording((text) => {
        said.current.push(text);
        if (props.current.live) props.current.onText(text);
      });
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
  const [icon, label] = {
    idle: [<Mic key="i" />, "Talk"],
    listening: [<Square key="i" className="fill-current" />, `Stop ${time}`],
    writing: [<Loader2 key="i" className="animate-spin" />, "Writing it down…"],
    stuck: [<RotateCcw key="i" />, "Try again"],
  }[state];
  return (
    <Button
      ref={button}
      type="button"
      size={big ? "xl" : "default"}
      variant={state === "listening" ? "destructive" : "secondary"}
      className={big ? "w-full" : "h-10 px-3"}
      disabled={state === "writing" || (disabled && state === "idle")}
      onClick={() => void (state === "idle" ? start() : finish())}
    >
      {icon} {label}
    </Button>
  );
}
