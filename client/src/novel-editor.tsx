// Editor rich text chapter novel: toolbar format, paste cleanup, hitung
// kata, dan preview. Isi disimpan sebagai HTML allowlist; server tetap
// menyaring ulang saat chapter disimpan (lihat server/src/novel-html.ts).
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
// Toolbar editor memakai Heroicons (Tailwind), sama seperti ikon lain.
import ArrowUturnLeftIcon from "@heroicons/react/24/outline/ArrowUturnLeftIcon";
import ArrowUturnRightIcon from "@heroicons/react/24/outline/ArrowUturnRightIcon";
import BackspaceIcon from "@heroicons/react/24/outline/BackspaceIcon";
import Bars3BottomLeftIcon from "@heroicons/react/24/outline/Bars3BottomLeftIcon";
import Bars3BottomRightIcon from "@heroicons/react/24/outline/Bars3BottomRightIcon";
import Bars3CenterLeftIcon from "@heroicons/react/24/outline/Bars3CenterLeftIcon";
import Bars4Icon from "@heroicons/react/24/outline/Bars4Icon";
import BoldIcon from "@heroicons/react/24/outline/BoldIcon";
import ChatBubbleBottomCenterTextIcon from "@heroicons/react/24/outline/ChatBubbleBottomCenterTextIcon";
import H2Icon from "@heroicons/react/24/outline/H2Icon";
import H3Icon from "@heroicons/react/24/outline/H3Icon";
import ItalicIcon from "@heroicons/react/24/outline/ItalicIcon";
import LinkIcon from "@heroicons/react/24/outline/LinkIcon";
import ListBulletIcon from "@heroicons/react/24/outline/ListBulletIcon";
import NumberedListIcon from "@heroicons/react/24/outline/NumberedListIcon";
import PhotoIcon from "@heroicons/react/24/outline/PhotoIcon";
import StrikethroughIcon from "@heroicons/react/24/outline/StrikethroughIcon";
import UnderlineIcon from "@heroicons/react/24/outline/UnderlineIcon";
import {
  countWords, escapeHtml, isHttpsImageSrc, isSafeBlobImageSrc, normalizeNovelContent,
  plainToNovelHtml, safeNovelHref, sanitizeNovelHtml,
} from "../../server/src/novel-html";

type Props = {
  value: string;
  onChange: (html: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  // Upload gambar lewat jalur upload chapter yang sama (grup uploader);
  // mengembalikan URL gambar yang boleh disisipkan.
  onUploadImage?: (file: File) => Promise<string>;
  // Mode ringkas (composer forum): toolbar inti saja (bold/italic/
  // heading/quote/list/link/image), area tulis lebih pendek.
  compact?: boolean;
  placeholder?: string;
};

const ALIGN_ICONS = {
  left: Bars3BottomLeftIcon,
  center: Bars3CenterLeftIcon,
  right: Bars3BottomRightIcon,
  justify: Bars4Icon,
};

export function NovelRichTextEditor({ value, onChange, disabled, ariaLabel = "Chapter content", onUploadImage, compact = false, placeholder = "The door creaked open…" }: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const lastEmittedRef = useRef<string | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [panel, setPanel] = useState<"link" | "image" | null>(null);
  const [linkUrl, setLinkUrl] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [imageAlt, setImageAlt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [active, setActive] = useState<Record<string, boolean>>({});
  const [stats, setStats] = useState({ words: 0, chars: 0, paragraphs: 0, empty: true });

  const refreshStats = () => {
    const el = editorRef.current;
    if (!el) return;
    const text = el.innerText.replace(/\u00a0/g, " ").trim();
    const paragraphs = el.querySelectorAll("p,h2,h3,h4,blockquote,li").length;
    setStats({
      words: countWords(text), chars: text.length,
      paragraphs: text || el.querySelector("img") ? Math.max(1, paragraphs) : 0,
      empty: !text && !el.querySelector("img"),
    });
  };
  const refreshActive = () => {
    const el = editorRef.current;
    const sel = window.getSelection();
    if (!el || !sel || !sel.rangeCount || !el.contains(sel.anchorNode)) return;
    const state = (cmd: string) => {
      try { return document.queryCommandState(cmd); } catch { return false; }
    };
    let block = "";
    try { block = String(document.queryCommandValue("formatBlock") || "").toLowerCase(); } catch { /* abaikan */ }
    setActive({
      bold: state("bold"), italic: state("italic"), underline: state("underline"),
      strikeThrough: state("strikeThrough"),
      insertUnorderedList: state("insertUnorderedList"),
      insertOrderedList: state("insertOrderedList"),
      justifyLeft: state("justifyLeft"), justifyCenter: state("justifyCenter"),
      justifyRight: state("justifyRight"), justifyFull: state("justifyFull"),
      h2: block === "h2", h3: block === "h3", blockquote: block === "blockquote",
    });
  };
  const emit = () => {
    const el = editorRef.current;
    if (!el) return;
    lastEmittedRef.current = el.innerHTML;
    onChange(el.innerHTML);
    refreshStats();
    refreshActive();
  };

  // Sinkronkan nilai dari luar (buka edit chapter lain, reset setelah
  // publish, draft teks polos lama) tanpa mengganggu kursor saat mengetik.
  useEffect(() => {
    const el = editorRef.current;
    if (!el || value === lastEmittedRef.current) return;
    const html = normalizeNovelContent(value, { allowedImageSrc: isHttpsImageSrc }) || "<p></p>";
    if (el.innerHTML !== html) el.innerHTML = html;
    lastEmittedRef.current = value;
    refreshStats();
  }, [value]);
  useEffect(() => {
    const onSelection = () => refreshActive();
    document.addEventListener("selectionchange", onSelection);
    return () => document.removeEventListener("selectionchange", onSelection);
  }, []);

  const saveSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && editorRef.current?.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
  };
  const restoreSelection = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };
  const exec = (command: string, arg?: string) => {
    if (disabled) return;
    restoreSelection();
    document.execCommand(command, false, arg);
    saveSelection();
    emit();
  };
  const toggleBlock = (tag: string) => {
    let block = "";
    try { block = String(document.queryCommandValue("formatBlock") || "").toLowerCase(); } catch { /* abaikan */ }
    exec("formatBlock", block === tag ? "p" : tag);
  };

  const insertHtml = (html: string): boolean => {
    const el = editorRef.current;
    if (!el) return false;
    restoreSelection();
    const before = el.innerHTML;
    // execCommand insertHTML bisa gagal diam-diam (seleksi basi setelah
    // file picker / fokus pindah di HP). Kalau tidak ada perubahan,
    // sisipkan langsung ke DOM di posisi kursor terakhir, atau di akhir
    // teks — gambar hasil upload tidak boleh hilang tanpa pesan.
    let ok = false;
    try { ok = document.execCommand("insertHTML", false, html); } catch { ok = false; }
    if (!ok || el.innerHTML === before) {
      const tpl = document.createElement("template");
      tpl.innerHTML = html;
      const frag = tpl.content;
      const sel = window.getSelection();
      const range = savedRangeRef.current;
      if (range && el.contains(range.startContainer)) {
        range.deleteContents();
        const last = frag.lastChild;
        range.insertNode(frag);
        if (last) {
          const after = document.createRange();
          after.setStartAfter(last);
          after.collapse(true);
          sel?.removeAllRanges();
          sel?.addRange(after);
        }
      } else {
        el.appendChild(frag);
      }
    }
    saveSelection();
    emit();
    return el.innerHTML !== before;
  };
  const insertImage = (src: string, alt: string): boolean => {
    const ok = insertHtml(`<p><img src="${escapeHtml(src).replace(/"/g, "&quot;")}" alt="${escapeHtml(alt).replace(/"/g, "&quot;")}"></p><p></p>`)
      && !!editorRef.current?.querySelector(`img[src="${CSS.escape(src)}"]`);
    if (ok) {
      setPanel(null);
      setImageUrl("");
      setImageAlt("");
      setError("");
    }
    return ok;
  };
  const uploadImage = async (file: File | undefined) => {
    if (!file) return;
    if (!onUploadImage) { setError("Image upload is not available here."); return; }
    // Sebagian file manager HP mengirim type kosong; ekstensi jadi
    // penentu cadangan (server tetap mengecek magic bytes).
    const extOk = /\.(jpe?g|png|webp|gif)$/i.test(file.name);
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type) && !extOk) {
      setError("Images must be JPG, PNG, WebP, or GIF.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const src = await onUploadImage(file);
      if (!isSafeBlobImageSrc(src) && !/^https?:\/\//.test(src)) {
        throw new Error("That image could not be added.");
      }
      if (!insertImage(src, imageAlt || file.name.replace(/\.[^.]+$/, ""))) {
        throw new Error("The image uploaded, but could not be placed in the text. Tap in the text where it should go, then upload again.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Image upload failed. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const uploadImages = async (files: FileList | null) => {
    if (!files?.length) return;
    for (const file of Array.from(files)) await uploadImage(file);
  };

  const applyLink = () => {
    const href = safeNovelHref(linkUrl);
    if (!href) {
      setError("Use an http(s) link, a mailto link, or a path on this site. Script links are not allowed.");
      return;
    }
    restoreSelection();
    const sel = window.getSelection();
    if (sel && sel.isCollapsed) {
      insertHtml(`<a href="${escapeHtml(href).replace(/"/g, "&quot;")}">${escapeHtml(href)}</a>`);
    } else {
      document.execCommand("createLink", false, href);
      saveSelection();
      emit();
    }
    setPanel(null);
    setLinkUrl("");
    setError("");
  };
  const applyImageUrl = () => {
    const src = imageUrl.trim();
    if (!isSafeBlobImageSrc(src)) {
      setError("Only images uploaded to this site can be inserted by URL. Upload the image instead; external image URLs are removed when saving.");
      return;
    }
    insertImage(src, imageAlt);
  };

  const onPaste = (e: React.ClipboardEvent) => {
    if (disabled) return;
    const image = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
    if (image) {
      e.preventDefault();
      saveSelection();
      void uploadImage(image);
      return;
    }
    const html = e.clipboardData.getData("text/html");
    const text = e.clipboardData.getData("text/plain");
    e.preventDefault();
    saveSelection();
    if (html) {
      // Paste cleanup: format dasar dipertahankan, style/script/atribut
      // dari Word, Google Docs, dan web lain dibuang.
      const clean = sanitizeNovelHtml(html);
      if (clean) { insertHtml(clean); return; }
    }
    if (text) {
      if (!/\n/.test(text.trim())) insertHtml(escapeHtml(text));
      else insertHtml(plainToNovelHtml(text));
    }
  };

  // Drop diperlakukan persis paste: default browser selalu dicegah
  // supaya HTML dari situs/dokumen lain tidak masuk mentah ke
  // contentEditable; gambar diupload, sisanya disaring
  // sanitizeNovelHtml atau teks polos.
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (disabled || busy) return;
    // Kursor dipindah ke titik drop supaya sisipan jatuh di sana,
    // bukan di posisi kursor lama.
    const el = editorRef.current;
    const doc = document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
      caretPositionFromPoint?: (x: number, y: number) =>
        { offsetNode: Node; offset: number } | null;
    };
    let range: Range | null = null;
    try { range = doc.caretRangeFromPoint?.(e.clientX, e.clientY) ?? null; }
    catch { range = null; }
    if (!range) {
      try {
        const pos = doc.caretPositionFromPoint?.(e.clientX, e.clientY);
        if (pos) {
          range = document.createRange();
          range.setStart(pos.offsetNode, pos.offset);
          range.collapse(true);
        }
      } catch { range = null; }
    }
    if (range && el?.contains(range.startContainer)) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
    saveSelection();
    const image = Array.from(e.dataTransfer.files)
      .find((f) => f.type.startsWith("image/"));
    if (image) { void uploadImage(image); return; }
    const html = e.dataTransfer.getData("text/html");
    const text = e.dataTransfer.getData("text/plain");
    if (html) {
      const clean = sanitizeNovelHtml(html);
      if (clean) { insertHtml(clean); return; }
    }
    if (text) {
      if (!/\n/.test(text.trim())) insertHtml(escapeHtml(text));
      else insertHtml(plainToNovelHtml(text));
    }
  };

  const btn = (label: ReactNode, title: string, onClick: () => void, opts?: {
    active?: boolean; className?: string; pressed?: boolean;
  }) => (
    <button type="button" title={title} aria-label={title} disabled={disabled || busy}
      aria-pressed={opts?.pressed ?? opts?.active ?? undefined}
      className={`novel-tool-btn ${opts?.active ? "on" : ""} ${opts?.className || ""}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => { saveSelection(); onClick(); }}>
      {label}
    </button>
  );
  const alignBtn = (align: keyof typeof ALIGN_ICONS, command: string) => (
    <button type="button" title={"Align " + align} aria-label={"Align " + align}
      disabled={disabled || busy} aria-pressed={!!active[command]}
      className={`novel-tool-btn ${active[command] ? "on" : ""}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => { saveSelection(); exec(command); }}>
      {(() => { const AlignIcon = ALIGN_ICONS[align]; return (
        <AlignIcon width={17} height={17} aria-hidden="true" />); })()}
    </button>
  );
  const sep = <span className="novel-tool-sep" aria-hidden="true" />;

  return (
    <div className={`novel-editor overflow-hidden rounded-xl border ${compact ? "novel-editor-compact" : ""}`}
      style={{ borderColor: "var(--border)", background: "var(--surface-deep)" }}>
      <div className="novel-toolbar-row flex flex-wrap items-center gap-1 border-b px-2 py-1.5"
        style={{ borderColor: "var(--border-soft)", background: "var(--surface-alt)" }}>
        <div className="novel-toolbar flex min-w-0 flex-1 flex-wrap items-center gap-1"
          role="toolbar" aria-label="Chapter formatting">
          {btn(<BoldIcon width={16} height={16} aria-hidden="true" />, "Bold", () => exec("bold"), { active: active.bold })}
          {btn(<ItalicIcon width={16} height={16} aria-hidden="true" />, "Italic", () => exec("italic"), { active: active.italic })}
          {!compact && btn(<UnderlineIcon width={16} height={16} aria-hidden="true" />, "Underline", () => exec("underline"), { active: active.underline })}
          {!compact && btn(<StrikethroughIcon width={16} height={16} aria-hidden="true" />, "Strikethrough", () => exec("strikeThrough"), { active: active.strikeThrough })}
          {sep}
          {btn(<H2Icon width={17} height={17} aria-hidden="true" />, "Heading 2", () => toggleBlock("h2"), { active: active.h2 })}
          {!compact && btn(<H3Icon width={17} height={17} aria-hidden="true" />, "Heading 3", () => toggleBlock("h3"), { active: active.h3 })}
          {btn(<ChatBubbleBottomCenterTextIcon width={16} height={16} aria-hidden="true" />, "Quote", () => toggleBlock("blockquote"), { active: active.blockquote })}
          {sep}
          {btn(<ListBulletIcon width={17} height={17} aria-hidden="true" />, "Bullet list", () => exec("insertUnorderedList"), { active: active.insertUnorderedList })}
          {btn(<NumberedListIcon width={17} height={17} aria-hidden="true" />, "Numbered list", () => exec("insertOrderedList"), { active: active.insertOrderedList })}
          {!compact && sep}
          {!compact && alignBtn("left", "justifyLeft")}
          {!compact && alignBtn("center", "justifyCenter")}
          {!compact && alignBtn("right", "justifyRight")}
          {!compact && alignBtn("justify", "justifyFull")}
          {sep}
          {btn(<span className="inline-flex items-center gap-1"><LinkIcon width={15} height={15} aria-hidden="true" />Link</span>, "Insert link", () => { setPanel(panel === "link" ? null : "link"); setError(""); },
            { active: panel === "link", className: "px-2 text-[13px] font-semibold" })}
          {btn(<span className="inline-flex items-center gap-1"><PhotoIcon width={15} height={15} aria-hidden="true" />Image</span>, "Insert image", () => { setPanel(panel === "image" ? null : "image"); setError(""); },
            { active: panel === "image", className: "px-2 text-[13px] font-semibold" })}
          {!compact && sep}
          {!compact && btn(<BackspaceIcon width={16} height={16} aria-hidden="true" />, "Clear formatting", () => exec("removeFormat"))}
          {!compact && btn(<ArrowUturnLeftIcon width={16} height={16} aria-hidden="true" />, "Undo", () => exec("undo"))}
          {!compact && btn(<ArrowUturnRightIcon width={16} height={16} aria-hidden="true" />, "Redo", () => exec("redo"))}
        </div>
        {!compact && <div className="ml-auto flex shrink-0 rounded-lg p-0.5" style={{ background: "var(--input)" }}
          role="tablist" aria-label="Editor mode">
          {(["edit", "preview"] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m}
              disabled={disabled}
              className="rounded-md px-2.5 py-1 text-[13px] font-semibold capitalize"
              style={mode === m
                ? { background: "var(--accent)", color: "var(--on-accent)" }
                : { color: "var(--dim)" }}
              onClick={() => { saveSelection(); setMode(m); }}>
              {m}
            </button>
          ))}
        </div>}
      </div>

      {panel === "link" && mode === "edit" && (
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5"
          style={{ borderColor: "var(--border-soft)" }}>
          <label className="sr-only" htmlFor={"novel-link-url-" + uid}>Link URL</label>
          <input id={"novel-link-url-" + uid} className="inp min-w-0 flex-1 !py-2" type="url"
            placeholder="https://example.com or /series/…"
            value={linkUrl} autoFocus disabled={disabled}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyLink(); } }} />
          <button type="button" className="btn !py-2 text-sm" disabled={disabled} onClick={applyLink}>Apply link</button>
          <button type="button" className="ghost !py-2 text-sm" disabled={disabled}
            onClick={() => { exec("unlink"); setPanel(null); }}>Remove link</button>
        </div>
      )}
      {panel === "image" && mode === "edit" && (
        <div className="border-b px-3 py-2.5" style={{ borderColor: "var(--border-soft)" }}>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn !py-2 text-sm" disabled={disabled || busy || !onUploadImage}
              onClick={() => fileRef.current?.click()}>
              {busy ? "Uploading…" : "Upload image"}
            </button>
            <span className="text-xs" style={{ color: "var(--dim)" }}>
              JPG, PNG, WebP, or GIF. You can also paste or drop an image into the text.
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor={"novel-image-url-" + uid}>Uploaded image URL</label>
            <input id={"novel-image-url-" + uid} className="inp min-w-0 flex-1 !py-2"
              placeholder="/blobs/… (image already uploaded to this site)"
              value={imageUrl} disabled={disabled}
              onChange={(e) => setImageUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyImageUrl(); } }} />
            <label className="sr-only" htmlFor={"novel-image-alt-" + uid}>Image description</label>
            <input id={"novel-image-alt-" + uid} className="inp !w-44 !py-2" placeholder="Image description"
              value={imageAlt} disabled={disabled} maxLength={200}
              onChange={(e) => setImageAlt(e.target.value)} />
            <button type="button" className="ghost !py-2 text-sm" disabled={disabled || !imageUrl.trim()}
              onClick={applyImageUrl}>Insert URL</button>
          </div>
        </div>
      )}
      <input ref={fileRef} type="file" className="sr-only" aria-label="Choose image"
        accept="image/jpeg,image/png,image/webp,image/gif" multiple
        onChange={(e) => { void uploadImages(e.target.files); e.target.value = ""; }} />
      {error && (
        <p role="alert" className="border-b border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</p>
      )}

      {mode === "edit" ? (
        <div ref={editorRef} role="textbox" aria-multiline="true" aria-label={ariaLabel}
          contentEditable={!disabled && !busy} suppressContentEditableWarning
          data-placeholder={placeholder}
          className={`novel-rich novel-editor-content overflow-y-auto px-4 py-3.5 outline-none sm:px-5 ${compact ? "max-h-[38dvh] min-h-[120px]" : "max-h-[62dvh] min-h-[260px]"} ${stats.empty ? "is-empty" : ""}`}
          onInput={emit}
          onPaste={onPaste}
          onDrop={onDrop}
          onDragOver={(e) => {
            // Izinkan drop file gambar maupun teks/HTML (yang nanti
            // disaring di onDrop), bukan hanya Files.
            if (e.dataTransfer.types.includes("Files")
              || e.dataTransfer.types.includes("text/html")
              || e.dataTransfer.types.includes("text/plain"))
              e.preventDefault();
          }}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
              e.preventDefault();
              saveSelection();
              setPanel("link");
            }
          }}
          onMouseUp={() => { saveSelection(); refreshActive(); }}
          onKeyUp={() => { saveSelection(); refreshActive(); }}
          onBlur={saveSelection}
        />
      ) : (
        <div className={`${compact ? "max-h-[38dvh] min-h-[120px]" : "max-h-[62dvh] min-h-[260px]"} overflow-y-auto px-4 py-3.5 sm:px-5`}
          aria-label="Chapter preview">
          {stats.empty
            ? <p className="text-sm" style={{ color: "var(--dim)" }}>Nothing to preview yet. Write in Edit mode first.</p>
            : <div className="novel-rich" dangerouslySetInnerHTML={{ __html: sanitizeNovelHtml(normalizeNovelContent(value, { allowedImageSrc: isHttpsImageSrc }), { allowedImageSrc: isHttpsImageSrc }) }} />}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-3 py-2 text-xs"
        style={{ borderColor: "var(--border-soft)", color: "var(--dim)" }} aria-live="polite">
        <span><b style={{ color: "var(--text)" }}>{stats.words.toLocaleString()}</b> words</span>
        <span>{stats.chars.toLocaleString()} characters</span>
        <span>{stats.paragraphs} paragraph{stats.paragraphs === 1 ? "" : "s"}</span>
        <span className="ml-auto hidden sm:inline">Pasted formatting is cleaned automatically.</span>
      </div>
    </div>
  );
}
