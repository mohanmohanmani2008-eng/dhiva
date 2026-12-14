import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Bot,
  Mic,
  MicOff,
  Send,
  ShoppingBag,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { apiFetch, formatPrice } from '../lib/api.ts';
import type { CartState } from '../types.ts';

export interface VoiceMatchedProduct {
  id: number;
  name: string;
  brandName: string;
  modelNumber: string;
  categoryName: string;
  categorySlug: string;
  price: number;
  stockQuantity: number;
  inStock: boolean;
  image: string;
  itemType: 'accessory' | 'phone';
  isOriginalBrand: boolean;
}

export interface VoiceUiAction {
  type:
    | 'none'
    | 'show_products'
    | 'show_product'
    | 'show_cart'
    | 'cart_updated'
    | 'confirm_checkout'
    | 'open_checkout';
  productId?: number;
  filters?: {
    q?: string;
    category?: string;
    brand?: string;
    minPrice?: string;
    maxPrice?: string;
    inStock?: boolean;
    sort?: string;
    itemType?: 'accessory' | 'phone' | 'all';
  };
  pendingCartTotal?: number;
  pendingCartCount?: number;
}

interface VoiceAssistantModalProps {
  onClose: () => void;
  currentProductId: number | null;
  onCartUpdated: (cart: CartState) => void;
  onApplyProductSearch: (filters: NonNullable<VoiceUiAction['filters']>) => void;
  onOpenProduct: (productId: number) => void;
  onOpenCart: () => void;
  onOpenCheckout: () => void;
}

type VoiceStatus = 'idle' | 'listening' | 'recording_fallback' | 'thinking' | 'speaking' | 'stopped';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  products?: VoiceMatchedProduct[];
}

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function VoiceAssistantModal({
  onClose,
  currentProductId,
  onCartUpdated,
  onApplyProductSearch,
  onOpenProduct,
  onOpenCart,
  onOpenCheckout,
}: VoiceAssistantModalProps) {
  const [lang, setLang] = useState<'en-IN' | 'ta-IN'>('en-IN');
  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [muted, setMuted] = useState(false);
  const [continuousMode, setContinuousMode] = useState(true);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [textInput, setTextInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingCheckoutConfirm, setPendingCheckoutConfirm] = useState<{
    count: number;
    total: number;
  } | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Hi! I am your MobileMart shopping assistant. Ask about products, prices, stock, Tamil or English queries, or tell me to add items to your cart.',
    },
  ]);

  const mountedRef = useRef(true);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeAudioUrlRef = useRef<string | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const mutedRef = useRef(muted);
  const continuousRef = useRef(continuousMode);
  const langRef = useRef(lang);
  const turnsRef = useRef(turns);
  const statusRef = useRef(status);
  const startListeningRef = useRef<() => void>(() => {});

  mutedRef.current = muted;
  continuousRef.current = continuousMode;
  langRef.current = lang;
  turnsRef.current = turns;
  statusRef.current = status;

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, interimTranscript, status]);

  const stopAudioPlayback = useCallback(() => {
    if (activeAudioRef.current) {
      activeAudioRef.current.onended = null;
      activeAudioRef.current.onerror = null;
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    if (activeAudioUrlRef.current) {
      URL.revokeObjectURL(activeAudioUrlRef.current);
      activeAudioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  const stopMicCapture = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.onresult = null;
      recognitionRef.current.onerror = null;
      recognitionRef.current.onend = null;
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    audioChunksRef.current = [];
  }, []);

  const stopAll = useCallback(() => {
    stopMicCapture();
    stopAudioPlayback();
    setInterimTranscript('');
    setStatus('stopped');
  }, [stopMicCapture, stopAudioPlayback]);

  const speakWithBrowserFallback = useCallback(
    (text: string, replyLang: 'en-IN' | 'ta-IN', onDone: () => void) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        onDone();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(
          text.replace(/[*_`#]/g, '').replace(/₹\s?([\d,]+(?:\.\d{1,2})?)/g, '$1 rupees')
        );
        utter.lang = replyLang;
        utter.rate = 1.02;
        const voices = window.speechSynthesis.getVoices();
        const preferred =
          voices.find((v) => v.lang.toLowerCase().startsWith(replyLang.toLowerCase())) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(replyLang.slice(0, 2)));
        if (preferred) utter.voice = preferred;
        utter.onend = () => onDone();
        utter.onerror = () => onDone();
        window.speechSynthesis.speak(utter);
      } catch {
        onDone();
      }
    },
    []
  );

  const speakReply = useCallback(
    async (text: string, replyLang: 'en-IN' | 'ta-IN') => {
      if (!mountedRef.current || statusRef.current === 'stopped') return;
      stopAudioPlayback();
      setStatus('speaking');

      const finishSpeaking = () => {
        if (!mountedRef.current) return;
        if (statusRef.current === 'stopped') return;
        if (continuousRef.current && !mutedRef.current) {
          startListeningRef.current();
        } else {
          setStatus('idle');
        }
      };

      try {
        const res = await apiFetch<{ audioBase64: string; mimeType: string }>(
          '/api/voice-assistant/tts',
          {
            method: 'POST',
            body: JSON.stringify({ text, lang: replyLang }),
          }
        );

        if (!mountedRef.current || statusRef.current !== 'speaking') {
          return;
        }

        const binary = atob(res.audioBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: res.mimeType || 'audio/wav' });
        const url = URL.createObjectURL(blob);
        activeAudioUrlRef.current = url;

        const audio = new Audio(url);
        activeAudioRef.current = audio;
        audio.onended = () => {
          stopAudioPlayback();
          finishSpeaking();
        };
        audio.onerror = () => {
          stopAudioPlayback();
          speakWithBrowserFallback(text, replyLang, finishSpeaking);
        };
        await audio.play();
      } catch {
        if (!mountedRef.current || statusRef.current !== 'speaking') return;
        speakWithBrowserFallback(text, replyLang, finishSpeaking);
      }
    },
    [speakWithBrowserFallback, stopAudioPlayback]
  );

  const submitQuery = useCallback(
    async (spokenText: string) => {
      const cleaned = spokenText.trim();
      if (!cleaned || !mountedRef.current) return;

      stopMicCapture();
      stopAudioPlayback();
      setErrorMsg(null);
      setInterimTranscript('');
      setPendingCheckoutConfirm(null);

      const userTurn: ChatTurn = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: cleaned,
      };
      const priorHistory = turnsRef.current
        .filter((t) => t.id !== 'welcome')
        .slice(-8)
        .map((t) => ({ role: t.role, text: t.text }));

      setTurns((prev) => [...prev, userTurn]);
      setStatus('thinking');

      try {
        const res = await apiFetch<{
          replyText: string;
          lang: 'en-IN' | 'ta-IN';
          matchedProducts: VoiceMatchedProduct[];
          cart: CartState;
          uiAction: VoiceUiAction;
        }>('/api/voice-assistant/chat', {
          method: 'POST',
          body: JSON.stringify({
            message: cleaned,
            lang: langRef.current,
            history: priorHistory,
            currentProductId,
          }),
        });

        if (!mountedRef.current) return;

        onCartUpdated(res.cart);

        const aiTurn: ChatTurn = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.replyText,
          products: res.matchedProducts?.length ? res.matchedProducts : undefined,
        };
        setTurns((prev) => [...prev, aiTurn]);

        if (res.uiAction?.type === 'show_products' && res.uiAction.filters) {
          onApplyProductSearch(res.uiAction.filters);
        } else if (res.uiAction?.type === 'show_cart') {
          onOpenCart();
        } else if (res.uiAction?.type === 'confirm_checkout') {
          setPendingCheckoutConfirm({
            count: res.uiAction.pendingCartCount || res.cart.itemCount,
            total: res.uiAction.pendingCartTotal || res.cart.grandTotal,
          });
        } else if (res.uiAction?.type === 'open_checkout') {
          onClose();
          onOpenCheckout();
          return;
        }

        await speakReply(res.replyText, res.lang || langRef.current);
      } catch (err) {
        if (!mountedRef.current) return;
        const msg = err instanceof Error ? err.message : 'Network error. Please try again.';
        setErrorMsg(msg);
        setStatus('idle');
      }
    },
    [
      currentProductId,
      onApplyProductSearch,
      onCartUpdated,
      onClose,
      onOpenCart,
      onOpenCheckout,
      speakReply,
      stopAudioPlayback,
      stopMicCapture,
    ]
  );

  const startFallbackRecorder = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg(
        'Microphone speech capture is not supported in this browser. You can still type your question below.'
      );
      setStatus('idle');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        if (!mountedRef.current || blob.size < 200) {
          setStatus('idle');
          return;
        }
        setStatus('thinking');
        try {
          const fd = new FormData();
          fd.append('audio', blob, 'voice.webm');
          fd.append('lang', langRef.current);
          const tr = await apiFetch<{ transcript: string }>('/api/voice-assistant/transcribe', {
            method: 'POST',
            body: fd,
          });
          if (tr.transcript) {
            await submitQuery(tr.transcript);
          } else {
            setErrorMsg('Could not catch any words. Please try speaking again.');
            setStatus('idle');
          }
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Transcription failed.');
          setStatus('idle');
        }
      };

      recorder.start();
      setStatus('recording_fallback');
    } catch {
      setErrorMsg(
        'Microphone permission was denied or unavailable. Allow microphone access or type your question below.'
      );
      setStatus('idle');
    }
  }, [submitQuery]);

  const startListening = useCallback(() => {
    if (!mountedRef.current || mutedRef.current) return;
    stopAudioPlayback();
    stopMicCapture();
    setErrorMsg(null);
    setInterimTranscript('');

    const SpeechCtor = getSpeechRecognitionCtor();
    if (!SpeechCtor) {
      void startFallbackRecorder();
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognitionRef.current = recognition;
      recognition.lang = langRef.current;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      let finalCaptured = '';

      recognition.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const phrase = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalCaptured += ` ${phrase}`;
          } else {
            interim += phrase;
          }
        }
        setInterimTranscript((finalCaptured + ' ' + interim).trim());
        if (finalCaptured.trim()) {
          const toSend = finalCaptured.trim();
          finalCaptured = '';
          void submitQuery(toSend);
        }
      };

      recognition.onerror = (ev) => {
        if (!mountedRef.current) return;
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          stopMicCapture();
          setErrorMsg(
            'Microphone access was blocked. Allow microphone permission in your browser, or type your request below.'
          );
          setStatus('idle');
        } else if (ev.error === 'no-speech') {
          if (continuousRef.current && !mutedRef.current && statusRef.current === 'listening') {
            setStatus('idle');
          }
        } else if (ev.error === 'network' || ev.error === 'audio-capture') {
          stopMicCapture();
          void startFallbackRecorder();
        } else if (ev.error !== 'aborted') {
          setStatus('idle');
        }
      };

      recognition.onend = () => {
        if (!mountedRef.current) return;
        if (statusRef.current === 'listening' && !finalCaptured.trim()) {
          setStatus('idle');
        }
      };

      recognition.start();
      setStatus('listening');
    } catch {
      void startFallbackRecorder();
    }
  }, [startFallbackRecorder, stopAudioPlayback, stopMicCapture, submitQuery]);

  startListeningRef.current = startListening;

  // Request microphone permission & begin listening immediately when user clicks the search mic icon
  useEffect(() => {
    mountedRef.current = true;
    startListening();
    return () => {
      mountedRef.current = false;
      stopMicCapture();
      stopAudioPlayback();
    };
  }, [startListening, stopAudioPlayback, stopMicCapture]);

  const handleToggleMute = () => {
    if (!muted) {
      setMuted(true);
      stopMicCapture();
      stopAudioPlayback();
      setStatus('idle');
    } else {
      setMuted(false);
      setTimeout(() => startListening(), 50);
    }
  };

  const handleInterruptOrSpeak = () => {
    if (status === 'recording_fallback' && mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop();
      return;
    }
    setMuted(false);
    mutedRef.current = false;
    startListening();
  };

  const handleQuickAddProduct = async (productId: number) => {
    try {
      const updated = await apiFetch<CartState>('/api/cart/add', {
        method: 'POST',
        body: JSON.stringify({ itemKind: 'product', productId, quantity: 1 }),
      });
      onCartUpdated(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add item to cart.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="MobileMart AI Voice Shopping Assistant"
    >
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 bg-[#0B132B] px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-orange-600 text-white shadow-xs">
              <Bot className="h-5 w-5" />
              {(status === 'listening' || status === 'recording_fallback') && (
                <span className="absolute -top-1 -right-1 flex h-3 w-3">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-400" />
                </span>
              )}
            </div>
            <div>
              <div className="flex items-center gap-1.5 text-sm font-bold">
                <span>AI Voice Assistant</span>
                <Sparkles className="h-3.5 w-3.5 text-orange-400" />
              </div>
              <div className="text-[11px] text-slate-300">
                {status === 'listening' && 'Listening to your voice...'}
                {status === 'recording_fallback' && 'Recording voice — tap Done when finished'}
                {status === 'thinking' && 'Checking live catalog & stock...'}
                {status === 'speaking' && 'Speaking — tap mic anytime to interrupt'}
                {status === 'stopped' && 'Conversation paused'}
                {status === 'idle' && (muted ? 'Microphone muted' : 'Ready for voice or text')}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* English / Tamil Language Toggle */}
            <div className="flex rounded-lg border border-slate-700 bg-[#132043] p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => {
                  setLang('en-IN');
                  langRef.current = 'en-IN';
                }}
                className={`rounded-md px-2 py-1 transition-colors ${
                  lang === 'en-IN' ? 'bg-orange-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => {
                  setLang('ta-IN');
                  langRef.current = 'ta-IN';
                }}
                className={`rounded-md px-2 py-1 transition-colors ${
                  lang === 'ta-IN' ? 'bg-orange-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                தமிழ்
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                stopAll();
                onClose();
              }}
              aria-label="Close AI voice assistant"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Live Voice Status & Animated Visualizer */}
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={handleInterruptOrSpeak}
              className="group flex items-center gap-3 text-left"
              title={
                status === 'speaking'
                  ? 'Interrupt & speak now'
                  : status === 'recording_fallback'
                    ? 'Finish recording'
                    : 'Start listening'
              }
            >
              <div
                className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition-all ${
                  status === 'listening' || status === 'recording_fallback'
                    ? 'bg-orange-600 text-white shadow-md shadow-orange-500/30'
                    : status === 'speaking'
                      ? 'bg-[#0B132B] text-orange-400 shadow-md'
                      : 'bg-white text-[#0B132B] border border-slate-300 group-hover:border-orange-500'
                }`}
              >
                {(status === 'listening' || status === 'recording_fallback') && (
                  <span className="absolute inset-0 animate-ping rounded-full bg-orange-500/35" />
                )}
                {status === 'speaking' ? (
                  <Volume2 className="relative h-5 w-5 animate-pulse" />
                ) : muted ? (
                  <MicOff className="relative h-5 w-5 text-slate-400" />
                ) : (
                  <Mic className="relative h-5 w-5" />
                )}
              </div>

              <div>
                <div className="text-xs font-bold text-slate-900">
                  {status === 'listening' && 'Listening... Speak naturally'}
                  {status === 'recording_fallback' && 'Recording... Tap to send voice'}
                  {status === 'thinking' && 'Searching MobileMart catalog...'}
                  {status === 'speaking' && 'Assistant Speaking (Tap to interrupt)'}
                  {(status === 'idle' || status === 'stopped') &&
                    (muted ? 'Microphone Muted — Tap to speak' : 'Tap mic to ask another question')}
                </div>
                {interimTranscript ? (
                  <p className="mt-0.5 text-xs font-medium text-orange-700">
                    “{interimTranscript}”
                  </p>
                ) : (
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Try: “Find products under 1000 rupees” or “Add this product to cart”
                  </p>
                )}
              </div>
            </button>

            {/* Listening / Speaking Animation Bars */}
            <div className="flex h-8 items-center gap-1" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((idx) => {
                const active =
                  status === 'listening' ||
                  status === 'recording_fallback' ||
                  status === 'speaking';
                return (
                  <span
                    key={idx}
                    className={`w-1 rounded-full transition-all duration-200 ${
                      status === 'speaking'
                        ? 'bg-[#0B132B]'
                        : status === 'listening' || status === 'recording_fallback'
                          ? 'bg-orange-600'
                          : 'bg-slate-300'
                    } ${active ? 'animate-pulse' : ''}`}
                    style={{
                      height: active ? `${12 + ((idx * 7) % 18)}px` : '6px',
                      animationDelay: `${idx * 110}ms`,
                    }}
                  />
                );
              })}
            </div>
          </div>

          {/* Primary Voice Controls */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleMute}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  muted
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                {muted ? 'Unmute' : 'Mute Mic'}
              </button>

              <button
                type="button"
                onClick={stopAll}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700"
              >
                <Square className="h-3 w-3 fill-current" />
                Stop
              </button>
            </div>

            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-600">
              <input
                type="checkbox"
                checked={continuousMode}
                onChange={(e) => setContinuousMode(e.target.checked)}
                className="accent-orange-600"
              />
              Two-way continuous mode
            </label>
          </div>
        </div>

        {/* Conversation Transcript & Verified Product Cards */}
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {turns.map((turn) => (
            <div
              key={turn.id}
              className={`flex flex-col ${turn.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  turn.role === 'user'
                    ? 'bg-[#0B132B] text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                {turn.text}
              </div>

              {turn.products && turn.products.length > 0 && (
                <div className="mt-2 grid w-full gap-2 sm:grid-cols-2">
                  {turn.products.slice(0, 4).map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-2.5 text-xs shadow-2xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          stopAll();
                          onClose();
                          onOpenProduct(p.id);
                        }}
                        className="text-left"
                      >
                        <div className="line-clamp-1 font-bold text-slate-900 hover:text-orange-600">
                          {p.name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {p.brandName} · {p.inStock ? `${p.stockQuantity} in stock` : 'Out of stock'}
                        </div>
                      </button>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#0B132B]">
                          {formatPrice(p.price)}
                        </span>
                        <button
                          type="button"
                          disabled={!p.inStock}
                          onClick={() => void handleQuickAddProduct(p.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-orange-700 disabled:opacity-40"
                        >
                          <ShoppingBag className="h-3 w-3" />
                          Add
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}

          {status === 'thinking' && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <AudioLines className="h-4 w-4 animate-pulse text-orange-600" />
              <span>Finding verified products &amp; prices...</span>
            </div>
          )}

          {pendingCheckoutConfirm && (
            <div className="rounded-xl border border-orange-200 bg-orange-50 p-3 text-xs text-slate-900">
              <div className="font-bold">Confirm Checkout Navigation</div>
              <p className="mt-0.5 text-slate-700">
                Ready to review {pendingCheckoutConfirm.count} item(s) totaling{' '}
                <span className="font-mono font-bold">
                  {formatPrice(pendingCheckoutConfirm.total)}
                </span>
                ?
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    stopAll();
                    onClose();
                    onOpenCheckout();
                  }}
                  className="rounded-lg bg-orange-600 px-3 py-1.5 font-semibold text-white hover:bg-orange-700"
                >
                  Yes, Open Checkout
                </button>
                <button
                  type="button"
                  onClick={() => setPendingCheckoutConfirm(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          <div ref={transcriptEndRef} />
        </div>

        {/* Optional Quick Text Input Fallback + Quick Prompts */}
        <div className="border-t border-slate-200 bg-slate-50 px-4 py-3">
          <div className="mb-2 flex flex-wrap gap-1.5">
            {[
              'Cheapest product',
              'Under 1000 rupees',
              'Black products',
              'Show my cart',
            ].map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => void submitQuery(chip)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-orange-500 hover:text-orange-700"
              >
                {chip}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!textInput.trim()) return;
              const val = textInput.trim();
              setTextInput('');
              void submitQuery(val);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={
                lang === 'ta-IN'
                  ? 'தமிழில் அல்லது ஆங்கிலத்தில் கேளுங்கள்...'
                  : 'Or type a shopping question here...'
              }
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-[#0B132B] focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Send message to AI assistant"
              className="inline-flex h-9 items-center justify-center rounded-xl bg-[#0B132B] px-3 text-xs font-semibold text-white transition-colors hover:bg-orange-600"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
