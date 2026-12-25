import {
  CodeXml,
  Image as ImageIcon,
  Mic,
  Paperclip,
  Search,
  Send,
  Video,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { ChatAttachment } from '../../shared/types.ts';

interface ChatComposerProps {
  placeholder: string;
  disabled?: boolean;
  isStreaming?: boolean;
  onSend: (payload: {
    prompt: string;
    attachments: ChatAttachment[];
    codeMode: boolean;
    searchEnabled: boolean;
  }) => void;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function inferAttachmentKind(
  file: File,
  fallbackKind?: ChatAttachment['kind'],
): ChatAttachment['kind'] {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  return fallbackKind ?? 'document';
}

export function ChatComposer({
  placeholder,
  disabled = false,
  isStreaming = false,
  onSend,
}: ChatComposerProps) {
  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [codeMode, setCodeMode] = useState(false);
  const [searchEnabled, setSearchEnabled] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const handleFilesSelected = async (
    files: FileList | null,
    forcedKind?: ChatAttachment['kind'],
  ) => {
    if (!files || files.length === 0) return;
    setUploadError(null);
    const next: ChatAttachment[] = [];
    for (const file of Array.from(files).slice(0, 4)) {
      if (file.size > 10 * 1024 * 1024) {
        setUploadError(`"${file.name}" exceeds the 10 MB upload limit.`);
        continue;
      }
      try {
        const dataBase64 = await readFileAsBase64(file);
        next.push({
          id: crypto.randomUUID(),
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          kind: inferAttachmentKind(file, forcedKind),
          sizeBytes: file.size,
          dataBase64,
        });
      } catch {
        setUploadError(`Failed to read "${file.name}".`);
      }
    }
    if (next.length > 0) {
      setAttachments((prev) => [...prev, ...next].slice(0, 4));
    }
  };

  const handleSubmit = () => {
    if (disabled || isStreaming) return;
    const trimmed = prompt.trim();
    if (!trimmed && attachments.length === 0) return;
    onSend({
      prompt: trimmed,
      attachments,
      codeMode,
      searchEnabled,
    });
    setPrompt('');
    setAttachments([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const canSend =
    !disabled && !isStreaming && (prompt.trim().length > 0 || attachments.length > 0);

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-3">
      {uploadError && (
        <div className="mb-2 px-3 py-1.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
          {uploadError}
        </div>
      )}

      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="inline-flex items-center gap-2 px-2 py-1 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              {att.kind === 'image' && (
                <img
                  src={`data:${att.mimeType};base64,${att.dataBase64}`}
                  alt={att.name}
                  className="w-6 h-6 rounded object-cover border border-slate-200 shrink-0"
                />
              )}
              <span className="max-w-[180px] truncate">{att.name}</span>
              <span className="text-slate-400">({att.kind})</span>
              <button
                type="button"
                aria-label={`Remove ${att.name}`}
                onClick={() =>
                  setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                }
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap sm:flex-nowrap items-end gap-2 bg-white border border-slate-200 rounded-2xl px-3 py-2 shadow-xs focus-within:border-violet-400 focus-within:ring-2 focus-within:ring-violet-100 transition-all">
        {/* Hidden file inputs */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleFilesSelected(e.target.files, 'document');
            e.target.value = '';
          }}
        />
        <input
          ref={imageInputRef}
          type="file"
          multiple
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void handleFilesSelected(e.target.files, 'image');
            e.target.value = '';
          }}
        />
        <input
          ref={videoInputRef}
          type="file"
          multiple
          accept="video/*"
          className="hidden"
          onChange={(e) => {
            void handleFilesSelected(e.target.files, 'video');
            e.target.value = '';
          }}
        />
        <input
          ref={audioInputRef}
          type="file"
          multiple
          accept="audio/*"
          className="hidden"
          onChange={(e) => {
            void handleFilesSelected(e.target.files, 'audio');
            e.target.value = '';
          }}
        />

        {/* 6 Multimodal & Mode Toolbar Buttons */}
        <div className="flex items-center gap-0.5 pb-0.5 shrink-0">
          <button
            type="button"
            title="Attach file"
            aria-label="Attach file"
            onClick={() => fileInputRef.current?.click()}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <Paperclip className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Attach image"
            aria-label="Attach image"
            onClick={() => imageInputRef.current?.click()}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <ImageIcon className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Toggle Code Mode"
            aria-label="Toggle Code Mode"
            aria-pressed={codeMode}
            onClick={() => setCodeMode((prev) => !prev)}
            className={`p-2 rounded-lg transition-colors ${
              codeMode
                ? 'text-violet-700 bg-violet-100'
                : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <CodeXml className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Toggle Web Search Grounding"
            aria-label="Toggle Web Search Grounding"
            aria-pressed={searchEnabled}
            onClick={() => setSearchEnabled((prev) => !prev)}
            className={`p-2 rounded-lg transition-colors ${
              searchEnabled
                ? 'text-violet-700 bg-violet-100'
                : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Attach video"
            aria-label="Attach video"
            onClick={() => videoInputRef.current?.click()}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <Video className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Attach audio"
            aria-label="Attach audio"
            onClick={() => audioInputRef.current?.click()}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <Mic className="w-4 h-4" />
          </button>
        </div>

        <textarea
          ref={textareaRef}
          rows={1}
          value={prompt}
          placeholder={placeholder}
          aria-label={placeholder}
          disabled={disabled}
          onChange={(e) => {
            setPrompt(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = `${Math.min(e.target.scrollHeight, 180)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSubmit();
            }
          }}
          className="flex-1 min-w-[160px] min-h-[40px] max-h-[180px] resize-none bg-transparent px-2 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none overflow-y-auto"
        />

        <button
          type="button"
          aria-label="Send message"
          disabled={!canSend}
          onClick={handleSubmit}
          className="h-9 w-9 shrink-0 rounded-xl flex items-center justify-center bg-violet-600 text-white hover:bg-violet-700 disabled:bg-violet-300 disabled:cursor-not-allowed transition-colors"
        >
          <Send className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {(codeMode || searchEnabled) && (
        <div className="mt-1.5 px-2 flex items-center gap-3 text-xs text-slate-500">
          {codeMode && <span>Code Mode active</span>}
          {codeMode && searchEnabled && <span aria-hidden="true">·</span>}
          {searchEnabled && <span>Google Search grounding active</span>}
        </div>
      )}
    </div>
  );
}
