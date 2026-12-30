// Aturan kecil yang dipakai server dan client supaya tidak beda tafsir:
// role karakter hanya Main/Supporting, dan konfirmasi umur 18+ cukup
// sekali (tersimpan di perangkat dan/atau akun).

// Role karakter lama dipetakan ke dua role baru; data lama tidak hilang,
// hanya labelnya yang diseragamkan saat dibaca/ditulis/dimigrasi.
export const CHARACTER_ROLES = ["Main", "Supporting"] as const;
export type CharacterRole = (typeof CHARACTER_ROLES)[number];
export function normalizeCharacterRole(role: unknown): CharacterRole {
  const r = String(role || "").trim().toLowerCase();
  return r === "main" || r === "protagonist" || r === "deuteragonist"
    ? "Main"
    : "Supporting";
}

// Kunci localStorage untuk tanda "sudah pernah konfirmasi 18+".
export const AGE_ACK_KEY = "suica-age-ack";

// Keputusan saat pembaca menekan toggle 18+: popup hanya bila belum
// pernah konfirmasi di perangkat ini maupun di akunnya. Sudah konfirmasi
// tapi belum login -> langsung ajak login (server tetap yang menjaga
// gerbang 18+, ack lokal tidak pernah membuka konten sendiri).
export type AgeGateDecision = "popup" | "enable" | "login";
export function ageGateDecision(input: {
  localAck: boolean;
  accountAck: boolean;
  signedIn: boolean;
}): AgeGateDecision {
  if (!input.localAck && !input.accountAck) return "popup";
  return input.signedIn ? "enable" : "login";
}

// ---------- Badge ----------
// Katalog satu sumber untuk client + server, sama persis dengan hosted
// (pola atsu.moe: kategori + tier + equip). Badge tampil di sebelah
// username HANYA kalau di-equip di Profile > Badges, master toggle
// showNameBadges menyala, dan tier pertamanya sudah terpenuhi; yang
// belum memenuhi kriteria terkunci, tidak bisa di-equip (server menolak)
// dan tidak ditampilkan. Baris username seperti referensi:
// nama [ikon badge...] [pill feather reputasi]. Slot 2 gratis, 5 Premium.
// Ikon badge berubah signifikan tiap tier (icons sejajar steps).
// Statistiknya dihitung server (badgeStats per user di bootstrap).
export type BadgeStats = Record<string, number>;
export const emptyBadgeStats = (): BadgeStats => ({});
export type BadgeDef={id:string;cat:string;name:string;desc:string;icon:string;color:string;
 stat:string;unit:string;criteria?:string;steps:[number,string][];icons?:string[]};
// ---------- Reputation (pengganti EXP) ----------
// Sama persis dengan hosted: satu-satunya poin user, dihitung turunan
// dari aktivitas sosial yang masih ada (hapus/unlike ikut mengurangi,
// tidak bisa di-farm dari bookmark/rating/baca/upload seperti EXP dulu).
// Skala poinnya diperbesar dari rumus awal supaya angkanya terasa,
// dengan cap harian per aktivitas yang sama (persis hosted):
// - upvote diterima di komentar/post/forum/grup/momen: +5 per skor net positif
// - komentar & balasan forum: +5 (maks +50/hari), review +10 ekstra (maks +30/hari)
// - thread forum & post forum grup: +15 (maks +45/hari), post wall: +5 (maks +15/hari)
// - chat komunitas & chat grup: +5 per 5 pesan (maks +20/hari)
// - gabung grup: +10 per grup (maks +100), memimpin grup: +50 per grup (maks +250)
// Total reputation dibatasi maks 10000. Ambang badge Reputation dan
// Superstar ikut skala baru ini (Transcended di 300, sama hosted).
export type RepRows={comments:{kind:string;likes:number;createdAt:Date}[];
 posts:{channel:string;parentId:number|null;likes:number;createdAt:Date}[];
 groupPosts:{likes:number;createdAt:Date}[];
 momentLikes:number;groupsJoined:number;groupsLed:number};
export const emptyRepRows=():RepRows=>({comments:[],posts:[],groupPosts:[],
 momentLikes:0,groupsJoined:0,groupsLed:0});
export function reputationScore(r:RepRows):number{
 let score=0;
 // Cap harian per jenis aktivitas: hitung berapa yang sudah masuk poin hari itu.
 const perDay=new Map<string,number>();
 const capped=(bucket:string,at:Date,cap:number)=>{
  const key=bucket+"|"+at.toISOString().slice(0,10);
  const n=perDay.get(key)||0;perDay.set(key,n+1);return n<cap;};
 for(const c of r.comments){
  score+=Math.max(0,c.likes||0)*5;
  if(capped("talk",c.createdAt,10))score+=5;
  if(c.kind==="review"&&capped("review",c.createdAt,3))score+=10;}
 for(const x of r.posts){
  if(x.channel.startsWith("dm:"))continue;
  score+=Math.max(0,x.likes||0)*5;
  if(x.channel==="forum"&&!x.parentId){if(capped("thread",x.createdAt,3))score+=15;}
  else if(x.channel==="forum"){if(capped("talk",x.createdAt,10))score+=5;}
  else if(x.channel.startsWith("wall:")){if(capped("wall",x.createdAt,3))score+=5;}
  else capped("chat",x.createdAt,Number.MAX_SAFE_INTEGER);}
 for(const x of r.groupPosts){
  score+=Math.max(0,x.likes||0)*5;
  if(capped("thread",x.createdAt,3))score+=15;}
 // Chat dihitung per hari: +5 per 5 pesan, paling banyak +20 sehari.
 for(const [key,n] of perDay)if(key.startsWith("chat|"))
  score+=Math.floor(Math.min(n,20)/5)*5;
 score+=Math.max(0,r.momentLikes||0)*5;
 score+=Math.min(r.groupsJoined,10)*10;
 score+=Math.min(r.groupsLed,5)*50;
 // Total akhir tidak pernah lewat 10000.
 return Math.min(10000,score);}
export const BADGE_GENRE_DEFS:[string,string,string,string[]][]=[
 ["Action","swords","#ef4444",["swords","shield","flame","crown"]],
 ["Comedy","smile","#facc15",["smile","laugh","sparkle","sun"]],
 ["Fantasy","sparkle","#a78bfa",["sparkle","wand","moon","gem"]],
 ["Horror","ghost","#94a3b8",["ghost","moon","eye","skull"]],
 ["Martial Arts","flame","#fb923c",["flame","swords","wind","sun"]],
 ["Mystery","search","#818cf8",["search","eye","key","gem"]],
 ["Romance","heartCrack","#f472b6",["heartCrack","heart","flower","gem"]],
 ["School","book","#38bdf8",["book","pencil","gradCap","award"]],
 ["Slice of Life","coffee","#34d399",["coffee","sofa","sun","heart"]],
 ["Supernatural","eye","#c084fc",["eye","moon","ghost","sparkle"]]];
export const BADGE_CATALOG:BadgeDef[]=[
 {id:"reputation",cat:"REPUTATION",name:"Reputation",desc:"Earned, never given. Upvotes, comments, posts, chat, forum, and groups add up to 10,000 at most.",
  icon:"feather",color:"#a78bfa",stat:"reputation",unit:"reputation",
  icons:["sprout","feather","wind","gem","planet","infinity"],
  steps:[[25,"Awakened"],[100,"Ascended"],[300,"Transcended"],[1000,"Mythic"],[2500,"Celestial"],[5000,"Eternal"]]},
 {id:"keyboard-warrior",cat:"ACTIVITY",name:"Keyboard Warrior",desc:"Always has something to say.",
  icon:"keyboard",color:"#f59e0b",stat:"comments",unit:"comments",
  icons:["pencil","msg","megaphone","users","keyboard"],
  steps:[[1,"First Words"],[10,"Chatterbox"],[50,"Debater"],[200,"Chatter"],[1000,"Keyboard Warrior"]]},
 {id:"forum-poster",cat:"ACTIVITY",name:"Forum Poster",desc:"Threads that get people talking.",
  icon:"megaphone",color:"#fb923c",stat:"forumPosts",unit:"forum posts",
  icons:["note","msg","megaphone","radio"],
  steps:[[1,"First Post"],[10,"Regular"],[50,"Poster"],[200,"Forum Poster"]]},
 {id:"reviewer",cat:"ACTIVITY",name:"Reviewer",desc:"Reviews other readers actually read.",
  icon:"feather",color:"#f472b6",stat:"reviews",unit:"reviews",
  icons:["pencil","feather","book","award"],
  steps:[[1,"First Review"],[5,"Reviewer"],[25,"Seasoned Reviewer"],[100,"Top Reviewer"]]},
 {id:"daily-streak",cat:"ACTIVITY",name:"Daily Streak",desc:"Finish a chapter every day. Longest streak counts.",
  icon:"flame",color:"#ef4444",stat:"streak",unit:"day streak",
  icons:["sparkle","candle","flame","wind","sun"],
  steps:[[3,"Spark"],[7,"Ember"],[30,"Wildfire"],[100,"Firestorm"],[365,"Undying"]]},
 {id:"power-reader",cat:"ACTIVITY",name:"Power Reader",desc:"The shelves never stay full for long.",
  icon:"bookmark",color:"#8b7cf6",stat:"bookmarks",unit:"bookmarks",
  icons:["bookmark","book","layers","glasses"],
  steps:[[5,"Avid Reader"],[25,"Bookworm"],[100,"Power Reader"],[200,"Bibliophile"]]},
 {id:"read-time",cat:"ACTIVITY",name:"Read Time",desc:"Hours disappear here, one finished chapter at a time.",
  icon:"clock",color:"#14b8a6",stat:"chaptersRead",unit:"chapters finished",
  icons:["clock","timer","hourglass","trophy","infinity"],
  steps:[[10,"Committed"],[50,"Master Reader"],[100,"Immortal"],[500,"Legend"],[1000,"Timeless"]]},
 {id:"list-curator",cat:"ACTIVITY",name:"List Curator",desc:"Taste, written down.",
  icon:"list",color:"#e93d82",stat:"lists",unit:"lists",
  icons:["list","listOrdered","palette","gem"],
  steps:[[1,"First List"],[3,"Curator"],[10,"Taste Maker"],[25,"List Curator"]]},
 {id:"superstar",cat:"ACTIVITY",name:"Superstar",desc:"A name people know.",
  icon:"star",color:"#facc15",stat:"reputation",unit:"reputation",
  icons:["star","sparkle","sun","crown"],
  steps:[[500,"Popular"],[1500,"Famous"],[4000,"Celebrity"],[8000,"Superstar"]]},
 {id:"uploader",cat:"ACTIVITY",name:"Uploader",desc:"Chapters you published for everyone else.",
  icon:"upload",color:"#22c55e",stat:"uploads",unit:"chapters uploaded",
  icons:["upload","layers","rocket","shield","crown"],
  steps:[[1,"First Chapter"],[25,"Uploader"],[100,"Prolific"],[500,"Veteran Uploader"],[1000,"Upload Master"]]},
 {id:"group-leader",cat:"ACTIVITY",name:"Group Leader",desc:"Leading a scanlator or uploader group.",
  icon:"users",color:"#60a5fa",stat:"groupsLed",unit:"groups led",
  icons:["user","users","crown"],
  steps:[[1,"Group Leader"],[3,"Team Captain"],[5,"Guild Master"]]},
 {id:"moment-maker",cat:"ACTIVITY",name:"Moment Maker",desc:"Panels worth saving, saved.",
  icon:"camera",color:"#a78bfa",stat:"moments",unit:"moments",
  icons:["camera","image","search","award"],
  steps:[[1,"First Moment"],[10,"Moment Maker"],[50,"Panel Hunter"],[200,"Moment Master"]]},
 ...([["Manga","book","#8b7cf6"],["Manhwa","layers","#2f7de1"],["Manhua","scroll","#e07b2a"],["Novel","feather","#14b8a6"]] as [string,string,string][])
  .map(([t,icon,color]):BadgeDef=>({id:"type-"+t.toLowerCase(),cat:"READING",name:t+" Specialist",
   desc:t==="Manga"?"Right to left, every time.":t==="Novel"?"Words first, pictures in your head.":"Full color, top to bottom.",
   icon,color,stat:"type:"+t,unit:"bookmarked "+t.toLowerCase(),
   icons:[icon,"heart","star","crown"],
   steps:[[1,"Reader"],[10,"Fan"],[30,"Specialist"],[100,"Devotee"]]})),
 ...BADGE_GENRE_DEFS.map(([g,icon,color,icons]):BadgeDef=>({id:"genre-"+g.toLowerCase().replace(/\s+/g,"-"),
   cat:"READING",name:g,desc:"Bookmark "+g+" series and wear it.",
   icon,color,stat:"genre:"+g,unit:"bookmarked "+g+" series",
   icons,
   steps:[[3,"Curious"],[10,"Fan"],[25,"Devotee"],[50,"Obsessed"]]})),
 {id:"genre-explorer",cat:"READING",name:"Genre Explorer",desc:"Every shelf, eventually.",
  icon:"compass",color:"#34d399",stat:"genreExplorer",unit:"genres bookmarked",
  icons:["compass","map","globe","rocket"],
  steps:[[3,"Tourist"],[6,"Wanderer"],[10,"Globetrotter"],[14,"Jack of All Trades"]]},
 {id:"series-finisher",cat:"READING",name:"Series Finisher",desc:"Endings matter.",
  icon:"trophy",color:"#34d399",stat:"completed",unit:"completed series",
  icons:["flag","check","mountain","trophy"],
  steps:[[1,"Finished One"],[5,"Completionist"],[20,"Marathoner"],[50,"Series Finisher"]]},
 {id:"critic",cat:"READING",name:"Critic",desc:"Stars with opinions.",
  icon:"star",color:"#fb7185",stat:"ratings",unit:"ratings",
  icons:["star","thumb","chart","crown"],
  steps:[[1,"First Rating"],[10,"Rater"],[50,"Critic"],[200,"Star Judge"]]},
 {id:"admin",cat:"ROLE",name:"Admin",desc:"Keeps Suica running.",
  icon:"shield",color:"#f87171",stat:"admin",unit:"",criteria:"Suica admin account",
  steps:[[1,"Admin"]]},
 {id:"trusted-uploader",cat:"ROLE",name:"Trusted Uploader",desc:"Publishes without review.",
  icon:"badgeCheck",color:"#38bdf8",stat:"trusted",unit:"",
  criteria:"Granted by an admin to uploaders who publish without review",
  steps:[[1,"Trusted Uploader"]]},
 {id:"premium",cat:"SUBSCRIPTION",name:"Premium",desc:"Suica Premium member.",
  icon:"crown",color:"#f5b83d",stat:"premium",unit:"",criteria:"Active Suica Premium",
  steps:[[1,"Premium"]]},
 {id:"early-adopter",cat:"SPECIAL",name:"Early Adopter",desc:"Here before it was cool.",
  icon:"rocket",color:"#fbbf24",stat:"early",unit:"",criteria:"One of Suica's first 100 readers",
  steps:[[1,"Early Adopter"]]},
 {id:"veteran",cat:"SPECIAL",name:"Veteran",desc:"Still here, still reading.",
  icon:"history",color:"#94a3b8",stat:"veteranDays",unit:"days on Suica",
  icons:["history","calendar","shield","tree"],
  steps:[[30,"Regular"],[180,"Veteran"],[365,"Old Guard"],[730,"Ancient One"]]},
 {id:"night-owl",cat:"SPECIAL",name:"Night Owl",desc:"One more chapter, said at 2 AM.",
  icon:"moon",color:"#818cf8",stat:"nightOwl",unit:"late-night posts",
  icons:["moon","owl","ghost"],
  steps:[[1,"Night Owl"],[10,"Midnight Reader"],[50,"Creature of the Night"]]}];
export const BADGE_CATS=["REPUTATION","ACTIVITY","READING","ROLE","SUBSCRIPTION","SPECIAL"];

export const badgeDefById = new Map(BADGE_CATALOG.map(d => [d.id, d]));
export const badgeValue = (stats: BadgeStats | null | undefined, d: BadgeDef) =>
  Number(stats?.[d.stat] || 0);
export const badgeTierIdx = (stats: BadgeStats | null | undefined, d: BadgeDef) =>
  d.steps.reduce((acc, [need], i) => badgeValue(stats, d) >= need ? i : acc, -1);
export const badgeEarned = (stats: BadgeStats | null | undefined, d: BadgeDef) =>
  badgeTierIdx(stats, d) >= 0;
export type BadgeState = BadgeDef & { value: number; tierIdx: number; earned: boolean };
// Ikon tier tertentu; tier di luar rentang di-clamp ke ujung terdekat.
export const badgeTierIcon=(d:BadgeDef,tierIdx:number):string=>
 d.icons?.[Math.min(d.icons.length-1,Math.max(0,tierIdx))]||d.icon;
// Warna badge makin terang tiap tier, sama dengan hosted.
export const badgeTierColor=(d:BadgeDef,tierIdx:number):string=>tierIdx<=0?d.color
 :"color-mix(in srgb,"+d.color+" "+Math.max(45,100-tierIdx*13)+"%,#ffffff)";
// Katalog + keadaan user ini (nilai, tier sekarang, terkunci atau tidak).
export function badgeCatalog(stats: BadgeStats | null | undefined): BadgeState[] {
  return BADGE_CATALOG.map(d => {
    const tierIdx = badgeTierIdx(stats, d);
    return { ...d, icon: badgeTierIcon(d, tierIdx),
      value: badgeValue(stats, d), tierIdx, earned: tierIdx >= 0 };
  });
}
// Nama badge lama (pref equippedBadges versi nama, termasuk katalog
// self-host sebelumnya) dipetakan ke id stabil supaya equip lama tidak
// hilang. "Group Regular" dan "Type Specialist" tidak punya padanan di
// katalog sekarang, jadi dibuang saat dibaca.
const LEGACY_BADGE_NAMES: Record<string, string> = {
  Bookworm: "power-reader", Premium: "premium", "Premium Member": "premium",
  Uploader: "uploader", "Chapter Uploader": "uploader",
  "Forum Voice": "forum-poster", "Moment Hunter": "moment-maker",
  "Reading Streak": "daily-streak", "Veteran Reader": "veteran",
};
for (const d of BADGE_CATALOG) LEGACY_BADGE_NAMES[d.name] = d.id;
for (const tier of ["Diamond", "Platinum", "Gold", "Silver", "Bronze"])
  LEGACY_BADGE_NAMES[tier + " Uploader"] = "uploader";
export function normalizeBadgeId(value: unknown): string {
  const n = String(value || "").trim();
  if (badgeDefById.has(n)) return n;
  return LEGACY_BADGE_NAMES[n] || "";
}
export function parseEquippedBadges(value: unknown): string[] {
  const rows = Array.isArray(value) ? value : String(value || "").split(",");
  return [...new Set(rows.map(normalizeBadgeId).filter(Boolean))];
}
export const badgeSlotLimit = (premium: boolean) => premium ? 5 : 2;
// Validasi equip: semua badge harus dikenal + sudah earned + dalam slot.
// Mengembalikan daftar id ternormalisasi, atau pesan error.
export function validateEquippedBadges(
  value: unknown, stats: BadgeStats | null | undefined, premium: boolean,
): { ok: true; badges: string[] } | { ok: false; message: string } {
  const rawParts = (Array.isArray(value) ? value : String(value || "").split(","))
    .map(x => String(x).trim()).filter(Boolean);
  const badges = parseEquippedBadges(value);
  if (badges.length !== new Set(rawParts).size)
    return { ok: false, message: "That badge does not exist." };
  const slots = badgeSlotLimit(premium);
  if (badges.length > slots)
    return { ok: false, message: premium
      ? "You have 5 badge slots. Unequip one first."
      : "Free accounts get 2 badge slots. Premium opens 5." };
  for (const id of badges) {
    const def = badgeDefById.get(id);
    if (!def || !badgeEarned(stats, def))
      return { ok: false, message: "That badge is still locked. Reach its first tier before showing it next to your name." };
  }
  return { ok: true, badges };
}

// Animasi = >1 blok graphic-control GIF, atau chunk ANIM WebP. Dipakai
// client (preview emoji) dan server (nilai tersimpan) supaya sepakat.
export function isAnimatedImage(b:Uint8Array,mime:string):boolean{
 if(mime==="image/gif"){let n=0;for(let i=0;i+1<b.length;i++)
   if(b[i]===0x21&&b[i+1]===0xf9){n++;if(n>1)return true;}return false;}
 if(mime==="image/webp"){for(let i=12;i+3<b.length;i++)
   if(b[i]===0x41&&b[i+1]===0x4e&&b[i+2]===0x49&&b[i+3]===0x4d)return true;}
 return false;}
