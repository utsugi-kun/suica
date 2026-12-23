// Composer bersama Suica: toolbar markdown/mention/emoji/GIF/polling,
// render markdown aman ke React node (tanpa HTML mentah), dan tampilan
// polling. Data (user, emoji, GIF) diteruskan dari App lewat props;
// komponen ini tidak tahu soal API selain callback gifSearch.
import { useEffect, useRef, useState, type ReactNode } from "react";

export type PollDraft = {
  question: string; options: string[]; multiple: boolean;
  endsInHours: number | null;
};
export type PollData = {
  id: number; ownerType: string; ownerId: number; question: string;
  options: { text: string; votes: number }[]; multiple: boolean;
  endsAt: number | null; myVotes: number[]; totalVotes: number;
};
export type EmojiItem = {
  id: number | string; name: string; url: string;
  animated?: boolean; groupId?: number;
};
export type MentionUser = {
  id: number; username: string; profileName?: string;
  reputation?: number; badgeStats?: { reputation?: number };
  avatarUrl?: string; hue?: number;
};
export type GifResult = {
  id: string; title: string; url: string; preview: string;
  width?: number; height?: number;
};

// Ikon outline kecil khusus composer (pola sama dengan Icon di App).
const PATHS: Record<string, string> = {
  smile: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8.5 14.5c1 1.2 2.2 1.8 3.5 1.8s2.5-.6 3.5-1.8M9 9.5h.01M15 9.5h.01",
  chart: "M4 20V10M10 20V4M16 20v-8M22 20H2",
  arrowUp: "M12 19V5m0 0-6 6m6-6 6 6",
  x: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm10 17-4.3-4.3",
  check: "m4 12 5 5L20 6",
};
function CIcon({ n, size = 18 }: { n: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true"><path d={PATHS[n]} /></svg>;
}

const fmtNum = (n: number) => n >= 1e6 ? (n / 1e6).toFixed(1) + "M"
  : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : String(n ?? 0);

// ---------------------------------------------------------------------------
// Render markdown aman. Hanya subset yang ada di panduan: bold, italic,
// underline, strikethrough, spoiler, hyperlink, gambar/GIF, video, mention
// @username, dan shortcode emoji :name:. Semua URL wajib https (gambar
// boleh path blob sendiri), javascript:/data: selalu jadi teks biasa.
// ---------------------------------------------------------------------------

// URL https yang aman ditautkan: tanpa kredensial di URL.
function safeHttps(raw: string): URL | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password) return null;
    return u;
  } catch { return null; }
}
const isGiphyHost = (host: string) => host === "giphy.com" || host.endsWith(".giphy.com");
// Gambar markdown: GIF GIPHY, gambar https berekstensi gambar, atau path
// blob/upload sendiri (relatif, bukan protocol-relative).
function imageSrc(raw: string): string | null {
  if (raw.startsWith("/") && !raw.startsWith("//")) {
    return /\.(png|jpe?g|webp|gif|avif)(\?.*)?$/i.test(raw)
      || /^\/(uploads|blob|media|files)\//.test(raw) ? raw : null;
  }
  const u = safeHttps(raw);
  if (!u) return null;
  if (isGiphyHost(u.hostname)) return raw;
  return /\.(png|jpe?g|webp|gif|avif)$/i.test(u.pathname) ? raw : null;
}
function videoSrc(raw: string): string | null {
  const u = safeHttps(raw);
  return u && /\.(mp4|webm)$/i.test(u.pathname) ? raw : null;
}

// Body lama forum komunitas berbentuk HTML dari rich text editor lama;
// jalur render lama (tersanitasi) tetap dipakai untuk itu.
export const isLegacyHtml = (body: string) =>
  /<\/?(p|br|div|span|strong|b|em|i|u|s|a|img|ul|ol|li|blockquote|h[1-6]|pre|code|table)[\s>/]/i
    .test(String(body || ""));

type MdCtx = {
  siteEmojis: EmojiItem[]; groupEmojis: EmojiItem[];
  resolveUser?: (username: string) => MentionUser | undefined;
  renderMention?: (user: MentionUser, label: string) => ReactNode;
};

// Spoiler: blur sampai diklik, bisa diakses keyboard sebagai tombol.
function Spoiler({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false);
  return <button type="button" aria-pressed={shown}
    aria-label={shown ? "Spoiler, shown" : "Spoiler, tap to reveal"}
    title={shown ? undefined : "Tap to reveal spoiler"}
    className="rounded px-0.5 align-baseline transition"
    style={{ background: "color-mix(in srgb,var(--accent) 16%,transparent)" }}
    onClick={e => { e.stopPropagation(); setShown(!shown); }}>
    <span className={shown ? "" : "md-spoiler-hidden"} aria-hidden={!shown}>
      {children}</span></button>;
}

const INLINE_RE =
  /^(!\[[^\]]{0,80}\]\([^\s)]+\)|\[[^\]]{1,200}\]\([^\s)]+\)|\*\*[\s\S]+?\*\*|__[\s\S]+?__|~~[\s\S]+?~~|\|\|[\s\S]+?\|\||\*[^*\n]+?\*)/;

function parseInline(text: string, ctx: MdCtx, depth: number, kp: string): ReactNode[] {
  const out: ReactNode[] = [];
  let plain = "";
  let i = 0;
  const flush = () => {
    if (plain) { out.push(<span key={kp + "t" + out.length}>{plain}</span>); plain = ""; }
  };
  while (i < text.length) {
    const rest = text.slice(i);
    const key = kp + i + "-";
    // Gambar / GIF / video markdown.
    const img = rest.match(/^!\[([^\]]{0,80})\]\(([^\s)]+)\)/);
    if (img) {
      const alt = img[1] || "";
      const vid = videoSrc(img[2]!);
      const pic = vid ? null : imageSrc(img[2]!);
      if (vid || pic) {
        flush();
        out.push(vid
          ? <video key={key} src={vid} controls muted playsInline preload="metadata"
              aria-label={alt || "Video"}
              className="my-2 block max-h-80 w-auto max-w-full rounded-xl border"
              style={{ borderColor: "var(--border)" }} />
          : <img key={key} src={pic!} alt={alt} loading="lazy" referrerPolicy="no-referrer"
              className="my-2 block max-h-80 w-auto max-w-full rounded-xl border object-contain"
              style={{ borderColor: "var(--border)" }} />);
        i += img[0].length; continue;
      }
    }
    // Hyperlink https saja; skema lain tetap teks biasa.
    const link = rest.match(/^\[([^\]]{1,200})\]\(([^\s)]+)\)/);
    if (link && safeHttps(link[2]!)) {
      flush();
      out.push(<a key={key} href={link[2]} target="_blank" rel="noopener noreferrer"
        className="font-medium underline decoration-dotted underline-offset-2 hover:underline"
        style={{ color: "var(--accent-soft)" }}
        onClick={e => e.stopPropagation()}>
        {depth < 4 ? parseInline(link[1]!, ctx, depth + 1, key) : link[1]}</a>);
      i += link[0].length; continue;
    }
    // Format teks: **bold** __underline__ ~~strike~~ ||spoiler|| *italic*.
    const fmt = depth < 4 ? rest.match(INLINE_RE) : null;
    if (fmt && !fmt[0].startsWith("!") && !fmt[0].startsWith("[")) {
      const tok = fmt[0];
      const inner = tok.startsWith("*") && !tok.startsWith("**")
        ? tok.slice(1, -1) : tok.slice(2, -2);
      if (inner.trim()) {
        flush();
        const kids = parseInline(inner, ctx, depth + 1, key);
        out.push(tok.startsWith("**") ? <b key={key}>{kids}</b>
          : tok.startsWith("__") ? <u key={key}>{kids}</u>
          : tok.startsWith("~~") ? <s key={key}>{kids}</s>
          : tok.startsWith("||") ? <Spoiler key={key}>{kids}</Spoiler>
          : <i key={key}>{kids}</i>);
        i += tok.length; continue;
      }
    }
    // Mention @username di awal kata.
    const before = i === 0 ? " " : text[i - 1]!;
    const mention = /[\s(]/.test(before)
      ? rest.match(/^@([A-Za-z0-9_][A-Za-z0-9_.-]{0,39})/) : null;
    if (mention) {
      const name = mention[1]!.replace(/\.+$/, "");
      const user = ctx.resolveUser?.(name);
      flush();
      out.push(user && ctx.renderMention
        ? <span key={key}>{ctx.renderMention(user, "@" + name)}</span>
        : <span key={key} className="font-semibold"
            style={{ color: "var(--accent-soft)" }}>@{name}</span>);
      i += 1 + name.length; continue;
    }
    // Shortcode emoji :name: — emoji situs dulu, lalu emoji grup konteks.
    const short = !/[\w:]/.test(before)
      ? rest.match(/^:([a-z0-9][a-z0-9_-]{0,31}):(?![\w:])/) : null;
    if (short) {
      const e = ctx.siteEmojis.find(x => x.name === short[1])
        || ctx.groupEmojis.find(x => x.name === short[1]);
      if (e) {
        flush();
        out.push(<img key={key} src={e.url} alt={short[0]} title={short[0]}
          loading="lazy"
          className="mx-0.5 inline-block h-[1.4em] w-auto max-w-[2.4em] rounded-[4px] object-contain align-[-0.32em]" />);
        i += short[0].length; continue;
      }
    }
    plain += text[i];
    i += 1;
  }
  flush();
  return out;
}

export function MarkdownBody({ body, siteEmojis = [], groupEmojis = [],
  resolveUser, renderMention }: {
  body: string; siteEmojis?: EmojiItem[]; groupEmojis?: EmojiItem[];
  resolveUser?: MdCtx["resolveUser"]; renderMention?: MdCtx["renderMention"];
}) {
  return <>{parseInline(String(body || ""),
    { siteEmojis, groupEmojis, resolveUser, renderMention }, 0, "m")}</>;
}

// ---------------------------------------------------------------------------
// Tampilan polling di bawah komentar/post/chat.
// ---------------------------------------------------------------------------
export function PollView({ poll, onVote }: {
  poll: PollData; onVote: (optionIdx: number) => void;
}) {
  const ended = poll.endsAt !== null && poll.endsAt <= Date.now();
  const voted = (poll.myVotes || []).length > 0;
  const showResults = voted || ended;
  const total = poll.totalVotes
    ?? poll.options.reduce((a, o) => a + (o.votes || 0), 0);
  const left = poll.endsAt === null ? null : poll.endsAt - Date.now();
  const leftLabel = left === null ? null
    : left <= 0 ? null
    : left < 3600000 ? Math.max(1, Math.round(left / 60000)) + "m"
    : left < 86400000 ? Math.round(left / 3600000) + "h"
    : Math.round(left / 86400000) + "d";
  return <div className="mt-2.5 max-w-full rounded-xl border p-3"
    style={{ borderColor: "var(--border)", background: "var(--surface-alt)" }}
    role="group" aria-label={"Poll: " + poll.question}
    onClick={e => e.stopPropagation()}>
    <p data-no-i18n className="break-words text-[15px] font-bold leading-snug">
      {poll.question}</p>
    <div className="mt-2 space-y-1.5">
      {poll.options.map((o, idx) => {
        const mine = (poll.myVotes || []).includes(idx);
        const pct = total > 0 ? Math.round((o.votes || 0) / total * 100) : 0;
        return <button key={idx} type="button" disabled={ended}
          aria-pressed={mine}
          aria-label={o.text + (showResults ? ", " + pct + "%, " + (o.votes || 0) + " votes" : "")}
          className="relative block min-h-10 w-full overflow-hidden rounded-[10px] border px-3 py-2 text-left text-sm transition hover:bg-white/5 disabled:cursor-default"
          style={{ borderColor: mine ? "var(--accent)" : "var(--border-strong)",
            background: "var(--input)" }}
          onClick={() => onVote(idx)}>
          {showResults && <span aria-hidden="true"
            className="poll-bar absolute inset-y-0 left-0"
            style={{ width: pct + "%",
              background: mine
                ? "color-mix(in srgb,var(--accent) 34%,transparent)"
                : "color-mix(in srgb,var(--accent) 16%,transparent)" }} />}
          <span className="relative flex items-center gap-2">
            <span data-no-i18n className="min-w-0 flex-1 break-words font-medium">
              {o.text}</span>
            {mine && <span style={{ color: "var(--accent-soft)" }}>
              <CIcon n="check" size={15} /></span>}
            {showResults && <span className="shrink-0 text-xs font-bold"
              style={{ color: "var(--dim)" }}>{pct}% · {fmtNum(o.votes || 0)}</span>}
          </span>
        </button>;
      })}
    </div>
    <p className="mt-2 flex flex-wrap gap-x-2 text-xs" style={{ color: "var(--dim)" }}>
      <span>{fmtNum(total)} <span>votes</span></span>
      {poll.multiple && <span>· Multiple answers allowed</span>}
      {ended ? <span>· Poll ended</span>
        : leftLabel ? <span>· <span>Ends in</span> {leftLabel}</span> : null}
    </p>
  </div>;
}

// ---------------------------------------------------------------------------
// Composer bersama: textarea + toolbar [Md][@][emoji][GIF][polling][attach]
// [kirim], panel bergantian di bawah toolbar, dropdown mention saat
// mengetik @query. Polling terpasang dikirim pemanggil lewat payload.
// ---------------------------------------------------------------------------

// Emoji standar + kata kunci pencarian (Inggris + Indonesia seperlunya).
const STANDARD_EMOJIS: [string, string][] = [
  ["😀", "smile grin senyum"], ["😁", "grin teeth"], ["😂", "laugh joy ketawa"],
  ["🤣", "rofl laugh"], ["😊", "blush happy senang"], ["😍", "heart eyes love cinta"],
  ["🥰", "love hearts"], ["😘", "kiss cium"], ["😎", "cool sunglasses keren"],
  ["🤩", "star struck wow"], ["🥳", "party celebrate pesta"], ["😏", "smirk"],
  ["😌", "relieved calm"], ["😴", "sleep tidur ngantuk"], ["🤤", "drool"],
  ["😋", "yum tasty enak"], ["🤔", "think hmm mikir"], ["🤨", "raised eyebrow"],
  ["😐", "neutral datar"], ["🙄", "eye roll"], ["😬", "grimace"],
  ["🥺", "pleading puppy"], ["😭", "cry sob nangis"], ["😢", "sad tear sedih"],
  ["😱", "scream shock kaget"], ["😳", "flushed embarrassed malu"],
  ["🥵", "hot panas"], ["🥶", "cold dingin"], ["🤯", "mind blown"],
  ["😤", "triumph huff"], ["😡", "angry rage marah"], ["🤬", "swear curse"],
  ["💀", "skull dead mati"], ["👀", "eyes look lihat"], ["🫡", "salute hormat"],
  ["🙏", "pray please thanks mohon"], ["👍", "thumbs up like setuju"],
  ["👎", "thumbs down dislike"], ["👏", "clap tepuk"], ["🙌", "hands celebrate"],
  ["🤝", "handshake deal"], ["💪", "muscle strong kuat"], ["✌️", "peace victory"],
  ["🤞", "fingers crossed"], ["🫶", "heart hands"], ["❤️", "heart love merah"],
  ["💙", "blue heart biru"], ["💜", "purple heart ungu"], ["🖤", "black heart hitam"],
  ["🤍", "white heart putih"], ["💔", "broken heart patah"], ["🔥", "fire hot api"],
  ["✨", "sparkles shiny"], ["⭐", "star bintang"], ["🌙", "moon bulan"],
  ["☀️", "sun matahari"], ["⚡", "zap lightning petir"], ["💎", "gem diamond permata"],
  ["👑", "crown mahkota"], ["🏆", "trophy piala menang"], ["🎉", "party popper"],
  ["🎨", "art palette seni"], ["📚", "books buku"], ["📖", "book open baca"],
  ["🍜", "ramen noodles mie"], ["🍙", "onigiri rice"], ["🍰", "cake kue"],
  ["☕", "coffee kopi"], ["🍵", "tea teh"], ["🐱", "cat kucing"],
  ["🐶", "dog anjing"], ["🦊", "fox rubah"], ["🐰", "rabbit kelinci"],
  ["🌸", "sakura cherry blossom"], ["🌹", "rose mawar"], ["🍀", "clover luck"],
  ["🎮", "game controller"], ["🎧", "headphones music musik"], ["🎵", "music note lagu"],
  ["⚔️", "swords pedang"], ["🛡️", "shield perisai"], ["🚀", "rocket roket"],
  ["💯", "hundred perfect"], ["✅", "check done selesai"], ["❌", "cross wrong salah"],
  ["❓", "question tanya"], ["❗", "exclamation"], ["💤", "zzz sleep"],
  ["👋", "wave hello halo"], ["🤗", "hug peluk"], ["😇", "angel halo malaikat"],
  ["😈", "devil evil iblis"], ["👻", "ghost hantu"], ["🤖", "robot"],
  ["💩", "poop"], ["🙈", "see no evil monkey"], ["🙉", "hear no evil"],
  ["🙊", "speak no evil"], ["🤡", "clown badut"], ["🥹", "holding tears terharu"],
  ["🫠", "melting"], ["😵", "dizzy pusing"], ["🤢", "sick mual"],
  ["🥱", "yawn menguap"], ["😪", "sleepy"], ["🤧", "sneeze bersin"],
];

const MD_GUIDE: [string, ReactNode][] = [
  ["**Bold**", <b>Bold</b>],
  ["*Italic*", <i>Italic</i>],
  ["__Underline__", <u>Underline</u>],
  ["~~Strikethrough~~", <s>Strikethrough</s>],
  ["||Spoiler||", <Spoiler>Spoiler</Spoiler>],
  ["[Hyperlink](https://example.com)",
    <span className="font-medium underline decoration-dotted underline-offset-2"
      style={{ color: "var(--accent-soft)" }}>Hyperlink</span>],
  ["![Image](https://example.com/image.png)", <span>Image</span>],
  ["![Video](https://example.com/video.mp4)", <span>Video</span>],
  ["@username", <span className="font-semibold"
    style={{ color: "var(--accent-soft)" }}>@username</span>],
  [":emoji_name:", <span>:emoji_name:</span>],
];

// Label durasi polling dwibahasa langsung: teks <option> dilewati
// penerjemah DOM i18n, jadi composer menerima lang dari App.
const POLL_ENDS: [string, string, number | null][] = [
  ["1 hour", "1 jam", 1], ["6 hours", "6 jam", 6],
  ["24 hours", "24 jam", 24], ["3 days", "3 hari", 72],
  ["7 days", "7 hari", 168], ["Never ends", "Tidak berakhir", null],
];

export type ComposerProps = {
  id: string; value: string; onChange: (v: string) => void;
  placeholder: string; onSubmit: () => void;
  submitLabel?: string; submitDisabled?: boolean; allowEmpty?: boolean;
  rows?: number; maxLength?: number; autoFocus?: boolean;
  submitOnEnter?: boolean; mentionPlacement?: "up" | "down";
  users?: MentionUser[]; renderAvatar?: (u: MentionUser, size: number) => ReactNode;
  siteEmojis?: EmojiItem[];
  groupEmojiSections?: { label: string; rows: EmojiItem[] }[];
  giphyEnabled?: boolean;
  onGifSearch?: (query: string) => Promise<GifResult[]>;
  poll?: PollDraft | null; onPollChange?: (p: PollDraft | null) => void;
  attach?: ReactNode; attachedPreview?: ReactNode;
  panelClassName?: string; lang?: "id" | "en";
};

type Panel = "" | "md" | "emoji" | "gif" | "poll";

export function Composer(props: ComposerProps) {
  const { value, onChange, users = [], siteEmojis = [],
    groupEmojiSections = [], poll = null } = props;
  const [panel, setPanel] = useState<Panel>("");
  const [cursor, setCursor] = useState(0);
  const [mentionActive, setMentionActive] = useState(0);
  const [mentionDismissed, setMentionDismissed] = useState("");
  const [emojiQ, setEmojiQ] = useState("");
  const [gifQ, setGifQ] = useState("");
  const [gifResults, setGifResults] = useState<GifResult[]>([]);
  const [gifBusy, setGifBusy] = useState(false);
  const [gifError, setGifError] = useState("");
  const [gifLoaded, setGifLoaded] = useState(false);
  const [draft, setDraft] = useState<PollDraft>(
    { question: "", options: ["", ""], multiple: false, endsInHours: 24 });
  const [pollError, setPollError] = useState("");
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  // Panel yang baru dibuka digeser masuk layar secukupnya supaya tidak
  // tertutup bottom nav di mobile.
  useEffect(() => {
    if (!panel) return;
    const t = window.setTimeout(() => {
      const el = panelRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      // Sisakan ruang untuk bottom nav + tombol melayang di mobile.
      const overflow = rect.bottom - (window.innerHeight - 150);
      if (overflow > 0) window.scrollBy({ top: overflow, behavior: "smooth" });
    }, 60);
    return () => window.clearTimeout(t);
  }, [panel]);

  // Deteksi @query tepat sebelum kursor untuk dropdown mention.
  const beforeCursor = value.slice(0, cursor);
  const mentionMatch = beforeCursor.match(/(^|[\s(])@([A-Za-z0-9_.-]*)$/);
  const mentionQuery = mentionMatch ? mentionMatch[2]! : null;
  const mentionStart = mentionMatch
    ? cursor - mentionMatch[2]!.length - 1 : -1;
  const mentionKey = mentionStart + ":" + (mentionQuery ?? "");
  const mentionRows = mentionQuery === null || mentionDismissed === mentionKey
    ? [] : users
      .filter(u => {
        const q = mentionQuery.toLowerCase();
        return !q || u.username.toLowerCase().includes(q)
          || (u.profileName || "").toLowerCase().includes(q);
      })
      .sort((a, b) => {
        const q = mentionQuery.toLowerCase();
        const rank = (u: MentionUser) =>
          u.username.toLowerCase().startsWith(q) ? 0 : 1;
        return rank(a) - rank(b) || (b.reputation ?? b.badgeStats?.reputation ?? 0) - (a.reputation ?? a.badgeStats?.reputation ?? 0);
      })
      .slice(0, 8);
  useEffect(() => { setMentionActive(0); }, [mentionQuery]);

  // Sisipkan teks di posisi kursor, kursor mendarat sesudah sisipan.
  const insertAtCursor = (text: string, from = cursor, to = cursor) => {
    const next = value.slice(0, from) + text + value.slice(to);
    onChange(next);
    const pos = from + text.length;
    setCursor(pos);
    requestAnimationFrame(() => {
      const el = areaRef.current;
      if (el) { el.focus(); el.setSelectionRange(pos, pos); }
    });
  };
  const pickMention = (u: MentionUser) => {
    if (mentionStart < 0) return;
    insertAtCursor("@" + u.username + " ", mentionStart, cursor);
  };

  // GIF: muat trending saat panel dibuka, cari dengan jeda ketik.
  const runGifSearch = async (query: string) => {
    if (!props.onGifSearch) return;
    setGifBusy(true); setGifError("");
    try {
      const rows = await props.onGifSearch(query);
      setGifResults(rows); setGifLoaded(true);
    } catch (e) {
      setGifResults([]); setGifLoaded(true);
      setGifError(e instanceof Error ? e.message
        : "GIF search failed. Try again.");
    }
    setGifBusy(false);
  };
  useEffect(() => {
    if (panel !== "gif" || !props.giphyEnabled) return;
    const t = window.setTimeout(() => { void runGifSearch(gifQ.trim()); },
      gifLoaded ? 450 : 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel, gifQ, props.giphyEnabled]);

  const togglePanel = (p: Panel) => {
    if (p === "poll" && panel !== "poll") {
      setDraft(poll ?? { question: "", options: ["", ""],
        multiple: false, endsInHours: 24 });
      setPollError("");
    }
    setPanel(panel === p ? "" : p);
  };

  const canSend = !props.submitDisabled
    && (props.allowEmpty || value.trim().length > 0 || !!poll
      || !!props.attachedPreview);
  const toolBtn = "flex h-10 min-w-10 shrink-0 items-center justify-center rounded-[10px] px-1 text-sm font-bold transition hover:bg-white/5";
  const toolStyle = (active: boolean) => active
    ? { color: "var(--accent-soft)",
        background: "color-mix(in srgb,var(--accent) 16%,transparent)" }
    : { color: "var(--dim)" };

  const emojiQuery = emojiQ.trim().toLowerCase();
  const customSections = [
    ...(siteEmojis.length || !emojiQuery
      ? [{ label: "Custom", rows: siteEmojis }] : []),
    ...groupEmojiSections,
  ].map(sec => ({ ...sec, rows: sec.rows.filter(e =>
    !emojiQuery || e.name.toLowerCase().includes(emojiQuery)) }))
    .filter(sec => sec.rows.length > 0 || !emojiQuery);
  const standardRows = STANDARD_EMOJIS.filter(([, kw]) =>
    !emojiQuery || kw.includes(emojiQuery));

  const panelBox = "mt-2 max-h-72 overflow-y-auto rounded-xl p-3";
  const panelStyle = { background: "var(--input)" } as const;

  return <div className={"relative min-w-0 " + (props.panelClassName ?? "")}>
    <label className="sr-only" htmlFor={props.id}>{props.placeholder}</label>
    <textarea id={props.id} ref={areaRef} rows={props.rows ?? 3}
      maxLength={props.maxLength} autoFocus={props.autoFocus}
      className="w-full min-w-0 resize-none bg-transparent px-1 py-1 text-[15px] outline-none"
      placeholder={props.placeholder} value={value}
      onChange={e => { onChange(e.target.value);
        setCursor(e.target.selectionStart ?? e.target.value.length); }}
      onSelect={e => setCursor(e.currentTarget.selectionStart ?? 0)}
      onClick={e => setCursor(e.currentTarget.selectionStart ?? 0)}
      onKeyDown={e => {
        if (mentionRows.length) {
          if (e.key === "ArrowDown") { e.preventDefault();
            setMentionActive((mentionActive + 1) % mentionRows.length); return; }
          if (e.key === "ArrowUp") { e.preventDefault();
            setMentionActive((mentionActive - 1 + mentionRows.length)
              % mentionRows.length); return; }
          if (e.key === "Enter" || e.key === "Tab") { e.preventDefault();
            pickMention(mentionRows[mentionActive]!); return; }
          if (e.key === "Escape") { e.preventDefault();
            setMentionDismissed(mentionKey); return; }
        }
        if (props.submitOnEnter && e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          if (canSend) props.onSubmit();
        }
      }} />
    {mentionRows.length > 0 && <div role="listbox" aria-label="Mention a reader"
      className={"panel absolute left-0 z-40 max-h-64 w-[min(320px,100%)] overflow-y-auto p-1.5 shadow-2xl "
        + (props.mentionPlacement === "up" ? "bottom-full mb-1" : "top-12 mt-1")}>
      {mentionRows.map((u, idx) => <button key={u.id} type="button" role="option"
        aria-selected={idx === mentionActive}
        className="flex min-h-11 w-full items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left transition hover:bg-white/5"
        style={idx === mentionActive
          ? { background: "color-mix(in srgb,var(--accent) 16%,transparent)" }
          : undefined}
        onMouseEnter={() => setMentionActive(idx)}
        onMouseDown={e => { e.preventDefault(); pickMention(u); }}>
        {props.renderAvatar ? props.renderAvatar(u, 32)
          : <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
              style={{ background: `hsl(${u.hue ?? 212} 65% 42%)` }}>
              {(u.profileName || u.username).slice(0, 2).toUpperCase()}</span>}
        <span className="min-w-0 flex-1">
          <span data-no-i18n className="block truncate text-sm font-bold">
            {u.profileName?.trim() || u.username}</span>
          <span data-no-i18n className="block truncate text-xs"
            style={{ color: "var(--dim)" }}>@{u.username}</span>
        </span>
        <span className="shrink-0 text-xs font-bold"
          style={{ color: "var(--accent-soft)" }}>{fmtNum(u.reputation ?? u.badgeStats?.reputation ?? 0)} Reputation</span>
      </button>)}
    </div>}
    {props.attachedPreview}
    {poll && <div className="mt-2 flex items-center gap-2 rounded-[10px] border px-3 py-2 text-sm"
      style={{ borderColor: "var(--accent)",
        background: "color-mix(in srgb,var(--accent) 12%,transparent)" }}>
      <span style={{ color: "var(--accent-soft)" }}><CIcon n="chart" size={16} /></span>
      <button type="button" className="min-w-0 flex-1 truncate text-left"
        aria-label="Edit attached poll" onClick={() => togglePanel("poll")}>
        <b data-no-i18n>{poll.question}</b>
        <span style={{ color: "var(--dim)" }}>
          {" "}· {poll.options.length} <span>options</span></span>
      </button>
      <button type="button" aria-label="Remove attached poll"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-white/10"
        onClick={() => props.onPollChange?.(null)}><CIcon n="x" size={15} /></button>
    </div>}
    <div className="mt-1 flex items-center gap-0.5">
      <button type="button" className={toolBtn} style={toolStyle(panel === "md")}
        aria-label="Markdown guide" title="Markdown guide"
        aria-expanded={panel === "md"} onClick={() => togglePanel("md")}>Md</button>
      <button type="button" className={toolBtn} style={toolStyle(false)}
        aria-label="Mention" title="Mention"
        onClick={() => insertAtCursor(
          (cursor > 0 && !/\s/.test(value[cursor - 1]!) ? " @" : "@"))}>@</button>
      <button type="button" className={toolBtn} style={toolStyle(panel === "emoji")}
        aria-label="Emoji" title="Emoji" aria-expanded={panel === "emoji"}
        onClick={() => togglePanel("emoji")}><CIcon n="smile" /></button>
      <button type="button" className={toolBtn + " text-[11px] tracking-wide"}
        style={toolStyle(panel === "gif")}
        aria-label="GIF" title="GIF" aria-expanded={panel === "gif"}
        onClick={() => togglePanel("gif")}>GIF</button>
      {props.onPollChange && <button type="button" className={toolBtn}
        style={toolStyle(panel === "poll" || !!poll)}
        aria-label="Create poll" title="Create poll"
        aria-expanded={panel === "poll"}
        onClick={() => togglePanel("poll")}><CIcon n="chart" /></button>}
      {props.attach}
      <span className="min-w-0 flex-1" />
      <button type="button" disabled={!canSend}
        aria-label={props.submitLabel || "Send"}
        title={props.submitLabel || "Send"}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] transition disabled:opacity-40"
        style={{ background: "linear-gradient(135deg,var(--accent-deep),var(--accent2))",
          color: "var(--on-accent)" }}
        onClick={() => { if (canSend) props.onSubmit(); }}>
        <CIcon n="arrowUp" size={19} /></button>
    </div>
    {panel === "md" && <div ref={panelRef} className={panelBox} style={panelStyle}
      role="group" aria-label="Markdown guide">
      <p className="mb-2 text-xs font-bold uppercase tracking-wide"
        style={{ color: "var(--dim)" }}>Markdown guide</p>
      <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
        {MD_GUIDE.map(([code, preview]) => <div key={code}
          className="flex min-w-0 items-center justify-between gap-3 text-sm">
          <code className="min-w-0 truncate text-[13px]"
            style={{ color: "var(--accent-soft)" }}>{code}</code>
          <span className="shrink-0">{preview}</span>
        </div>)}
      </div>
    </div>}
    {panel === "emoji" && <div ref={panelRef} className={panelBox} style={panelStyle}
      role="group" aria-label="Insert emoji">
      <span className="relative mb-2 block">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
          style={{ color: "var(--dim)" }}><CIcon n="search" size={15} /></span>
        <input className="inp !rounded-[10px] !py-2 !pl-9 text-sm"
          placeholder="Search emoji…" aria-label="Search emoji"
          value={emojiQ} onChange={e => setEmojiQ(e.target.value)} /></span>
      {customSections.map(sec => <div key={sec.label} className="mb-2">
        <div className="px-1 pb-1 text-[11px] font-bold uppercase tracking-wide"
          style={{ color: "var(--accent-soft)" }}>{sec.label}</div>
        {sec.rows.length
          ? <div className="grid grid-cols-[repeat(auto-fill,minmax(40px,1fr))]">
            {sec.rows.map(e => <button key={String(e.id)} type="button"
              className="flex h-10 items-center justify-center rounded-[10px] transition hover:bg-white/10"
              aria-label={"Insert emoji :" + e.name + ":"}
              title={":" + e.name + ":"}
              onClick={() => insertAtCursor(":" + e.name + ": ")}>
              <img src={e.url} alt="" loading="lazy"
                className="h-8 w-8 rounded object-contain" /></button>)}
          </div>
          : <p className="px-1 pb-1 text-xs" style={{ color: "var(--dim)" }}>
            No custom emojis yet.</p>}
      </div>)}
      <div className="px-1 pb-1 text-[11px] font-bold uppercase tracking-wide"
        style={{ color: "var(--dim)" }}>Standard</div>
      {standardRows.length
        ? <div className="grid grid-cols-[repeat(auto-fill,minmax(40px,1fr))]">
          {standardRows.map(([e]) => <button key={e} type="button"
            className="flex h-10 items-center justify-center rounded-[10px] text-xl transition hover:bg-white/10"
            aria-label={"Insert emoji " + e}
            onClick={() => insertAtCursor(e)}>{e}</button>)}
        </div>
        : <p className="px-1 text-xs" style={{ color: "var(--dim)" }}>
          No emoji match that search.</p>}
    </div>}
    {panel === "gif" && <div ref={panelRef} className={panelBox} style={panelStyle}
      role="group" aria-label="Insert GIF">
      {!props.giphyEnabled
        ? <div className="px-1 py-2 text-sm leading-relaxed">
          <p className="font-bold">GIF search is not set up yet.</p>
          <p className="mt-1" style={{ color: "var(--dim)" }}>
            An admin can turn it on by adding a GIPHY API key in
            Admin Dashboard → Site settings. You can still paste a
            GIPHY link as <code>![GIF](https://…giphy.com/…)</code>.</p>
        </div>
        : <>
          <span className="relative mb-2 block">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
              style={{ color: "var(--dim)" }}><CIcon n="search" size={15} /></span>
            <input className="inp !rounded-[10px] !py-2 !pl-9 text-sm"
              placeholder="Search GIFs…" aria-label="Search GIFs"
              value={gifQ} onChange={e => setGifQ(e.target.value)} /></span>
          {gifBusy && <p className="flex items-center gap-2 px-1 py-3 text-sm"
            style={{ color: "var(--dim)" }} aria-live="polite">
            <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} />
            Searching GIFs…</p>}
          {!gifBusy && gifError && <p className="px-1 py-3 text-sm text-red-300"
            role="alert">{gifError}</p>}
          {!gifBusy && !gifError && gifLoaded && !gifResults.length
            && <p className="px-1 py-3 text-sm" style={{ color: "var(--dim)" }}>
              No GIFs found. Try a different search.</p>}
          {gifResults.length > 0 && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {gifResults.map(g => <button key={g.id} type="button"
              className="overflow-hidden rounded-[10px] border transition hover:border-[var(--accent)]"
              style={{ borderColor: "var(--border)" }}
              aria-label={"Insert GIF " + (g.title || "GIF")}
              title={g.title}
              onClick={() => {
                const u = safeHttps(g.url);
                if (!u || !isGiphyHost(u.hostname)) {
                  setGifError("That GIF link is not from GIPHY, so it was not inserted.");
                  return;
                }
                insertAtCursor("![GIF](" + g.url + ") ");
                setPanel("");
              }}>
              <img src={g.preview || g.url} alt={g.title || "GIF"} loading="lazy"
                referrerPolicy="no-referrer"
                className="h-28 w-full object-cover" /></button>)}
          </div>}
          <p className="mt-2 px-1 text-[11px]" style={{ color: "var(--faint)" }}>
            Powered by GIPHY</p>
        </>}
    </div>}
    {panel === "poll" && props.onPollChange && <div ref={panelRef}
      className="mt-2 max-h-[62dvh] overflow-y-auto rounded-xl p-3" style={panelStyle}
      role="group" aria-label="Create poll">
      <p className="mb-2 text-sm font-black">Create poll</p>
      <label className="block text-sm font-medium">Question
        <input className="inp mt-1 !rounded-[10px]" maxLength={200}
          placeholder="Ask a question…" aria-label="Poll question"
          value={draft.question}
          onChange={e => setDraft({ ...draft, question: e.target.value })} />
      </label>
      <p className="mb-1 mt-3 text-sm font-medium">Options</p>
      <div className="space-y-1.5">
        {draft.options.map((o, idx) => <div key={idx} className="flex gap-1.5">
          <input className="inp min-w-0 flex-1 !rounded-[10px]" maxLength={100}
            placeholder={"Option " + (idx + 1)}
            aria-label={"Poll option " + (idx + 1)} value={o}
            onChange={e => setDraft({ ...draft,
              options: draft.options.map((x, i) =>
                i === idx ? e.target.value : x) })} />
          {draft.options.length > 2 && <button type="button"
            className="ghost flex h-10 w-10 shrink-0 items-center justify-center !rounded-[10px] !p-0 text-red-300"
            aria-label={"Remove option " + (idx + 1)}
            onClick={() => setDraft({ ...draft,
              options: draft.options.filter((_, i) => i !== idx) })}>
            <CIcon n="x" size={15} /></button>}
        </div>)}
      </div>
      {draft.options.length < 6 && <button type="button"
        className="ghost mt-2 inline-flex min-h-10 items-center gap-1.5 !rounded-[10px] text-sm"
        onClick={() => setDraft({ ...draft, options: [...draft.options, ""] })}>
        <CIcon n="plus" size={15} />Add option</button>}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium">
          <input type="checkbox" className="h-5 w-5" checked={draft.multiple}
            onChange={e => setDraft({ ...draft, multiple: e.target.checked })} />
          Allow multiple answers</label>
        <label className="flex items-center gap-2 text-sm font-medium">Ends
          <select className="inp !w-auto !rounded-[10px] !py-2 text-sm"
            aria-label="Poll duration"
            value={draft.endsInHours === null ? "never" : String(draft.endsInHours)}
            onChange={e => setDraft({ ...draft,
              endsInHours: e.target.value === "never"
                ? null : Number(e.target.value) })}>
            {POLL_ENDS.map(([en, id, hours]) => <option key={en}
              value={hours === null ? "never" : String(hours)}>
              {props.lang === "en" ? en : id}</option>)}
          </select></label>
      </div>
      {pollError && <p className="mt-2 text-sm text-red-300" role="alert">
        {pollError}</p>}
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn min-h-10 !rounded-[10px] text-sm"
          onClick={() => {
            const options = draft.options.map(o => o.trim()).filter(Boolean);
            if (!draft.question.trim()) {
              setPollError("Write a question first."); return;
            }
            if (options.length < 2) {
              setPollError("Add at least two options."); return;
            }
            props.onPollChange?.({ question: draft.question.trim(),
              options, multiple: draft.multiple,
              endsInHours: draft.endsInHours });
            setPanel("");
          }}>Add poll</button>
        <button type="button" className="ghost min-h-10 !rounded-[10px] text-sm"
          onClick={() => setPanel("")}>Cancel</button>
      </div>
    </div>}
  </div>;
}
