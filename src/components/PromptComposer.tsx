import { useRef, useState, useEffect } from 'react';
import {
  Plus,
  Image as ImageIcon,
  Film,
  FileText,
  X,
  ArrowUp,
  Loader2,
  Settings,
  Sparkles,
  Wand2,
  Lightbulb,
  Bot,
  RotateCcw,
  Check,
  ShieldCheck,
  ClipboardPaste,
} from 'lucide-react';
import type {
  GeminiIdeaSuggestion,
  GeminiModelId,
  GeminiThinkingDepth,
  UploadedAttachment,
} from '../types';
import { safeReadJson } from '../utils/http';

interface PromptComposerProps {
  prompt: string;
  onPromptChange: (value: string) => void;
  attachments: UploadedAttachment[];
  onAddAttachments: (files: FileList | File[]) => Promise<void>;
  onRemoveAttachment: (id: string) => void;
  onSubmit: () => void;
  isGenerating: boolean;
  isUploading: boolean;
  hasExistingSite: boolean;
  currentHtml?: string;
  fullDomain: string;
  onOpenSettings: () => void;
  connectedAccountsCount?: number;
  geminiModel: GeminiModelId;
  onGeminiModelChange: (model: GeminiModelId) => void;
  thinkingDepth: GeminiThinkingDepth;
  onThinkingDepthChange: (depth: GeminiThinkingDepth) => void;
  enableSiteGeminiAi: boolean;
  onEnableSiteGeminiAiChange: (enabled: boolean) => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function PromptComposer({
  prompt,
  onPromptChange,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
  onSubmit,
  isGenerating,
  isUploading,
  hasExistingSite,
  currentHtml,
  fullDomain,
  onOpenSettings,
  connectedAccountsCount = 0,
  geminiModel,
  onGeminiModelChange,
  thinkingDepth,
  onThinkingDepthChange,
  enableSiteGeminiAi,
  onEnableSiteGeminiAiChange,
}: PromptComposerProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [geminiMenuOpen, setGeminiMenuOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isDraggingPlus, setIsDraggingPlus] = useState(false);
  const [isDraggingPaste, setIsDraggingPaste] = useState(false);

  const [geminiBusy, setGeminiBusy] = useState<'enhance' | 'ideas' | null>(null);
  const [geminiError, setGeminiError] = useState<string | null>(null);
  const [geminiRetryable, setGeminiRetryable] = useState(false);
  const [undoPrompt, setUndoPrompt] = useState<string | null>(null);
  const [geminiIdeas, setGeminiIdeas] = useState<GeminiIdeaSuggestion[]>([]);

  const [pastePanelOpen, setPastePanelOpen] = useState(false);
  const [pasteFilename, setPasteFilename] = useState('pasted-file.txt');
  const [pasteContent, setPasteContent] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [isReadingClipboard, setIsReadingClipboard] = useState(false);

  const menuContainerRef = useRef<HTMLDivElement>(null);
  const geminiContainerRef = useRef<HTMLDivElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pasteTextareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
      if (
        geminiContainerRef.current &&
        !geminiContainerRef.current.contains(event.target as Node)
      ) {
        setGeminiMenuOpen(false);
      }
    }
    if (menuOpen || geminiMenuOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [menuOpen, geminiMenuOpen]);

  const handleFilePick = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = event.target.files;
    if (files && files.length > 0) {
      setMenuOpen(false);
      await onAddAttachments(files);
    }
    event.target.value = '';
  };

  const handleDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    setIsDraggingPlus(false);
    setIsDraggingPaste(false);
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      setMenuOpen(false);
      await onAddAttachments(event.dataTransfer.files);
    }
  };

  const handlePlusDrop = async (event: React.DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    setIsDraggingPlus(false);
    setMenuOpen(false);
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      await onAddAttachments(event.dataTransfer.files);
      return;
    }
    const droppedText = event.dataTransfer.getData('text/plain');
    if (droppedText.trim()) {
      setPasteContent(droppedText);
      setPasteFilename(inferFilenameFromContent(droppedText));
      setPastePanelOpen(true);
    }
  };

  const handlePastePanelDrop = async (
    event: React.DragEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    setIsDraggingPaste(false);
    setPasteError(null);
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      await onAddAttachments(event.dataTransfer.files);
      setPastePanelOpen(false);
      return;
    }
    const droppedText = event.dataTransfer.getData('text/plain');
    if (droppedText.trim()) {
      setPasteContent(droppedText);
      setPasteFilename(inferFilenameFromContent(droppedText));
    }
  };

  const extractFilesFromClipboardData = (data: DataTransfer | null): File[] => {
    if (!data) return [];
    const collected: File[] = [];
    if (data.files && data.files.length > 0) {
      for (const file of Array.from(data.files)) {
        collected.push(file);
      }
    } else if (data.items && data.items.length > 0) {
      for (const item of Array.from(data.items)) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) collected.push(f);
        }
      }
    }
    return collected;
  };

  const handleTextareaPaste = async (
    event: React.ClipboardEvent<HTMLTextAreaElement>
  ) => {
    const pastedFiles = extractFilesFromClipboardData(event.clipboardData);
    if (pastedFiles.length > 0) {
      event.preventDefault();
      await onAddAttachments(pastedFiles);
    }
  };

  const handlePasteZonePaste = async (
    event: React.ClipboardEvent<HTMLTextAreaElement>
  ) => {
    const pastedFiles = extractFilesFromClipboardData(event.clipboardData);
    if (pastedFiles.length > 0) {
      event.preventDefault();
      setPasteError(null);
      await onAddAttachments(pastedFiles);
      setPastePanelOpen(false);
    }
  };

  const inferFilenameFromContent = (text: string): string => {
    const trimmed = text.trim();
    if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html')) {
      return 'pasted-page.html';
    }
    if (trimmed.startsWith('<svg')) {
      return 'pasted-graphic.svg';
    }
    if (
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']'))
    ) {
      try {
        JSON.parse(trimmed);
        return 'pasted-data.json';
      } catch {
        // Not valid JSON
      }
    }
    if (/^#\s+/m.test(trimmed)) {
      return 'pasted-notes.md';
    }
    return 'pasted-file.txt';
  };

  const handleOpenPasteOption = async () => {
    setMenuOpen(false);
    setPasteError(null);

    if (navigator.clipboard && 'read' in navigator.clipboard) {
      setIsReadingClipboard(true);
      try {
        const items = await navigator.clipboard.read();
        const filesToUpload: File[] = [];
        let foundText = '';

        for (const item of items) {
          const fileMime = item.types.find(
            (t) =>
              t.startsWith('image/') ||
              t.startsWith('video/') ||
              t === 'application/pdf'
          );
          if (fileMime) {
            const blob = await item.getType(fileMime);
            const ext = fileMime.split('/')[1]?.split(';')[0] || 'bin';
            const cleanExt = ext === 'jpeg' ? 'jpg' : ext;
            filesToUpload.push(
              new File([blob], `pasted-${Date.now()}.${cleanExt}`, {
                type: fileMime,
              })
            );
          } else if (!foundText && item.types.includes('text/plain')) {
            const textBlob = await item.getType('text/plain');
            foundText = await textBlob.text();
          }
        }

        if (filesToUpload.length > 0) {
          await onAddAttachments(filesToUpload);
          setIsReadingClipboard(false);
          return;
        }

        if (foundText.trim()) {
          setPasteContent(foundText);
          setPasteFilename(inferFilenameFromContent(foundText));
        }
      } catch {
        // Clipboard read permission denied or unsupported in iframe; open inline paste zone cleanly
      } finally {
        setIsReadingClipboard(false);
      }
    }

    setPastePanelOpen(true);
    setTimeout(() => {
      pasteTextareaRef.current?.focus();
    }, 30);
  };

  const handleAttachPastedTextFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteContent.trim()) {
      setPasteError('Paste a file (Ctrl+V) or paste file text first.');
      return;
    }
    const cleanName =
      pasteFilename
        .trim()
        .replace(/[^a-zA-Z0-9._-]/g, '_') || 'pasted-file.txt';
    const ext = cleanName.split('.').pop()?.toLowerCase() || 'txt';
    const mimeMap: Record<string, string> = {
      txt: 'text/plain',
      md: 'text/markdown',
      csv: 'text/csv',
      json: 'application/json',
      html: 'text/html',
      htm: 'text/html',
      css: 'text/css',
      js: 'application/javascript',
      svg: 'image/svg+xml',
      xml: 'application/xml',
    };
    const mimeType = mimeMap[ext] || 'text/plain';
    const file = new File([pasteContent], cleanName, { type: mimeType });
    setPasteError(null);
    await onAddAttachments([file]);
    setPasteContent('');
    setPastePanelOpen(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      if (!isGenerating && !isUploading && !geminiBusy) {
        onSubmit();
      }
    }
  };

  const handleGeminiEnhance = async (overrideModel?: GeminiModelId) => {
    if (geminiBusy || isGenerating) return;
    setGeminiBusy('enhance');
    setGeminiError(null);
    setGeminiRetryable(false);
    const previousText = prompt;
    const modelToUse = overrideModel ?? geminiModel;
    try {
      const res = await fetch('/api/gemini/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'enhance',
          prompt,
          fullDomain,
          currentHtml,
          attachmentNames: attachments.map((a) => a.name),
          geminiModel: modelToUse,
        }),
      });
      const data = await safeReadJson<{
        enhancedPrompt?: string;
        error?: string;
        retryable?: boolean;
      }>(res);
      if (!res.ok || !data.enhancedPrompt) {
        if (data.retryable || res.status === 503 || res.status === 429) {
          setGeminiRetryable(true);
        }
        throw new Error(data.error || 'Gemini prompt enhancement failed.');
      }
      setUndoPrompt(previousText);
      onPromptChange(data.enhancedPrompt);
      setGeminiMenuOpen(false);
    } catch (err) {
      setGeminiError(
        err instanceof Error ? err.message : 'Unable to enhance prompt.'
      );
    } finally {
      setGeminiBusy(null);
    }
  };

  const handleGeminiIdeas = async (overrideModel?: GeminiModelId) => {
    if (geminiBusy || isGenerating) return;
    setGeminiBusy('ideas');
    setGeminiError(null);
    setGeminiRetryable(false);
    const modelToUse = overrideModel ?? geminiModel;
    try {
      const res = await fetch('/api/gemini/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'ideas',
          prompt,
          fullDomain,
          currentHtml,
          attachmentNames: attachments.map((a) => a.name),
          geminiModel: modelToUse,
        }),
      });
      const data = await safeReadJson<{
        ideas?: GeminiIdeaSuggestion[];
        error?: string;
        retryable?: boolean;
      }>(res);
      if (!res.ok || !data.ideas) {
        if (data.retryable || res.status === 503 || res.status === 429) {
          setGeminiRetryable(true);
        }
        throw new Error(data.error || 'Failed to generate ideas.');
      }
      setGeminiIdeas(data.ideas);
      setGeminiMenuOpen(false);
    } catch (err) {
      setGeminiError(
        err instanceof Error ? err.message : 'Unable to fetch Gemini ideas.'
      );
    } finally {
      setGeminiBusy(null);
    }
  };

  const canSubmit =
    !isGenerating &&
    !isUploading &&
    !geminiBusy &&
    (prompt.trim().length > 0 || attachments.length > 0);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDragging(false);
        }
      }}
      onDrop={handleDrop}
      className={`relative rounded-xl border bg-white transition-colors ${
        isDragging
          ? 'border-blue-600 ring-2 ring-blue-600/15 bg-blue-50/30'
          : 'border-slate-200 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/10'
      }`}
    >
      {/* Hidden dedicated upload inputs */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFilePick}
        className="hidden"
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        multiple
        onChange={handleFilePick}
        className="hidden"
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.txt,.md,.markdown,.csv,.json,.html,.htm,.css,.js,.ts,.xml,.svg"
        multiple
        onChange={handleFilePick}
        className="hidden"
      />

      {/* Uploaded attachments strip */}
      {attachments.length > 0 && (
        <div className="px-3.5 pt-3 pb-1 flex flex-wrap gap-2">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="group relative flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 pr-2 pl-1.5 py-1.5 max-w-[210px]"
            >
              {att.kind === 'image' ? (
                <img
                  src={att.url}
                  alt={att.name}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded object-cover shrink-0 bg-slate-200"
                />
              ) : att.kind === 'video' ? (
                <div className="w-8 h-8 rounded bg-slate-900 text-white flex items-center justify-center shrink-0">
                  <Film className="w-4 h-4" aria-hidden="true" />
                </div>
              ) : (
                <div className="w-8 h-8 rounded bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" aria-hidden="true" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-900 truncate">
                  {att.name}
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {att.kind} · {formatFileSize(att.size)}
                </p>
              </div>

              <button
                type="button"
                onClick={() => onRemoveAttachment(att.id)}
                aria-label={`Remove ${att.name}`}
                className="p-1 text-slate-400 hover:text-slate-900 rounded transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Gemini Ideas Tray inside Prompt Box */}
      {geminiIdeas.length > 0 && (
        <div className="mx-3 mt-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-700 flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 text-blue-600" aria-hidden="true" />
              <span>Gemini ideas for {fullDomain}</span>
            </span>
            <button
              type="button"
              onClick={() => setGeminiIdeas([])}
              aria-label="Dismiss Gemini ideas"
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {geminiIdeas.map((idea, idx) => (
              <button
                key={`${idea.label}-${idx}`}
                type="button"
                onClick={() => {
                  setUndoPrompt(prompt);
                  onPromptChange(idea.prompt);
                  setGeminiIdeas([]);
                }}
                className="text-left px-2.5 py-2 rounded-md border border-slate-200 bg-white hover:border-blue-600 transition-colors cursor-pointer"
              >
                <div className="text-xs font-medium text-slate-900">
                  {idea.label}
                </div>
                <div className="text-[11px] text-slate-600 line-clamp-2 mt-0.5">
                  {idea.prompt}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Active Gemini status / undo / error strip */}
      {(enableSiteGeminiAi || undoPrompt !== null || geminiError) && (
        <div className="px-3.5 pt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            {enableSiteGeminiAi && (
              <button
                type="button"
                onClick={() => onEnableSiteGeminiAiChange(false)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 font-medium cursor-pointer"
                title="Click to disable on-site Gemini AI assistant"
              >
                <Bot className="w-3 h-3" aria-hidden="true" />
                <span>Gemini AI assistant included on site</span>
                <X className="w-3 h-3 ml-0.5" />
              </button>
            )}

            {undoPrompt !== null && (
              <button
                type="button"
                onClick={() => {
                  onPromptChange(undoPrompt);
                  setUndoPrompt(null);
                }}
                className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-950 font-medium cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Undo Gemini edit</span>
              </button>
            )}
          </div>

          {geminiError && (
            <div className="flex flex-wrap items-center gap-2 text-red-600 font-medium">
              <span>{geminiError}</span>
              {geminiRetryable && geminiModel !== 'gemini-3.1-flash-lite' && (
                <button
                  type="button"
                  onClick={() => {
                    onGeminiModelChange('gemini-3.1-flash-lite');
                    handleGeminiEnhance('gemini-3.1-flash-lite');
                  }}
                  className="text-blue-700 hover:underline font-medium cursor-pointer"
                >
                  Use 3.1 Flash Lite
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Inline Paste & Drag-Drop File Panel */}
      {pastePanelOpen && (
        <form
          onSubmit={handleAttachPastedTextFile}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDraggingPaste(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setIsDraggingPaste(false);
            }
          }}
          onDrop={handlePastePanelDrop}
          className={`mx-3 mt-3 rounded-lg border-2 border-dashed p-2.5 space-y-2 transition-colors ${
            isDraggingPaste
              ? 'border-blue-600 bg-blue-100/60'
              : 'border-blue-200 bg-blue-50/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-900 flex items-center gap-1.5">
              <ClipboardPaste className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
              <span>
                {isDraggingPaste
                  ? 'Drop file here to attach'
                  : 'Drag & Drop or Paste File'}
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                setPastePanelOpen(false);
                setPasteError(null);
              }}
              aria-label="Close paste file panel"
              className="text-slate-400 hover:text-slate-800 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <textarea
            ref={pasteTextareaRef}
            value={pasteContent}
            onChange={(e) => {
              const next = e.target.value;
              setPasteContent(next);
              if (next.trim() && pasteFilename === 'pasted-file.txt') {
                setPasteFilename(inferFilenameFromContent(next));
              }
            }}
            onPaste={handlePasteZonePaste}
            rows={3}
            placeholder="Drag & drop a file here (or onto +), press Ctrl+V to paste a file/photo, or paste text/CSV/JSON..."
            className="w-full resize-none rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
          />

          <div className="flex items-center justify-between gap-2">
            <input
              type="text"
              value={pasteFilename}
              onChange={(e) => setPasteFilename(e.target.value)}
              aria-label="Pasted filename"
              placeholder="filename.txt"
              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
            />
            <button
              type="submit"
              disabled={isUploading || !pasteContent.trim()}
              className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              Attach File
            </button>
          </div>

          {pasteError && (
            <p className="text-[11px] text-red-600">{pasteError}</p>
          )}
        </form>
      )}

      {/* Textarea */}
      <textarea
        value={prompt}
        onChange={(e) => onPromptChange(e.target.value)}
        onKeyDown={handleKeyDown}
        onPaste={handleTextareaPaste}
        rows={4}
        placeholder={
          hasExistingSite
            ? `Describe edits for ${fullDomain}, paste or use + for files & media...`
            : `Describe your website for ${fullDomain}, paste (Ctrl+V) or use + to attach files & media...`
        }
        className="w-full resize-none bg-transparent px-4 pt-3 pb-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none leading-relaxed"
      />

      {/* Bottom Action Bar inside Prompt Box */}
      <div className="px-3 pb-3 pt-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {/* + Upload & Drop Button & Popover */}
          <div className="relative" ref={menuContainerRef}>
            <button
              type="button"
              onClick={() => {
                setGeminiMenuOpen(false);
                setMenuOpen((prev) => !prev);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDraggingPlus(true);
              }}
              onDragLeave={() => setIsDraggingPlus(false)}
              onDrop={handlePlusDrop}
              aria-expanded={menuOpen}
              aria-label="Add, paste, or drop file, photo, or video"
              title="Click to upload or paste, or drag and drop a file onto +"
              className={`inline-flex items-center justify-center w-9 h-9 rounded-lg border transition-all cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                isDraggingPlus
                  ? 'border-blue-600 bg-blue-600 text-white ring-2 ring-blue-600/25 scale-105'
                  : menuOpen || pastePanelOpen
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : isDragging
                      ? 'border-blue-500 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-950'
              }`}
            >
              {isUploading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Upload options"
                className="absolute bottom-11 left-0 z-30 w-60 rounded-xl border border-slate-200 bg-white shadow-lg p-1.5"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => photoInputRef.current?.click()}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                    <ImageIcon className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-sm font-medium text-slate-900">
                      Upload Photo
                    </div>
                    <div className="text-xs text-slate-500">
                      PNG, JPG, WebP, GIF
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => videoInputRef.current?.click()}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                    <Film className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-sm font-medium text-slate-900">
                      Upload Video
                    </div>
                    <div className="text-xs text-slate-500">
                      MP4, WebM, MOV
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-sm font-medium text-slate-900">
                      Upload File
                    </div>
                    <div className="text-xs text-slate-500">
                      PDF, MD, CSV, JSON, TXT
                    </div>
                  </div>
                </button>

                <div className="my-1 border-t border-slate-100" />

                <button
                  type="button"
                  role="menuitem"
                  disabled={isReadingClipboard}
                  onClick={handleOpenPasteOption}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onDrop={async (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDragging(false);
                    setMenuOpen(false);
                    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                      await onAddAttachments(e.dataTransfer.files);
                    }
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                    {isReadingClipboard ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <ClipboardPaste className="w-4 h-4" aria-hidden="true" />
                    )}
                  </div>
                  <div>
                    <div className="text-sm font-medium text-slate-900">
                      Paste or Drop File
                    </div>
                    <div className="text-xs text-slate-500">
                      Drag onto + or Ctrl+V file/text
                    </div>
                  </div>
                </button>
              </div>
            )}
          </div>

          {/* Gemini AI Button & Popover */}
          <div className="relative" ref={geminiContainerRef}>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setGeminiMenuOpen((prev) => !prev);
              }}
              aria-expanded={geminiMenuOpen}
              aria-label="Gemini AI prompt tools and model settings"
              className={`inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                geminiMenuOpen || enableSiteGeminiAi
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-950'
              }`}
            >
              {geminiBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
              )}
              <span>
                {geminiModel === 'gemini-4-hydrogen' ? '4 Hydrogen' : '3.1 Lite'}
              </span>
            </button>

            {geminiMenuOpen && (
              <div
                role="dialog"
                aria-label="Gemini AI controls"
                className="absolute bottom-11 left-0 z-30 w-72 rounded-xl border border-slate-200 bg-white shadow-xl p-2 space-y-2"
              >
                <div className="px-2 pt-1 pb-0.5 flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Gemini AI
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    {geminiModel === 'gemini-4-hydrogen' ? '4 Hydrogen' : '3.1 Lite'}
                  </span>
                </div>

                {/* Action 1: Enhance Prompt */}
                <button
                  type="button"
                  disabled={geminiBusy !== null || isGenerating}
                  onClick={() => handleGeminiEnhance()}
                  className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <div className="w-7 h-7 rounded-md bg-blue-50 text-blue-700 flex items-center justify-center shrink-0 mt-0.5">
                    {geminiBusy === 'enhance' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </div>
                  <div>
                    <div className="text-xs font-medium text-slate-900">
                      Enhance Prompt
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Turn brief notes into a complete studio prompt
                    </div>
                  </div>
                </button>

                {/* Action 2: Suggest Ideas */}
                <button
                  type="button"
                  disabled={geminiBusy !== null || isGenerating}
                  onClick={() => handleGeminiIdeas()}
                  className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <div className="w-7 h-7 rounded-md bg-slate-100 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                    {geminiBusy === 'ideas' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </div>
                  <div>
                    <div className="text-xs font-medium text-slate-900">
                      Suggest Website Ideas
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Get 3 concepts tailored for {fullDomain}
                    </div>
                  </div>
                </button>

                {/* Action 3: Toggle On-Site Gemini AI */}
                <button
                  type="button"
                  onClick={() => onEnableSiteGeminiAiChange(!enableSiteGeminiAi)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                    enableSiteGeminiAi
                      ? 'border-blue-200 bg-blue-50/70'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div className="w-7 h-7 rounded-md bg-slate-100 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                      <Bot className="w-3.5 h-3.5" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="text-xs font-medium text-slate-900">
                        Add Gemini AI to Site
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Embed live visitor AI chat on {fullDomain}
                      </div>
                    </div>
                  </div>
                  <div
                    className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                      enableSiteGeminiAi
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {enableSiteGeminiAi && <Check className="w-3 h-3" />}
                  </div>
                </button>

                {/* Model & Thinking Depth Controls */}
                <div className="pt-1.5 border-t border-slate-100 px-1 space-y-2">
                  <div>
                    <div className="text-[11px] font-medium text-slate-500 mb-1">
                      Model
                    </div>
                    <div className="grid grid-cols-2 gap-1 bg-slate-100 p-0.5 rounded-lg">
                      <button
                        type="button"
                        onClick={() => onGeminiModelChange('gemini-4-hydrogen')}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                          geminiModel === 'gemini-4-hydrogen'
                            ? 'bg-white text-slate-950 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        4 Hydrogen
                      </button>
                      <button
                        type="button"
                        onClick={() => onGeminiModelChange('gemini-3.1-flash-lite')}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                          geminiModel === 'gemini-3.1-flash-lite'
                            ? 'bg-white text-slate-950 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        3.1 Flash Lite
                      </button>
                    </div>
                  </div>

                  {geminiModel === 'gemini-4-hydrogen' && (
                    <div>
                      <div className="text-[11px] font-medium text-slate-500 mb-1">
                        Reasoning Depth
                      </div>
                      <div className="grid grid-cols-3 gap-1 bg-slate-100 p-0.5 rounded-lg">
                        {(
                          [
                            { id: 'LOW', label: 'Fast' },
                            { id: 'HIGH', label: 'Balanced' },
                            { id: 'XHIGH', label: 'Deep' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onThinkingDepthChange(opt.id)}
                            className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                              thinkingDepth === opt.id
                                ? 'bg-white text-slate-950 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-1.5 border-t border-slate-100 flex items-center gap-1.5 text-[11px] text-slate-500">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                    <span>AI Studio Policy Guard blocks disallowed apps</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Publishing and account settings"
            title="Connect GitHub, itch.io & Uptodown and publish"
            className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-950 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Settings className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {connectedAccountsCount > 0
                ? `Settings (${connectedAccountsCount})`
                : 'Settings'}
            </span>
          </button>

          <button
            type="button"
            disabled={!canSubmit}
            onClick={onSubmit}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 h-9 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${
              canSubmit
                ? 'bg-slate-950 text-white hover:bg-slate-800 cursor-pointer'
                : 'bg-slate-100 text-slate-400 cursor-not-allowed'
            }`}
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Building...</span>
              </>
            ) : (
              <>
                <span>{hasExistingSite ? 'Update' : 'Run'}</span>
                <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
