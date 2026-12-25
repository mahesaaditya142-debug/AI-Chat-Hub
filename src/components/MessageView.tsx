import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  Volume2,
} from 'lucide-react';
import { type CSSProperties, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import remarkGfm from 'remark-gfm';
import type { ChatMessageRecord, MessageMediaItem } from '../../shared/types.ts';
import { generateTtsAudio } from '../lib/api.ts';

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeMediaUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  if (rawUrl.startsWith('/api/media/')) return true;
  if (
    rawUrl.startsWith('data:image/') ||
    rawUrl.startsWith('data:audio/') ||
    rawUrl.startsWith('data:video/')
  ) {
    return true;
  }
  return isSafeHttpUrl(rawUrl);
}

function isPreviewableLanguage(language: string): boolean {
  const norm = language.toLowerCase();
  return norm === 'html' || norm === 'htm' || norm === 'svg';
}

function buildPreviewSrcDoc(code: string, language: string): string {
  const norm = language.toLowerCase();
  if (norm === 'svg') {
    return `<!doctype html><html><body style="margin:0;padding:12px;display:flex;align-items:center;justify-content:center;background:#fff;">${code}</body></html>`;
  }
  if (/<!doctype|<html/i.test(code)) {
    return code;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:system-ui,sans-serif;margin:12px;color:#0f172a;background:#fff;}</style></head><body>${code}</body></html>`;
}

// VS Code Dark+ syntax theme matching the reference chat code renderer
const VSCODE_DARK_PLUS: Record<string, CSSProperties> = {
  'pre[class*="language-"]': {
    color: '#d4d4d4',
    fontSize: '13px',
    textShadow: 'none',
    fontFamily:
      'Menlo, Monaco, Consolas, "Andale Mono", "Ubuntu Mono", "Courier New", monospace',
    direction: 'ltr',
    textAlign: 'left',
    whiteSpace: 'pre',
    wordSpacing: 'normal',
    wordBreak: 'normal',
    lineHeight: '1.5',
    margin: 0,
    padding: 0,
    background: 'transparent',
  },
  'code[class*="language-"]': {
    color: '#d4d4d4',
    fontSize: '13px',
    textShadow: 'none',
    fontFamily:
      'Menlo, Monaco, Consolas, "Andale Mono", "Ubuntu Mono", "Courier New", monospace',
    background: 'transparent',
  },
  comment: { color: '#6a9955' },
  prolog: { color: '#6a9955' },
  doctype: { color: '#6a9955' },
  cdata: { color: '#6a9955' },
  punctuation: { color: '#d4d4d4' },
  property: { color: '#9cdcfe' },
  tag: { color: '#569cd6' },
  boolean: { color: '#569cd6' },
  number: { color: '#b5cea8' },
  constant: { color: '#9cdcfe' },
  symbol: { color: '#b5cea8' },
  deleted: { color: '#ce9178' },
  selector: { color: '#d7ba7d' },
  'attr-name': { color: '#9cdcfe' },
  string: { color: '#ce9178' },
  char: { color: '#ce9178' },
  builtin: { color: '#4ec9b0' },
  inserted: { color: '#b5cea8' },
  operator: { color: '#d4d4d4' },
  entity: { color: '#569cd6' },
  url: { color: '#ce9178' },
  atrule: { color: '#c586c0' },
  'attr-value': { color: '#ce9178' },
  keyword: { color: '#569cd6' },
  function: { color: '#dcdcaa' },
  'class-name': { color: '#4ec9b0' },
  regex: { color: '#d16969' },
  important: { color: '#569cd6', fontWeight: 'bold' },
  variable: { color: '#9cdcfe' },
  'template-string': { color: '#ce9178' },
  'parameter': { color: '#9cdcfe' },
};

function CodeBlock({ code, language }: { code: string; language: string }) {
  const [copied, setCopied] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const canPreview = isPreviewableLanguage(language);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in non-focused context
    }
  };

  return (
    <div className="relative group my-4 rounded-md overflow-hidden bg-[#1e1e1e] border border-slate-200/80">
      <div className="flex items-center justify-between px-4 py-1.5 bg-[#2a2a2a] border-b border-white/10">
        <span className="text-xs font-mono text-slate-300 uppercase">
          {language || 'code'}
        </span>
        <div className="flex items-center gap-1.5">
          {canPreview && (
            <button
              type="button"
              onClick={() => setShowPreview((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium text-slate-200 hover:text-white bg-white/10 hover:bg-white/20 transition-colors"
            >
              {showPreview ? (
                <>
                  <Code2 className="h-3 w-3" aria-hidden="true" />
                  <span>Code</span>
                </>
              ) : (
                <>
                  <Eye className="h-3 w-3" aria-hidden="true" />
                  <span>Preview</span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            title="Copy code"
            aria-label="Copy code"
            className="inline-flex items-center justify-center h-6 w-6 rounded text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
      {showPreview && canPreview ? (
        <div className="bg-white">
          <iframe
            sandbox=""
            srcDoc={buildPreviewSrcDoc(code, language)}
            title="Code preview"
            className="w-full min-h-[260px] border-0 bg-white"
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <SyntaxHighlighter
            style={VSCODE_DARK_PLUS}
            language={language || 'text'}
            PreTag="div"
            customStyle={{
              margin: 0,
              padding: '1rem',
              background: 'transparent',
              fontSize: '13px',
              lineHeight: '1.5',
            }}
          >
            {code}
          </SyntaxHighlighter>
        </div>
      )}
    </div>
  );
}

const MARKDOWN_COMPONENTS: Components = {
  pre({ children }) {
    return <>{children}</>;
  },
  code({ className, children, ...props }) {
    const match = /language-([\w-]+)/.exec(className || '');
    const rawText = String(children).replace(/\n$/, '');
    const isBlock = Boolean(match) || rawText.includes('\n');

    if (isBlock) {
      return <CodeBlock language={match?.[1] ?? 'text'} code={rawText} />;
    }

    return (
      <code
        className="bg-slate-100 text-slate-800 px-1.5 py-0.5 rounded-md font-mono text-[13px]"
        {...props}
      >
        {children}
      </code>
    );
  },
  h1({ children }) {
    return (
      <h1 className="text-xl font-bold text-slate-900 mt-5 mb-2.5 leading-snug">
        {children}
      </h1>
    );
  },
  h2({ children }) {
    return (
      <h2 className="text-lg font-semibold text-slate-900 mt-5 mb-2 leading-snug">
        {children}
      </h2>
    );
  },
  h3({ children }) {
    return (
      <h3 className="text-base font-semibold text-slate-900 mt-4 mb-2 leading-snug">
        {children}
      </h3>
    );
  },
  h4({ children }) {
    return (
      <h4 className="text-sm font-semibold text-slate-900 mt-3.5 mb-1.5 leading-snug">
        {children}
      </h4>
    );
  },
  p({ children }) {
    return <p className="my-2.5 leading-relaxed text-slate-800 first:mt-0 last:mb-0">{children}</p>;
  },
  ul({ children }) {
    return <ul className="my-2.5 pl-6 list-disc space-y-1.5 text-slate-800">{children}</ul>;
  },
  ol({ children }) {
    return <ol className="my-2.5 pl-6 list-decimal space-y-1.5 text-slate-800">{children}</ol>;
  },
  li({ children }) {
    return <li className="leading-relaxed pl-0.5">{children}</li>;
  },
  strong({ children }) {
    return <strong className="font-semibold text-slate-900">{children}</strong>;
  },
  em({ children }) {
    return <em className="italic text-slate-800">{children}</em>;
  },
  blockquote({ children }) {
    return (
      <blockquote className="my-3 pl-4 border-l-2 border-violet-300 text-slate-600 italic">
        {children}
      </blockquote>
    );
  },
  hr() {
    return <hr className="my-5 border-slate-200" />;
  },
  a({ href, children }) {
    if (!href || !isSafeHttpUrl(href)) {
      return <span>{children}</span>;
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-violet-700 underline underline-offset-2 hover:text-violet-900"
      >
        {children}
      </a>
    );
  },
  img({ src, alt }) {
    if (!src || !isSafeMediaUrl(src)) {
      return null;
    }
    return (
      <figure className="my-3">
        <a
          href={isSafeHttpUrl(src) || src.startsWith('/api/media/') ? src : undefined}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block max-w-full"
        >
          <img
            src={src}
            alt={alt || 'Generated or linked image'}
            loading="lazy"
            className="max-h-96 max-w-full rounded-xl border border-slate-200 bg-white object-contain shadow-xs"
          />
        </a>
        {alt && (
          <figcaption className="mt-1 text-xs text-slate-500">{alt}</figcaption>
        )}
      </figure>
    );
  },
  table({ children }) {
    return (
      <div className="my-3 overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full border-collapse text-left text-sm">
          {children}
        </table>
      </div>
    );
  },
  thead({ children }) {
    return <thead className="bg-slate-100/80 border-b border-slate-200">{children}</thead>;
  },
  th({ children }) {
    return (
      <th className="px-3.5 py-2 font-semibold text-slate-900 whitespace-nowrap">
        {children}
      </th>
    );
  },
  td({ children }) {
    return (
      <td className="px-3.5 py-2 border-t border-slate-100 text-slate-700 align-top">
        {children}
      </td>
    );
  },
};

function FormattedContent({ content }: { content: string }) {
  return (
    <div className="text-[15px] leading-relaxed text-slate-800 break-words">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
        {content}
      </ReactMarkdown>
    </div>
  );
}

function MediaItemCard({ item }: { item: MessageMediaItem }) {
  const safeUrl = item.url && isSafeMediaUrl(item.url) ? item.url : '';

  if (item.kind === 'image' && safeUrl) {
    return (
      <div className="space-y-1 max-w-sm">
        <a
          href={safeUrl.startsWith('/api/media/') || isSafeHttpUrl(safeUrl) ? safeUrl : undefined}
          target="_blank"
          rel="noopener noreferrer"
          className="block overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
        >
          <img
            src={safeUrl}
            alt={item.name}
            loading="lazy"
            className="max-h-64 w-auto max-w-full object-contain"
          />
        </a>
        <div className="text-[11px] text-slate-500 truncate max-w-[260px]">
          {item.name}
        </div>
      </div>
    );
  }

  if (item.kind === 'audio' && safeUrl) {
    return (
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-xs space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
          <span className="truncate font-medium">{item.name}</span>
          <a
            href={safeUrl}
            download={item.name}
            className="inline-flex items-center gap-1 text-violet-700 hover:underline shrink-0"
          >
            <Download className="w-3 h-3" aria-hidden="true" />
            <span>Unduh</span>
          </a>
        </div>
        <audio controls preload="metadata" src={safeUrl} className="w-full h-9" />
      </div>
    );
  }

  if (item.kind === 'video' && safeUrl) {
    return (
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <video controls preload="metadata" src={safeUrl} className="w-full max-h-72 bg-black" />
        <div className="px-3 py-1.5 text-[11px] text-slate-500 flex items-center justify-between gap-2">
          <span className="truncate">{item.name}</span>
          <a
            href={safeUrl}
            download={item.name}
            className="inline-flex items-center gap-1 text-violet-700 hover:underline shrink-0"
          >
            <Download className="w-3 h-3" aria-hidden="true" />
            <span>Unduh</span>
          </a>
        </div>
      </div>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-700 bg-slate-100 border border-slate-200 rounded-md">
      <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
      <span className="truncate max-w-[220px]">{item.name}</span>
      <span className="text-slate-400">· {item.kind}</span>
      {safeUrl && (
        <a
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-violet-700 hover:underline ml-1"
        >
          Buka
        </a>
      )}
    </span>
  );
}

export function MessageView({
  messages,
  streamingLabel = 'Thinking...',
  isStreaming = false,
  showModelLabel = false,
  defaultExpandThinking = false,
}: {
  messages: ChatMessageRecord[];
  streamingLabel?: string;
  isStreaming?: boolean;
  showModelLabel?: boolean;
  defaultExpandThinking?: boolean;
}) {
  const [expandedThinking, setExpandedThinking] = useState<Record<string, boolean>>({});
  const [ttsLoading, setTtsLoading] = useState<Record<string, boolean>>({});
  const [ttsAudioMap, setTtsAudioMap] = useState<Record<string, MessageMediaItem>>({});
  const [ttsErrorMap, setTtsErrorMap] = useState<Record<string, string>>({});

  const handleListen = async (msg: ChatMessageRecord) => {
    if (!msg.content || ttsLoading[msg.id]) return;
    setTtsLoading((prev) => ({ ...prev, [msg.id]: true }));
    setTtsErrorMap((prev) => {
      const next = { ...prev };
      delete next[msg.id];
      return next;
    });
    try {
      const isPersistedId =
        !msg.id.startsWith('temp-') &&
        !msg.id.startsWith('cmp-') &&
        msg.id.length > 10;
      const media = await generateTtsAudio(
        msg.content,
        isPersistedId ? msg.id : undefined,
      );
      setTtsAudioMap((prev) => ({ ...prev, [msg.id]: media }));
    } catch (err) {
      setTtsErrorMap((prev) => ({
        ...prev,
        [msg.id]:
          err instanceof Error ? err.message : 'Gagal membuat audio suara.',
      }));
    } finally {
      setTtsLoading((prev) => ({ ...prev, [msg.id]: false }));
    }
  };

  return (
    <div className="divide-y divide-slate-100/80">
      {messages.map((msg) => {
        const isUser = msg.role === 'user';
        const showThinking =
          expandedThinking[msg.id] !== undefined
            ? expandedThinking[msg.id]
            : defaultExpandThinking;

        return (
          <div
            key={msg.id}
            className={`py-6 px-4 sm:px-6 w-full ${isUser ? 'bg-white' : 'bg-slate-50/70'}`}
          >
            <div className="max-w-4xl mx-auto flex gap-4 sm:gap-6 w-full">
              <div
                className={`w-8 h-8 rounded-md shrink-0 flex items-center justify-center font-bold text-xs select-none ${
                  isUser
                    ? 'bg-violet-600 text-white'
                    : 'bg-white border border-slate-200 text-slate-800'
                }`}
              >
                {isUser ? 'U' : 'AI'}
              </div>

              <div className="flex-1 min-w-0 space-y-2">
                {showModelLabel && !isUser && msg.modelName && (
                  <div className="text-xs font-medium text-slate-500">
                    {msg.modelName}
                  </div>
                )}

                {msg.attachments && msg.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-3">
                    {msg.attachments.map((att, idx) => (
                      <MediaItemCard key={`${att.name}-${idx}`} item={att} />
                    ))}
                  </div>
                )}

                {msg.thinkingSummary && (
                  <div className="border border-violet-200/80 bg-white rounded-lg overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedThinking((prev) => ({
                          ...prev,
                          [msg.id]: !showThinking,
                        }))
                      }
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 text-xs font-semibold text-violet-700 bg-violet-50/50 hover:bg-violet-50 transition-colors"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {showThinking ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                        <span>Thinking Process (Chain-of-Thought)</span>
                      </span>
                      <span className="text-[11px] font-normal text-violet-600/80">
                        {showThinking ? 'Hide' : 'Show'}
                      </span>
                    </button>
                    {showThinking && (
                      <div className="px-3.5 py-2.5 border-t border-violet-100 text-xs leading-relaxed text-slate-600 whitespace-pre-wrap font-mono bg-slate-50/40">
                        {msg.thinkingSummary}
                      </div>
                    )}
                  </div>
                )}

                {msg.content ? (
                  <FormattedContent content={msg.content} />
                ) : (
                  isStreaming && (
                    <p className="text-sm text-slate-400 animate-pulse">
                      {streamingLabel}
                    </p>
                  )
                )}

                {msg.media && msg.media.length > 0 && (
                  <div className="flex flex-wrap gap-3 pt-1">
                    {msg.media.map((item, idx) => (
                      <MediaItemCard key={`${item.id ?? item.name}-${idx}`} item={item} />
                    ))}
                  </div>
                )}

                {ttsAudioMap[msg.id] &&
                  !(msg.media ?? []).some((m) => m.id === ttsAudioMap[msg.id].id) && (
                    <div className="pt-1">
                      <MediaItemCard item={ttsAudioMap[msg.id]} />
                    </div>
                  )}

                {!isUser && msg.content && !isStreaming && (
                  <div className="pt-1 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleListen(msg)}
                      disabled={ttsLoading[msg.id]}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:text-violet-700 hover:border-violet-200 hover:bg-violet-50/60 rounded-md transition-colors disabled:opacity-60"
                    >
                      {ttsLoading[msg.id] ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {ttsLoading[msg.id] ? 'Membuat audio...' : 'Dengarkan'}
                      </span>
                    </button>
                    {ttsErrorMap[msg.id] && (
                      <span className="text-xs text-red-600">
                        {ttsErrorMap[msg.id]}
                      </span>
                    )}
                  </div>
                )}

                {msg.citations && msg.citations.length > 0 && (
                  <div className="pt-2 border-t border-slate-200/80 space-y-1">
                    <div className="text-xs font-semibold text-slate-500">
                      Sources
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      {msg.citations
                        .filter((c) => isSafeHttpUrl(c.url))
                        .map((cite, idx) => (
                          <a
                            key={`${cite.url}-${idx}`}
                            href={cite.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-violet-700 hover:underline max-w-xs truncate"
                          >
                            <span className="truncate">
                              {cite.title || cite.url}
                            </span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
