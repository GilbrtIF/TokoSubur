import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Loader2,
  Package,
  RotateCcw,
  Scale,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import MarkdownContent from '../components/ai/MarkdownContent';
import { useAuth } from '../hooks/useAuth';
import { getAIHealth, sendAIChat } from '../services/aiService';

const MAX_MESSAGE_LENGTH = 2000;

const SUGGESTED_PROMPTS = [
  {
    label: 'Rekomendasi Restok KCL',
    prompt: 'Berapa restok KCL dan kenapa?',
    icon: Package,
  },
  {
    label: 'Prioritas Restok',
    prompt: 'SKU mana yang perlu diprioritaskan untuk restok?',
    icon: ShieldCheck,
  },
  {
    label: 'Stok Kritis Minggu Ini',
    prompt: 'Produk apa saja yang stoknya kritis dan perlu direstok minggu ini?',
    icon: AlertCircle,
  },
  {
    label: 'Bandingkan Urea & KCL',
    prompt: 'Bandingkan prediksi Urea Curah dan KCL Curah',
    icon: Scale,
  },
  {
    label: 'Top 3 Prediksi Tertinggi',
    prompt: '3 SKU dengan prediksi tertinggi',
    icon: TrendingUp,
  },
  {
    label: 'Ringkasan Omzet & Kanal',
    prompt: 'Ringkasan omzet dan penjualan per kanal',
    icon: Database,
  },
];

function createWelcomeMessage(userName) {
  const greeting = userName ? `Halo, **${userName}**!` : 'Halo!';
  return {
    id: 'welcome',
    role: 'assistant',
    content:
      `${greeting} Saya **Asisten AI Toko Subur** berbasis mesin **RAG + N-HiTS Forecast** dan data operasional toko.\n\n` +
      'Silakan pilih contoh pertanyaan di bawah atau ketik pertanyaan Anda sendiri mengenai rekomendasi restok, risiko *lead time*, perbandingan prediksi SKU, maupun ringkasan performa penjualan.',
    sources: [],
    model: 'rag-assistant',
    timestamp: new Date().toISOString(),
  };
}

function formatTime(isoString) {
  if (!isoString) return '';
  try {
    return new Date(isoString).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function getAISuburStatusLabel(model, aiConfigured = false) {
  if (!model || model === 'rag-assistant') {
    return aiConfigured ? 'AI Subur Online' : 'AI Subur Offline';
  }
  const normalized = String(model).toLowerCase();
  const isNvidiaConnected =
    !normalized.includes('local') &&
    (normalized.includes('nvidia') || normalized.includes('nemotron'));
  return isNvidiaConnected ? 'AI Subur Online' : 'AI Subur Offline';
}

function SourcesDrawer({ sources }) {
  const [open, setOpen] = useState(false);

  if (!Array.isArray(sources) || sources.length === 0) {
    return null;
  }

  return (
    <div className="mt-3 border-t border-[#F0EFEB] pt-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex min-h-11 items-center gap-1.5 text-left text-xs font-medium text-gray-500 transition hover:text-gray-900 sm:min-h-0 sm:text-[11px]"
      >
        <Database size={12} />
        <span>Sumber Data &amp; Bukti ({sources.length})</span>
        {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
      </button>

      {open && (
        <ul className="mt-2 space-y-1 rounded-xl border border-[#ECEBE7] bg-[#FAF9F6] p-2.5 text-[11px] text-gray-600">
          {sources.map((src, idx) => (
            <li key={`${src}-${idx}`} className="font-mono text-[11px] leading-relaxed [overflow-wrap:anywhere] sm:text-[10px]">
              {typeof src === 'string' ? src : JSON.stringify(src)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

SourcesDrawer.propTypes = {
  sources: PropTypes.arrayOf(PropTypes.any),
};

function AIAgentsPage() {
  const { user } = useAuth();
  const displayName = user?.name || user?.username || '';

  const [messages, setMessages] = useState(() => [createWelcomeMessage(displayName)]);
  const [input, setInput] = useState('');
  const [includeContext, setIncludeContext] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [health, setHealth] = useState({
    loading: true,
    configured: false,
    available: false,
    aiConfigured: false,
    message: '',
  });

  const messagesRef = useRef(null);
  const inputRef = useRef(null);
  const nextIdRef = useRef(1);

  useEffect(() => {
    let active = true;
    const checkHealth = async () => {
      try {
        const res = await getAIHealth();
        if (!active) return;
        setHealth({
          loading: false,
          configured: Boolean(res.configured),
          available: Boolean(res.available),
          aiConfigured: Boolean(res.aiConfigured),
          message: res.message || '',
        });
      } catch (err) {
        if (!active) return;
        setHealth({
          loading: false,
          configured: false,
          available: false,
          aiConfigured: false,
          message:
            err?.response?.data?.message ||
            err?.message ||
            'Gagal memeriksa status layanan AI.',
        });
      }
    };
    checkHealth();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const container = messagesRef.current;
    container?.scrollTo({
      top: messages.length <= 1 ? 0 : container.scrollHeight,
      behavior: 'smooth',
    });
  }, [messages, isSending]);

  useEffect(() => {
    const textarea = inputRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 128)}px`;
  }, [input]);

  const handleReset = () => {
    setMessages([createWelcomeMessage(displayName)]);
    setErrorMessage('');
    setInput('');
    inputRef.current?.focus();
  };

  const handleSend = async (overrideText) => {
    const text = (typeof overrideText === 'string' ? overrideText : input).trim();
    if (!text || isSending) return;

    const historyPayload = messages
      .filter((msg) => msg.id !== 'welcome')
      .map((msg) => ({ role: msg.role, content: msg.content }));

    nextIdRef.current += 1;
    const userMsg = {
      id: `user-${nextIdRef.current}`,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (typeof overrideText !== 'string') {
      setInput('');
    }
    setErrorMessage('');
    setIsSending(true);

    try {
      const data = await sendAIChat({
        message: text,
        history: historyPayload,
        includeContext,
      });

      nextIdRef.current += 1;
      const assistantMsg = {
        id: `assistant-${nextIdRef.current}`,
        role: 'assistant',
        content: data.reply || 'Maaf, asisten tidak mengembalikan jawaban.',
        sources: Array.isArray(data.sources) ? data.sources : [],
        model: data.model || 'rag-local-verified',
        timestamp: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, assistantMsg]);
      const usedNvidia =
        getAISuburStatusLabel(assistantMsg.model) === 'AI Subur Online';
      setHealth((prev) => ({
        ...prev,
        loading: false,
        configured: true,
        available: true,
        aiConfigured: usedNvidia || prev.aiConfigured,
        message: '',
      }));
    } catch (err) {
      const detail =
        err?.response?.data?.message ||
        err?.response?.data?.detail ||
        err?.message ||
        'Gagal menghubungi layanan AI. Pastikan Express API (3000) dan FastAPI (8000) sedang berjalan.';
      setErrorMessage(detail);
    } finally {
      setIsSending(false);
      if (window.matchMedia('(min-width: 768px)').matches) inputRef.current?.focus();
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      handleSend();
    }
  };

  const isEmptyConversation = messages.length <= 1;

  return (
    <div className="mx-auto flex h-[calc(100dvh-11.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] min-h-[26rem] w-full min-w-0 max-w-5xl flex-col gap-3 pt-2 sm:gap-4 md:h-[calc(100dvh-2.5rem)] md:min-h-0 md:pt-5">
      {/* Header */}
      <header className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-black text-[#D7F45E]">
              <Sparkles size={16} />
            </span>
            <h1 className="text-xl font-bold text-gray-900 sm:text-2xl">AI Agents</h1>
          </div>
          <p className="mt-1 text-xs text-gray-500 sm:hidden">Asisten stok dan penjualan Toko Subur.</p>
          <p className="mt-1 hidden text-xs text-gray-500 sm:block">
            Asisten cerdas Toko Subur untuk analisis prediksi N-HiTS, rekomendasi restok, risiko lead time, dan performa penjualan.
          </p>
        </div>

        <div className="grid grid-cols-[1fr_auto] items-center gap-2 sm:flex sm:flex-wrap">
          {/* Status badge */}
          <span
            className={`col-span-2 inline-flex w-fit items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold sm:w-auto ${
              health.loading
                ? 'border-gray-200 bg-white text-gray-500'
                : health.available && health.aiConfigured
                  ? 'border-green-200 bg-green-50 text-green-700'
                  : 'border-[#ECEBE7] bg-white text-gray-600'
            }`}
          >
            {health.loading ? (
              <Loader2 size={12} className="animate-spin" />
            ) : health.available && health.aiConfigured ? (
              <CheckCircle2 size={12} />
            ) : (
              <AlertCircle size={12} />
            )}
            {health.loading
              ? 'Memeriksa AI...'
              : health.available && health.aiConfigured
                ? 'AI Subur Online'
                : 'AI Subur Offline'}
          </span>

          {/* Context toggle */}
          <label className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full border border-[#ECEBE7] bg-white px-3 py-1.5 text-[11px] font-medium text-gray-700 transition hover:bg-[#FAF9F6] sm:min-h-0">
            <input
              type="checkbox"
              checked={includeContext}
              onChange={(e) => setIncludeContext(e.target.checked)}
              className="h-4 w-4 shrink-0 rounded accent-black sm:h-3.5 sm:w-3.5"
            />
            <span>Konteks Dashboard</span>
          </label>

          {/* Reset button */}
          <button
            type="button"
            onClick={handleReset}
            disabled={isSending}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-[#ECEBE7] bg-white px-3 py-1.5 text-[11px] font-semibold text-gray-700 transition hover:bg-[#F3F2EE] disabled:opacity-50 sm:min-h-0"
          >
            <RotateCcw size={12} />
            <span>Reset Chat</span>
          </button>
        </div>
      </header>

      {/* Main chat container */}
      <section aria-label="Percakapan dengan AI Subur" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#ECEBE7] bg-white shadow-sm">
        {/* Messages area */}
        <div ref={messagesRef} className="min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto overscroll-y-contain px-3 py-4 sm:px-6 sm:py-5">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`min-w-0 max-w-full [overflow-wrap:anywhere] sm:max-w-[82%] ${
                    isUser
                      ? 'rounded-2xl rounded-tr-sm bg-black px-3 py-3 text-sm text-white sm:px-4 sm:text-[13px]'
                      : 'rounded-2xl rounded-tl-sm border border-[#ECEBE7] bg-[#FAF9F6] px-3 py-3.5 text-gray-800 sm:px-4'
                  }`}
                >
                  {!isUser && (() => {
                    const statusLabel = getAISuburStatusLabel(
                      msg.model,
                      health.aiConfigured,
                    );
                    const isOnline = statusLabel === 'AI Subur Online';
                    return (
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-[#D7F45E] text-black">
                          <Sparkles size={11} />
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            isOnline
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-[#E5E4DE] bg-white text-gray-600'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isOnline ? 'bg-emerald-500' : 'bg-gray-400'
                            }`}
                          />
                          {statusLabel}
                        </span>
                        <span className="ml-auto text-[10px] text-gray-400">
                          {formatTime(msg.timestamp)}
                        </span>
                      </div>
                    );
                  })()}

                  {isUser ? (
                    <div>
                      <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                      <p className="mt-1 text-right text-[10px] text-gray-400">
                        {formatTime(msg.timestamp)}
                      </p>
                    </div>
                  ) : (
                    <>
                      <MarkdownContent content={msg.content} />
                      <SourcesDrawer sources={msg.sources} />
                    </>
                  )}
                </div>
              </div>
            );
          })}

          {/* Suggested prompts on fresh chat */}
          {isEmptyConversation && !isSending && (
            <div className="pt-2">
              <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                Coba Tanyakan
              </p>
              <div className="flex snap-x snap-proximity gap-2 overflow-x-auto pb-2 sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0 lg:grid-cols-3">
                {SUGGESTED_PROMPTS.map(({ label, prompt, icon: Icon }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => handleSend(prompt)}
                    className="group flex w-56 shrink-0 snap-start items-start gap-2.5 rounded-xl border border-[#ECEBE7] bg-white p-3 text-left transition hover:border-black hover:bg-[#FAF9F6] sm:w-auto"
                  >
                    <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#F3F2EE] text-gray-700 transition group-hover:bg-[#D7F45E] group-hover:text-black">
                      <Icon size={13} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-gray-900">{label}</p>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-gray-500">
                        {prompt}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Typing indicator */}
          {isSending && (
            <div className="flex justify-start">
              <div role="status" className="inline-flex items-center gap-2 rounded-2xl rounded-tl-sm border border-[#ECEBE7] bg-[#FAF9F6] px-4 py-3 text-xs text-gray-600">
                <Loader2 size={14} className="shrink-0 animate-spin text-gray-800" />
                <span>Menganalisis data inventori &amp; prediksi N-HiTS...</span>
              </div>
            </div>
          )}

          {/* Error banner */}
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700"
            >
              <AlertCircle size={15} className="mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <p className="font-semibold">Gagal memproses pesan</p>
                <p className="mt-0.5 text-[11px] text-red-600">{errorMessage}</p>
              </div>
            </div>
          )}

        </div>

        {/* Input composer */}
        <div className="shrink-0 border-t border-[#ECEBE7] bg-[#FAF9F6] p-2.5 sm:p-4">
          <div className="flex items-end gap-2 rounded-2xl border border-[#E2E0D8] bg-white p-2 focus-within:border-black focus-within:ring-2 focus-within:ring-[#C6F25E]">
            <textarea
              ref={inputRef}
              aria-label="Pesan untuk AI Subur"
              rows={1}
              value={input}
              maxLength={MAX_MESSAGE_LENGTH}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isSending}
              placeholder="Tanyakan prediksi SKU, rekomendasi restok, lead time, atau omzet..."
              className="max-h-32 min-h-11 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-2 text-base leading-6 text-gray-900 placeholder:text-gray-400 focus:outline-none disabled:opacity-60 sm:min-h-[38px] sm:py-1.5 sm:text-[13px]"
            />
            <button
              type="button"
              onClick={() => handleSend()}
              disabled={isSending || !input.trim()}
              aria-label="Kirim pesan"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-black text-[#D7F45E] transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-400 sm:h-9 sm:w-9"
            >
              {isSending ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <Send size={15} />
              )}
            </button>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 px-1 text-[10px] text-gray-400">
            <span className="sm:hidden">Ketuk panah untuk mengirim</span>
            <span className="hidden sm:inline">Enter untuk kirim &middot; Shift+Enter untuk baris baru &middot; Anti-halusinasi aktif</span>
            <span className="shrink-0 tabular-nums">
              {input.length}/{MAX_MESSAGE_LENGTH}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}

export default AIAgentsPage;
