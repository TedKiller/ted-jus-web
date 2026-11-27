export interface SpeechController {
  isSupported: boolean;
  startListening: (opts: {
    onTranscript: (text: string, isFinal: boolean) => void;
    onEnergy: (energy: number) => void;
    onEnd: () => void;
    onError: (msg: string) => void;
  }) => Promise<() => void>;
  speakText: (text: string, opts?: { onEnergy?: (energy: number) => void; onEnd?: () => void }) => void;
  stopSpeaking: () => void;
}

type SpeechRecCtor = new () => {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export function createSpeechController(): SpeechController {
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecCtor;
    webkitSpeechRecognition?: SpeechRecCtor;
  };
  const RecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;

  let activeSpeakTimer: number | null = null;

  return {
    isSupported: Boolean(RecCtor),

    async startListening({ onTranscript, onEnergy, onEnd, onError }) {
      let stream: MediaStream | null = null;
      let audioCtx: AudioContext | null = null;
      let rafId = 0;
      let stopped = false;

      // Capture microphone energy for real-time Particle Orb wave reaction
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioCtx = new AudioContext();
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 128;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          if (stopped) return;
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length / 255;
          onEnergy(Math.min(1, avg * 2.4));
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch {
        // Microphone stream optional if permission denied or headless
      }

      const cleanup = () => {
        if (stopped) return;
        stopped = true;
        cancelAnimationFrame(rafId);
        onEnergy(0);
        stream?.getTracks().forEach((t) => t.stop());
        void audioCtx?.close();
      };

      if (!RecCtor) {
        onError('Reconhecimento de voz nativo indisponível neste ambiente. Digite seu comando abaixo.');
        cleanup();
        onEnd();
        return cleanup;
      }

      const rec = new RecCtor();
      rec.lang = 'pt-BR';
      rec.continuous = false;
      rec.interimResults = true;

      rec.onresult = (ev) => {
        let transcript = '';
        let final = false;
        for (let i = 0; i < ev.results.length; i++) {
          transcript += ev.results[i][0].transcript;
          if (ev.results[i].isFinal) final = true;
        }
        onTranscript(transcript.trim(), final);
      };

      rec.onerror = (ev) => {
        onError(`Erro de voz: ${ev.error}`);
        cleanup();
        onEnd();
      };

      rec.onend = () => {
        cleanup();
        onEnd();
      };

      rec.start();

      return () => {
        try {
          rec.stop();
        } catch {
          // ignore
        }
        cleanup();
      };
    },

    speakText(text, opts) {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        opts?.onEnd?.();
        return;
      }
      window.speechSynthesis.cancel();
      if (activeSpeakTimer) {
        window.clearInterval(activeSpeakTimer);
        activeSpeakTimer = null;
      }

      const clean = text.replace(/[#*`>\[\]]/g, ' ').replace(/\s+/g, ' ').slice(0, 750);
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = 'pt-BR';
      utter.rate = 1.05;

      const voices = window.speechSynthesis.getVoices();
      const ptVoice = voices.find((v) => v.lang.toLowerCase().startsWith('pt'));
      if (ptVoice) utter.voice = ptVoice;

      activeSpeakTimer = window.setInterval(() => {
        const pulse = 0.35 + Math.abs(Math.sin(Date.now() * 0.012)) * 0.55;
        opts?.onEnergy?.(pulse);
      }, 50);

      const finish = () => {
        if (activeSpeakTimer) {
          window.clearInterval(activeSpeakTimer);
          activeSpeakTimer = null;
        }
        opts?.onEnergy?.(0);
        opts?.onEnd?.();
      };

      utter.onend = finish;
      utter.onerror = finish;
      window.speechSynthesis.speak(utter);
    },

    stopSpeaking() {
      if (activeSpeakTimer) {
        window.clearInterval(activeSpeakTimer);
        activeSpeakTimer = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    },
  };
}
