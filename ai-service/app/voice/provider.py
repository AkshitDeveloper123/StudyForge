from typing import Protocol


class SpeechToTextService(Protocol):
    provider_name: str
    is_local: bool

    def transcribe(self, audio_bytes: bytes, mime_type: str) -> str: ...


class TextToSpeechService(Protocol):
    provider_name: str
    is_local: bool

    def synthesize(self, text: str, rate: float = 1.0) -> bytes: ...


def get_voice_architecture_status() -> dict:
    """Return honest capability matrix for client and optional server voice engines."""
    return {
        "client_web_speech": {
            "stt_interface": "SpeechRecognition / webkitSpeechRecognition",
            "tts_interface": "window.speechSynthesis",
            "recording_stored_by_default": False,
            "external_audio_notice": (
                "Chromium/Edge Web Speech recognition transmits microphone audio to an external browser vendor speech recognition service. "
                "Users can inspect and edit all recognized text before submitting."
            ),
        },
        "server_local_engines": {
            "whisper_stt_configured": False,
            "piper_tts_configured": False,
            "note": "Server-side offline STT/TTS adapters can be mounted via SpeechToTextService / TextToSpeechService.",
        },
    }
