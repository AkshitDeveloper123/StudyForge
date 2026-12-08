export interface SpeechToTextCallbacks {
  onInterim?: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}

export interface SpeechToTextAdapter {
  readonly name: string;
  isSupported(): boolean;
  start(callbacks: SpeechToTextCallbacks): void;
  stop(): void;
}

export interface TextToSpeechAdapter {
  readonly name: string;
  isSupported(): boolean;
  speak(text: string, rate?: number, onStateChange?: (state: "playing" | "paused" | "idle") => void): void;
  pause(): void;
  resume(): void;
  stop(): void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function chunkTextForSpeech(text: string, maxChars = 220): string[] {
  const clean = text.replace(/[#*`>_~]/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if ((current + " " + sentence).trim().length <= maxChars) {
      current = (current + " " + sentence).trim();
    } else {
      if (current) chunks.push(current);
      if (sentence.length <= maxChars) {
        current = sentence;
      } else {
        for (let i = 0; i < sentence.length; i += maxChars) {
          chunks.push(sentence.slice(i, i + maxChars));
        }
        current = "";
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export class WebSpeechSTTAdapter implements SpeechToTextAdapter {
  readonly name = "browser_web_speech_stt";
  private recognition: SpeechRecognitionLike | null = null;

  isSupported(): boolean {
    return getSpeechRecognitionCtor() !== null;
  }

  start(callbacks: SpeechToTextCallbacks): void {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      callbacks.onError("Speech-to-text is not supported in this browser. Type your question below.");
      callbacks.onEnd();
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = "en-US";
      rec.continuous = false; // Explicit single-utterance capture only
      rec.interimResults = true;

      rec.onresult = (event) => {
        let interim = "";
        let finalText = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const item = event.results[i];
          const transcript = item[0]?.transcript || "";
          if (item.isFinal) {
            finalText += transcript + " ";
          } else {
            interim += transcript;
          }
        }
        if (interim.trim()) callbacks.onInterim?.(interim.trim());
        if (finalText.trim()) callbacks.onFinal(finalText.trim());
      };

      rec.onerror = (event) => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          callbacks.onError("Microphone permission denied. Allow microphone access or use text input.");
        } else if (event.error === "no-speech") {
          callbacks.onError("No speech detected. Please try again or type your question.");
        } else {
          callbacks.onError(`Voice capture error (${event.error}). Falling back to text input.`);
        }
      };

      rec.onend = () => {
        this.recognition = null;
        callbacks.onEnd();
      };

      this.recognition = rec;
      rec.start();
    } catch {
      callbacks.onError("Could not start microphone capture.");
      callbacks.onEnd();
    }
  }

  stop(): void {
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // ignore stop race
      }
      this.recognition = null;
    }
  }
}

export class WebSpeechTTSAdapter implements TextToSpeechAdapter {
  readonly name = "browser_web_speech_tts";
  private activeToken = 0;

  isSupported(): boolean {
    return typeof window !== "undefined" && "speechSynthesis" in window;
  }

  speak(
    text: string,
    rate = 1.0,
    onStateChange?: (state: "playing" | "paused" | "idle") => void
  ): void {
    if (!this.isSupported()) {
      onStateChange?.("idle");
      return;
    }

    this.stop();
    const chunks = chunkTextForSpeech(text);
    if (chunks.length === 0) {
      onStateChange?.("idle");
      return;
    }

    const token = ++this.activeToken;
    onStateChange?.("playing");

    const speakNext = (index: number) => {
      if (token !== this.activeToken || index >= chunks.length) {
        if (token === this.activeToken) onStateChange?.("idle");
        return;
      }
      const utterance = new SpeechSynthesisUtterance(chunks[index]);
      utterance.rate = Math.max(0.5, Math.min(2.0, rate));
      utterance.onend = () => speakNext(index + 1);
      utterance.onerror = () => {
        if (token === this.activeToken) onStateChange?.("idle");
      };
      window.speechSynthesis.speak(utterance);
    };

    speakNext(0);
  }

  pause(): void {
    if (this.isSupported()) {
      window.speechSynthesis.pause();
    }
  }

  resume(): void {
    if (this.isSupported()) {
      window.speechSynthesis.resume();
    }
  }

  stop(): void {
    this.activeToken += 1;
    if (this.isSupported()) {
      window.speechSynthesis.cancel();
    }
  }
}

export function getVoiceCapabilities() {
  const stt = new WebSpeechSTTAdapter();
  const tts = new WebSpeechTTSAdapter();
  return {
    sttSupported: stt.isSupported(),
    ttsSupported: tts.isSupported(),
    externalAudioNotice:
      "Browser speech recognition may route voice audio through your browser vendor's speech service. Recordings are not stored by StudyForge.",
  };
}
