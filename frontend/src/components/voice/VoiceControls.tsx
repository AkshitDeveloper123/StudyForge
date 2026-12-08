import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Pause, Play, Square, Volume2 } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import {
  WebSpeechSTTAdapter,
  WebSpeechTTSAdapter,
  getVoiceCapabilities,
} from "../../voice/adapters";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";

export function VoiceInputButton({
  onTranscript,
  disabled,
}: {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}) {
  const { preferences } = useAuth();
  const sttRef = useRef(new WebSpeechSTTAdapter());
  const [recording, setRecording] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const caps = getVoiceCapabilities();

  useEffect(() => {
    const adapter = sttRef.current;
    return () => adapter.stop();
  }, []);

  if (preferences && !preferences.voiceEnabled) {
    return null;
  }

  const toggleRecording = () => {
    setVoiceError(null);
    if (recording) {
      sttRef.current.stop();
      setRecording(false);
      return;
    }

    if (!caps.sttSupported) {
      setVoiceError(
        "Voice recognition is unavailable in this browser. Type your question instead."
      );
      return;
    }

    setRecording(true);
    setInterimText("");
    sttRef.current.start({
      onInterim: (t) => setInterimText(t),
      onFinal: (t) => {
        setInterimText("");
        onTranscript(t);
      },
      onError: (msg) => setVoiceError(msg),
      onEnd: () => setRecording(false),
    });
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-1.5">
        {recording ? (
          <Badge tone="danger" className="animate-pulse">
            Recording{interimText ? `: ${interimText.slice(0, 24)}…` : "..."}
          </Badge>
        ) : null}
        <Button
          type="button"
          variant={recording ? "danger" : "secondary"}
          size="sm"
          disabled={disabled}
          onClick={toggleRecording}
          title={caps.externalAudioNotice}
          aria-label={recording ? "Stop voice input" : "Start voice input"}
        >
          {recording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          {recording ? "Stop" : "Speak"}
        </Button>
      </div>
      {voiceError ? (
        <span className="text-[11px] text-amber-700">{voiceError}</span>
      ) : null}
    </div>
  );
}

export function VoiceReadAloudButton({ text }: { text: string }) {
  const { preferences } = useAuth();
  const ttsRef = useRef(new WebSpeechTTSAdapter());
  const [playState, setPlayState] = useState<"idle" | "playing" | "paused">("idle");

  useEffect(() => {
    const adapter = ttsRef.current;
    return () => adapter.stop();
  }, []);

  if ((preferences && !preferences.voiceEnabled) || !ttsRef.current.isSupported()) {
    return null;
  }

  const rate = preferences?.ttsRate ?? 1.0;

  return (
    <div className="inline-flex items-center gap-1">
      {playState === "idle" ? (
        <button
          type="button"
          onClick={() => ttsRef.current.speak(text, rate, setPlayState)}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          aria-label="Read aloud"
        >
          <Volume2 className="h-3 w-3" />
          Listen
        </button>
      ) : (
        <>
          {playState === "playing" ? (
            <button
              type="button"
              onClick={() => {
                ttsRef.current.pause();
                setPlayState("paused");
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700"
              aria-label="Pause reading"
            >
              <Pause className="h-3 w-3" />
              Pause
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                ttsRef.current.resume();
                setPlayState("playing");
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700"
              aria-label="Resume reading"
            >
              <Play className="h-3 w-3" />
              Resume
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              ttsRef.current.stop();
              setPlayState("idle");
            }}
            className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700"
            aria-label="Stop reading"
          >
            <Square className="h-3 w-3" />
            Stop
          </button>
        </>
      )}
    </div>
  );
}
