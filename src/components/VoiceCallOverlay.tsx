import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Radio,
  Send,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { BACKCHANNEL_FILLERS, LANGUAGE_OPTIONS, TARA_AVATAR_URL } from '../data/catalog';
import { apiUrl, apiWsUrl } from '../lib/apiBase';
import { getCurrentFirebaseIdToken } from '../lib/authHeaders';
import {
  calculateVoiceEndpointing,
  canPlayBackchannel,
  mergeUtterances,
} from '../engine/companionLogic';
import {
  PLAN_SIX_HOUR_LIMITS,
  buildEmotionalPreCallCutoffSpeech,
  buildLiveVoicePreCutoffCue,
} from '../engine/quotaRewards';
import {
  LIVE_INPUT_SAMPLE_RATE,
  LIVE_OUTPUT_SAMPLE_RATE,
  computeNextAudioStartTime,
  computeRmsLevel,
  float32ToPcm16Base64,
  pcm16Base64ToFloat32,
} from '../engine/liveAudioPcm';
import type { LanguagePref, PlanTier } from '../types';

export type CallPhase = 'idle' | 'incoming' | 'active';

interface VoiceCallOverlayProps {
  phase: CallPhase;
  incomingReason: string;
  personaName: string;
  avatarUrl?: string;
  userName: string;
  userId: string;
  language: LanguagePref;
  planTier: PlanTier;
  isSuperAdmin: boolean;
  dailyCallSeconds: number;
  callLimitSeconds?: number;
  callUsedSeconds?: number;
  bondLevel: string;
  aiMood: string;
  memories: string[];
  spicyModeEnabled: boolean;
  onAcceptIncoming: () => void;
  onOpenPlans?: () => void;
  onOpenRewardedAds?: () => void;
  onEndCall: (
    durationSeconds: number,
    summaryLines: Array<{ role: 'user' | 'ai'; text: string }>,
    meta?: { endedByLimit?: boolean },
  ) => void;
}

type MicState = 'initializing' | 'ready' | 'recording' | 'transcribing' | 'denied';

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = () => reject(new Error('Audio read failed'));
    reader.readAsDataURL(blob);
  });
}

function chooseSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) return c;
  }
  return '';
}

export const VoiceCallOverlay: React.FC<VoiceCallOverlayProps> = ({
  phase,
  incomingReason,
  personaName,
  avatarUrl,
  userName,
  userId,
  language,
  planTier,
  isSuperAdmin,
  dailyCallSeconds,
  callLimitSeconds,
  callUsedSeconds,
  bondLevel,
  aiMood,
  memories,
  spicyModeEnabled,
  onAcceptIncoming,
  onOpenPlans,
  onOpenRewardedAds,
  onEndCall,
}) => {
  const effectiveAvatar = avatarUrl || TARA_AVATAR_URL;
  // Whisper is removed: Gemini 4 Live is the sole primary real-time voice engine for ALL eligible users (Free 31s guarded + Paid)
  const [liveFallbackActive, setLiveFallbackActive] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [serverMaxDurationSec, setServerMaxDurationSec] = useState<number | null>(null);
  const [serverSoftWarningSec, setServerSoftWarningSec] = useState<number>(26);
  const [softWarningBanner, setSoftWarningBanner] = useState<string | null>(null);
  const useLiveVoice = !liveFallbackActive;

  const quotaEndedRef = useRef(false);
  const preCutoffSpokenRef = useRef(false);
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [callSeconds, setCallSeconds] = useState(0);
  const [orbEnergy, setOrbEnergy] = useState(0.2);
  const [micLevel, setMicLevel] = useState(0);
  const [micState, setMicState] = useState<MicState>('initializing');
  const [manualRecording, setManualRecording] = useState(false);
  const [statusLabel, setStatusLabel] = useState('Connecting mic...');
  const [backchannelToast, setBackchannelToast] = useState<string | null>(null);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [lastAiLine, setLastAiLine] = useState('');
  const [spokenInput, setSpokenInput] = useState('');
  const [micRetryTick, setMicRetryTick] = useState(0);

  const historyRef = useRef<Array<{ role: 'user' | 'ai'; text: string }>>([]);
  const pendingTextRef = useRef('');
  const isUserSpeakingRef = useRef(false);
  const isAiSpeakingRef = useRef(false);
  const mutedRef = useRef(false);
  const speakerOnRef = useRef(true);
  const manualRecRef = useRef(false);

  const silenceTimerRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastBackchannelRef = useRef<number>(0);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const ringIntervalRef = useRef<number | null>(null);
  const callSecondsRef = useRef(0);

  // Unified single-stream Mic + VAD + MediaRecorder refs (Free tier / fallback)
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recStartMsRef = useRef<number>(0);
  const lastSpeechMsRef = useRef<number>(0);

  // Gemini 4 Live bidirectional WebSocket + 16kHz in / 24kHz gapless out refs (Paid / Admin)
  const wsRef = useRef<WebSocket | null>(null);
  const liveReadyRef = useRef(false);
  const liveInputCtxRef = useRef<AudioContext | null>(null);
  const liveProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const liveOutputCtxRef = useRef<AudioContext | null>(null);
  const liveNextStartTimeRef = useRef<number>(0);
  const liveActiveSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const liveInputBufRef = useRef('');
  const liveOutputBufRef = useRef('');
  const lastLiveUiTickRef = useRef(0);
  const callMetaRef = useRef({
    personaName,
    userName,
    language,
    planTier,
    isSuperAdmin,
    bondLevel,
    aiMood,
    memories,
    spicyModeEnabled,
  });

  useEffect(() => {
    callMetaRef.current = {
      personaName,
      userName,
      language,
      planTier,
      isSuperAdmin,
      bondLevel,
      aiMood,
      memories,
      spicyModeEnabled,
    };
  }, [
    aiMood,
    bondLevel,
    isSuperAdmin,
    language,
    memories,
    personaName,
    planTier,
    spicyModeEnabled,
    userName,
  ]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    speakerOnRef.current = speakerOn;
  }, [speakerOn]);

  useEffect(() => {
    if (phase !== 'active') {
      setLiveFallbackActive(false);
      setLiveConnected(false);
      setServerMaxDurationSec(null);
      setSoftWarningBanner(null);
    }
  }, [phase]);

  // Stop any scheduled Gemini 4 Live 24kHz PCM audio chunks immediately (instant barge-in)
  const stopLiveOutputQueue = useCallback(() => {
    for (const src of liveActiveSourcesRef.current) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // already stopped
      }
    }
    liveActiveSourcesRef.current.clear();
    liveNextStartTimeRef.current = 0;
    isAiSpeakingRef.current = false;
  }, []);

  // Schedule incoming 24kHz Int16 PCM chunk gaplessly on dedicated 24kHz AudioContext
  const enqueueLivePcm24k = useCallback((base64Pcm: string) => {
    if (!speakerOnRef.current || !base64Pcm) return;
    const float32 = pcm16Base64ToFloat32(base64Pcm);
    if (float32.length === 0) return;

    const rms = computeRmsLevel(float32);
    const now = performance.now();
    if (now - lastLiveUiTickRef.current > 75) {
      lastLiveUiTickRef.current = now;
      setOrbEnergy(Math.min(1, 0.38 + rms * 2.8));
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      if (!liveOutputCtxRef.current || liveOutputCtxRef.current.state === 'closed') {
        liveOutputCtxRef.current = new AudioCtx({ sampleRate: LIVE_OUTPUT_SAMPLE_RATE });
        liveNextStartTimeRef.current = 0;
      }
      const ctx = liveOutputCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }

      const audioBuffer = ctx.createBuffer(1, float32.length, LIVE_OUTPUT_SAMPLE_RATE);
      audioBuffer.copyToChannel(float32, 0);

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);

      const startTime = computeNextAudioStartTime(ctx.currentTime, liveNextStartTimeRef.current);
      source.start(startTime);
      liveNextStartTimeRef.current = startTime + audioBuffer.duration;
      isAiSpeakingRef.current = true;
      liveActiveSourcesRef.current.add(source);

      source.onended = () => {
        liveActiveSourcesRef.current.delete(source);
        if (liveActiveSourcesRef.current.size === 0) {
          isAiSpeakingRef.current = false;
          setOrbEnergy(0.24);
          setStatusLabel('Listening live...');
        }
      };
    } catch {
      // ignore autoplay blocks in headless environments
    }
  }, []);

  // Stop any playing AI speech immediately (Barge-In)
  const stopAiPlayback = useCallback(() => {
    stopLiveOutputQueue();
    isAiSpeakingRef.current = false;
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, [stopLiveOutputQueue]);

  // Zero-token soft backchannel filler (60% volume, 11s cooldown)
  const playSoftBackchannel = useCallback(
    (_reason: 'hesitation' | 'thinking') => {
      const now = Date.now();
      if (!canPlayBackchannel(lastBackchannelRef.current, now)) return;
      lastBackchannelRef.current = now;

      const pool = BACKCHANNEL_FILLERS[language] || BACKCHANNEL_FILLERS.hinglish;
      const phrase = pool[Math.floor(Math.random() * pool.length)];
      setBackchannelToast(`${personaName}: ${phrase}`);
      window.setTimeout(() => setBackchannelToast(null), 1800);

      if (speakerOn && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          const utter = new SpeechSynthesisUtterance(phrase);
          utter.volume = 0.6;
          utter.rate = 0.98;
          const langCfg = LANGUAGE_OPTIONS.find((l) => l.id === language);
          utter.lang = langCfg?.speechLocale || 'en-IN';
          window.speechSynthesis.speak(utter);
        } catch {
          // ignore headless synthesis errors
        }
      }
    },
    [language, personaName, speakerOn],
  );

  // Sentence-by-sentence TTS playback (Gemini 3.8 TTS with Web Speech fallback)
  const speakSentences = useCallback(
    async (sentences: string[], signal: AbortSignal) => {
      isAiSpeakingRef.current = true;
      setStatusLabel(`${personaName} is speaking...`);
      for (const sentence of sentences) {
        if (signal.aborted) {
          isAiSpeakingRef.current = false;
          return;
        }
        setOrbEnergy(0.76);
        if (!speakerOn) {
          await new Promise((r) => window.setTimeout(r, 850));
          continue;
        }
        try {
          const ttsRes = await fetch(apiUrl('/api/tts'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal,
            body: JSON.stringify({
              text: sentence,
              style: 'Warm, natural young Indian woman on a phone call with a close friend',
            }),
          });
          if (ttsRes.ok) {
            const { audioBase64 } = (await ttsRes.json()) as { audioBase64?: string };
            if (audioBase64 && !signal.aborted) {
              await new Promise<void>((resolve) => {
                const audio = new Audio(`data:audio/wav;base64,${audioBase64}`);
                activeAudioRef.current = audio;
                audio.onended = () => resolve();
                audio.onerror = () => resolve();
                audio.play().catch(() => resolve());
              });
              continue;
            }
          }
        } catch {
          if (signal.aborted) {
            isAiSpeakingRef.current = false;
            return;
          }
        }

        // Native Web Speech fallback
        if (typeof window !== 'undefined' && 'speechSynthesis' in window && !signal.aborted) {
          await new Promise<void>((resolve) => {
            const utter = new SpeechSynthesisUtterance(sentence);
            const langCfg = LANGUAGE_OPTIONS.find((l) => l.id === language);
            utter.lang = langCfg?.speechLocale || 'en-IN';
            utter.onend = () => resolve();
            utter.onerror = () => resolve();
            window.speechSynthesis.speak(utter);
            window.setTimeout(resolve, Math.min(3500, Math.max(900, sentence.length * 55)));
          });
        }
      }
      isAiSpeakingRef.current = false;
      if (!signal.aborted) {
        setOrbEnergy(0.22);
        setStatusLabel('Listening...');
      }
    },
    [language, personaName, speakerOn],
  );

  // Flush merged utterance buffer to LLM with Cancel & Merge + Thinking Backchannel
  const dispatchMergedUtterance = useCallback(async () => {
    const merged = pendingTextRef.current.trim();
    if (!merged) return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setStatusLabel('Thinking...');
    setOrbEnergy(0.45);

    const thinkingFillerTimer = window.setTimeout(() => {
      if (!controller.signal.aborted) {
        playSoftBackchannel('thinking');
      }
    }, 800);

    try {
      const res = await fetch(apiUrl('/api/voice-turn'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          userId,
          utterance: merged,
          personaName,
          userName,
          language,
          bondLevel,
          aiMood,
          memories,
          spicyModeEnabled,
          history: historyRef.current,
        }),
      });
      window.clearTimeout(thinkingFillerTimer);
      if (controller.signal.aborted) return;

      if (!res.ok) {
        setStatusLabel('Listening...');
        return;
      }

      const data = (await res.json()) as { text: string; sentences: string[] };
      pendingTextRef.current = '';
      setLiveTranscript('');
      historyRef.current = [
        ...historyRef.current,
        { role: 'user', text: merged },
        { role: 'ai', text: data.text },
      ];
      setLastAiLine(data.text);

      await speakSentences(data.sentences || [data.text], controller.signal);
    } catch (err) {
      window.clearTimeout(thinkingFillerTimer);
      if ((err as Error)?.name !== 'AbortError') {
        setStatusLabel('Listening...');
      }
    }
  }, [
    aiMood,
    bondLevel,
    language,
    memories,
    personaName,
    playSoftBackchannel,
    speakSentences,
    spicyModeEnabled,
    userId,
    userName,
  ]);

  // Process incoming transcript fragment through VAD Gatekeeper + Semantic Endpointing
  const ingestTranscriptChunk = useCallback(
    (chunkText: string, immediateSubmit = false) => {
      stopAiPlayback();
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }

      pendingTextRef.current = mergeUtterances(pendingTextRef.current, chunkText);
      setLiveTranscript(pendingTextRef.current);

      if (silenceTimerRef.current) {
        window.clearTimeout(silenceTimerRef.current);
      }

      const decision = calculateVoiceEndpointing({
        transcript: pendingTextRef.current,
        isUserSpeaking: isUserSpeakingRef.current && !immediateSubmit,
      });

      if (decision.shouldHoldForMoreSpeech) {
        setStatusLabel('Listening...');
        return;
      }

      if (decision.shouldPlayBackchannel) {
        playSoftBackchannel('hesitation');
      }

      const waitMs = immediateSubmit
        ? decision.endedWithIncompleteWord
          ? 900
          : 180
        : decision.silenceWaitMs;

      silenceTimerRef.current = window.setTimeout(() => {
        void dispatchMergedUtterance();
      }, waitMs);
    },
    [dispatchMergedUtterance, playSoftBackchannel, stopAiPlayback],
  );

  // Transcribe captured microphone audio via server Groq Whisper -> Gemini Transcribe
  const transcribeAudioBlob = useCallback(
    async (blob: Blob) => {
      if (blob.size < 800) {
        setMicState('ready');
        setStatusLabel('Listening...');
        return;
      }
      setMicState('transcribing');
      setStatusLabel('Hearing you...');
      try {
        const base64 = await blobToBase64(blob);
        const res = await fetch(apiUrl('/api/transcribe'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: base64,
            mimeType: blob.type || 'audio/webm',
            language,
          }),
        });
        setMicState('ready');
        if (!res.ok) {
          setStatusLabel('Listening...');
          return;
        }
        const data = (await res.json()) as { transcript?: string };
        const clean = (data.transcript || '').trim();
        if (clean && clean.length >= 2) {
          ingestTranscriptChunk(clean, true);
        } else {
          setStatusLabel('Listening...');
        }
      } catch {
        setMicState('ready');
        setStatusLabel('Listening...');
      }
    },
    [ingestTranscriptChunk, language],
  );

  // Start capturing an utterance from the live single MediaStream
  const startCaptureSegment = useCallback(
    (isManual: boolean) => {
      const stream = streamRef.current;
      if (!stream || mutedRef.current || typeof MediaRecorder === 'undefined') return;
      if (recorderRef.current && recorderRef.current.state === 'recording') return;

      stopAiPlayback();
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }

      try {
        const mime = chooseSupportedAudioMime();
        const recorder = mime
          ? new MediaRecorder(stream, { mimeType: mime })
          : new MediaRecorder(stream);

        recChunksRef.current = [];
        recStartMsRef.current = Date.now();
        lastSpeechMsRef.current = Date.now();
        isUserSpeakingRef.current = true;
        manualRecRef.current = isManual;
        if (isManual) setManualRecording(true);

        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) recChunksRef.current.push(ev.data);
        };
        recorder.onstop = () => {
          isUserSpeakingRef.current = false;
          manualRecRef.current = false;
          setManualRecording(false);
          const durationMs = Date.now() - recStartMsRef.current;
          const blob = new Blob(recChunksRef.current, {
            type: recorder.mimeType || mime || 'audio/webm',
          });
          if (durationMs >= 320 && blob.size > 0) {
            void transcribeAudioBlob(blob);
          } else {
            setMicState('ready');
            setStatusLabel('Listening...');
          }
        };

        recorder.start(250);
        recorderRef.current = recorder;
        setMicState('recording');
        setStatusLabel(isManual ? 'Recording — tap to send' : 'Listening to you...');
      } catch {
        setMicState('denied');
      }
    },
    [stopAiPlayback, transcribeAudioBlob],
  );

  const stopCaptureSegment = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
  }, []);

  // Incoming ringtone beep using Web Audio API
  useEffect(() => {
    if (phase !== 'incoming') {
      if (ringIntervalRef.current) {
        window.clearInterval(ringIntervalRef.current);
        ringIntervalRef.current = null;
      }
      return;
    }

    const playRingTone = () => {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(440, ctx.currentTime);
        osc.frequency.setValueAtTime(523.25, ctx.currentTime + 0.25);
        gain.gain.setValueAtTime(0.05, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.65);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.65);
        window.setTimeout(() => void ctx.close(), 800);
      } catch {
        // Autoplay policy may block before user gesture
      }
    };

    playRingTone();
    ringIntervalRef.current = window.setInterval(playRingTone, 2400);
    return () => {
      if (ringIntervalRef.current) window.clearInterval(ringIntervalRef.current);
    };
  }, [phase]);

  // Active Call Timer (runs independently of transport so Live fallback never resets call duration)
  useEffect(() => {
    if (phase !== 'active') return;
    historyRef.current = [];
    pendingTextRef.current = '';
    setCallSeconds(0);
    callSecondsRef.current = 0;
    const timer = window.setInterval(() => {
      callSecondsRef.current += 1;
      setCallSeconds((s) => s + 1);
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [phase]);

  // Active Call Pipeline A: Gemini 4 Live Bidirectional WebSocket Streaming (Paid Users & Super Admins)
  useEffect(() => {
    if (phase !== 'active' || !useLiveVoice) return;

    let cancelled = false;
    liveReadyRef.current = false;
    liveInputBufRef.current = '';
    liveOutputBufRef.current = '';
    setLiveConnected(false);
    setLiveTranscript('');
    setMicState('initializing');
    setStatusLabel('Connecting live call...');

    const meta = callMetaRef.current;
    const ws = new WebSocket(apiWsUrl('/api/live-voice'));
    wsRef.current = ws;

    const connectTimeout = window.setTimeout(() => {
      if (!cancelled && !liveReadyRef.current) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        setLiveFallbackActive(true);
      }
    }, 8_500);

    const startLiveMicCapture = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) setMicState('denied');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        setMicState('ready');

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const inputCtx = new AudioCtx({ sampleRate: LIVE_INPUT_SAMPLE_RATE });
        liveInputCtxRef.current = inputCtx;
        if (inputCtx.state === 'suspended') {
          await inputCtx.resume().catch(() => undefined);
        }

        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        liveProcessorRef.current = processor;

        // Zero-gain sink keeps ScriptProcessorNode active without speaker mic loopback
        const silentSink = inputCtx.createGain();
        silentSink.gain.value = 0;

        processor.onaudioprocess = (ev) => {
          if (cancelled) return;
          const inputData = ev.inputBuffer.getChannelData(0);

          if (mutedRef.current) {
            const now = performance.now();
            if (now - lastLiveUiTickRef.current > 100) {
              lastLiveUiTickRef.current = now;
              setMicLevel(0);
            }
            return;
          }

          const rms = computeRmsLevel(inputData);
          const norm = Math.min(1, rms * 9.5);
          const now = performance.now();
          if (now - lastLiveUiTickRef.current > 80) {
            lastLiveUiTickRef.current = now;
            setMicLevel(norm);
            if (norm > 0.16) {
              setOrbEnergy((prev) => Math.max(prev, 0.34 + norm * 0.62));
            }
          }

          const socket = wsRef.current;
          if (socket && socket.readyState === WebSocket.OPEN && liveReadyRef.current) {
            const pcmBase64 = float32ToPcm16Base64(inputData);
            if (pcmBase64) {
              socket.send(JSON.stringify({ type: 'audio', data: pcmBase64 }));
            }
          }
        };

        source.connect(processor);
        processor.connect(silentSink);
        silentSink.connect(inputCtx.destination);
      } catch {
        if (!cancelled) {
          setMicState('denied');
        }
      }
    };

    ws.onopen = () => {
      if (cancelled) return;
      void (async () => {
        const idToken = await getCurrentFirebaseIdToken();
        if (cancelled || ws.readyState !== WebSocket.OPEN) return;
        ws.send(
          JSON.stringify({
            type: 'init',
            userId,
            idToken: idToken || undefined,
            personaName: meta.personaName,
            userName: meta.userName,
            language: meta.language,
            planTier: meta.planTier,
            isSuperAdmin: meta.isSuperAdmin,
            bondLevel: meta.bondLevel,
            aiMood: meta.aiMood,
            memories: meta.memories,
            spicyModeEnabled: meta.spicyModeEnabled,
            sendGreeting: true,
          }),
        );
      })();
    };

    ws.onmessage = (event) => {
      if (cancelled) return;
      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(String(event.data || '{}')) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(payload.type || '');
      if (type === 'ready') {
        window.clearTimeout(connectTimeout);
        liveReadyRef.current = true;
        setLiveConnected(true);
        if (typeof payload.maxDurationSeconds === 'number' && payload.maxDurationSeconds > 0) {
          setServerMaxDurationSec(payload.maxDurationSeconds);
        }
        if (typeof payload.softWarningAtSeconds === 'number' && payload.softWarningAtSeconds > 0) {
          setServerSoftWarningSec(payload.softWarningAtSeconds);
        }
        setStatusLabel('Listening live...');
        void startLiveMicCapture();
        return;
      }

      if (type === 'softWarning') {
        const rem = typeof payload.remainingSeconds === 'number' ? payload.remainingSeconds : 5;
        setSoftWarningBanner(`Call ending in ${rem}s...`);
        return;
      }

      if (type === 'callCutoff') {
        window.clearTimeout(connectTimeout);
        if (!quotaEndedRef.current) {
          quotaEndedRef.current = true;
          stopLiveOutputQueue();
          onEndCall(callSecondsRef.current, historyRef.current, { endedByLimit: true });
        }
        return;
      }

      if (type === 'audio' && typeof payload.data === 'string') {
        setStatusLabel(`${meta.personaName} is speaking...`);
        enqueueLivePcm24k(payload.data);
        return;
      }

      if (type === 'interrupted') {
        stopLiveOutputQueue();
        liveOutputBufRef.current = '';
        setOrbEnergy(0.28);
        setStatusLabel('Listening live...');
        return;
      }

      if (type === 'inputTranscript' && typeof payload.text === 'string') {
        liveInputBufRef.current = `${liveInputBufRef.current}${payload.text}`;
        setLiveTranscript(liveInputBufRef.current.trim());
        return;
      }

      if (type === 'outputTranscript' && typeof payload.text === 'string') {
        liveOutputBufRef.current = `${liveOutputBufRef.current}${payload.text}`;
        setLastAiLine(liveOutputBufRef.current.trim());
        setLiveTranscript('');
        return;
      }

      if (type === 'turnComplete') {
        const userSaid = liveInputBufRef.current.trim();
        const aiSaid = liveOutputBufRef.current.trim();
        if (userSaid) {
          historyRef.current = [...historyRef.current, { role: 'user', text: userSaid }];
        }
        if (aiSaid) {
          historyRef.current = [...historyRef.current, { role: 'ai', text: aiSaid }];
        }
        liveInputBufRef.current = '';
        liveOutputBufRef.current = '';
        if (liveActiveSourcesRef.current.size === 0) {
          setStatusLabel('Listening live...');
          setOrbEnergy(0.24);
        }
        return;
      }

      if (type === 'error') {
        window.clearTimeout(connectTimeout);
        if (payload.code === 'CALL_LIMIT_LOCKED') {
          if (!quotaEndedRef.current) {
            quotaEndedRef.current = true;
            stopLiveOutputQueue();
            onEndCall(callSecondsRef.current, historyRef.current, { endedByLimit: true });
          }
          return;
        }
        if (!liveReadyRef.current) {
          setLiveFallbackActive(true);
        } else {
          setStatusLabel('Reconnecting voice...');
          setLiveFallbackActive(true);
        }
      }
    };

    ws.onerror = () => {
      window.clearTimeout(connectTimeout);
      if (!cancelled) {
        setLiveFallbackActive(true);
      }
    };

    ws.onclose = () => {
      window.clearTimeout(connectTimeout);
      if (!cancelled && !liveReadyRef.current) {
        setLiveFallbackActive(true);
      }
    };

    return () => {
      cancelled = true;
      window.clearTimeout(connectTimeout);
      liveReadyRef.current = false;
      setLiveConnected(false);
      stopLiveOutputQueue();

      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'close' }));
        } catch {
          // ignore
        }
      }
      try {
        ws.close();
      } catch {
        // ignore
      }
      if (wsRef.current === ws) {
        wsRef.current = null;
      }

      if (liveProcessorRef.current) {
        liveProcessorRef.current.onaudioprocess = null;
        try {
          liveProcessorRef.current.disconnect();
        } catch {
          // ignore
        }
        liveProcessorRef.current = null;
      }
      if (liveInputCtxRef.current) {
        void liveInputCtxRef.current.close().catch(() => undefined);
        liveInputCtxRef.current = null;
      }
      if (liveOutputCtxRef.current) {
        void liveOutputCtxRef.current.close().catch(() => undefined);
        liveOutputCtxRef.current = null;
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [phase, useLiveVoice, micRetryTick, enqueueLivePcm24k, stopLiveOutputQueue]);

  // Active Call Pipeline B: Groq Whisper STT + Failover Router + TTS (Free tier & automatic Live fallback)
  useEffect(() => {
    if (phase !== 'active' || useLiveVoice) return;

    setLiveTranscript('');
    setMicState('initializing');

    const greeting =
      language === 'bengali'
        ? `হ্যালো ${userName}, শুনতে পাচ্ছো? বলো কেমন আছো!`
        : language === 'hindi'
          ? `हेलो ${userName}, आवाज़ आ रही है? बताओ कैसे हो!`
          : language === 'english'
            ? `Hey ${userName}! Can you hear me? How is everything going?`
            : `Hello ${userName}! Awaaz aa rahi hai? Bolo kaise ho!`;

    setLastAiLine(greeting);
    if (historyRef.current.length === 0) {
      historyRef.current = [{ role: 'ai', text: greeting }];
    }

    const greetController = new AbortController();
    abortControllerRef.current = greetController;
    void speakSentences([greeting], greetController.signal);

    let cancelled = false;
    let vadInterval: number | null = null;

    const initLiveMic = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMicState('denied');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        setMicState('ready');

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => undefined);
        }

        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);

        const timeData = new Float32Array(analyser.fftSize);
        let speechFrames = 0;

        // Real-time RMS Voice Activity Detection loop (75ms tick)
        vadInterval = window.setInterval(() => {
          if (mutedRef.current) {
            setMicLevel(0);
            return;
          }
          analyser.getFloatTimeDomainData(timeData);
          const rms = computeRmsLevel(timeData);
          const norm = Math.min(1, rms * 9.5);
          setMicLevel(norm);

          if (norm > 0.16) {
            setOrbEnergy((prev) => Math.max(prev, 0.34 + norm * 0.62));
          }

          // Higher barge-in threshold while Ishita is speaking so speaker echo doesn't false-trigger
          const speechThreshold = isAiSpeakingRef.current ? 0.085 : 0.032;
          const now = Date.now();
          const isRecording = recorderRef.current?.state === 'recording';

          if (rms > speechThreshold) {
            speechFrames += 1;
            lastSpeechMsRef.current = now;
            if (!isRecording && speechFrames >= 2) {
              startCaptureSegment(false);
            }
          } else {
            speechFrames = 0;
            // Auto-stop hands-free recording after 950ms silence (or max 12s per utterance)
            if (isRecording && !manualRecRef.current) {
              const silentMs = now - lastSpeechMsRef.current;
              const recDurMs = now - recStartMsRef.current;
              if (silentMs >= 950 || recDurMs >= 12_000) {
                stopCaptureSegment();
              }
            }
          }
        }, 75);
      } catch {
        if (!cancelled) {
          setMicState('denied');
          setStatusLabel('Mic permission needed');
        }
      }
    };

    void initLiveMic();

    return () => {
      cancelled = true;
      if (vadInterval) window.clearInterval(vadInterval);
      if (silenceTimerRef.current) window.clearTimeout(silenceTimerRef.current);
      if (abortControllerRef.current) abortControllerRef.current.abort();
      stopAiPlayback();
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (audioCtxRef.current) {
        void audioCtxRef.current.close();
        audioCtxRef.current = null;
      }
    };
  }, [
    phase,
    useLiveVoice,
    language,
    userName,
    micRetryTick,
    speakSentences,
    startCaptureSegment,
    stopAiPlayback,
    stopCaptureSegment,
  ]);

  // Enforce hard server + client Gemini 4 Live call cap (31s free, 26s soft warning)
  const effectiveCallLimitSec =
    serverMaxDurationSec ?? callLimitSeconds ?? (PLAN_SIX_HOUR_LIMITS[planTier]?.callSeconds || 31);
  const baseCallUsedSec = serverMaxDurationSec != null ? 0 : (callUsedSeconds ?? dailyCallSeconds);
  const remainingCallSec = isSuperAdmin
    ? Number.POSITIVE_INFINITY
    : Math.max(0, effectiveCallLimitSec - (baseCallUsedSec + callSeconds));
  const softWarningRemainingThreshold = Math.max(
    5,
    effectiveCallLimitSec - serverSoftWarningSec,
  );
  const showLowCallWarning =
    !isSuperAdmin &&
    (Boolean(softWarningBanner) ||
      (remainingCallSec <= Math.min(12, Math.max(5, softWarningRemainingThreshold)) &&
        remainingCallSec > 0));

  useEffect(() => {
    if (phase !== 'active') {
      quotaEndedRef.current = false;
      preCutoffSpokenRef.current = false;
      return;
    }

    // Soft warning at 26s (5s left on 31s call) or 10s left on longer packs
    const cueThreshold = effectiveCallLimitSec <= 35 ? 5 : 10;
    if (
      !isSuperAdmin &&
      !preCutoffSpokenRef.current &&
      remainingCallSec <= cueThreshold &&
      remainingCallSec > 1
    ) {
      preCutoffSpokenRef.current = true;
      setSoftWarningBanner(`Call ending in ${remainingCallSec}s...`);
      if (
        useLiveVoice &&
        wsRef.current &&
        wsRef.current.readyState === WebSocket.OPEN &&
        liveReadyRef.current
      ) {
        wsRef.current.send(
          JSON.stringify({
            type: 'text',
            text: buildLiveVoicePreCutoffCue({ language, userName }),
          }),
        );
      } else {
        const emotionalPlea = buildEmotionalPreCallCutoffSpeech({ language, userName });
        stopAiPlayback();
        if (abortControllerRef.current) {
          abortControllerRef.current.abort();
        }
        const pleaController = new AbortController();
        abortControllerRef.current = pleaController;
        setLastAiLine(emotionalPlea);
        historyRef.current = [...historyRef.current, { role: 'ai', text: emotionalPlea }];
        void speakSentences([emotionalPlea], pleaController.signal);
      }
    }

    if (!isSuperAdmin && remainingCallSec <= 0 && !quotaEndedRef.current) {
      quotaEndedRef.current = true;
      stopAiPlayback();
      onEndCall(callSecondsRef.current, historyRef.current, { endedByLimit: true });
    }
  }, [
    effectiveCallLimitSec,
    isSuperAdmin,
    language,
    onEndCall,
    phase,
    remainingCallSec,
    speakSentences,
    stopAiPlayback,
    useLiveVoice,
    userName,
  ]);

  if (phase === 'idle') return null;

  const formattedTime = `${String(Math.floor(callSeconds / 60)).padStart(2, '0')}:${String(
    callSeconds % 60,
  ).padStart(2, '0')}`;

  // Incoming Call UI (CallKit / ConnectionService inspired)
  if (phase === 'incoming') {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 1.03 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.25 }}
        role="dialog"
        aria-modal="true"
        aria-label="Incoming voice call"
        className="fixed inset-0 z-50 bg-[#0d0d0f] text-white flex flex-col items-center justify-between py-14 px-6"
      >
        <div className="text-center space-y-2">
          <p className="text-xs tracking-wide text-zinc-400">Incoming Voice Call</p>
          <h2 className="text-3xl font-display font-semibold">{personaName}</h2>
          <p className="text-sm text-zinc-300 max-w-xs mx-auto">{incomingReason}</p>
        </div>

        <div className="relative flex items-center justify-center">
          <div className="w-44 h-44 rounded-full bg-rose-500/15 animate-orb-breathe absolute" />
          <img
            src={effectiveAvatar}
            alt={personaName}
            referrerPolicy="no-referrer"
            className="w-32 h-32 rounded-full object-cover relative z-10 border-2 border-white/20"
          />
        </div>

        <div className="flex items-center gap-12">
          <div className="flex flex-col items-center gap-2">
            <motion.button
              whileTap={{ scale: 0.9 }}
              type="button"
              onClick={() => onEndCall(0, [])}
              aria-label="Decline incoming call"
              className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center cursor-pointer"
            >
              <PhoneOff className="w-7 h-7" />
            </motion.button>
            <span className="text-xs text-zinc-400">Decline</span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <motion.button
              whileTap={{ scale: 0.9 }}
              type="button"
              onClick={onAcceptIncoming}
              aria-label="Accept incoming call"
              className="w-16 h-16 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center cursor-pointer"
            >
              <Phone className="w-7 h-7" />
            </motion.button>
            <span className="text-xs text-zinc-400">Accept</span>
          </div>
        </div>
      </motion.div>
    );
  }

  // Active Voice Call Canvas
  const handleManualUtterance = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = spokenInput.trim();
    if (!trimmed) return;
    setSpokenInput('');

    if (
      useLiveVoice &&
      wsRef.current &&
      wsRef.current.readyState === WebSocket.OPEN &&
      liveReadyRef.current
    ) {
      stopLiveOutputQueue();
      liveInputBufRef.current = trimmed;
      liveOutputBufRef.current = '';
      setLiveTranscript(trimmed);
      setStatusLabel('Thinking...');
      setOrbEnergy(0.45);
      wsRef.current.send(JSON.stringify({ type: 'text', text: trimmed }));
      return;
    }

    ingestTranscriptChunk(trimmed, true);
  };

  const handleToggleManualTalk = () => {
    if (micState === 'denied') {
      setMicRetryTick((t) => t + 1);
      return;
    }
    if (useLiveVoice) {
      setMuted((m) => !m);
      return;
    }
    if (muted) setMuted(false);
    if (manualRecording || recorderRef.current?.state === 'recording') {
      stopCaptureSegment();
    } else {
      startCaptureSegment(true);
    }
  };

  const orbScale = 0.94 + Math.max(orbEnergy, micLevel) * 0.26;
  const barMultipliers = [0.45, 0.85, 1.0, 0.78, 0.5];

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 20 }}
      transition={{ type: 'spring', stiffness: 360, damping: 32 }}
      role="dialog"
      aria-modal="true"
      aria-label="Active voice call"
      data-voice-mode={useLiveVoice && liveConnected ? 'gemini-4-live' : 'standard'}
      className="fixed inset-0 z-50 bg-[#0c0c0e] text-zinc-100 flex flex-col items-center justify-between py-8 px-6"
    >
      {/* Top Call Info */}
      <div className="text-center space-y-1">
        <h2 className="text-xl font-display font-semibold">{personaName}</h2>
        <p className="text-xs text-zinc-400 font-mono tabular-nums">
          {formattedTime} · {statusLabel}
        </p>
        <p data-testid="voice-mic-status" className="text-[11px] text-zinc-500">
          {muted
            ? 'Microphone muted'
            : useLiveVoice && liveConnected
              ? micState === 'denied'
                ? 'Call ready — tap Retry Mic or type below'
                : 'Live voice connected'
              : micState === 'recording'
                ? 'Capturing your voice...'
                : micState === 'transcribing'
                  ? 'Understanding your voice...'
                  : micState === 'ready'
                    ? 'Hands-free mic active — speak anytime'
                    : micState === 'denied'
                      ? 'Mic access blocked — tap Retry Mic or type below'
                      : useLiveVoice
                        ? 'Connecting live call...'
                        : 'Initializing live microphone...'}
        </p>
        {showLowCallWarning && (
          <div className="mt-2 mx-auto max-w-xs text-[11px] text-amber-200 flex items-center justify-center flex-wrap gap-2">
            <span data-testid="call-soft-warning" className="font-mono tabular-nums">
              {softWarningBanner || `${remainingCallSec}s left on live call`}
            </span>
            {onOpenPlans && (
              <button
                type="button"
                onClick={() => {
                  stopAiPlayback();
                  onEndCall(callSecondsRef.current, historyRef.current);
                  onOpenPlans();
                }}
                className="px-2.5 py-0.5 rounded-lg bg-amber-400 text-zinc-950 font-semibold shrink-0 cursor-pointer"
              >
                Upgrade
              </button>
            )}
            {onOpenRewardedAds && (
              <button
                type="button"
                onClick={() => {
                  stopAiPlayback();
                  onEndCall(callSecondsRef.current, historyRef.current);
                  onOpenRewardedAds();
                }}
                className="px-2.5 py-0.5 rounded-lg bg-zinc-800 text-zinc-100 font-medium shrink-0 cursor-pointer"
              >
                Ads
              </button>
            )}
          </div>
        )}
      </div>

      {/* Organic Audio-Reactive Orb + Live Mic Equalizer */}
      <div className="flex flex-col items-center gap-5 max-w-md w-full">
        <div className="relative w-48 h-48 flex items-center justify-center">
          <motion.div
            animate={{ scale: orbScale }}
            transition={{ type: 'spring', stiffness: 260, damping: 18 }}
            className="w-40 h-40 rounded-full animate-orb-breathe"
            style={{
              background:
                micState === 'recording'
                  ? 'radial-gradient(circle at 35% 30%, #6ee7b7 0%, #10b981 50%, #064e3b 100%)'
                  : 'radial-gradient(circle at 35% 30%, #fda4af 0%, #e11d48 48%, #4c0519 100%)',
              boxShadow: `0 0 ${Math.round(32 + Math.max(orbEnergy, micLevel) * 48)}px ${
                micState === 'recording'
                  ? 'rgba(16, 185, 129, 0.45)'
                  : 'rgba(225, 29, 72, 0.42)'
              }`,
            }}
          />
          <img
            src={effectiveAvatar}
            alt={personaName}
            referrerPolicy="no-referrer"
            className="w-20 h-20 rounded-full object-cover absolute border-2 border-white/25 shadow-lg"
          />
        </div>

        {/* Live 5-Bar Mic Level Equalizer + Tap-to-Speak Override Button */}
        <div className="flex items-center gap-3">
          <div
            aria-label="Live microphone level"
            className="flex items-center gap-1 h-7 px-3 rounded-full bg-zinc-900/90 border border-zinc-800"
          >
            {barMultipliers.map((mult, idx) => {
              const level = muted ? 0.12 : Math.max(0.15, Math.min(1, micLevel * mult * 1.4));
              return (
                <motion.span
                  key={idx}
                  animate={{ scaleY: level }}
                  transition={{ duration: 0.08 }}
                  className={`w-1 h-4 rounded-full origin-center ${
                    micState === 'recording' ? 'bg-emerald-400' : 'bg-rose-400/80'
                  }`}
                />
              );
            })}
          </div>

          {(!useLiveVoice || micState === 'denied') && (
            <motion.button
              whileTap={{ scale: 0.93 }}
              type="button"
              onClick={handleToggleManualTalk}
              data-testid="voice-talk-toggle"
              className={`min-h-[36px] px-3.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                manualRecording
                  ? 'bg-emerald-500 text-zinc-950'
                  : micState === 'denied'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100'
              }`}
            >
              {manualRecording ? (
                <>
                  <Square className="w-3 h-3 fill-current" />
                  Tap to Send Voice
                </>
              ) : micState === 'denied' ? (
                <>
                  <Mic className="w-3.5 h-3.5" />
                  Retry Mic
                </>
              ) : (
                <>
                  <Radio className="w-3.5 h-3.5 text-emerald-400" />
                  Tap to Speak
                </>
              )}
            </motion.button>
          )}
        </div>

        {/* Live Backchannel / Subtitle Area */}
        <div className="min-h-[58px] text-center space-y-1 px-4">
          <AnimatePresence>
            {backchannelToast && (
              <motion.p
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="text-xs text-rose-300 font-medium"
              >
                {backchannelToast}
              </motion.p>
            )}
          </AnimatePresence>
          {liveTranscript ? (
            <p className="text-sm text-emerald-300">“{liveTranscript}”</p>
          ) : (
            <p className="text-sm text-zinc-300 leading-relaxed">{lastAiLine}</p>
          )}
        </div>

        {/* Interactive Spoken Line Input (always available alongside live mic) */}
        <form
          onSubmit={handleManualUtterance}
          className="w-full max-w-sm flex items-center gap-2 rounded-full bg-zinc-900/90 border border-zinc-800 px-3 py-1.5"
        >
          <input
            type="text"
            value={spokenInput}
            onChange={(e) => setSpokenInput(e.target.value)}
            placeholder={
              micState === 'ready' || micState === 'recording'
                ? 'Speak aloud or type a line...'
                : `Type what you say to ${personaName}...`
            }
            aria-label="Speak or type voice call line"
            className="flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none px-1.5"
          />
          <button
            type="submit"
            disabled={!spokenInput.trim()}
            aria-label="Send voice utterance"
            className="w-9 h-9 rounded-full bg-white text-zinc-950 flex items-center justify-center disabled:opacity-35 cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>

      {/* Bottom Call Controls: Mute, End Call, Speaker */}
      <div className="flex items-center gap-7">
        <motion.button
          whileTap={{ scale: 0.9 }}
          type="button"
          onClick={() => setMuted((m) => !m)}
          aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
          className={`w-14 h-14 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            muted ? 'bg-white text-zinc-950' : 'bg-zinc-800/90 text-zinc-100 hover:bg-zinc-700'
          }`}
        >
          {muted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.9 }}
          type="button"
          onClick={() => {
            stopAiPlayback();
            onEndCall(callSecondsRef.current, historyRef.current);
          }}
          aria-label="End voice call"
          className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center cursor-pointer"
        >
          <PhoneOff className="w-7 h-7" />
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.9 }}
          type="button"
          onClick={() => {
            if (speakerOn) stopAiPlayback();
            setSpeakerOn((s) => !s);
          }}
          aria-label={speakerOn ? 'Mute speaker' : 'Unmute speaker'}
          className={`w-14 h-14 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            !speakerOn ? 'bg-white text-zinc-950' : 'bg-zinc-800/90 text-zinc-100 hover:bg-zinc-700'
          }`}
        >
          {speakerOn ? <Volume2 className="w-6 h-6" /> : <VolumeX className="w-6 h-6" />}
        </motion.button>
      </div>
    </motion.div>
  );
};
