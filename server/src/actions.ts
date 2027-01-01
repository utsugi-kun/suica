// Suica server actions: auth and all user interactions. Clean install: no dummy seed data.
import { defineAction, z, type ActionsModule, type Ctx } from "./sdk";
import { asc, desc, eq, and, inArray, isNull, or, sql } from "drizzle-orm";
import * as s from "./schema";
import {
  NOVEL_CONTENT_MAX, isNovelHtml, normalizeNovelContent, novelBlocks,
  novelContentToText, sanitizeNovelHtml,
} from "./novel-html";
import { cleanAdJsCode, isAdMode, safeAdHttpsUrl, sanitizeAdHtml } from "./ad-html";
import { normalizeCharacterRole, emptyBadgeStats, parseEquippedBadges, validateEquippedBadges, badgeSlotLimit, badgeDefById, badgeTierIdx, badgeTierIcon, badgeTierColor, isAnimatedImage, badgeCatalog, reputationScore, emptyRepRows, type BadgeStats, type RepRows } from "./shared-rules";

// Legacy unsalted djb2 hash: verify-only, so existing accounts can still
// sign in once and get rehashed to argon2id (see login). Never store new
// passwords with it.
function legacyHash(p:string){let h=5381;for(let i=0;i<200;i++){for(const c of p)h=((h*33)^c.charCodeAt(0))>>>0;}return "h"+h.toString(36);}
const isLegacyHash=(h:string)=>/^h[0-9a-z]+$/.test(h);
async function hashPassword(p:string):Promise<string>{
 return Bun.password.hash(p,{algorithm:"argon2id"});}
async function verifyPassword(stored:string,p:string):Promise<boolean>{
 if(!stored||stored==="seeded-no-login")return false;
 if(isLegacyHash(stored))return stored===legacyHash(p);
 try{return await Bun.password.verify(p,stored);}catch{return false;}}
const DAY=86400000;
const USERNAME_RE=/^[A-Za-z0-9_.-]{3,30}$/;
// Tipe seri yang berlaku. OEL/Other sudah dihapus dari seri/publish/search:
// data lama/unknown dinormalisasi ke Manga (fallback lama) saat dibaca dan
// ditulis, tanpa migrasi destruktif atau mengubah chapter/konten.
export const SERIES_TYPES=["Manga","Manhwa","Manhua","Novel"];
export const normalizeSeriesType=(t:unknown)=>SERIES_TYPES.includes(String(t))?String(t):"Manga";
// 9 tema situs (pref akun "theme"): token ringkas cerminan client
// THEMES + theme.css, dikirim ke web/app supaya picker-nya sama persis.
export const SITE_THEMES=[
 {name:"Classic",dark:true,bg:"#171717",surface:"#202020",panel:"#202020",text:"#f5f5f5",textSoft:"#d4d4d4",dim:"#a3a3a3",border:"#333333",accent:"#2b7de9",accent2:"#38a3f8",onAccent:"#ffffff"},
 {name:"Midnight",dark:true,bg:"#0a0f1e",surface:"#111830",panel:"#111830",text:"#eef2ff",textSoft:"#c7d2fe",dim:"#94a3c7",border:"#22305a",accent:"#6366f1",accent2:"#818cf8",onAccent:"#ffffff"},
 {name:"Void",dark:true,bg:"#050505",surface:"#0d0d10",panel:"#0d0d10",text:"#f4f2fa",textSoft:"#d8d3e8",dim:"#a49eb8",border:"#22222b",accent:"#8b5cf6",accent2:"#a78bfa",onAccent:"#ffffff"},
 {name:"Graphite",dark:true,bg:"#141415",surface:"#1d1d1f",panel:"#1d1d1f",text:"#f5f5f4",textSoft:"#d6d3d1",dim:"#a8a29e",border:"#2e2e30",accent:"#d1d5db",accent2:"#e5e7eb",onAccent:"#141415"},
 {name:"Plum",dark:true,bg:"#180f22",surface:"#221631",panel:"#221631",text:"#faf5ff",textSoft:"#e9d5ff",dim:"#bda8d6",border:"#382852",accent:"#a855f7",accent2:"#c084fc",onAccent:"#ffffff"},
 {name:"Ash",dark:true,bg:"#1c1917",surface:"#292524",panel:"#292524",text:"#fafaf9",textSoft:"#e7e5e4",dim:"#b8b0a8",border:"#3d3733",accent:"#d6d3d1",accent2:"#e7e5e4",onAccent:"#1c1917"},
 {name:"Jade",dark:true,bg:"#0a1512",surface:"#10201b",panel:"#10201b",text:"#ecfdf5",textSoft:"#c8ead9",dim:"#93b8a8",border:"#1e3a30",accent:"#10b981",accent2:"#34d399",onAccent:"#052e22"},
 {name:"Snowfall",dark:false,bg:"#f2f6fb",surface:"#ffffff",panel:"#ffffff",text:"#16222e",textSoft:"#33475c",dim:"#5b7186",border:"#d5e0ec",accent:"#0284c7",accent2:"#0ea5e9",onAccent:"#ffffff"},
 {name:"Gingerbread",dark:true,bg:"#201511",surface:"#2c1e17",panel:"#2c1e17",text:"#fdf6ec",textSoft:"#f3e2c7",dim:"#c9ab8c",border:"#453124",accent:"#e07840",accent2:"#f2a65a",onAccent:"#2a1503"}];
export const SITE_THEME_NAMES=SITE_THEMES.map(x=>x.name);
// Aturan password baru (register/reset/change/installer): min 8 + huruf
// besar + kecil + angka + simbol. Login TIDAK dicek aturan ini, jadi
// password lama yang lemah tetap bisa masuk lalu diganti sendiri.
export function passwordProblem(p:string):string|null{
 const missing:string[]=[];
 if(p.length<8)missing.push("at least 8 characters");
 if(!/[A-Z]/.test(p))missing.push("an uppercase letter");
 if(!/[a-z]/.test(p))missing.push("a lowercase letter");
 if(!/[0-9]/.test(p))missing.push("a number");
 if(!/[^A-Za-z0-9]/.test(p))missing.push("a symbol (e.g. ! ? - _)");
 return missing.length?"Password must contain "+missing.join(", ")+".":null;}
// Profile name = nama tampil (boleh spasi/unicode, tidak unik); username
// tetap handle unik untuk login/@mention. Kosong -> username.
const PROFILE_NAME_RE=/^[\p{L}\p{N}][\p{L}\p{N} ._'\u2019-]*$/u;
export function cleanProfileName(raw:unknown,fallback:string):string|null{
 const v=String(raw??"").replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim();
 if(!v)return fallback;
 if(v.length>40||!PROFILE_NAME_RE.test(v))return null;
 return v;}
export const displayName=(u:{profileName?:string|null;username:string})=>u.profileName?.trim()||u.username;
// ID publik acak untuk URL shareable (/series/<publicId>, dst.): 16
// karakter base62 dari CSPRNG (~95 bit, rejection sampling tanpa bias
// modulo), dibuat sekali, disimpan di kolom public_id, tidak berubah.
// Bukan turunan judul/id numerik, jadi tidak bisa ditebak dari URL lain.
const PUBLIC_ID_ALPHABET="0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export function newPublicId():string{
 let out="";
 while(out.length<16){
  const buf=new Uint8Array(24);crypto.getRandomValues(buf);
  for(const b of buf){if(b>=248)continue;out+=PUBLIC_ID_ALPHABET[b%62];if(out.length===16)break;}}
 return out;}
// Insert baris ber-public_id dengan retry bila tabrakan unique index
// (peluangnya sangat kecil, tapi insert tidak boleh gagal karenanya).
async function withPublicId<T>(insert:(publicId:string)=>Promise<T>):Promise<T>{
 for(let attempt=0;;attempt++){
  try{return await insert(newPublicId());}
  catch(e){
   if(attempt>=4||!/public_id|UNIQUE/i.test(String(e)))throw e;}}}
// Backfill public_id baris lama (sebelum migrasi 0018) sekali per DB
// per proses: baris yang sudah punya tidak disentuh, jadi URL stabil
// antar-restart/reload. Baris baru selalu dibuat dengan public_id.
const publicIdBackfilled=new WeakSet<object>();
export async function ensurePublicIds(ctx:Ctx):Promise<void>{
 const db=ctx.db<typeof s>();
 if(publicIdBackfilled.has(db as object))return;
 const tables=[s.series,s.chapters,s.groups,s.groupPosts,s.lists,s.users,s.communityPosts] as any[];
 for(const table of tables){
  const rows=await db.select({id:table.id}).from(table)
   .where(or(isNull(table.publicId),eq(table.publicId,"")));
  for(const row of rows)
   await withPublicId(publicId=>db.update(table).set({publicId})
    .where(eq(table.id,row.id)));}
 publicIdBackfilled.add(db as object);}
// In-memory sliding-window limiter for auth/code endpoints, keyed by
// account + client IP (ctx.ip from the server; "unknown" in tests).
// Single-process self-host: resets on restart, which is acceptable here.
const rateBuckets=new Map<string,number[]>();
function ratePrune(key:string,windowMs:number):number[]{
 const now=Date.now();
 const hits=(rateBuckets.get(key)||[]).filter(x=>now-x<windowMs);
 if(hits.length)rateBuckets.set(key,hits);else rateBuckets.delete(key);
 return hits;}
const rateExceeded=(key:string,limit:number,windowMs:number)=>ratePrune(key,windowMs).length>=limit;
function rateRecord(key:string,windowMs:number){
 const hits=ratePrune(key,windowMs);hits.push(Date.now());rateBuckets.set(key,hits);
 if(rateBuckets.size>5000){for(const k of rateBuckets.keys())ratePrune(k,windowMs);}}
const rateClear=(key:string)=>{rateBuckets.delete(key);};
// Baca body respons eksternal dengan batas byte keras (audit #45/#53):
// provider/katalog yang jahat/rusak tidak bisa menghabiskan memori
// server dengan body raksasa; kelebihan dipotong dan koneksi dibatalkan.
async function readBodyCapped(res:Response,maxBytes:number):Promise<Uint8Array>{
 const reader=res.body?.getReader();
 if(!reader)return new Uint8Array(0);
 const chunks:Uint8Array[]=[];let total=0;
 for(;;){const{done,value}=await reader.read();
  if(done)break;
  if(value){total+=value.length;
   if(total>maxBytes){await reader.cancel().catch(()=>undefined);
    throw new Error("response too large");}
   chunks.push(value);}}
 const out=new Uint8Array(total);let off=0;
 for(const c of chunks){out.set(c,off);off+=c.length;}
 return out;}
const readTextCapped=async(res:Response,maxBytes:number)=>
 new TextDecoder().decode(await readBodyCapped(res,maxBytes));
// Mutex in-process untuk klaim identitas (register/Google/first-admin,
// audit #25): single-process self-host, jadi serialisasi ini + unique
// index migrasi 0036 menutup race check-then-insert.
let authLock:Promise<unknown>=Promise.resolve();
function withAuthLock<T>(fn:()=>Promise<T>):Promise<T>{
 const run=authLock.then(fn,fn);authLock=run.catch(()=>undefined);return run;}
// View counting (series + chapter, guest included): one counted view per
// viewer per item per 30 minutes, so refresh/back-forward/remount and
// double taps never inflate the number. The client also guards with
// sessionStorage; this server claim is the backstop. In-memory like the
// rate limiter above (single-process self-host, resets on restart).
const VIEW_WINDOW_MS=30*60000;
const viewClaims=new Map<string,number>();
function claimView(key:string):boolean{
 const now=Date.now();
 if(viewClaims.size>10000)for(const [k,v] of viewClaims)if(now-v>=VIEW_WINDOW_MS)viewClaims.delete(k);
 const last=viewClaims.get(key);
 if(last&&now-last<VIEW_WINDOW_MS)return false;
 viewClaims.set(key,now);return true;}
const viewerKeyOf=(p:any,user:{id:number}|null,ctx:Ctx)=>{
 const v=String(p?.viewer||"");
 if(/^[A-Za-z0-9-]{8,64}$/.test(v))return "v:"+v;
 return user?"u:"+user.id:"ip:"+ipOf(ctx);};
const ipOf=(ctx:Ctx)=>ctx.ip||"unknown";
// Pencatatan views per hari (batch API-1) buat sort timeframe: dipanggil
// hanya saat claimView lulus, jadi angkanya persis view yang terhitung
// ke series.views. Hari = tanggal UTC. Tidak ada backfill: periode
// sebelum migrasi 0034 memang tidak tercatat (flag sufficientData).
async function recordSeriesViewDay(ctx:Ctx,seriesId:number){
 const day=new Date().toISOString().slice(0,10);
 await ctx.db<typeof s>().insert(s.seriesViewDays)
  .values({seriesId,day,views:1})
  .onConflictDoUpdate({target:[s.seriesViewDays.seriesId,s.seriesViewDays.day],
   set:{views:sql`${s.seriesViewDays.views}+1`}});}
// Login app Android lewat web: web (yang lolos Turnstile) minta kode
// sekali pakai 2 menit terikat state acak dari app, deep link
// suica://auth membawa kode+state, app menukarnya jadi sesi sendiri.
// Token sesi tidak pernah lewat deep link. In-memory seperti captcha.
const appAuthCodes=new Map<string,{userId:number;stateHash:string;challengeHash?:string;exp:number}>();
const appAuthRandom=()=>{const b=new Uint8Array(32);crypto.getRandomValues(b);
 return btoa(String.fromCharCode(...b)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");};
const appAuthHash=async(v:string)=>{const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v));
 return [...new Uint8Array(d)].map(x=>x.toString(16).padStart(2,"0")).join("");};
// Pref keys that must never leave the server in bootstrap prefs.
const SECRET_PREF_KEYS=new Set(["verifyCode","verifyCodeExp","verifyAttempts",
 "verifyTokenHash","verifyTokenExp",
 "resetCode","resetCodeExp","resetAttempts","resetTokenHash","resetTokenExp","apiKey","apiKeyHash","mobileTokens",
 "totpSecret","totpLastCounter","twoFactor","passkey","passwordPreVerify","pushTokens"]);
// JSON preference blobs (content prefs, home layout, continue-reading) run
// past the 500-char cap for plain prefs; they get a bigger cap plus a parse
// check so a truncated blob can never be stored. Content prefs are display
// filtering only — the adult gate above never reads them.
const JSON_PREF_KEYS=new Set(["contentPrefs","homeLayout","continueReading","bookmarkViews"]);
const publicPrefs=(rows:{key:string;value:string}[])=>
 Object.fromEntries(rows.filter(r=>!SECRET_PREF_KEYS.has(r.key)).map(r=>[r.key,r.value]));
// Adult = flagged, or an 18+ rating/genre/tag token (client mirrors this).
const ADULT_TOKENS=new Set(["18+","adult","erotica","pornographic","hentai","explicit"]);
const adultTokensIn=(v:unknown)=>String(v||"").split(",")
 .some(x=>ADULT_TOKENS.has(x.trim().toLowerCase()));
const isAdultSeries=(x:{adult:number;genres:string;tags:string;contentRating?:string})=>
 !!x.adult||adultTokensIn(x.genres)||adultTokensIn(x.tags)
 ||["erotica","pornographic"].includes(String(x.contentRating||"").toLowerCase());
const CONTENT_RATINGS=["Safe","Suggestive","Erotica","Pornographic"];
const DEMOGRAPHICS=["Shounen","Shoujo","Seinen","Josei"];
const normalizeDemographic=(v:unknown)=>DEMOGRAPHICS.find(d=>d.toLowerCase()===String(v||"").trim().toLowerCase())||"";
const normalizeContentRating=(p:any)=>{const raw=String(p?.contentRating||p?.rating||"").trim();
 const hit=CONTENT_RATINGS.find(r=>r.toLowerCase()===raw.toLowerCase());
 return hit||(forcesAdult(p)?"Erotica":"");};
const forcesAdult=(p:any)=>!!p?.adult||adultTokensIn(p?.genres)||adultTokensIn(p?.tags)
 ||["erotica","pornographic"].includes(String(p?.rating||p?.contentRating||"").trim().toLowerCase());
// DM channels are ID-based: dm:<minUserId>:<maxUserId>. Username channels
// from before this change are migrated in bootstrap (see migrateLegacyDms).
const dmChannel=(a:number,b:number)=>"dm:"+Math.min(a,b)+":"+Math.max(a,b);
const parseDmChannel=(channel:string):[number,number]|null=>{
 const m=/^dm:(\d+):(\d+)$/.exec(channel);if(!m)return null;
 const a=Number(m[1]),b=Number(m[2]);
 return a>0&&b>0&&a!==b?[a,b]:null;};
async function me(ctx:Ctx,token:string){if(!token)return null;const db=ctx.db<typeof s>();const [sess]=await db.select().from(s.sessions).where(eq(s.sessions.token,token));if(!sess)return null;
 // Session lifetime (admin setting, days; 0 = never expires).
 const site=await getSite(ctx).catch(()=>null);
 if(site&&site.sessionLifetimeDays>0&&Date.now()-sess.createdAt.getTime()>site.sessionLifetimeDays*DAY){
  await db.delete(s.sessions).where(eq(s.sessions.token,token));return null;}
 const [u]=await db.select().from(s.users).where(eq(s.users.id,sess.userId));return u??null;}
// Email terverifikasi disimpan sebagai pref emailVerified="1" (bukan
// kolom users); satu query batch buat semua payload user.
async function verifiedUserIds(ctx:Ctx):Promise<Set<number>>{
 const db=ctx.db<typeof s>();
 const rows=await db.select().from(s.prefs).where(eq(s.prefs.key,"emailVerified"));
 return new Set(rows.filter(r=>r.value==="1").map(r=>r.userId));}
async function pub(ctx:Ctx,u:typeof s.users.$inferSelect,verified?:boolean){return{id:u.id,publicId:u.publicId,username:u.username,profileName:displayName(u),role:u.role,bio:u.bio,hue:u.hue,avatarUrl:u.avatarBlobKey?await ctx.blobs.getUrl(u.avatarBlobKey).catch(()=>null):null,bannerUrl:u.bannerBlobKey?await ctx.blobs.getUrl(u.bannerBlobKey).catch(()=>null):null,emailVerified:verified??await getPref(ctx,u.id,"emailVerified")==="1",exp:u.exp,createdAt:u.createdAt.toISOString()};}
async function pubMe(ctx:Ctx,u:typeof s.users.$inferSelect,verified?:boolean){return{...(await pub(ctx,u,verified)),email:u.email};}
// Avatar upload: the client crops/compresses to a square first; the server still
// validates the declared type, the size, and the file's magic bytes.
const AVATAR_TYPES:Record<string,string>={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/gif":"gif"};
const AVATAR_MAX_BYTES=2500000;
function fromBase64(b64:string):Uint8Array{const bin=atob(b64);const out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out;}
function sniffImage(b:Uint8Array):string|null{
 if(b.length>3&&b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)return"image/jpeg";
 if(b.length>4&&b[0]===0x89&&b[1]===0x50&&b[2]===0x4e&&b[3]===0x47)return"image/png";
 if(b.length>4&&b[0]===0x47&&b[1]===0x49&&b[2]===0x46&&b[3]===0x38)return"image/gif";
 if(b.length>12&&b[0]===0x52&&b[1]===0x49&&b[2]===0x46&&b[3]===0x46&&b[8]===0x57&&b[9]===0x45&&b[10]===0x42&&b[11]===0x50)return"image/webp";
 return null;}
// Kandidat seri eksternal (cek duplikat saat tambah seri): cover hanya
// boleh diambil server dari host katalog yang dikenal persis ini, lewat
// https. Host lain (termasuk subdomain pstatic lain) ditolak supaya
// candidateCoverUrl tidak jadi celah SSRF/fetch sembarang.
export const CANDIDATE_COVER_HOSTS=["uploads.mangadex.org","covers.openlibrary.org","image-comic.pstatic.net","webtoon-phinf.pstatic.net","swebtoon-phinf.pstatic.net","s4.anilist.co","media.kitsu.app","books.google.com","books.googleusercontent.com"];
export function allowedCandidateCoverUrl(raw:unknown):string{
 try{const u=new URL(String(raw||""));
  return u.protocol==="https:"&&!u.username&&!u.password&&CANDIDATE_COVER_HOSTS.includes(u.hostname)?u.toString():"";}
 catch{return "";}}
// Parse hasil search Naver Webtoon (metadata saja) jadi kandidat manhwa.
// Bentuk respons bisa berubah, jadi semua field dibaca defensif dengan
// beberapa nama kunci cadangan; baris tanpa id/judul dilewati, dan
// kegagalan total menghasilkan [] (pencarian lain tetap jalan).
const NAVER_GENRES:Record<string,string>={FANTASY:"Fantasy",ACTION:"Action",ROMANCE:"Romance",
 MARTIAL_ARTS:"Martial Arts",DRAMA:"Drama",COMEDY:"Comedy",HORROR:"Horror",MYSTERY:"Mystery",
 SF:"Sci-Fi",SCIENCE_FICTION:"Sci-Fi",SLICE_OF_LIFE:"Slice of Life",DAILY:"Slice of Life",
 SCHOOL:"School",HISTORICAL:"Historical",ADVENTURE:"Adventure",SUPERNATURAL:"Supernatural",
 "판타지":"Fantasy","액션":"Action","로맨스":"Romance","무협":"Martial Arts","드라마":"Drama",
 "코미디":"Comedy","개그":"Comedy","공포":"Horror","미스터리":"Mystery","일상":"Slice of Life",
 "학원":"School","역사":"Historical","모험":"Adventure","오컬트":"Supernatural"};
export function parseNaverCandidates(json:any):any[]{
 const root=json?.searchWebtoonResult??json;
 const list=Array.isArray(root)?root
  :root?.searchViewList||root?.titleList||root?.list||json?.titleList||json?.searchViewList||[];
 if(!Array.isArray(list))return[];
 const out:any[]=[];const seen=new Set<string>();
 for(const t of list){
  if(!t||typeof t!=="object")continue;
  const externalId=String(t.titleId??t.id??t.contentId??"").trim();
  const title=String(t.titleName??t.title??t.name??"").trim();
  if(!externalId||!title||seen.has(externalId))continue;
  seen.add(externalId);
  const author=String(t.displayAuthor||t.author||t.writer
   ||(Array.isArray(t.communityArtists)?t.communityArtists[0]?.name:"")||"").trim();
  const rawGenres=(Array.isArray(t.genreList)?t.genreList:[])
   .map((g:any)=>({mapped:NAVER_GENRES[String(g?.type||"").toUpperCase()]
    ||NAVER_GENRES[String(g?.description||"").trim()],
    raw:String(g?.description||g?.type||"").trim()}));
  const genres=[...new Set(rawGenres.map((g:any)=>g.mapped).filter(Boolean))].slice(0,8);
  const tags=[...new Set(rawGenres.filter((g:any)=>!g.mapped&&g.raw).map((g:any)=>g.raw))].slice(0,8);
  out.push({source:"Naver",externalId,title,altTitles:"",
   type:"Manhwa",format:"Comic",
   status:(t.finished||t.finish||t.completed)?"Completed":(t.rest||t.hiatus||t.isRest)?"Hiatus":"Ongoing",
   author,artist:"",year:0,contentRating:(t.adult||t.nineteen||t.isAdult)?"Erotica":"Safe",
   genres:(genres.length?genres:["Fantasy"]).join(","),tags:tags.join(","),
   synopsis:String(t.synopsis||t.description||"").replace(/\s+/g," ").trim().slice(0,2000),
   adult:!!(t.adult||t.nineteen||t.isAdult),
   coverUrl:allowedCandidateCoverUrl(t.thumbnailUrl||t.thumbnail||t.imageUrl||t.coverUrl||"")});
  if(out.length>=6)break;}
 return out;}

// WEBTOON Inggris (webtoons.com Originals): kartu hasil search + halaman
// seri untuk genre/sinopsis/status. Metadata saja, parse defensif;
// kegagalan sumber ini menghasilkan [] seperti sumber lain.
const decodeHtml=(v:string)=>v.replace(/&amp;/g,"&").replace(/&quot;/g,'"')
 .replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">")
 .replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n)||32))
 .replace(/<[^>]*>/g," ").replace(/\s+/g," ").replace(/\s+([.,!?;:])/g,"$1").trim();
const WEBTOON_GENRES:Record<string,string>={fantasy:"Fantasy",action:"Action",
 romance:"Romance",drama:"Drama",comedy:"Comedy",horror:"Horror",
 thriller:"Thriller",mystery:"Mystery","slice-of-life":"Slice of Life",
 sports:"Sports",superhero:"Superhero",historical:"Historical",
 "martial-arts":"Martial Arts","sci-fi":"Sci-Fi",supernatural:"Supernatural",
 "heartwarming":"Slice of Life","informative":"Other","tips":"Other"};
export function parseWebtoonEnCandidates(html:string):any[]{
 const out:any[]=[];const seen=new Set<string>();
 const cardRe=/<a[^>]+href="([^"]*\/en\/([^/"]+)\/[^"]*\/list\?title_no=(\d+)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
 for(const m of String(html||"").matchAll(cardRe)){
  const href=decodeHtml(m[1]!),genreSlug=m[2]!.toLowerCase(),externalId=m[3]!;
  if(genreSlug==="canvas"||seen.has(externalId))continue;
  const body=m[4]!;
  const title=decodeHtml((body.match(/class="[^"]*\btitle\b[^"]*"[^>]*>([\s\S]*?)<\//i)||[])[1]
   ||(body.match(/alt="([^"]+)"/i)||[])[1]||"");
  if(!title)continue;seen.add(externalId);
  const author=decodeHtml((body.match(/class="[^"]*\bauthor\b[^"]*"[^>]*>([\s\S]*?)<\//i)||[])[1]||"");
  const cover=(body.match(/<img[^>]+src="([^"]+)"/i)||[])[1]||"";
  const adult=/data-title-unsuitable-for-children="true"|class="[^"]*\badult\b/i.test(m[0]);
  const genre=WEBTOON_GENRES[genreSlug];
  out.push({source:"Naver Webtoon",externalId,title,altTitles:"",type:"Manhwa",
   format:"Comic",status:"Ongoing",author,artist:"",year:0,
   genres:genre||"Fantasy",tags:genre?"":genreSlug,synopsis:"",adult,
   contentRating:adult?"Erotica":"Safe",
   coverUrl:allowedCandidateCoverUrl(decodeHtml(cover)),
   detailUrl:"https://www.webtoons.com"+(href.startsWith("/")?href:"/"+href)});
  if(out.length>=6)break;}
 return out;}
export function enrichWebtoonEnCandidate(c:any,html:string):any{
 const h=String(html||"");
 const meta=(name:string)=>decodeHtml((h.match(new RegExp(
  '<meta[^>]+(?:property|name)="'+name+'"[^>]+content="([^"]*)"',"i"))||[])[1]||"");
 const genreText=decodeHtml((h.match(/class="[^"]*\bgenre\b[^"]*"[^>]*>([\s\S]*?)<\//i)||[])[1]||"");
 const genres=[...new Set(genreText.split(/[,/]/).map(x=>x.trim()).filter(Boolean)
  .map(x=>WEBTOON_GENRES[x.toLowerCase().replace(/\s+/g,"-")]||x))].slice(0,8);
 const synopsis=decodeHtml((h.match(/class="[^"]*\bsummary\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i)||[])[1]
  ||meta("og:description")).slice(0,2000);
 const status=/\bCOMPLETED\b|class="[^"]*\bcompleted\b/i.test(h)?"Completed"
  :/\bHIATUS\b/i.test(h)?"Hiatus":"Ongoing";
 const author=c.author||decodeHtml((h.match(/class="[^"]*\bauthor\b[^"]*"[^>]*>([\s\S]*?)<\//i)||[])[1]||"");
 const {detailUrl,...rest}=c;
 return{...rest,author,status,synopsis,
  genres:(genres.length?genres:[c.genres||"Fantasy"]).join(",")}; }

// ---- Sumber novel eksternal (metadata saja, seperti sumber komik) ----
// Dulu novel cuma Open Library (katalog buku umum, sering tidak ketemu
// light/web novel). Sekarang ditambah AniList (light novel, format NOVEL),
// Kitsu (light novel, subtype novel), Syosetu/Narou (web novel Jepang,
// API resmi), dan Google Books; Open
// Library tetap jadi pelengkap. Semua parser defensif: respons rusak
// menghasilkan [] dan sumber lain tetap jalan.
const NOVEL_KNOWN_GENRES=["Action","Adventure","Comedy","Drama","Fantasy",
 "Historical","Horror","Martial Arts","Music","Mystery","Romance","School",
 "Sci-Fi","Slice of Life","Supernatural","Cyberpunk"];
const GENRE_ALIASES:Record<string,string>={"science fiction":"Sci-Fi",
 "sci fi":"Sci-Fi","slice-of-life":"Slice of Life","martial arts":"Martial Arts",
 "wuxia":"Martial Arts","xianxia":"Martial Arts","xuanhuan":"Martial Arts"};
function splitCandidateGenres(raw:string[]):{genres:string,tags:string}{
 const genres:string[]=[];const tags:string[]=[];
 for(const item of raw){
  const clean=String(item||"").replace(/\s+/g," ").trim();if(!clean)continue;
  const known=NOVEL_KNOWN_GENRES.find(g=>g.toLowerCase()===clean.toLowerCase())
   ||GENRE_ALIASES[clean.toLowerCase()];
  if(known){if(!genres.includes(known))genres.push(known);}
  else if(!tags.includes(clean))tags.push(clean);}
 return{genres:(genres.length?genres:["Fantasy"]).slice(0,8).join(","),
  tags:tags.slice(0,8).join(",")};}
export function parseAniListNovelCandidates(json:any):any[]{
 const list=Array.isArray(json)?json:json?.data?.Page?.media||json?.Page?.media||[];
 if(!Array.isArray(list))return[];
 const out:any[]=[];const seen=new Set<string>();
 for(const m of list){
  if(!m||typeof m!=="object")continue;
  const externalId=String(m.id??"").trim();
  const title=String(m.title?.english||m.title?.romaji||m.title?.native||"").trim();
  if(!externalId||!title||seen.has(externalId))continue;
  seen.add(externalId);
  const alt=[m.title?.romaji,m.title?.native,...(Array.isArray(m.synonyms)?m.synonyms:[])]
   .map((x:any)=>String(x||"").trim()).filter(x=>x&&x!==title);
  const staff=Array.isArray(m.staff?.edges)?m.staff.edges:[];
  const author=String((staff.find((e:any)=>/story|original creator/i.test(String(e?.role||"")))
   ||staff[0])?.node?.name?.full||"").trim();
  const rawGenres=Array.isArray(m.genres)?m.genres.map(String):[];
  const {genres,tags:genreTags}=splitCandidateGenres(rawGenres);
  const tagNames=(Array.isArray(m.tags)?m.tags:[])
   .filter((t:any)=>t&&!t.isMediaSpoiler&&!t.isGeneralSpoiler)
   .sort((a:any,b:any)=>(Number(b.rank)||0)-(Number(a.rank)||0))
   .map((t:any)=>String(t.name||"").trim()).filter(Boolean);
  const tags=[...new Set([...(genreTags?genreTags.split(","):[]),...tagNames])].slice(0,8);
  const adult=!!m.isAdult||rawGenres.some((g:string)=>/^hentai$/i.test(g));
  out.push({source:"AniList",externalId,title,
   altTitles:[...new Set(alt)].slice(0,6).join(", "),
   type:"Novel",format:"Novel",
   status:m.status==="FINISHED"?"Completed"
    :m.status==="HIATUS"||m.status==="CANCELLED"?"Hiatus":"Ongoing",
   author,artist:"",year:Number(m.startDate?.year)||0,
   contentRating:adult?"Pornographic"
    :rawGenres.some((g:string)=>/^ecchi$/i.test(g))?"Suggestive":"Safe",
   genres,tags:tags.join(","),
   synopsis:decodeHtml(String(m.description||"")).slice(0,2000),adult,
   coverUrl:allowedCandidateCoverUrl(m.coverImage?.extraLarge||m.coverImage?.large||"")});
  if(out.length>=6)break;}
 return out;}
export function parseKitsuNovelCandidates(json:any):any[]{
 const list=Array.isArray(json?.data)?json.data:[];
 const included=Array.isArray(json?.included)?json.included:[];
 const includedByKey=new Map<string,any>();
 for(const item of included){
  if(item&&typeof item==="object"&&item.id!=null&&item.type)
   includedByKey.set(String(item.type)+":"+String(item.id),item);}
 const out:any[]=[];const seen=new Set<string>();
 for(const m of list){
  const at=m?.attributes;if(!at||typeof at!=="object")continue;
  // Filter subtype di query, tapi tetap jaga di parser: katalog Kitsu
  // mencampur manga/manhwa/novel, yang diambil hanya novel.
  if(at.subtype&&String(at.subtype).toLowerCase()!=="novel")continue;
  const externalId=String(m.id??"").trim();
  const titles=at.titles&&typeof at.titles==="object"?at.titles:{};
  const title=String(titles.en||at.canonicalTitle||titles.en_jp||titles.ja_jp||"").trim();
  if(!externalId||!title||seen.has(externalId))continue;
  seen.add(externalId);
  const alt=[at.canonicalTitle,titles.en_jp,titles.ja_jp,
   ...(Array.isArray(at.abbreviatedTitles)?at.abbreviatedTitles:[])]
   .map((x:any)=>String(x||"").trim()).filter(x=>x&&x!==title);
  const relNames=(rel:any)=>((Array.isArray(rel?.data)?rel.data:[])
   .map((ref:any)=>includedByKey.get(String(ref?.type)+":"+String(ref?.id)))
   .map((item:any)=>String(item?.attributes?.title||item?.attributes?.name||"").trim())
   .filter(Boolean));
  const rawGenres=[...relNames(m.relationships?.categories),
   ...relNames(m.relationships?.genres)];
  const {genres,tags}=splitCandidateGenres(rawGenres);
  const ageRating=String(at.ageRating||"").trim().toUpperCase();
  const adult=!!at.nsfw||ageRating==="R18";
  const poster=at.posterImage&&typeof at.posterImage==="object"?at.posterImage:{};
  out.push({source:"Kitsu",externalId,title,
   altTitles:[...new Set(alt)].slice(0,6).join(", "),
   type:"Novel",format:"Novel",
   status:String(at.status||"").toLowerCase()==="finished"?"Completed":"Ongoing",
   author:"",artist:"",year:Number(String(at.startDate||"").slice(0,4))||0,
   contentRating:adult?"Pornographic":ageRating==="R"?"Suggestive":"Safe",
   genres,tags,
   synopsis:decodeHtml(String(at.synopsis||at.description||"")).slice(0,2000),
   adult,
   coverUrl:allowedCandidateCoverUrl(poster.large||poster.medium||poster.small||poster.original||"")});
  if(out.length>=6)break;}
 return out;}
const SYOSETU_GENRES:Record<number,string[]>={101:["Romance","Fantasy"],
 102:["Romance"],201:["Fantasy"],202:["Fantasy"],301:["Drama"],
 302:["Drama"],303:["Historical"],304:["Mystery"],305:["Horror"],
 306:["Action"],307:["Comedy"],401:["Sci-Fi"],402:["Sci-Fi"],
 403:["Sci-Fi"],404:["Horror","Sci-Fi"],9901:["Fantasy"],9902:[],
 9903:[],9904:["Fantasy"],9999:[],9801:[]};
export function parseSyosetuCandidates(json:any):any[]{
 // Respons API resmi: elemen pertama {allcount}, sisanya novel.
 const list=Array.isArray(json)?json.slice(1):[];
 const out:any[]=[];const seen=new Set<string>();
 for(const n of list){
  if(!n||typeof n!=="object")continue;
  const externalId=String(n.ncode||"").trim().toLowerCase();
  const title=String(n.title||"").trim();
  if(!externalId||!title||seen.has(externalId))continue;
  seen.add(externalId);
  const genreNames=SYOSETU_GENRES[Number(n.genre)]||[];
  const {genres}=splitCandidateGenres(genreNames);
  const keywords=String(n.keyword||"").split(/\s+/).map(x=>x.trim()).filter(Boolean);
  const tags=[...keywords,
   ...(Number(n.isbl)?["BL"]:[]),...(Number(n.isgl)?["GL"]:[]),
   ...(Number(n.istensei)?["Reincarnation"]:[]),
   ...(Number(n.istenni)?["Transported to Another World"]:[])];
  out.push({source:"Syosetu",externalId,title,altTitles:"",
   type:"Novel",format:"Novel",
   status:Number(n.isstop)?"Hiatus":Number(n.end)===0?"Completed":"Ongoing",
   author:String(n.writer||"").trim(),artist:"",
   year:Number(String(n.general_firstup||"").slice(0,4))||0,
   // R15 bukan 18+: Suggestive saja, tidak disembunyikan gerbang adult.
   contentRating:Number(n.isr15)?"Suggestive":"Safe",
   genres,tags:[...new Set(tags)].slice(0,8).join(","),
   synopsis:String(n.story||"").replace(/\s+/g," ").trim().slice(0,2000),
   adult:false,coverUrl:""});
  if(out.length>=6)break;}
 return out;}
export function parseGoogleBooksCandidates(json:any):any[]{
 const list=Array.isArray(json?.items)?json.items:[];
 const out:any[]=[];const seen=new Set<string>();
 for(const item of list){
  const v=item?.volumeInfo;if(!v||typeof v!=="object")continue;
  const externalId=String(item.id||"").trim();
  const title=String(v.title||"").trim();
  if(!externalId||!title||seen.has(externalId))continue;
  seen.add(externalId);
  const categories=(Array.isArray(v.categories)?v.categories:[])
   .flatMap((c:any)=>String(c).split("/").map(x=>x.trim()).filter(Boolean));
  const {genres,tags}=splitCandidateGenres(categories);
  const mature=String(v.maturityRating||"").toUpperCase()==="MATURE";
  const cover=String(v.imageLinks?.thumbnail||v.imageLinks?.smallThumbnail||"")
   .replace(/^http:\/\//,"https://");
  out.push({source:"Google Books",externalId,title,
   altTitles:String(v.subtitle||"").trim(),
   type:"Novel",format:"Novel",status:"Ongoing",
   author:String((Array.isArray(v.authors)?v.authors[0]:"")||"").trim(),artist:"",
   year:Number(String(v.publishedDate||"").slice(0,4))||0,
   contentRating:mature?"Suggestive":"Safe",genres,tags,
   synopsis:decodeHtml(String(v.description||"")).slice(0,2000),
   adult:mature,coverUrl:allowedCandidateCoverUrl(cover)});
  if(out.length>=5)break;}
 return out;}
// Admin notification switches: master + five categories. Verification/reset
// codes pass force=true so an admin switch can never lock a reader out of
// account recovery (the code may only exist in notifications when email is
// not connected).
// ---------- Group custom emojis (leader/admin upload, :name: shortcode) ----------
const EMOJI_MAX_PER_GROUP=100;
const EMOJI_MAX_BYTES=2*1024*1024;
const EMOJI_MAX_DIM=512;
const EMOJI_MIN_DIM=8;
// Shortcode: lowercase letters/numbers, "-" and "_" inside, max 32 chars.
function sanitizeEmojiName(raw:string):string{
 return String(raw||"").toLowerCase().replace(/\.[a-z0-9]+$/,"")
  .replace(/[^a-z0-9_-]+/g,"_").replace(/^[_-]+|[_-]+$/g,"").slice(0,32)
  .replace(/^[_-]+|[_-]+$/g,"");}
// Real pixel size from the file header (never trust the client): PNG IHDR,
// GIF logical screen, JPEG SOF segment, WebP VP8/VP8L/VP8X.
function imageSize(b:Uint8Array,mime:string):{width:number;height:number}|null{
 const be=(o:number)=>((b[o]??0)<<24)|((b[o+1]??0)<<16)|((b[o+2]??0)<<8)|(b[o+3]??0);
 const le16=(o:number)=>(b[o]??0)|((b[o+1]??0)<<8);
 if(mime==="image/png"&&b.length>=24)return{width:be(16),height:be(20)};
 if(mime==="image/gif"&&b.length>=10)return{width:le16(6),height:le16(8)};
 if(mime==="image/webp"&&b.length>=30){
  const tag=String.fromCharCode(b[12]??0,b[13]??0,b[14]??0,b[15]??0);
  if(tag==="VP8X")return{width:1+((b[24]??0)|((b[25]??0)<<8)|((b[26]??0)<<16)),
   height:1+((b[27]??0)|((b[28]??0)<<8)|((b[29]??0)<<16))};
  if(tag==="VP8L"&&b.length>=25){const v=(b[21]??0)|((b[22]??0)<<8)|((b[23]??0)<<16)|((b[24]??0)<<24);
   return{width:1+(v&0x3fff),height:1+((v>>14)&0x3fff)};}
  if(tag==="VP8 "&&b.length>=30)return{width:le16(26)&0x3fff,height:le16(28)&0x3fff};}
 if(mime==="image/jpeg"){
  let o=2;
  while(o+9<b.length){
   if(b[o]!==0xff){o++;continue;}
   const marker=b[o+1]??0;
   if(marker===0xd8||marker===0x01||(marker>=0xd0&&marker<=0xd7)){o+=2;continue;}
   const len=((b[o+2]??0)<<8)|(b[o+3]??0);
   if(len<2||o+2+len>b.length)return null;
   if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker))
    return{height:((b[o+5]??0)<<8)|(b[o+6]??0),width:((b[o+7]??0)<<8)|(b[o+8]??0)};
   o+=2+len;}}
 return null;}
async function notify(ctx:Ctx,userId:number,text:string,category="General",force=false,link=""){
 const site=await getSite(ctx);
 if(!force){
  if(!site.notificationsEnabled)return;
  const bucket=category==="New Chapters"?"notifNewChaptersEnabled"
   :category==="Upload Reviews"?"notifUploadReviewsEnabled"
   :category.startsWith("Group")?"notifGroupsEnabled"
   :category==="Account"||category==="Moderation"?"notifAccountEnabled"
   :"notifSocialEnabled";
  if(!site[bucket])return;}
 await ctx.db<typeof s>().insert(s.notifications).values({userId,text,category,target:link});
 // Push FCM best-effort: gagal push tidak pernah menggagalkan notifikasi
 // in-app / aksi pemicunya. Tanpa kredensial admin = no-op jujur.
 await sendPush(ctx,site,userId,text,category,link).catch(()=>undefined);}
// ---------- Upload workflow: draft -> ready -> review/scheduled -> published ----------
const EDITIONS=["Standard","Color","Volume","Uncensored"];
const isTrustedUploader=(u:typeof s.users.$inferSelect)=>u.role==="admin"||!!u.trustedUploader;
async function submittedToday(ctx:Ctx,userId:number){
 const db=ctx.db<typeof s>();const start=new Date();start.setUTCHours(0,0,0,0);
 const rows=await db.select().from(s.chapters).where(eq(s.chapters.uploaderId,userId));
 return rows.filter(c=>c.submittedAt&&c.submittedAt.getTime()>=start.getTime()).length;}
async function notifyAdmins(ctx:Ctx,text:string,category:string){
 const admins=(await ctx.db<typeof s>().select().from(s.users)).filter(u=>u.role==="admin"&&!u.banned);
 for(const a of admins)await notify(ctx,a.id,text,category);}
async function publishChapterRow(ctx:Ctx,ch:typeof s.chapters.$inferSelect){
 const db=ctx.db<typeof s>();
 await db.update(s.chapters).set({status:"published",scheduledAt:null}).where(eq(s.chapters.id,ch.id));
 await db.update(s.series).set({updatedAt:new Date()}).where(eq(s.series.id,ch.seriesId));
 const [ser]=await db.select().from(s.series).where(eq(s.series.id,ch.seriesId));
 if(ch.uploaderId)await maybeAutoTrust(ctx,ch.uploaderId);
 if(!ser||!ser.approved)return;
 const marks=await db.select().from(s.bookmarks).where(eq(s.bookmarks.seriesId,ch.seriesId));
 for(const m of marks)if(m.userId!==ch.uploaderId)
  await notify(ctx,m.userId,"New chapter: "+ser.title+" Ch. "+ch.number,"New Chapters",false,"suica://chapter/"+ch.id);}
async function promoteScheduled(ctx:Ctx){
 const db=ctx.db<typeof s>();const now=Date.now();
 const due=(await db.select().from(s.chapters)).filter(c=>c.status==="scheduled"&&c.scheduledAt&&c.scheduledAt.getTime()<=now);
 for(const ch of due){await publishChapterRow(ctx,ch);
  if(ch.uploaderId)await notify(ctx,ch.uploaderId,"Your scheduled chapter "+ch.number+" is now published.","Upload Reviews",false,"suica://chapter/"+ch.id);}}
// Where a publish intent lands for this uploader.
function publishLanding(user:typeof s.users.$inferSelect,scheduledAt:Date|null,site?:SiteSettings){
 if(!isTrustedUploader(user))return "review";
 if(scheduledAt&&scheduledAt.getTime()>Date.now()&&site?.scheduledReleasesEnabled!==false)return "scheduled";
 return "published";}
// Automatic trusted uploader: after N published (approved) chapters the
// uploader skips review + daily cap. 0 disables. Admins can still revoke
// manually, but the next publish (or saving the setting) re-promotes while
// the threshold is met \u2014 set it to 0 first for a permanent revocation.
async function maybeAutoTrust(ctx:Ctx,userId:number){
 const site=await getSite(ctx);
 if(site.trustedAutoApprovedChapters<=0)return false;
 const db=ctx.db<typeof s>();
 const [u]=await db.select().from(s.users).where(eq(s.users.id,userId));
 if(!u||u.role==="admin"||u.trustedUploader||u.banned)return false;
 const published=(await db.select().from(s.chapters).where(eq(s.chapters.uploaderId,userId)))
  .filter(c=>c.status==="published").length;
 if(published<site.trustedAutoApprovedChapters)return false;
 await db.update(s.users).set({trustedUploader:1}).where(eq(s.users.id,userId));
 await notify(ctx,userId,"You are now a trusted uploader ("+published+" published chapters): your series and chapters publish without admin review and without the daily cap.","Upload Reviews");
 return true;}
async function sweepAutoTrust(ctx:Ctx){
 const site=await getSite(ctx);
 if(site.trustedAutoApprovedChapters<=0)return 0;
 const db=ctx.db<typeof s>();
 const counts=new Map<number,number>();
 for(const c of await db.select().from(s.chapters))
  if(c.status==="published"&&c.uploaderId)counts.set(c.uploaderId,(counts.get(c.uploaderId)||0)+1);
 let promoted=0;
 for(const [uid,n] of counts)if(n>=site.trustedAutoApprovedChapters&&await maybeAutoTrust(ctx,uid))promoted++;
 return promoted;}
// Auto-hide reported content once open reports reach the admin threshold
// (0 = off). Hidden content disappears for the public; the author and
// admins still see it, and an admin unhides from Moderation (which also
// dismisses the open reports so it is not instantly re-hidden).
async function hideReportedTarget(ctx:Ctx,targetType:string,targetId:number):Promise<boolean>{
 const db=ctx.db<typeof s>();
 if(targetType==="comment"){
  const [c]=await db.select().from(s.comments).where(eq(s.comments.id,targetId));
  if(!c||c.hidden)return false;
  await db.update(s.comments).set({hidden:1}).where(eq(s.comments.id,targetId));
  await notify(ctx,c.userId,"Your comment was hidden pending admin review after multiple reports.","Moderation");
  return true;}
 if(targetType==="post"){
  const [post]=await db.select().from(s.posts).where(eq(s.posts.id,targetId));
  if(!post||post.hidden)return false;
  await db.update(s.posts).set({hidden:1}).where(eq(s.posts.id,targetId));
  await notify(ctx,post.userId,"Your community post was hidden pending admin review after multiple reports.","Moderation");
  return true;}
 if(targetType==="communityPost"){
  const [cp]=await db.select().from(s.communityPosts).where(eq(s.communityPosts.id,targetId));
  if(!cp||cp.hidden)return false;
  await db.update(s.communityPosts).set({hidden:1}).where(eq(s.communityPosts.id,targetId));
  await notify(ctx,cp.userId,"Your community forum post was hidden pending admin review after multiple reports.","Moderation");
  return true;}
 if(targetType==="series"){
  const [ser]=await db.select().from(s.series).where(eq(s.series.id,targetId));
  if(!ser||ser.hidden)return false;
  await db.update(s.series).set({hidden:1}).where(eq(s.series.id,targetId));
  if(ser.uploaderId)await notify(ctx,ser.uploaderId,"Your series was hidden pending admin review after multiple reports.","Moderation");
  return true;}
 return false;}
async function sweepAutoHide(ctx:Ctx):Promise<number>{
 const site=await getSite(ctx);
 if(site.autoHideReportThreshold<=0)return 0;
 const db=ctx.db<typeof s>();
 const counts=new Map<string,number>();
 for(const r of await db.select().from(s.reports))
  if(r.status==="open"&&r.targetType!=="user")
   counts.set(r.targetType+":"+r.targetId,(counts.get(r.targetType+":"+r.targetId)||0)+1);
 let hidden=0;
 for(const [key,n] of counts){
  if(n<site.autoHideReportThreshold)continue;
  const [type,id]=key.split(":");
  if(await hideReportedTarget(ctx,type!,Number(id)))hidden++;}
 if(hidden)await notifyAdmins(ctx,hidden+" reported item(s) were auto-hidden (threshold: "+site.autoHideReportThreshold+" open reports). Review them in Admin Dashboard, Moderation tab.","Moderation");
 return hidden;}
const emailConfigured=(site:SiteSettings)=>!!site.emailSenderEmail&&((site.emailProvider==="brevo"&&!!site.emailApiKey)||(site.emailProvider==="resend"&&!!site.emailResendApiKey));
async function addExp(ctx:Ctx,userId:number,n:number){const db=ctx.db<typeof s>();const [u]=await db.select().from(s.users).where(eq(s.users.id,userId));if(u)await db.update(s.users).set({exp:u.exp+n}).where(eq(s.users.id,userId));}
// Toggles an id inside a comma-separated pref (likedLists, savedLists, ...). Returns the new on/off state.
async function toggleIdPref(ctx:Ctx,userId:number,key:string,id:number):Promise<boolean>{
 const db=ctx.db<typeof s>();
 const [row]=await db.select().from(s.prefs).where(and(eq(s.prefs.userId,userId),eq(s.prefs.key,key)));
 const cur=(row?.value||"").split(",").filter(Boolean);const has=cur.includes(String(id));
 const next=has?cur.filter(x=>x!==String(id)):[...cur,String(id)];
 await db.delete(s.prefs).where(and(eq(s.prefs.userId,userId),eq(s.prefs.key,key)));
 await db.insert(s.prefs).values({userId,key,value:next.join(",")}).onConflictDoUpdate({target:[s.prefs.userId,s.prefs.key],set:{value:next.join(",")}});
 return !has;
}
async function removeIdPref(ctx:Ctx,userId:number,key:string,id:number):Promise<boolean>{
 const db=ctx.db<typeof s>();
 const [row]=await db.select().from(s.prefs).where(and(eq(s.prefs.userId,userId),eq(s.prefs.key,key)));
 const cur=(row?.value||"").split(",").filter(Boolean);if(!cur.includes(String(id)))return false;
 await db.delete(s.prefs).where(and(eq(s.prefs.userId,userId),eq(s.prefs.key,key)));
 await db.insert(s.prefs).values({userId,key,value:cur.filter(x=>x!==String(id)).join(",")}).onConflictDoUpdate({target:[s.prefs.userId,s.prefs.key],set:{value:cur.filter(x=>x!==String(id)).join(",")}});
 return true;
}

// ---------- Site settings (admin-controlled, applied across the site) ----------
type SiteSettings={
 siteName:string;tagline:string;announcement:string;announcementOn:boolean;
 maintenance:boolean;maintenanceMessage:string;registrationOpen:boolean;
 uploadApproval:boolean;commentsOpen:boolean;defaultContent:string;
 customGenres:string[];customTags:string[];
 seoDescription:string;seoKeywords:string;footerText:string;rulesText:string;
 logoUrl:string;faviconUrl:string;footerLinks:string;guideText:string;
 defaultTheme:string;homeRailsDefault:{id:string;on:boolean}[];
 chapterMaxPages:number;chapterPageMaxMb:number;chapterMaxTotalMb:number;
 newUploaderDailyCap:number;trustedAutoApprovedChapters:number;
 scheduledReleasesEnabled:boolean;seriesRequestsEnabled:boolean;groupCreationEnabled:boolean;
 groupCapPerUser:number;groupChatReputationGate:number;
 dmEnabled:boolean;communityPostingEnabled:boolean;leaderboardEnabled:boolean;
 commentMaxLength:number;autoHideReportThreshold:number;
 notificationsEnabled:boolean;notifNewChaptersEnabled:boolean;
 notifUploadReviewsEnabled:boolean;notifGroupsEnabled:boolean;
 notifSocialEnabled:boolean;notifAccountEnabled:boolean;
 publicApiKeysEnabled:boolean;premiumEnabled:boolean;premiumPageEnabled:boolean;premiumPriceText:string;
 premiumPerksText:string;
 adsEnabled:boolean;adText:string;adLink:string;
 adMode:string;adImageUrl:string;adCode:string;
 // Mode JS jaringan iklan: opt-in eksplisit + kode mentah yang hanya
 // dirender di iframe sandbox (lihat ad-html.ts). adReaderCloseSeconds
 // = hitung mundur tombol tutup iklan sela reader (0 = langsung bisa).
 adJsEnabled:boolean;adJsCode:string;
 adsReaderEnabled:boolean;adsBelowEnabled:boolean;
 adReaderEveryPages:number;adReaderEveryParagraphs:number;
 adReaderCloseSeconds:number;
 savedMediaQuota:number;commentImageAttachmentsEnabled:boolean;
 adminTwoFactorRequired:boolean;emailVerificationRequired:boolean;
 sessionLifetimeDays:number;
 emailProvider:string;emailSenderName:string;emailSenderEmail:string;emailApiKey:string;emailResendApiKey:string;
 siteUrl:string;
 smtpHost:string;smtpPort:number;smtpUser:string;smtpPass:string;
 paymentProvider:string;paymentPublicKey:string;paymentSecretKey:string;
 // Cloud storage for uploads (Admin Dashboard > Storage). Secrets are
 // server-only: adminData returns them masked, publicSite omits them.
 storageProvider:string;
 storageS3Endpoint:string;storageS3Region:string;storageS3Bucket:string;
 storageS3AccessKey:string;storageS3SecretKey:string;
 storageS3PublicBaseUrl:string;storageS3PathPrefix:string;
 storageBunnyZoneName:string;storageBunnyZonePassword:string;
 storageBunnyRegionEndpoint:string;storageBunnyCdnHostname:string;
 storageBunnyPathPrefix:string;
 // Captcha login/register: Turnstile bila site+secret key terisi admin,
 // selain itu slider/press-and-hold + honeypot + timing server.
 turnstileSiteKey:string;turnstileSecretKey:string;
 // Login Google langsung (OAuth Authorization Code + PKCE, tanpa
 // Clerk): secret server-only, admin hanya lihat masked has/last4,
 // client/app hanya menerima flag googleEnabled dari publicSite.
 googleAuthEnabled:boolean;googleClientId:string;googleClientSecret:string;
 // Push FCM app: service account JSON server-only (masked di admin),
 // project id publik-ish. Tanpa keduanya push no-op, in-app tetap jalan.
 pushEnabled:boolean;fcmProjectId:string;fcmServiceAccount:string;
 // Kunci GIPHY untuk pencarian GIF di composer: server-only seperti
 // secret Turnstile, client hanya menerima flag giphyEnabled.
 giphyApiKey:string;
};
const SITE_DEFAULTS:SiteSettings={
 siteName:"Suica",tagline:"Manga, manhwa, manhua, and novels, all in one place — keep your library tidy, make lists you'll actually come back to, and hang out with other readers.",
 announcement:"",announcementOn:false,maintenance:false,
 maintenanceMessage:"Suica is taking a short break for scheduled maintenance. We'll be back before long — thanks for your patience.",
 registrationOpen:true,uploadApproval:false,commentsOpen:true,defaultContent:"safe",
 customGenres:[],customTags:[],
 seoDescription:"Read manga, manhwa, manhua, and novels on Suica, keep track of what you're reading, build your own lists, and meet readers who love the same stories.",
 seoKeywords:"manga, manhwa, manhua, novel, webtoon, light novel",
 footerText:"",rulesText:"",logoUrl:"",faviconUrl:"",footerLinks:"",guideText:"",
 defaultTheme:"Classic",homeRailsDefault:[],
 chapterMaxPages:200,chapterPageMaxMb:4,chapterMaxTotalMb:300,
 newUploaderDailyCap:5,trustedAutoApprovedChapters:0,
 scheduledReleasesEnabled:true,seriesRequestsEnabled:true,groupCreationEnabled:true,
 groupCapPerUser:50,groupChatReputationGate:50,dmEnabled:true,communityPostingEnabled:true,
 leaderboardEnabled:true,commentMaxLength:2000,autoHideReportThreshold:0,
 notificationsEnabled:true,notifNewChaptersEnabled:true,notifUploadReviewsEnabled:true,
 notifGroupsEnabled:true,notifSocialEnabled:true,notifAccountEnabled:true,
 publicApiKeysEnabled:true,premiumEnabled:true,premiumPageEnabled:true,
 premiumPriceText:"",premiumPerksText:"",adsEnabled:false,adText:"",adLink:"",
 adMode:"text",adImageUrl:"",adCode:"",adJsEnabled:false,adJsCode:"",
 adsReaderEnabled:true,adsBelowEnabled:true,
 adReaderEveryPages:5,adReaderEveryParagraphs:8,adReaderCloseSeconds:5,
 savedMediaQuota:2000,commentImageAttachmentsEnabled:true,
 adminTwoFactorRequired:false,emailVerificationRequired:false,sessionLifetimeDays:30,
 emailProvider:"none",emailSenderName:"Suica",emailSenderEmail:"",emailApiKey:"",emailResendApiKey:"",siteUrl:"",
 smtpHost:"",smtpPort:587,smtpUser:"",smtpPass:"",
 paymentProvider:"none",paymentPublicKey:"",paymentSecretKey:"",
 storageProvider:"local",
 storageS3Endpoint:"",storageS3Region:"",storageS3Bucket:"",
 storageS3AccessKey:"",storageS3SecretKey:"",
 storageS3PublicBaseUrl:"",storageS3PathPrefix:"",
 storageBunnyZoneName:"",storageBunnyZonePassword:"",
 storageBunnyRegionEndpoint:"",storageBunnyCdnHostname:"",
 storageBunnyPathPrefix:"",
 turnstileSiteKey:"",turnstileSecretKey:"",giphyApiKey:"",
 googleAuthEnabled:false,googleClientId:"",googleClientSecret:"",
 pushEnabled:false,fcmProjectId:"",fcmServiceAccount:"",
};
// Must match HOME_SECTIONS in the client.
const HOME_RAIL_IDS=["continue","updatesForYou","bookmarks","hotUpdates","updated","popular","rising","hotArrivals","mostBookmarked","recommended","because","community","spotlight","listsForYou","topLists","talked","added","rated","hotLists","hiddenGems","newLists","binge","oneSitting","polarizing"];
async function getSite(ctx:Ctx):Promise<SiteSettings>{
 const rows=await ctx.db<typeof s>().select().from(s.siteSettings);
 const raw:Record<string,string>=Object.fromEntries(rows.map(r=>[r.key,r.value]));
 const str=(k:string,d:string)=>raw[k]!==undefined?raw[k]!:d;
 const bool=(k:string,d:boolean)=>raw[k]!==undefined?raw[k]==="1":d;
 const list=(k:string)=>{try{const v=JSON.parse(raw[k]||"[]");return Array.isArray(v)?v.filter((x:unknown)=>typeof x==="string"):[];}catch{return[];}};
 const num=(k:string,d:number,min:number,max:number)=>{const v=Math.floor(Number(raw[k]));return Number.isFinite(v)?Math.min(max,Math.max(min,v)):d;};
 const THEME_NAMES=SITE_THEME_NAMES;
 const httpsUrl=(k:string)=>{const v=str(k,"").trim();return /^https:\/\/[^\s]+\.[^\s]+$/.test(v)?v:"";};
 const homeRails=(()=>{try{const v=JSON.parse(raw.homeRailsDefault||"[]");
  if(!Array.isArray(v))return[];
  const seen=new Set<string>();const out:{id:string;on:boolean}[]=[];
  for(const x of v){const id=String(x?.id||"");
   if(HOME_RAIL_IDS.includes(id)&&!seen.has(id)){seen.add(id);out.push({id,on:x?.on!==false});}}
  return out;}catch{return[];}})();
 return{
  siteName:str("siteName",SITE_DEFAULTS.siteName)||"Suica",
  tagline:str("tagline",SITE_DEFAULTS.tagline),
  announcement:str("announcement",""),announcementOn:bool("announcementOn",false),
  maintenance:bool("maintenance",false),
  maintenanceMessage:str("maintenanceMessage",SITE_DEFAULTS.maintenanceMessage),
  registrationOpen:bool("registrationOpen",true),
  uploadApproval:bool("uploadApproval",false),
  commentsOpen:bool("commentsOpen",true),
  defaultContent:str("defaultContent","safe")==="adult"?"adult":"safe",
  customGenres:list("customGenres"),customTags:list("customTags"),
  seoDescription:str("seoDescription",SITE_DEFAULTS.seoDescription),
  seoKeywords:str("seoKeywords",SITE_DEFAULTS.seoKeywords),
  footerText:str("footerText",""),rulesText:str("rulesText",""),
  logoUrl:httpsUrl("logoUrl"),faviconUrl:httpsUrl("faviconUrl"),
  footerLinks:str("footerLinks",""),guideText:str("guideText",""),
  defaultTheme:THEME_NAMES.includes(str("defaultTheme","Classic"))?str("defaultTheme","Classic"):"Classic",
  homeRailsDefault:homeRails,
  chapterMaxPages:num("chapterMaxPages",200,1,1000),
  chapterPageMaxMb:num("chapterPageMaxMb",4,1,25),
  chapterMaxTotalMb:num("chapterMaxTotalMb",300,1,2000),
  newUploaderDailyCap:num("newUploaderDailyCap",5,0,100),
  trustedAutoApprovedChapters:num("trustedAutoApprovedChapters",0,0,1000),
  scheduledReleasesEnabled:bool("scheduledReleasesEnabled",true),
  seriesRequestsEnabled:bool("seriesRequestsEnabled",true),
  groupCreationEnabled:bool("groupCreationEnabled",true),
  groupCapPerUser:num("groupCapPerUser",50,1,500),
  groupChatReputationGate:num("groupChatReputationGate",50,0,100000),
  dmEnabled:bool("dmEnabled",true),
  communityPostingEnabled:bool("communityPostingEnabled",true),
  leaderboardEnabled:bool("leaderboardEnabled",true),
  commentMaxLength:num("commentMaxLength",2000,50,10000),
  autoHideReportThreshold:num("autoHideReportThreshold",0,0,100),
  notificationsEnabled:bool("notificationsEnabled",true),
  notifNewChaptersEnabled:bool("notifNewChaptersEnabled",true),
  notifUploadReviewsEnabled:bool("notifUploadReviewsEnabled",true),
  notifGroupsEnabled:bool("notifGroupsEnabled",true),
  notifSocialEnabled:bool("notifSocialEnabled",true),
  notifAccountEnabled:bool("notifAccountEnabled",true),
  publicApiKeysEnabled:bool("publicApiKeysEnabled",true),
  premiumEnabled:bool("premiumEnabled",true),
  premiumPageEnabled:bool("premiumPageEnabled",true),
  premiumPriceText:str("premiumPriceText",""),premiumPerksText:str("premiumPerksText",""),
  adsEnabled:bool("adsEnabled",false),adText:str("adText",""),
  adLink:safeAdHttpsUrl(str("adLink",""))||"",
  adMode:isAdMode(str("adMode","text"))?str("adMode","text"):"text",
  adImageUrl:safeAdHttpsUrl(str("adImageUrl",""))||"",
  // Kode iklan disaring lagi di jalan keluar, bukan hanya saat disimpan.
  adCode:sanitizeAdHtml(str("adCode","")),
  adJsEnabled:bool("adJsEnabled",false),
  // Kode JS tidak disanitasi (sandbox iframe yang mengisolasi); hanya
  // dibersihkan dari karakter kontrol dan dibatasi panjangnya.
  adJsCode:cleanAdJsCode(str("adJsCode","")),
  adsReaderEnabled:bool("adsReaderEnabled",true),
  adsBelowEnabled:bool("adsBelowEnabled",true),
  adReaderEveryPages:num("adReaderEveryPages",5,1,50),
  adReaderEveryParagraphs:num("adReaderEveryParagraphs",8,1,50),
  adReaderCloseSeconds:num("adReaderCloseSeconds",5,0,60),
  savedMediaQuota:num("savedMediaQuota",2000,1,100000),
  commentImageAttachmentsEnabled:bool("commentImageAttachmentsEnabled",true),
  adminTwoFactorRequired:bool("adminTwoFactorRequired",false),
  emailVerificationRequired:bool("emailVerificationRequired",false),
  sessionLifetimeDays:num("sessionLifetimeDays",30,0,365),
  emailProvider:str("emailProvider","none"),emailSenderName:str("emailSenderName","Suica"),
  emailSenderEmail:str("emailSenderEmail",""),emailApiKey:str("emailApiKey",""),emailResendApiKey:str("emailResendApiKey",""),
  // Site URL publik (basis link reset password): https, atau http
  // khusus localhost untuk dev; selain itu dianggap kosong.
  siteUrl:(()=>{const v=str("siteUrl","").trim().replace(/\/+$/,"");
   return /^https:\/\/[^\s/]+$/.test(v)||/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(v)?v:"";})(),
  smtpHost:str("smtpHost",""),smtpPort:Number(raw.smtpPort)||587,
  smtpUser:str("smtpUser",""),smtpPass:str("smtpPass",""),
  paymentProvider:str("paymentProvider","none"),
  paymentPublicKey:str("paymentPublicKey",""),paymentSecretKey:str("paymentSecretKey",""),
  storageProvider:["s3","bunny"].includes(str("storageProvider","local"))?str("storageProvider","local"):"local",
  storageS3Endpoint:str("storageS3Endpoint",""),storageS3Region:str("storageS3Region",""),
  storageS3Bucket:str("storageS3Bucket",""),storageS3AccessKey:str("storageS3AccessKey",""),
  storageS3SecretKey:str("storageS3SecretKey",""),
  storageS3PublicBaseUrl:str("storageS3PublicBaseUrl",""),storageS3PathPrefix:str("storageS3PathPrefix",""),
  storageBunnyZoneName:str("storageBunnyZoneName",""),storageBunnyZonePassword:str("storageBunnyZonePassword",""),
  storageBunnyRegionEndpoint:str("storageBunnyRegionEndpoint",""),
  storageBunnyCdnHostname:str("storageBunnyCdnHostname",""),storageBunnyPathPrefix:str("storageBunnyPathPrefix",""),
  turnstileSiteKey:str("turnstileSiteKey",""),turnstileSecretKey:str("turnstileSecretKey",""),
  giphyApiKey:str("giphyApiKey",""),
  googleAuthEnabled:bool("googleAuthEnabled",false),
  googleClientId:str("googleClientId","").trim(),
  googleClientSecret:str("googleClientSecret",""),
  pushEnabled:bool("pushEnabled",false),
  fcmProjectId:str("fcmProjectId","").trim(),
  fcmServiceAccount:str("fcmServiceAccount",""),
 };
}
async function setSite(ctx:Ctx,key:string,value:string){
 const db=ctx.db<typeof s>();
 await db.delete(s.siteSettings).where(eq(s.siteSettings.key,key));
 await db.insert(s.siteSettings).values({key,value});
}
// ---------- Push FCM (HTTP v1, service account admin) ----------
// Token device app di pref pushTokens (JSON, maks 10, secret pref).
// Kirim hanya bila pushEnabled + project id + service account valid;
// selain itu no-op. OAuth2 JWT RS256 via WebCrypto (hosted/self-host sama).
type PushDev={token:string;platform:string;updatedAt:number};
const fcmConfigured=(site:SiteSettings)=>site.pushEnabled&&!!site.fcmProjectId.trim()&&!!site.fcmServiceAccount.trim();
async function loadPushDevs(ctx:Ctx,userId:number):Promise<PushDev[]>{
 try{const v=JSON.parse(await getPref(ctx,userId,"pushTokens")||"[]");
  return Array.isArray(v)?v.filter(d=>d&&typeof d.token==="string"&&d.token):[];}
 catch{return[];}}
async function savePushDevs(ctx:Ctx,userId:number,devs:PushDev[]){
 await setPref(ctx,userId,"pushTokens",devs.length?JSON.stringify(devs.slice(-10)):"");}
const b64url=(b:Uint8Array)=>btoa(String.fromCharCode(...b)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
let fcmTokenCache:{key:string;token:string;exp:number}|null=null;
async function fcmAccessToken(site:SiteSettings):Promise<string|null>{
 let sa:any;try{sa=JSON.parse(site.fcmServiceAccount);}catch{return null;}
 if(!sa?.client_email||!sa?.private_key)return null;
 const cacheKey=String(sa.client_email);
 if(fcmTokenCache&&fcmTokenCache.key===cacheKey&&fcmTokenCache.exp>Date.now()+60000)
  return fcmTokenCache.token;
 const nowS=Math.floor(Date.now()/1000);
 const head=b64url(new TextEncoder().encode(JSON.stringify({alg:"RS256",typ:"JWT"})));
 const body=b64url(new TextEncoder().encode(JSON.stringify({
  iss:sa.client_email,scope:"https://www.googleapis.com/auth/firebase.messaging",
  aud:"https://oauth2.googleapis.com/token",iat:nowS,exp:nowS+3600})));
 const pem=String(sa.private_key).replace(/-----BEGIN PRIVATE KEY-----/,"")
  .replace(/-----END PRIVATE KEY-----/,"").replace(/\s/g,"");
 const der=Uint8Array.from(atob(pem),c=>c.charCodeAt(0));
 const key=await crypto.subtle.importKey("pkcs8",der,
  {name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
 const sig=new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,
  new TextEncoder().encode(head+"."+body)));
 const jwt=head+"."+body+"."+b64url(sig);
 const ctl=new AbortController();const tm=setTimeout(()=>ctl.abort(),8000);
 try{
  const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",
   signal:ctl.signal,headers:{"content-type":"application/x-www-form-urlencoded"},
   body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:jwt})});
  if(!r.ok)return null;
  const j:any=await r.json().catch(()=>null);
  if(!j?.access_token)return null;
  fcmTokenCache={key:cacheKey,token:String(j.access_token),
   exp:Date.now()+(Number(j.expires_in)||3600)*1000};
  return fcmTokenCache.token;
 }finally{clearTimeout(tm);}}
async function sendPush(ctx:Ctx,site:SiteSettings,userId:number,text:string,
 category:string,link=""):Promise<{configured:boolean;sent:number;failed:number}>{
 if(!fcmConfigured(site))return{configured:false,sent:0,failed:0};
 const devs=await loadPushDevs(ctx,userId);
 if(!devs.length)return{configured:true,sent:0,failed:0};
 const access=await fcmAccessToken(site).catch(()=>null);
 if(!access)return{configured:true,sent:0,failed:devs.length};
 const url="https://fcm.googleapis.com/v1/projects/"
  +encodeURIComponent(site.fcmProjectId.trim())+"/messages:send";
 const dead=new Set<string>();let sent=0,failed=0;
 await Promise.all(devs.map(async d=>{
  const ctl=new AbortController();const tm=setTimeout(()=>ctl.abort(),8000);
  try{
   const r=await fetch(url,{method:"POST",signal:ctl.signal,
    headers:{authorization:"Bearer "+access,"content-type":"application/json"},
    body:JSON.stringify({message:{token:d.token,
     notification:{title:site.siteName||"Suica",body:text.slice(0,240)},
     data:{url:link||"suica://notifications",category},
     android:{priority:"high",notification:{channel_id:"suica-default"}}}})});
   if(r.ok){sent++;return;}
   failed++;
   const j:any=await r.json().catch(()=>null);
   const code=String(j?.error?.details?.[0]?.errorCode||j?.error?.status||"");
   if(r.status===404||code==="UNREGISTERED")dead.add(d.token);
  }catch{failed++;}finally{clearTimeout(tm);}}));
 if(dead.size)await savePushDevs(ctx,userId,devs.filter(d=>!dead.has(d.token)));
 return{configured:true,sent,failed};}
// viewerPremium (Premium atau admin): isi iklan tidak ikut dikirim sama
// sekali, bukan hanya disembunyikan client. adminData memakai default
// false supaya form Admin > Ads tetap melihat nilai tersimpan.
function publicSite(site:SiteSettings,viewerPremium=false){
 return{siteName:site.siteName,tagline:site.tagline,announcement:site.announcement,
  announcementOn:site.announcementOn,maintenance:site.maintenance,
  maintenanceMessage:site.maintenanceMessage,registrationOpen:site.registrationOpen,
  uploadApproval:site.uploadApproval,commentsOpen:site.commentsOpen,
  defaultContent:site.defaultContent,customGenres:site.customGenres,customTags:site.customTags,
  seoDescription:site.seoDescription,seoKeywords:site.seoKeywords,
  footerText:site.footerText,rulesText:site.rulesText,logoUrl:site.logoUrl,
  faviconUrl:site.faviconUrl,footerLinks:site.footerLinks,guideText:site.guideText,
  defaultTheme:site.defaultTheme,themes:SITE_THEMES,homeRailsDefault:site.homeRailsDefault,
  chapterMaxPages:site.chapterMaxPages,chapterPageMaxMb:site.chapterPageMaxMb,
  chapterMaxTotalMb:site.chapterMaxTotalMb,newUploaderDailyCap:site.newUploaderDailyCap,
  trustedAutoApprovedChapters:site.trustedAutoApprovedChapters,
  scheduledReleasesEnabled:site.scheduledReleasesEnabled,
  seriesRequestsEnabled:site.seriesRequestsEnabled,groupCreationEnabled:site.groupCreationEnabled,
  groupCapPerUser:site.groupCapPerUser,groupChatReputationGate:site.groupChatReputationGate,
  dmEnabled:site.dmEnabled,communityPostingEnabled:site.communityPostingEnabled,
  leaderboardEnabled:site.leaderboardEnabled,commentMaxLength:site.commentMaxLength,
  autoHideReportThreshold:site.autoHideReportThreshold,
  notificationsEnabled:site.notificationsEnabled,
  notifNewChaptersEnabled:site.notifNewChaptersEnabled,
  notifUploadReviewsEnabled:site.notifUploadReviewsEnabled,
  notifGroupsEnabled:site.notifGroupsEnabled,notifSocialEnabled:site.notifSocialEnabled,
  notifAccountEnabled:site.notifAccountEnabled,
  publicApiKeysEnabled:site.publicApiKeysEnabled,
  premiumEnabled:site.premiumEnabled,
  premiumPageEnabled:site.premiumPageEnabled,premiumPriceText:site.premiumPriceText,
  premiumPerksText:site.premiumPerksText,
  adsEnabled:site.adsEnabled,
  adText:viewerPremium?"":site.adText,adLink:viewerPremium?"":site.adLink,
  adMode:site.adMode,
  adImageUrl:viewerPremium?"":site.adImageUrl,
  // Kode hanya dikirim bila modenya aktif, dan tidak pernah ke
  // Premium/admin. adminData menimpa dua field ini dengan nilai
  // tersimpan supaya form Admin > Ads tetap lengkap.
  adCode:viewerPremium||site.adMode!=="code"?"":site.adCode,
  adJsEnabled:site.adJsEnabled,
  adJsCode:viewerPremium||site.adMode!=="js"||!site.adJsEnabled?"":site.adJsCode,
  adsReaderEnabled:site.adsReaderEnabled,adsBelowEnabled:site.adsBelowEnabled,
  adReaderEveryPages:site.adReaderEveryPages,
  adReaderEveryParagraphs:site.adReaderEveryParagraphs,
  adReaderCloseSeconds:site.adReaderCloseSeconds,
  savedMediaQuota:site.savedMediaQuota,
  commentImageAttachmentsEnabled:site.commentImageAttachmentsEnabled,
  adminTwoFactorRequired:site.adminTwoFactorRequired,
  emailVerificationRequired:site.emailVerificationRequired,
  sessionLifetimeDays:site.sessionLifetimeDays,
  emailConfigured:emailConfigured(site),
  // Hanya mode + site key publik; secret Turnstile tidak pernah keluar.
  captchaMode:turnstileConfigured(site)?"turnstile":"slider",
  turnstileSiteKey:turnstileConfigured(site)?site.turnstileSiteKey:"",
  paymentConfigured:site.paymentProvider!=="none"&&!!site.paymentPublicKey,
  // Hanya flag-nya; kunci GIPHY tidak pernah keluar ke client.
  giphyEnabled:!!site.giphyApiKey.trim(),
  // Tombol Google hanya bila toggle on + Client ID + secret terisi.
  googleEnabled:googleConfigured(site),
  // Flag push saja; service account tidak pernah keluar ke client.
  pushEnabled:fcmConfigured(site)};
}
// Iklan reader app: payload yang sama persis aturan web (guest/free saja;
// Premium/admin tidak menerima isi iklan sama sekali, bukan disembunyikan
// client). null = tidak ada iklan (mati/toggle reader mati/Premium).
// Mode code sudah disanitasi allowlist, mode js hanya bila opt-in admin
// dan app wajib merendernya di WebView sandbox (tanpa JS bridge/cookie).
function readerAds(site:SiteSettings,viewerPremium:boolean){
 if(!site.adsEnabled||!site.adsReaderEnabled||viewerPremium)return null;
 return{mode:site.adMode,text:site.adText,link:site.adLink,
  imageUrl:site.adImageUrl,
  code:site.adMode==="code"?site.adCode:"",
  jsEnabled:site.adJsEnabled,
  jsCode:site.adMode==="js"&&site.adJsEnabled?site.adJsCode:"",
  closeSeconds:site.adReaderCloseSeconds,
  everyPages:site.adReaderEveryPages,
  everyParagraphs:site.adReaderEveryParagraphs,
  premiumEnabled:site.premiumEnabled};}
// Konfirmasi kuat hapus seri: ketik judul persis + password (bila akun
// punya password; akun Google tanpa password lolos seperti reauthOk) +
// TOTP (bila aktif; anti-replay verifyTotp membakar counter-nya).
// Urutan judul -> password -> TOTP supaya kode TOTP tidak terbakar
// percuma saat password salah.
async function strongDeleteOk(ctx:Ctx,user:typeof s.users.$inferSelect,
 title:string,p:any):Promise<{ok:false;message:string}|null>{
 if(String(p?.confirmTitle||"").trim()!==title.trim())
  return{ok:false,message:"Type the series title exactly to confirm deletion."};
 const reauth=await reauthOk(ctx,user,String(p?.password||""),
  "Enter your password to confirm deleting this series.");
 if(reauth)return reauth;
 if(user.totpEnabled&&user.totpSecret
  &&!await verifyTotp(ctx,user.id,user.totpSecret,String(p?.totpCode||p?.code||"")))
  return{ok:false,message:"Enter a valid authenticator code to confirm deleting this series."};
 return null;}
async function audit(ctx:Ctx,adminId:number,action:string,detail:string){
 await ctx.db<typeof s>().insert(s.auditLog).values({adminId,action,detail:detail.slice(0,500)});
}
// ---------- Captcha login/register ----------
// Turnstile aktif hanya bila admin mengisi site key DAN secret key.
// Selain itu fallback non-math: slider drag-to-verify / press-and-hold
// dengan challenge token diterbitkan server (kedaluwarsa 5 menit,
// sekali pakai), honeypot field yang harus kosong, dan minimum fill
// timing yang diukur server dari waktu token diterbitkan. Server
// memverifikasi token + timing + honeypot + durasi drag/hold yang
// masuk akal; state client saja tidak pernah cukup.
const turnstileConfigured=(site:SiteSettings)=>!!site.turnstileSiteKey.trim()&&!!site.turnstileSecretKey.trim();
const CAPTCHA_TTL_MS=5*60000;
const CAPTCHA_MIN_FILL_MS=800;
const captchaChallenges=new Map<string,{issuedAt:number;exp:number}>();
function pruneCaptchaChallenges(){
 const now=Date.now();
 for(const[k,v]of captchaChallenges)if(v.exp<now)captchaChallenges.delete(k);
 if(captchaChallenges.size>5000){let n=captchaChallenges.size-5000;
  for(const k of captchaChallenges.keys()){if(n--<=0)break;captchaChallenges.delete(k);}}}
function newCaptchaChallenge():{id:string}{
 pruneCaptchaChallenges();
 const id=crypto.randomUUID();const now=Date.now();
 captchaChallenges.set(id,{issuedAt:now,exp:now+CAPTCHA_TTL_MS});
 return{id};}
// Verifikasi captcha auth. Fail closed: token hilang/kedaluwarsa/sudah
// dipakai, honeypot terisi, submit terlalu cepat, drag/hold tidak
// masuk akal, atau siteverify tidak terjangkau semuanya ditolak.
async function verifyCaptcha(ctx:Ctx,site:SiteSettings,args:{captchaId?:string;captchaHoneypot?:string;captchaHoldMs?:number;turnstileToken?:string}):Promise<string|null>{
 if(turnstileConfigured(site)){
  const token=String(args.turnstileToken||"").trim();
  if(!token)return"Complete the captcha check first.";
  try{
   const body=new URLSearchParams({secret:site.turnstileSecretKey,response:token});
   if(ctx.ip)body.set("remoteip",ctx.ip);
   const res=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",
    {method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body});
   if(!res.ok)return"Captcha verification failed. Try again.";
   const data=await res.json().catch(()=>null) as {success?:boolean}|null;
   return data?.success===true?null:"Captcha verification failed. Try again.";
  }catch{return"Captcha verification failed. Try again.";}}
 const id=String(args.captchaId||"");
 const entry=captchaChallenges.get(id);
 if(entry)captchaChallenges.delete(id); // sekali pakai
 if(!entry||entry.exp<Date.now())
  return"That verification expired. Slide to verify again and retry.";
 if(String(args.captchaHoneypot||"").trim())
  return"Verification failed. Try again.";
 if(Date.now()-entry.issuedAt<CAPTCHA_MIN_FILL_MS)
  return"That was a little too fast. Slide to verify again and retry.";
 const holdMs=Number(args.captchaHoldMs)||0;
 if(holdMs<350||holdMs>30000)
  return"Slide all the way to verify, then try again.";
 return null;}

// Email asli lewat API HTTPS provider terpilih (Brevo/Resend). SMTP hanya
// tersimpan: runtime ini tidak membuka soket SMTP, jadi jujur belum terhubung.
async function sendEmail(site:SiteSettings,to:string,subject:string,text:string,html?:string):Promise<{ok:boolean;message:string}>{
 if(site.emailProvider==="smtp")return{ok:false,message:"SMTP settings are saved, but SMTP sending is not connected in this runtime. Use Brevo or Resend to send real email."};
 if(site.emailProvider==="resend"){
  if(!site.emailResendApiKey||!site.emailSenderEmail)
   return{ok:false,message:"Email is not connected yet. Add a Resend API key and sender in Admin → Email."};
  try{
   const from=(site.emailSenderName||site.siteName).replace(/[<>"\r\n]/g,"").trim()+" <"+site.emailSenderEmail+">";
   const res=await fetch("https://api.resend.com/emails",{method:"POST",
    headers:{authorization:"Bearer "+site.emailResendApiKey,"content-type":"application/json"},
    body:JSON.stringify({from,to:[to],subject,text,...(html?{html}:{})})});
   if(res.ok)return{ok:true,message:"Email sent to "+to+" via Resend."};
   const body=await res.text().catch(()=>"");
   const hint=res.status===401||res.status===403?" Check the API key and that the sender domain is verified in Resend (DKIM/SPF DNS)."
    :res.status===429?" Resend quota/rate limit hit (free plan: 100 emails/day)."
    :res.status===422?" Check the sender email — its domain must be verified in Resend first.":"";
   return{ok:false,message:"Resend rejected the email ("+res.status+")."+hint+" "+body.slice(0,180)};
  }catch{return{ok:false,message:"Could not reach Resend. Check the API key and try again."};}
 }
 if(site.emailProvider!=="brevo"||!site.emailApiKey||!site.emailSenderEmail)
  return{ok:false,message:"Email is not connected yet. Add a Brevo or Resend API key and sender in Admin → Email."};
 try{
  const res=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",
   headers:{"api-key":site.emailApiKey,"content-type":"application/json",accept:"application/json"},
   body:JSON.stringify({sender:{name:site.emailSenderName||site.siteName,email:site.emailSenderEmail},
    to:[{email:to}],subject,textContent:text,...(html?{htmlContent:html}:{})})});
  if(res.ok)return{ok:true,message:"Email sent to "+to+" via Brevo."};
  const body=await res.text().catch(()=>"");
  return{ok:false,message:"Brevo rejected the email ("+res.status+"). "+body.slice(0,180)};
 }catch{return{ok:false,message:"Could not reach Brevo. Check the API key and try again."};}
}
// Email HTML sederhana yang aman di email client: satu button jelas
// (inline CSS, tanpa JS/gambar) + link polos sebagai fallback bila
// button tidak bisa diklik. Versi teks tetap dikirim bersamaan.
const escEmailHtml=(v:string)=>v.replace(/&/g,"&amp;").replace(/</g,"&lt;")
 .replace(/>/g,"&gt;").replace(/"/g,"&quot;");
function emailButtonHtml(site:SiteSettings,intro:string,buttonLabel:string,
 link:string,footer:string):string{
 const safeLink=escEmailHtml(link);
 return '<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#1f2937">'
  +'<p style="font-size:20px;font-weight:800;letter-spacing:.12em;margin:0 0 16px">'+escEmailHtml(site.siteName.toUpperCase())+'</p>'
  +'<p style="font-size:15px;line-height:1.6;margin:0 0 20px">'+escEmailHtml(intro)+'</p>'
  +'<p style="margin:0 0 20px"><a href="'+safeLink+'" style="display:inline-block;background:#0284c7;color:#ffffff;'
  +'font-size:15px;font-weight:700;text-decoration:none;padding:12px 28px;border-radius:10px">'
  +escEmailHtml(buttonLabel)+'</a></p>'
  +'<p style="font-size:13px;line-height:1.6;color:#6b7280;margin:0 0 8px">Button not working? Copy this link into your browser:<br>'
  +'<a href="'+safeLink+'" style="color:#0284c7;word-break:break-all">'+safeLink+'</a></p>'
  +'<p style="font-size:13px;line-height:1.6;color:#6b7280;margin:0">'+escEmailHtml(footer)+'</p></div>';}
// ---------- Reset password via link email ----------
// Token acak 32 byte; yang disimpan hanya hash SHA-256-nya di prefs
// (resetTokenHash + resetTokenExp), sekali pakai, kedaluwarsa 60 menit.
// Link membuka /reset-password?token=... yang menampilkan form password
// baru. Basis URL hanya Site URL admin (fail-closed): origin request
// bisa dipalsukan lewat X-Forwarded-Host, jadi tidak pernah dipakai
// untuk link email / redirect Google.
const RESET_TOKEN_TTL_MS=60*60000;
const resetTokenHash=appAuthHash;
// Bandingkan dua hash hex dengan waktu konstan (anti timing attack).
function hashEquals(a:string,b:string):boolean{
 if(a.length!==b.length)return false;let diff=0;
 for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
 return diff===0;}
// Basis URL publik untuk link email; kosong bila Site URL belum diisi
// admin, dan pemanggil wajib gagal dengan pesan jelas (jangan kirim
// link ber-host request). ctx tidak dipakai lagi, dipertahankan di
// tanda tangan supaya pemanggil lama tidak berubah.
function resetBaseUrl(site:SiteSettings,_ctx:Ctx):string{
 return site.siteUrl||"";}

// ---------- Login Google langsung (OAuth 2.0 Authorization Code + PKCE) ----------
// Tanpa Clerk/SDK: redirect ke Google, tukar code di server, verifikasi
// id_token RS256 terhadap JWKS Google (iss/aud/exp/nonce/email_verified).
// State/nonce/kode sekali pakai hanya disimpan HASH-nya di memori proses
// (single-process self-host, pola sama captcha/appAuthCodes); PKCE
// verifier diturunkan dari state + secret acak per-proses, jadi verifier
// mentah tidak pernah disimpan. Secret Google tidak pernah keluar server
// dan tidak pernah di-log; token/code juga tidak di-log.
const GOOGLE_AUTH_URL="https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL="https://oauth2.googleapis.com/token";
const GOOGLE_JWKS_URL="https://www.googleapis.com/oauth2/v3/certs";
const GOOGLE_STATE_TTL_MS=10*60000;
const GOOGLE_CODE_TTL_MS=5*60000;
// Akun Google-baru belum punya password: penanda ini tidak pernah cocok
// dengan password apa pun (verifyPassword menolaknya), dan Pengaturan
// mengizinkan set password pertama tanpa password lama. Unlink Google
// hanya boleh bila akun sudah punya password asli.
const NO_PASSWORD_HASH="google-no-password";
function hasPassword(u:{passHash:string}):boolean{
 return u.passHash.startsWith("$argon2id$")||isLegacyHash(u.passHash);}
function googleConfigured(site:SiteSettings):boolean{
 return site.googleAuthEnabled&&!!site.googleClientId.trim()&&!!site.googleClientSecret.trim();}
const b64urlBytes=(b:Uint8Array)=>btoa(String.fromCharCode(...b))
 .replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const b64urlDecode=(v:string):Uint8Array=>{
 const s=v.replace(/-/g,"+").replace(/_/g,"/");
 const bin=atob(s+"=".repeat((4-s.length%4)%4));
 const out=new Uint8Array(bin.length);
 for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);
 return out;};
const sha256Bytes=async(v:string)=>new Uint8Array(
 await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v)));
// Seam tes: smoke mengganti fetch Google (token + JWKS) dengan mock yang
// menandatangani id_token RS256 sungguhan; produksi selalu fetch asli.
type GoogleFetch=(input:string,init?:RequestInit)=>Promise<Response>;
let googleFetchImpl:GoogleFetch=(input,init)=>fetch(input,init);
let googleJwksCache:{keys:Map<string,CryptoKey>;exp:number}|null=null;
export function setGoogleFetchForTests(fn:GoogleFetch|null){
 googleFetchImpl=fn||((input,init)=>fetch(input,init));googleJwksCache=null;}
const googleProcSecret=appAuthRandom();
type GoogleMode="web"|"app";
const googleStates=new Map<string,{mode:GoogleMode;nonceHash:string;
 verifierHash:string;redirectUri:string;exp:number;
 bindHash?:string;challengeHash?:string}>();
type GoogleCodeKind="web"|"app"|"totp-web"|"totp-app";
const googleCodes=new Map<string,{userId:number;kind:GoogleCodeKind;
 exp:number;attempts:number;bindHash?:string;challengeHash?:string}>();
function pruneGoogleMaps(){
 const now=Date.now();
 for(const[k,v]of googleStates)if(v.exp<now)googleStates.delete(k);
 for(const[k,v]of googleCodes)if(v.exp<now)googleCodes.delete(k);}
async function issueGoogleCode(userId:number,kind:GoogleCodeKind,
 bind?:{bindHash?:string;challengeHash?:string}):Promise<string>{
 pruneGoogleMaps();
 const code=appAuthRandom();
 googleCodes.set(await appAuthHash(code),
  {userId,kind,exp:Date.now()+GOOGLE_CODE_TTL_MS,attempts:0,
   bindHash:bind?.bindHash,challengeHash:bind?.challengeHash});
 return code;}
// Ikatan initiator (audit #9/#22): kode web hanya bisa ditukar browser
// yang memulai flow (cookie HttpOnly suica_google_bind dari start),
// kode app hanya app yang memegang verifier PKCE bila challenge
// dikirim saat start. Tanpa ikatan tersimpan (app lama) tetap jalan.
async function googleBindOk(ctx:Ctx,entry:{bindHash?:string;challengeHash?:string},
 verifier?:string):Promise<boolean>{
 if(entry.bindHash){
  const cookie=ctx.googleBind||"";
  if(!cookie||!hashEquals(await appAuthHash(cookie),entry.bindHash))return false;}
 if(entry.challengeHash){
  if(!verifier||!/^[A-Za-z0-9_-]{16,128}$/.test(verifier))return false;
  if(!hashEquals(await appAuthHash(verifier),entry.challengeHash))return false;}
 return true;}
// Sekali pakai: entri dibakar sebelum dicek, sukses atau gagal.
async function consumeGoogleCode(code:string,kind:GoogleCodeKind,
 ctx?:Ctx,verifier?:string)
 :Promise<number|null>{
 if(!/^[A-Za-z0-9_-]{20,128}$/.test(code))return null;
 const hash=await appAuthHash(code),entry=googleCodes.get(hash);
 if(entry)googleCodes.delete(hash);
 if(!entry||entry.kind!==kind||entry.exp<Date.now())return null;
 if(ctx&&!await googleBindOk(ctx,entry,verifier))return null;
 return entry.userId;}
// Pending TOTP tidak dibakar oleh kode salah (maks 5 percobaan), supaya
// user bisa coba kode 30-detik berikutnya tanpa login Google ulang.
async function peekGooglePending(code:string,kind:GoogleCodeKind)
 :Promise<{userId:number;attempts:number;bindHash?:string;challengeHash?:string}|null>{
 if(!/^[A-Za-z0-9_-]{20,128}$/.test(code))return null;
 const hash=await appAuthHash(code),entry=googleCodes.get(hash);
 if(!entry||entry.kind!==kind||entry.exp<Date.now()){
  if(entry)googleCodes.delete(hash);return null;}
 return entry;}
async function burnGooglePending(code:string){
 googleCodes.delete(await appAuthHash(code));}
async function googleJwksKey(kid:string):Promise<CryptoKey|null>{
 if(!googleJwksCache||googleJwksCache.exp<Date.now()
  ||!googleJwksCache.keys.has(kid)){
  const res=await googleFetchImpl(GOOGLE_JWKS_URL,
   {signal:AbortSignal.timeout(10000)});
  if(!res.ok)return null;
  const body:any=JSON.parse(await readTextCapped(res,262144).catch(()=>"null"));
  const keys=new Map<string,CryptoKey>();
  for(const jwk of Array.isArray(body?.keys)?body.keys:[]){
   if(jwk?.kty!=="RSA"||!jwk.kid||!jwk.n||!jwk.e)continue;
   try{keys.set(String(jwk.kid),await crypto.subtle.importKey("jwk",
    {kty:"RSA",n:jwk.n,e:jwk.e,alg:"RS256",ext:true},
    {name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]));}
   catch{/* kunci rusak dilewati */}}
  const maxAge=Number(/max-age=(\d+)/.exec(
   res.headers.get("cache-control")||"")?.[1])||3600;
  googleJwksCache={keys,exp:Date.now()+Math.min(maxAge,86400)*1000};}
 return googleJwksCache.keys.get(kid)||null;}
type GoogleProfile={sub:string;email:string;name:string};
async function verifyGoogleIdToken(idToken:string,clientId:string,
 nonceHash:string):Promise<GoogleProfile|null>{
 try{
  const parts=idToken.split(".");
  if(parts.length!==3)return null;
  const header=JSON.parse(new TextDecoder().decode(b64urlDecode(parts[0]!)));
  const claims=JSON.parse(new TextDecoder().decode(b64urlDecode(parts[1]!)));
  if(header?.alg!=="RS256"||!header?.kid)return null;
  const key=await googleJwksKey(String(header.kid));
  if(!key)return null;
  const sigOk=await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,
   b64urlDecode(parts[2]!) as any,
   new TextEncoder().encode(parts[0]+"."+parts[1]));
  if(!sigOk)return null;
  if(!["accounts.google.com","https://accounts.google.com"].includes(claims?.iss))
   return null;
  if(claims?.aud!==clientId)return null;
  if(!(Number(claims?.exp)*1000>Date.now()))return null;
  if(!claims?.nonce||!hashEquals(await appAuthHash(String(claims.nonce)),nonceHash))
   return null;
  if(claims?.email_verified!==true&&claims?.email_verified!=="true")return null;
  const sub=String(claims?.sub||"").trim();
  const email=String(claims?.email||"").trim().toLowerCase();
  if(!sub||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return null;
  return{sub,email,name:String(claims?.name||"").trim().slice(0,80)};
 }catch{return null;}}
function googleUsernameBase(name:string,email:string):string{
 const clean=(v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"")
  .toLowerCase().replace(/\s+/g,".").replace(/[^a-z0-9_.-]/g,"")
  .replace(/\.{2,}/g,".").replace(/^[._-]+|[._-]+$/g,"").slice(0,24)
  .replace(/[._-]+$/g,"");
 const fromName=clean(name);
 if(fromName.length>=3)return fromName;
 const fromEmail=clean(email.split("@")[0]||"");
 if(fromEmail.length>=3)return fromEmail;
 return (fromEmail||fromName||"reader").padEnd(3,"0");}
// Semantik akun: google_sub cocok -> login; email cocok + terverifikasi
// -> tautkan; email cocok belum verifikasi -> tolak taut (anti takeover
// akun yang didaftarkan orang lain dengan email korban); user baru ->
// akun baru emailVerified, tanpa password, username unik dari nama/email.
async function resolveGoogleUser(ctx:Ctx,site:SiteSettings,
 profile:GoogleProfile)
 :Promise<{user:typeof s.users.$inferSelect}|{error:string}>{
 const db=ctx.db<typeof s>();
 const all=await db.select().from(s.users);
 const bySub=all.find(u=>u.googleSub===profile.sub);
 if(bySub)return{user:bySub};
 const byEmail=all.find(u=>u.email.toLowerCase()===profile.email
  &&u.passHash!=="seeded-no-login");
 if(byEmail){
  if(byEmail.googleSub)
   return{error:"Akun dengan email ini sudah tertaut ke akun Google lain. Masuk dengan password dulu ya."};
  if(await getPref(ctx,byEmail.id,"emailVerified")!=="1")
   return{error:"Email ini sudah terdaftar tapi belum terverifikasi. Masuk dengan password dulu, verifikasi email kamu, lalu coba login Google lagi."};
  // Password dibuat sebelum email terverifikasi (mis. akun didaftarkan
  // orang lain dengan email korban lalu korban klik link verifikasi):
  // jangan tautkan Google otomatis. Reset password lewat link email
  // membuktikan kepemilikan mailbox dan membersihkan tanda ini.
  if(await getPref(ctx,byEmail.id,"passwordPreVerify")==="1")
   return{error:"Akun dengan email ini dibuat sebelum emailnya terverifikasi, jadi login Google belum bisa ditautkan otomatis. Reset password lewat link email dulu (Sign in → Forgot password), lalu coba login Google lagi ya."};
  await db.update(s.users).set({googleSub:profile.sub})
   .where(eq(s.users.id,byEmail.id));
  return{user:{...byEmail,googleSub:profile.sub}};}
 const real=all.filter(u=>u.passHash!=="seeded-no-login");
 if(!site.registrationOpen&&real.length>0)
  return{error:"Pendaftaran akun baru sedang ditutup admin."};
 const taken=new Set(all.map(u=>u.username.toLowerCase()));
 const base=googleUsernameBase(profile.name,profile.email);
 let username=base;
 for(let n=2;taken.has(username.toLowerCase());n++)
  username=(base.slice(0,30-String(n).length)+n);
 const profileName=cleanProfileName(profile.name,username)||username;
 const u=await withAuthLock(async()=>{
  const rows=await db.select().from(s.users);
  const again=rows.find(x=>x.googleSub===profile.sub);
  if(again)return again;
  if(rows.some(x=>x.email.toLowerCase()===profile.email))return null;
  const takenNow=new Set(rows.map(x=>x.username.toLowerCase()));
  let name=username;
  for(let n=2;takenNow.has(name.toLowerCase());n++)
   name=(base.slice(0,30-String(n).length)+n);
  const realNow=rows.filter(x=>x.passHash!=="seeded-no-login");
  const [row]=await withPublicId(publicId=>db.insert(s.users).values({
   publicId,username:name,profileName,email:profile.email,
   passHash:NO_PASSWORD_HASH,googleSub:profile.sub,
   role:realNow.length===0?"admin":"user",hue:265,exp:100}).returning());
  return row??null;}).catch(()=>null);
 if(!u)return{error:"Login Google gagal membuat akun. Coba lagi ya."};
 await setPref(ctx,u.id,"emailVerified","1");
 await notify(ctx,u.id,u.role==="admin"&&real.length===0
  ?"Welcome to Suica! You are the first account, so you have admin access."
  :"Welcome to Suica! Bookmark a series to start your library.","Account");
 return{user:u};}
const googleRedirectUri=(site:SiteSettings,ctx:Ctx)=>{
 const base=resetBaseUrl(site,ctx);
 return base?base+"/api/auth/google/callback":"";};
// GET /api/auth/google/start[?mode=app] (index.ts): balas URL Google.
export async function googleAuthStart(ctx:Ctx,mode:GoogleMode,
 appChallenge?:string)
 :Promise<{ok:boolean;status:number;url?:string;message?:string;bind?:string}>{
 const key="google-start:"+ipOf(ctx);
 if(rateExceeded(key,20,10*60000))
  return{ok:false,status:429,message:"Terlalu banyak percobaan login Google. Tunggu beberapa menit lalu coba lagi ya."};
 rateRecord(key,10*60000);
 const site=await getSite(ctx);
 if(!googleConfigured(site))
  return{ok:false,status:404,message:"Login Google belum diaktifkan admin."};
 const redirectUri=googleRedirectUri(site,ctx);
 if(!redirectUri)
  return{ok:false,status:500,message:"Alamat situs belum diatur admin, jadi login Google belum bisa jalan."};
 pruneGoogleMaps();
 const state=appAuthRandom(),nonce=appAuthRandom();
 const verifier=b64urlBytes(await sha256Bytes(googleProcSecret+":"+state));
 // Web: secret ikatan di cookie HttpOnly (index.ts memasangnya dari
 // field bind); app: challenge PKCE dari app (hash verifier-nya).
 const bind=mode==="web"?appAuthRandom():"";
 const challengeHash=mode==="app"&&appChallenge
  &&/^[A-Za-z0-9_-]{16,128}$/.test(appChallenge)
  ?appChallenge.toLowerCase():undefined;
 googleStates.set(await appAuthHash(state),{mode,
  nonceHash:await appAuthHash(nonce),
  verifierHash:await appAuthHash(verifier),redirectUri,
  exp:Date.now()+GOOGLE_STATE_TTL_MS,
  bindHash:bind?await appAuthHash(bind):undefined,challengeHash});
 const challenge=b64urlBytes(await sha256Bytes(verifier));
 const q=new URLSearchParams({client_id:site.googleClientId,redirect_uri:redirectUri,
  response_type:"code",scope:"openid email profile",state,nonce,
  code_challenge:challenge,code_challenge_method:"S256",
  prompt:"select_account"});
 return{ok:true,status:302,url:GOOGLE_AUTH_URL+"?"+q.toString(),bind:bind||undefined};}
// GET /api/auth/google/callback (index.ts): selalu redirect — web ke
// /?googleCode=|googleTotp=|googleError=, app ke suica://auth/google.
// Token sesi/device tidak pernah lewat URL; hanya kode sekali pakai.
export async function googleAuthCallback(ctx:Ctx,
 params:{code?:string;state?:string;error?:string}):Promise<string>{
 const webErr=(msg:string)=>"/?googleError="+encodeURIComponent(msg);
 const key="google-callback:"+ipOf(ctx);
 if(rateExceeded(key,20,10*60000))
  return webErr("Terlalu banyak percobaan login Google. Tunggu beberapa menit lalu coba lagi ya.");
 rateRecord(key,10*60000);
 const state=String(params.state||"");
 const stateHash=/^[A-Za-z0-9_-]{20,128}$/.test(state)
  ?await appAuthHash(state):"";
 const entry=stateHash?googleStates.get(stateHash):undefined;
 if(entry)googleStates.delete(stateHash); // sekali pakai
 if(!entry||entry.exp<Date.now())
  return webErr("Sesi login Google kedaluwarsa atau tidak valid. Coba lagi ya.");
 // Callback web harus datang dari browser yang memulai (cookie bind):
 // link callback/kode curian tidak bisa menyelesaikan login di browser
 // korban (login CSRF, audit #9).
 if(entry.bindHash&&!await googleBindOk(ctx,entry))
  return webErr("Sesi login Google tidak cocok dengan browser ini. Coba login Google lagi ya.");
 const fail=(msg:string)=>entry.mode==="app"
  ?"suica://auth/google?error="+encodeURIComponent(msg):webErr(msg);
 if(params.error||!params.code)
  return fail("Login Google dibatalkan atau gagal. Coba lagi ya.");
 const site=await getSite(ctx);
 if(!googleConfigured(site))return fail("Login Google belum diaktifkan admin.");
 const verifier=b64urlBytes(await sha256Bytes(googleProcSecret+":"+state));
 if(!hashEquals(await appAuthHash(verifier),entry.verifierHash))
  return fail("Sesi login Google tidak valid. Coba lagi ya.");
 let profile:GoogleProfile|null=null;
 try{
  const res=await googleFetchImpl(GOOGLE_TOKEN_URL,{method:"POST",
   headers:{"content-type":"application/x-www-form-urlencoded"},
   body:new URLSearchParams({code:String(params.code),
    client_id:site.googleClientId,client_secret:site.googleClientSecret,
    redirect_uri:entry.redirectUri,grant_type:"authorization_code",
    code_verifier:verifier}).toString(),
   signal:AbortSignal.timeout(10000)});
  const body:any=res.ok?JSON.parse(await readTextCapped(res,262144).catch(()=>"null")):null;
  if(body?.id_token)
   profile=await verifyGoogleIdToken(String(body.id_token),
    site.googleClientId,entry.nonceHash);
 }catch{profile=null;}
 if(!profile)
  return fail("Login Google gagal diverifikasi. Coba lagi ya.");
 const resolved=await resolveGoogleUser(ctx,site,profile);
 if("error" in resolved)return fail(resolved.error);
 const user=resolved.user;
 if(user.banned)return fail("Akun ini diblokir admin.");
 if(site.maintenance&&user.role!=="admin")
  return fail(site.maintenanceMessage||"Suica sedang maintenance.");
 ctx.invalidateQueries();
 const bind={bindHash:entry.bindHash,challengeHash:entry.challengeHash};
 if(entry.mode==="app"){
  const code=await issueGoogleCode(user.id,"app",bind);
  return "suica://auth/google?code="+encodeURIComponent(code);}
 if(user.totpEnabled&&user.totpSecret){
  const pending=await issueGoogleCode(user.id,"totp-web",bind);
  return "/?googleTotp="+encodeURIComponent(pending);}
 const code=await issueGoogleCode(user.id,"web",bind);
 return "/?googleCode="+encodeURIComponent(code);}
// Selesaikan langkah TOTP pending (web + app): cek kode authenticator,
// bakar pending hanya saat sukses / percobaan habis.
async function finishGoogleTotp(ctx:Ctx,pendingCode:string,totpCode:string,
 kind:GoogleCodeKind,verifier?:string)
 :Promise<{user:typeof s.users.$inferSelect}|{error:string}>{
 const entry=await peekGooglePending(pendingCode,kind);
 if(!entry||!await googleBindOk(ctx,entry,verifier)){
  if(entry)await burnGooglePending(pendingCode);
  return{error:"Sesi login Google kedaluwarsa. Coba login Google lagi ya."};}
 const db=ctx.db<typeof s>();
 const [user]=await db.select().from(s.users).where(eq(s.users.id,entry.userId));
 if(!user||user.banned){await burnGooglePending(pendingCode);
  return{error:"Akun ini tidak bisa masuk."};}
 const key="google-totp:"+ipOf(ctx)+":"+user.id;
 if(rateExceeded(key,5,15*60000))
  return{error:"Terlalu banyak percobaan kode authenticator. Tunggu 15 menit lalu coba lagi ya."};
 if(!user.totpEnabled||!user.totpSecret
  ||!await verifyTotp(ctx,user.id,user.totpSecret,totpCode)){
  entry.attempts++;rateRecord(key,15*60000);
  if(entry.attempts>=5)await burnGooglePending(pendingCode);
  return{error:"Kode authenticator tidak valid. Coba kode berikutnya ya."};}
 await burnGooglePending(pendingCode);rateClear(key);
 return{user};}

// Buat token baru (menggantikan yang lama) dan kirim linknya ke email
// user. Token mentah tidak pernah disimpan/ditampilkan di mana pun.
async function sendPasswordResetLink(ctx:Ctx,site:SiteSettings,
 user:{id:number;email:string;username:string;profileName?:string|null}):
 Promise<{ok:boolean;message:string}>{
 if(!emailConfigured(site))
  return{ok:false,message:"Email is not connected yet, so a reset link cannot be sent. An admin can connect Brevo or Resend in Admin → Email & payment."};
 const base=resetBaseUrl(site,ctx);
 if(!base)return{ok:false,message:"The site address for reset links is not set yet. An admin can fill Site URL in Admin → Email & payment."};
 const token=appAuthRandom();
 await setPref(ctx,user.id,"resetTokenHash",await resetTokenHash(token));
 await setPref(ctx,user.id,"resetTokenExp",String(Date.now()+RESET_TOKEN_TTL_MS));
 // Kode reset lama (alur admin) dimatikan begitu link diterbitkan.
 await setPref(ctx,user.id,"resetCode","");await setPref(ctx,user.id,"resetCodeExp","");
 await setPref(ctx,user.id,"resetAttempts","");
 const link=base+"/reset-password?token="+encodeURIComponent(token);
 const sent=await sendEmail(site,user.email,site.siteName+" password reset link",
  "Hi "+displayName(user)+",\n\nSomeone asked to reset the password for your "+site.siteName+
  " account (@"+user.username+"). Open this link within 60 minutes to choose a new password:\n\n"+
  link+"\n\nThe link works once. If you did not ask for this, ignore this email — your password stays the same.",
  emailButtonHtml(site,"Hi "+displayName(user)+", someone asked to reset the password for your "
   +site.siteName+" account (@"+user.username+"). Tap the button within 60 minutes to choose a new password.",
   "Reset password",link,
   "The link works once and expires in 60 minutes. If you did not ask for this, ignore this email — your password stays the same."));
 if(!sent.ok){await setPref(ctx,user.id,"resetTokenHash","");
  await setPref(ctx,user.id,"resetTokenExp","");}
 return sent;}
// ---------- Verifikasi email via link ----------
// Sama seperti reset: token acak 32 byte, yang disimpan hanya hash-nya
// (verifyTokenHash + verifyTokenExp), sekali pakai, 60 menit. Link
// membuka /verify-email?token=... Kode 6 digit lama dimatikan begitu
// link diterbitkan; tidak ada kode lagi di alur ini.
const VERIFY_TOKEN_TTL_MS=60*60000;
async function sendVerifyEmailLink(ctx:Ctx,site:SiteSettings,
 user:{id:number;email:string;username:string;profileName?:string|null}):
 Promise<{ok:boolean;message:string}>{
 if(!emailConfigured(site))
  return{ok:false,message:"Email is not connected yet, so a verification link cannot be sent. An admin can connect Brevo or Resend in Admin → Email. Links are never shown in notifications."};
 const base=resetBaseUrl(site,ctx);
 if(!base)return{ok:false,message:"The site address for verification links is not set yet. An admin can fill Site URL in Admin → Email & payment."};
 const token=appAuthRandom();
 await setPref(ctx,user.id,"verifyTokenHash",await resetTokenHash(token));
 await setPref(ctx,user.id,"verifyTokenExp",String(Date.now()+VERIFY_TOKEN_TTL_MS));
 await setPref(ctx,user.id,"verifyCode","");await setPref(ctx,user.id,"verifyCodeExp","");
 await setPref(ctx,user.id,"verifyAttempts","");
 const link=base+"/verify-email?token="+encodeURIComponent(token);
 const sent=await sendEmail(site,user.email,site.siteName+" verify your email",
  "Hi "+displayName(user)+",\n\nTap this link within 60 minutes to verify "+user.email+
  " for your "+site.siteName+" account (@"+user.username+"):\n\n"+link+
  "\n\nThe link works once. Verifying unlocks posting, groups, requests, and uploads. "+
  "If you did not create this account, ignore this email.",
  emailButtonHtml(site,"Hi "+displayName(user)+", tap the button within 60 minutes to verify "
   +user.email+" for your "+site.siteName+" account (@"+user.username+").",
   "Verify email",link,
   "The link works once and expires in 60 minutes. Verifying unlocks posting, groups, requests, and uploads. If you did not create this account, ignore this email."));
 if(!sent.ok){await setPref(ctx,user.id,"verifyTokenHash","");
  await setPref(ctx,user.id,"verifyTokenExp","");}
 return sent;}
// ---------- TOTP two-factor (RFC 6238, SHA-1, 30s, 6 digits) ----------
const B32="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Encode(bytes:Uint8Array):string{
 let out="",bits=0,val=0;
 for(const b of bytes){val=(val<<8)|b;bits+=8;while(bits>=5){out+=B32[(val>>>(bits-5))&31];bits-=5;}}
 if(bits>0)out+=B32[(val<<(5-bits))&31];
 return out;
}
function base32Decode(str:string):Uint8Array{
 const clean=str.toUpperCase().replace(/[^A-Z2-7]/g,"");const out:number[]=[];let bits=0,val=0;
 for(const c of clean){val=(val<<5)|B32.indexOf(c);bits+=5;if(bits>=8){out.push((val>>>(bits-8))&255);bits-=8;}}
 return new Uint8Array(out);
}
async function totpCode(secret:string,atMs:number):Promise<string>{
 const counter=Math.floor(atMs/30000);
 const msg=new Uint8Array(8);let n=counter;
 for(let i=7;i>=0;i--){msg[i]=n&255;n=Math.floor(n/256);}
 const key=await crypto.subtle.importKey("raw",base32Decode(secret),{name:"HMAC",hash:"SHA-1"},false,["sign"]);
 const sig=new Uint8Array(await crypto.subtle.sign("HMAC",key,msg));
 const off=(sig[19]??0)&15;
 const code=(((sig[off]??0)&127)<<24)|((sig[off+1]??0)<<16)|((sig[off+2]??0)<<8)|(sig[off+3]??0);
 return String(code%1000000).padStart(6,"0");
}
// Anti-replay (audit #33): counter yang sudah diterima tidak bisa
// dipakai lagi di jendela -30/0/+30 detik yang sama. Counter terakhir
// disimpan di pref totpLastCounter; pemanggil wajib memberi ctx+userId.
async function verifyTotp(ctx:Ctx,userId:number,secret:string,code:string)
 :Promise<boolean>{
 const clean=String(code||"").replace(/\s/g,"");
 if(!/^\d{6}$/.test(clean))return false;
 const now=Date.now();
 for(const drift of[-30000,0,30000]){
  if(await totpCode(secret,now+drift)!==clean)continue;
  const counter=Math.floor((now+drift)/30000);
  const last=Number(await getPref(ctx,userId,"totpLastCounter"))||0;
  if(counter<=last)return false;
  await setPref(ctx,userId,"totpLastCounter",String(counter));
  return true;}
 return false;
}
async function sha256Hex(text:string):Promise<string>{
 const buf=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
 return[...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
async function setPref(ctx:Ctx,userId:number,key:string,value:string){
 const db=ctx.db<typeof s>();
 await db.delete(s.prefs).where(and(eq(s.prefs.userId,userId),eq(s.prefs.key,key)));
 if(value!=="")await db.insert(s.prefs).values({userId,key,value}).onConflictDoUpdate({target:[s.prefs.userId,s.prefs.key],set:{value}});
}
async function getPref(ctx:Ctx,userId:number,key:string):Promise<string>{
 const [row]=await ctx.db<typeof s>().select().from(s.prefs)
  .where(and(eq(s.prefs.userId,userId),eq(s.prefs.key,key)));
 return row?.value||"";
}
// Cabut semua kredensial akun: sesi web (kecuali keepSessionToken bila
// diisi, mis. sesi yang sedang mengganti password), token device
// mobile (smt_), dan API key. Dipakai reset/ganti password, aktifkan
// TOTP, lepas Google, dan ban — supaya kredensial lama yang dicuri
// tidak tetap hidup sesudah pemilik mengamankan akunnya.
async function revokeCredentials(ctx:Ctx,userId:number,
 keepSessionToken?:string){
 const db=ctx.db<typeof s>();
 const sess=await db.select().from(s.sessions)
  .where(eq(s.sessions.userId,userId));
 for(const x of sess)if(x.token!==keepSessionToken)
  await db.delete(s.sessions).where(eq(s.sessions.token,x.token));
 await setPref(ctx,userId,"mobileTokens","");
 await setPref(ctx,userId,"pushTokens","");
 await setPref(ctx,userId,"apiKeyHash","");
 await setPref(ctx,userId,"apiKeyPrefix","");
 await setPref(ctx,userId,"apiKeyCreated","");
 await setPref(ctx,userId,"apiKeyLastUsed","");}
// Matikan link/kode reset password yang masih beredar.
async function clearResetPrefs(ctx:Ctx,userId:number){
 await setPref(ctx,userId,"resetTokenHash","");
 await setPref(ctx,userId,"resetTokenExp","");
 await setPref(ctx,userId,"resetCode","");
 await setPref(ctx,userId,"resetCodeExp","");
 await setPref(ctx,userId,"resetAttempts","");}
// Verifikasi ulang password untuk perubahan sensitif (audit #49):
// bucket gagal per akun+IP, 10 gagal/15 menit, bersih saat sukses.
// Akun Google tanpa password lolos (tidak ada yang diverifikasi).
async function reauthOk(ctx:Ctx,user:typeof s.users.$inferSelect,
 password:string,msg="Password is incorrect.")
 :Promise<{ok:false;message:string}|null>{
 if(!hasPassword(user))return null;
 const key="reauth:"+ipOf(ctx)+":"+user.id;
 if(rateExceeded(key,10,15*60000))
  return{ok:false,message:"Too many password attempts. Wait 15 minutes and try again."};
 if(!await verifyPassword(user.passHash,password)){
  rateRecord(key,15*60000);return{ok:false,message:msg};}
 rateClear(key);return null;}

// ---------- Premium benefits (server-enforced) ----------
// Premium = pref "premium" non-kosong (di-grant admin). Admin ikut dapat
// benefit fungsional (early/offline/listen/tema/quota/ads-free), tapi flag
// publik untuk badge hanya dari pref premium asli.
export const PREMIUM_QUOTA_MULTIPLIER=5;
export const PREMIUM_NOVEL_THEMES=["Velvet","Ocean","Forest","Rose"];
export const PREMIUM_NOVEL_FONTS=["Elegant","Book","Humanist"];
export const FREE_NOVEL_THEMES=["Midnight","Black","Sepia","Paper"];
export const FREE_NOVEL_FONTS=["Serif","Sans","Mono","Rounded"];
export const savedMediaQuotaFor=(base:number,premium:boolean)=>
 base*(premium?PREMIUM_QUOTA_MULTIPLIER:1);
async function premiumUserIds(ctx:Ctx):Promise<Set<number>>{
 if(!(await getSite(ctx)).premiumEnabled)return new Set();
 const rows=await ctx.db<typeof s>().select().from(s.prefs)
  .where(eq(s.prefs.key,"premium"));
 return new Set(rows.filter(r=>r.value.trim()).map(r=>r.userId));}
async function hasPremium(ctx:Ctx,user:typeof s.users.$inferSelect|null):Promise<boolean>{
 if(!user)return false;
 // Fitur Premium dimatikan admin: benefit tidak diterapkan ke siapa pun
 // (termasuk admin), status Premium tersimpan tidak dihapus.
 if(!(await getSite(ctx)).premiumEnabled)return false;
 if(user.role==="admin")return true;
 return !!(await getPref(ctx,user.id,"premium")).trim();}
const PREMIUM_ONLY_MSG="This is a Premium perk. Premium is granted by an admin (checkout is not connected yet).";

// ---------- Visibility (adult gate, drafts, private groups/lists) ----------
// Adult content is served only to a signed-in account that opted in with
// the age confirmation (adultOptIn pref, set via its own act kind), plus
// admins and the series' own uploader for management.
async function adultOptedIn(ctx:Ctx,user:typeof s.users.$inferSelect|null):Promise<boolean>{
 if(!user)return false;
 if(user.role==="admin")return true;
 return await getPref(ctx,user.id,"adultOptIn")==="1";}
// ---------- Community (chat rooms + forum) ----------
// Room chat memakai channel posts yang sudah ada; kategori forum tetap.
const COMMUNITY_CHANNELS=["general","recommendations","manga","manhwa","novels","spoilers","art","off-topic","announcements"];
const FORUM_CATEGORIES=["Reviews","General","Off-topic","Recommendations","Theories","New Series","Content Requests","Help","Feedback"];
// Tag post forum: maks 3, tanpa '#', dedupe case-insensitive, charset aman.
export function cleanForumTags(raw:unknown):string[]{
 const list=Array.isArray(raw)?raw:String(raw||"").split(",");
 const out:string[]=[];const seen=new Set<string>();
 for(const item of list){
  const tag=String(item||"").replace(/^#+/,"").replace(/[^\p{L}\p{N} _-]/gu," ")
   .replace(/\s+/g," ").trim().slice(0,24).trim();
  if(!tag||seen.has(tag.toLowerCase()))continue;
  seen.add(tag.toLowerCase());out.push(tag);
  if(out.length>=3)break;}
 return out;}
// Reaksi chat: whitelist emoji, disimpan JSON {emoji:[userId,...]} di
// posts.reactions. Toggle per user; emoji di luar daftar ditolak server.
const REACTION_EMOJIS=["❤️","👍","😂","😮","😢","🔥","👏","🎉"];
function parseReactions(raw:string|null|undefined):Record<string,number[]>{
 try{const v=JSON.parse(raw||"{}");if(!v||typeof v!=="object"||Array.isArray(v))return{};
  const out:Record<string,number[]>={};
  for(const e of REACTION_EMOJIS){const ids=Array.isArray(v[e])?v[e].filter((x:any)=>Number.isInteger(x)&&x>0):[];
   if(ids.length)out[e]=[...new Set(ids)].slice(0,500);}
  return out;}catch{return{};}}
// Forum 18+: hanya akun yang sudah adultOptIn DAN safeMode-nya mati.
// Admin & penulis selalu bisa melihat post sendiri (untuk moderasi/edit).
async function forumAdultOk(ctx:Ctx,user:typeof s.users.$inferSelect|null):Promise<boolean>{
 if(!user)return false;
 if(user.role==="admin")return true;
 return await getPref(ctx,user.id,"adultOptIn")==="1"
  &&await getPref(ctx,user.id,"safeMode")==="0";}
function communityPostVisible(user:typeof s.users.$inferSelect|null,adultOk:boolean,
 cp:typeof s.communityPosts.$inferSelect,bannedIds:Set<number>):boolean{
 if(bannedIds.has(cp.userId))return false;
 if(user&&(user.role==="admin"||cp.userId===user.id))return true;
 if(cp.hidden)return false;
 if(cp.adult&&!adultOk)return false;
 return true;}
async function canViewCommunityPost(ctx:Ctx,user:typeof s.users.$inferSelect,
 cp:typeof s.communityPosts.$inferSelect):Promise<boolean>{
 const [author]=await ctx.db<typeof s>().select().from(s.users).where(eq(s.users.id,cp.userId));
 return communityPostVisible(user,await forumAdultOk(ctx,user),cp,
  new Set(author?.banned?[author.id]:[]));}
// Lampiran gambar Community (chat + forum): validasi sama seperti gambar
// komentar/moment — mime whitelist, cap 2,5 MB, magic bytes harus cocok.
async function storeCommunityImage(ctx:Ctx,uid:number,p:any,prefix:string):
 Promise<{key:string|null;note:string}|{error:string}>{
 if(!p.imageBase64)return{key:null,note:""};
 const mime=String(p.imageMimeType||"");const ext=AVATAR_TYPES[mime];
 if(!ext)return{error:"Images must be JPG, PNG, WebP, or GIF."};
 const data=String(p.imageBase64||"");
 if(data.length>Math.ceil(AVATAR_MAX_BYTES*4/3)+8)
  return{error:"That image is too big. Pick one under 2.5 MB."};
 let bytes:Uint8Array;try{bytes=fromBase64(data);}
 catch{return{error:"We couldn't read that image. Try a different file."};}
 if(bytes.length>AVATAR_MAX_BYTES)
  return{error:"That image is too big. Pick one under 2.5 MB."};
 if(sniffImage(bytes)!==mime)
  return{error:"That file is not a valid "+ext.toUpperCase()+" image."};
 const put=await ctx.blobs.put(prefix+"/"+uid+"/"+crypto.randomUUID()+"."+ext,
  bytes,{contentType:mime});
 return{key:put.stored,note:put.note?" "+put.note:""};}
function seriesVisibleTo(user:typeof s.users.$inferSelect|null,adultOk:boolean,
 ser:typeof s.series.$inferSelect):boolean{
 if(user&&(user.role==="admin"||ser.uploaderId===user.id))return true;
 if(!ser.approved||ser.hidden)return false;
 if(isAdultSeries(ser)&&!adultOk)return false;
 return true;}
async function canViewSeries(ctx:Ctx,user:typeof s.users.$inferSelect,
 ser:typeof s.series.$inferSelect):Promise<boolean>{
 return seriesVisibleTo(user,await adultOptedIn(ctx,user),ser);}
async function canViewChapter(ctx:Ctx,user:typeof s.users.$inferSelect,
 ch:typeof s.chapters.$inferSelect):Promise<boolean>{
 const [ser]=await ctx.db<typeof s>().select().from(s.series).where(eq(s.series.id,ch.seriesId));
 if(!ser||!await canViewSeries(ctx,user,ser))return false;
 if(ch.status==="published")return true;
 if(user.role==="admin"||ch.uploaderId===user.id)return true;
 if(ch.groupId!=null&&(await uploadGroupsForUser(ctx,user)).some(g=>g.id===ch.groupId))return true;
 // Early access: chapter terjadwal (belum waktunya terbit) hanya untuk
 // Premium. Free/guest tidak pernah menerima barisnya dari server.
 if(ch.status==="scheduled"){
  if(!ch.scheduledAt||ch.scheduledAt.getTime()<=Date.now())return true;
  // Premium nonaktif: chapter terjadwal diperlakukan konten biasa,
  // jangan terkunci untuk semua orang.
  if(!(await getSite(ctx)).premiumEnabled)return true;
  return hasPremium(ctx,user);}
 return false;}
// Uploader/scanlator groups are invite-only: their chat, forum, and wall
// are members-only. Friends groups stay public.
function groupContentVisible(user:typeof s.users.$inferSelect|null,
 g:typeof s.groups.$inferSelect,memberGroupIds:Set<number>):boolean{
 if(!UPLOAD_GROUP_TYPES.includes(g.type))return true;
 return !!user&&(user.role==="admin"||g.ownerId===user.id||memberGroupIds.has(g.id));}
async function canViewGroupContent(ctx:Ctx,user:typeof s.users.$inferSelect,
 g:typeof s.groups.$inferSelect):Promise<boolean>{
 if(!UPLOAD_GROUP_TYPES.includes(g.type))return true;
 if(user.role==="admin"||g.ownerId===user.id)return true;
 const [mem]=await ctx.db<typeof s>().select().from(s.groupMembers)
  .where(and(eq(s.groupMembers.groupId,g.id),eq(s.groupMembers.userId,user.id)));
 return !!mem;}
// One check for commenting on / liking a comment, whatever its scope.
async function canViewComment(ctx:Ctx,user:typeof s.users.$inferSelect,
 c:typeof s.comments.$inferSelect):Promise<boolean>{
 if(c.hidden&&user.role!=="admin"&&c.userId!==user.id)return false;
 const db=ctx.db<typeof s>();
 if(c.momentId){const [m]=await db.select().from(s.moments).where(eq(s.moments.id,c.momentId));
  if(!m)return false;
  const [mser]=await db.select().from(s.series).where(eq(s.series.id,m.seriesId));
  if(!mser||!await canViewSeries(ctx,user,mser))return false;
  if(m.chapterId){const [mch]=await db.select().from(s.chapters).where(eq(s.chapters.id,m.chapterId));
   return !!mch&&await canViewChapter(ctx,user,mch);}
  return true;}
 if(c.chapterId){const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,c.chapterId));
  return !!ch&&await canViewChapter(ctx,user,ch);}
 if(c.seriesId){const [ser]=await db.select().from(s.series).where(eq(s.series.id,c.seriesId));
  return !!ser&&await canViewSeries(ctx,user,ser);}
 if(c.listId){const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,c.listId));
  return !!lst&&(!!lst.isPublic||lst.userId===user.id||user.role==="admin");}
 if(c.groupPostId){const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,c.groupPostId));
  if(!post)return false;
  const [g]=await db.select().from(s.groups).where(eq(s.groups.id,post.groupId));
  return !!g&&await canViewGroupContent(ctx,user,g);}
 if(c.communityPostId){const [cp]=await db.select().from(s.communityPosts)
   .where(eq(s.communityPosts.id,c.communityPostId));
  return !!cp&&await canViewCommunityPost(ctx,user,cp);}
 if(c.groupId){const [g]=await db.select().from(s.groups).where(eq(s.groups.id,c.groupId));
  return !!g&&await canViewGroupContent(ctx,user,g);}
 return true;}
// Rewrite pre-ID username DM channels (dm:alice:bob) to dm:<id>:<id> using
// the actual authors, so a renamed account keeps its history and whoever
// later takes the old username cannot read it. Ambiguous threads (single
// author, other name now owned by a newer account) are left in place and
// bootstrap then only shows them to their author.
async function migrateLegacyDms(ctx:Ctx,allPosts:typeof s.posts.$inferSelect[],
 allUsers:typeof s.users.$inferSelect[]){
 const byName=new Map(allUsers.map(u=>[u.username.toLowerCase(),u]));
 const legacy=new Map<string,typeof allPosts>();
 for(const post of allPosts){
  if(!post.channel.startsWith("dm:")||parseDmChannel(post.channel))continue;
  const arr=legacy.get(post.channel)||[];arr.push(post);legacy.set(post.channel,arr);}
 const db=ctx.db<typeof s>();
 for(const[channel,rows]of legacy){
  const parts=channel.slice(3).split(":");
  if(parts.length!==2)continue;
  const authors=[...new Set(rows.map(r=>r.userId))];
  let pair:[number,number]|null=null;
  if(authors.length===2)pair=[authors[0]!,authors[1]!];
  else if(authors.length===1){
   const otherName=parts.find(n=>n.toLowerCase()!==allUsers.find(u=>u.id===authors[0])?.username.toLowerCase());
   const other=otherName?byName.get(otherName.toLowerCase()):undefined;
   const firstAt=Math.min(...rows.map(r=>r.createdAt.getTime()));
   if(other&&other.id!==authors[0]&&other.createdAt.getTime()<=firstAt)
    pair=[authors[0]!,other.id];}
  if(!pair)continue;
  const next=dmChannel(pair[0],pair[1]);
  await db.update(s.posts).set({channel:next}).where(eq(s.posts.channel,channel));
  for(const r of rows)r.channel=next;}}
// Chapter page keys: only this uploader's own uploaded pages, either the
// local key chapter-pages/<uid>/<uploadId>/<index>.<ext> or the exact
// configured CDN/public origin + prefix + that same key. Anything else
// (traversal, encoded dots, foreign hosts, other users) is rejected, so a
// crafted key can never make the server delete or HEAD an arbitrary URL.
// Basis URL publik storage cloud yang dikonfigurasi admin (S3/Bunny),
// dipakai untuk memvalidasi page key dan gambar di chapter novel.
function cloudImageBases(site:SiteSettings){
 const withScheme=(u:string)=>{const v=u.trim().replace(/\/+$/,"");
  return /^https?:\/\//i.test(v)?v:(/^(localhost|127\.)/i.test(v)||/:\d+(\/|$)/.test(v)?"http://":"https://")+v;};
 const cleanPrefix=(v:string)=>v.replace(/\\/g,"/").replace(/^\/+|\/+$/g,"")
  .split("/").filter(seg=>seg&&seg!=="."&&seg!=="..").join("/");
 const bases:{origin:string;basePath:string;prefix:string}[]=[];
 const addBase=(raw:string,prefix:string,extraPath="")=>{
  if(!raw.trim())return;
  try{const b=new URL(withScheme(raw));
   bases.push({origin:b.origin,
    basePath:(decodeURIComponent(b.pathname).replace(/\/+$/,"")+extraPath),
    prefix:cleanPrefix(prefix)});}catch{/* invalid stored base: no match */}};
 if(site.storageS3PublicBaseUrl)addBase(site.storageS3PublicBaseUrl,site.storageS3PathPrefix);
 else if(site.storageS3Bucket){
  if(site.storageS3Endpoint)addBase(site.storageS3Endpoint,site.storageS3PathPrefix,"/"+site.storageS3Bucket);
  else if(/^[a-z0-9-]+$/i.test(site.storageS3Region||"us-east-1"))
   addBase("https://s3."+(site.storageS3Region||"us-east-1")+".amazonaws.com",
    site.storageS3PathPrefix,"/"+site.storageS3Bucket);}
 if(site.storageBunnyCdnHostname)addBase(site.storageBunnyCdnHostname,site.storageBunnyPathPrefix);
 return bases;}
function pageKeyOk(site:SiteSettings,uid:number,k:string):boolean{
 const rel=new RegExp("^chapter-pages/"+uid+"/[A-Za-z0-9-]+/\\d+\\.(?:jpg|jpeg|png|webp|gif)$");
 if(rel.test(k))return true;
 if(k.includes("\\")||k.includes("%"))return false;
 let url:URL;try{url=new URL(k);}catch{return false;}
 if(url.username||url.password||url.search||url.hash)return false;
 let path:string;try{path=decodeURIComponent(url.pathname);}catch{return false;}
 if(path.split("/").some(seg=>seg===".."||seg==="."))return false;
 return cloudImageBases(site).some(b=>{
  if(url.origin!==b.origin)return false;
  const want=b.basePath+(b.prefix?"/"+b.prefix:"")+"/";
  return path.startsWith(want)&&rel.test(path.slice(want.length));});}
// Gambar chapter novel dari CDN storage situs sendiri (selain /blobs/
// lokal yang sudah diizinkan sanitizer). Host eksternal lain ditolak.
function allowedNovelImageSrc(site:SiteSettings,src:string):boolean{
 if(src.includes("\\")||src.includes("%"))return false;
 let url:URL;try{url=new URL(src);}catch{return false;}
 if(url.protocol!=="https:"&&url.protocol!=="http:")return false;
 if(url.username||url.password||url.search||url.hash)return false;
 let path:string;try{path=decodeURIComponent(url.pathname);}catch{return false;}
 if(path.split("/").some(seg=>seg===".."||seg==="."))return false;
 return cloudImageBases(site).some(b=>{
  if(url.origin!==b.origin)return false;
  const want=b.basePath+(b.prefix?"/"+b.prefix:"")+"/";
  if(path.startsWith(want)){
   const rest=path.slice(want.length);
   if(/^[A-Za-z0-9._\-/]+$/.test(rest)&&!rest.split("/").some(seg=>!seg)
    &&/\.(?:jpe?g|png|webp|gif)$/i.test(rest))return true;}
  // Gambar chapter yang baru di-upload editor novel selalu berbentuk
  // .../chapter-pages/<uid>/<uploadId>/<index>.<ext> di host CDN yang
  // dikonfigurasi admin. Prefix yang tersimpan bisa beda dari prefix
  // saat file di-upload (admin mengganti prefix / hostname berisi path),
  // dan gambarnya tidak boleh hilang diam-diam saat chapter disimpan.
  // Host tetap harus host storage situs sendiri, pola path tetap ketat.
  return /(?:^|\/)chapter-pages\/\d+\/[A-Za-z0-9-]+\/\d+\.(?:jpe?g|png|webp|gif)$/i.test(path);});}
const novelHtmlOpts=(site:SiteSettings)=>({allowedImageSrc:(src:string)=>allowedNovelImageSrc(site,src)});

// ---------- Composer: poll, mention, GIF ----------
// Poll menempel ke satu owner (comment/communityPost/groupPost/post).
// Poll divalidasi sebelum owner dibuat: poll invalid menolak seluruh
// create dengan pesan jelas, tidak dibuang diam-diam.
type PollInput={question:string;options:string[];multiple:boolean;endsAt:number|null};
const POLL_END_HOURS=[1,6,24,72,168];
function parsePollInput(raw:unknown):{poll:PollInput|null}|{error:string}{
 if(raw===undefined||raw===null)return{poll:null};
 if(typeof raw!=="object"||Array.isArray(raw))
  return{error:"That poll is not valid. Check the question and options, then try again."};
 const p=raw as any;
 const question=String(p.question||"").trim();
 if(!question||question.length>200)
  return{error:"Poll question must be 1-200 characters."};
 if(!Array.isArray(p.options))
  return{error:"A poll needs 2-6 options."};
 const options:string[]=p.options.map((o:unknown)=>String(o??"").trim());
 if(options.length<2||options.length>6||options.some(o=>!o||o.length>80))
  return{error:"A poll needs 2-6 options, each 1-80 characters."};
 if(new Set(options.map(o=>o.toLowerCase())).size!==options.length)
  return{error:"Poll options must all be different."};
 const ends=p.endsInHours??null;
 if(ends!==null&&!POLL_END_HOURS.includes(Number(ends)))
  return{error:"Poll duration must be 1 hour, 6 hours, 1 day, 3 days, 7 days, or no end."};
 return{poll:{question,options,multiple:!!p.multiple,
  endsAt:ends===null?null:Date.now()+Number(ends)*3600000}};}
async function insertPoll(ctx:Ctx,ownerType:string,ownerId:number,poll:PollInput|null){
 if(!poll)return;
 await ctx.db<typeof s>().insert(s.polls).values({ownerType,ownerId,
  question:poll.question,options:JSON.stringify(poll.options),
  multiple:poll.multiple?1:0,endsAt:poll.endsAt});}
// Owner dihapus -> poll dan semua vote-nya ikut dihapus.
async function deletePolls(ctx:Ctx,ownerType:string,ownerIds:number[]){
 const ids=[...new Set(ownerIds.filter(id=>Number.isInteger(id)&&id>0))];
 if(!ids.length)return;
 const db=ctx.db<typeof s>();
 const rows=await db.select({id:s.polls.id}).from(s.polls)
  .where(and(eq(s.polls.ownerType,ownerType),inArray(s.polls.ownerId,ids)));
 if(!rows.length)return;
 const pollIds=rows.map(r=>r.id);
 await db.delete(s.pollVotes).where(inArray(s.pollVotes.pollId,pollIds));
 await db.delete(s.polls).where(inArray(s.polls.id,pollIds));}
// Varian scope: kumpulkan id owner yang akan dihapus massal (mis. semua
// komentar satu seri) lalu hapus poll-nya sebelum baris owner hilang.
async function deletePollsInScope(ctx:Ctx,table:any,ownerType:string,cond:any){
 const rows=await ctx.db<typeof s>().select({id:table.id}).from(table).where(cond);
 await deletePolls(ctx,ownerType,rows.map((r:any)=>r.id));}
// GIF hanya dari host GIPHY (https); gambar markdown lain di body hanya
// boleh blob situs sendiri. Link markdown biasa tetap bebas https.
const isGiphyImageUrl=(raw:string)=>{
 try{const u=new URL(raw);
  return u.protocol==="https:"&&!u.username&&!u.password
   &&u.hostname.endsWith(".giphy.com");}
 catch{return false;}};
function markdownImageProblem(site:SiteSettings,body:string):string|null{
 const re=/!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
 for(const m of body.matchAll(re)){
  const url=m[2]!;
  if(isGiphyImageUrl(url))continue;
  if(url.startsWith("/blobs/")&&!url.includes("..")&&!url.includes("\\"))continue;
  if(allowedNovelImageSrc(site,url))continue;
  return "Images in posts can only be GIFs from GIPHY or images uploaded to this site. Remove that image link and try again.";}
 return null;}
// Body forum rich text: gambar blob sendiri + GIF GIPHY boleh tampil;
// host eksternal lain tetap dibuang sanitizer seperti sebelumnya.
const communityHtmlOpts=(site:SiteSettings)=>({allowedImageSrc:(src:string)=>
 allowedNovelImageSrc(site,src)||isGiphyImageUrl(src)});
// Notifikasi @mention: maks 10 nama unik, bukan diri sendiri/banned,
// hormati blokir penerima, dan penerima harus bisa melihat owner-nya
// (mention di grup privat/forum 18+ tidak bocor ke yang tidak berhak).
// exclude = user yang sudah dapat notif reply/komentar untuk aksi sama.
async function notifyMentions(ctx:Ctx,sender:typeof s.users.$inferSelect,
 body:string,label:string,exclude:Set<number>,
 visibleTo?:(target:typeof s.users.$inferSelect)=>Promise<boolean>,link=""){
 const text=body.replace(/<[^>]*>/g," ");
 const names:string[]=[];const seen=new Set<string>();
 for(const m of text.matchAll(/(?<![A-Za-z0-9_.\-])@([A-Za-z0-9_.\-]{3,30})/g)){
  const name=m[1]!.replace(/[.\-]+$/,"");
  if(!USERNAME_RE.test(name))continue;
  const key=name.toLowerCase();if(seen.has(key))continue;
  seen.add(key);names.push(key);if(names.length>=10)break;}
 if(!names.length)return;
 const db=ctx.db<typeof s>();
 for(const name of names){
  const [target]=await db.select().from(s.users)
   .where(sql`lower(${s.users.username})=${name}`);
  if(!target||target.id===sender.id||target.banned||exclude.has(target.id))continue;
  const blocks=await db.select().from(s.blocked)
   .where(eq(s.blocked.userId,target.id));
  if(blocks.some(b=>b.name.toLowerCase()===sender.username.toLowerCase()))continue;
  if(visibleTo&&!await visibleTo(target))continue;
  await notify(ctx,target.id,
   displayName(sender)+" mentioned you "+label+".","Social",false,link);}}
// Visibility owner poll untuk satu viewer (bootstrap + pollVote):
// memakai aturan yang sama dengan bootstrap, termasuk guest.
async function pollOwnerVisible(ctx:Ctx,
 user:typeof s.users.$inferSelect|null,
 ownerType:string,ownerId:number):Promise<boolean>{
 const db=ctx.db<typeof s>();
 const authorBanned=async(id:number)=>{
  const [a]=await db.select().from(s.users).where(eq(s.users.id,id));
  return !a||!!a.banned;};
 const groupOk=async(gid:number)=>{
  const [g]=await db.select().from(s.groups).where(eq(s.groups.id,gid));
  if(!g)return false;
  return user?canViewGroupContent(ctx,user,g)
   :groupContentVisible(null,g,new Set<number>());};
 if(ownerType==="comment"){
  const [c]=await db.select().from(s.comments).where(eq(s.comments.id,ownerId));
  if(!c||await authorBanned(c.userId))return false;
  if(user)return canViewComment(ctx,user,c);
  if(c.hidden)return false;
  if(c.momentId){
   const [m]=await db.select().from(s.moments).where(eq(s.moments.id,c.momentId));
   if(!m||await authorBanned(m.userId))return false;
   const [mser]=await db.select().from(s.series).where(eq(s.series.id,m.seriesId));
   if(!mser||!seriesVisibleTo(null,false,mser))return false;
   if(m.chapterId){
    const [mch]=await db.select().from(s.chapters).where(eq(s.chapters.id,m.chapterId));
    return !!mch&&mch.status==="published";}
   return true;}
  if(c.chapterId){
   const [ch]=await db.select().from(s.chapters)
    .where(eq(s.chapters.id,c.chapterId));
   if(!ch||ch.status!=="published")return false;
   const [ser]=await db.select().from(s.series)
    .where(eq(s.series.id,ch.seriesId));
   return !!ser&&seriesVisibleTo(null,false,ser);}
  if(c.seriesId){
   const [ser]=await db.select().from(s.series)
    .where(eq(s.series.id,c.seriesId));
   return !!ser&&seriesVisibleTo(null,false,ser);}
  if(c.listId){
   const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,c.listId));
   return !!lst&&!!lst.isPublic;}
  if(c.groupPostId){
   const [post]=await db.select().from(s.groupPosts)
    .where(eq(s.groupPosts.id,c.groupPostId));
   return !!post&&await groupOk(post.groupId);}
  if(c.communityPostId){
   const [cp]=await db.select().from(s.communityPosts)
    .where(eq(s.communityPosts.id,c.communityPostId));
   if(!cp)return false;
   return communityPostVisible(null,false,cp,
    new Set(await authorBanned(cp.userId)?[cp.userId]:[]));}
  if(c.groupId)return groupOk(c.groupId);
  return true;}
 if(ownerType==="communityPost"){
  const [cp]=await db.select().from(s.communityPosts)
   .where(eq(s.communityPosts.id,ownerId));
  if(!cp)return false;
  return communityPostVisible(user,await forumAdultOk(ctx,user),cp,
   new Set(await authorBanned(cp.userId)?[cp.userId]:[]));}
 if(ownerType==="groupPost"){
  const [post]=await db.select().from(s.groupPosts)
   .where(eq(s.groupPosts.id,ownerId));
  if(!post||await authorBanned(post.userId))return false;
  return groupOk(post.groupId);}
 if(ownerType==="post"){
  const [x]=await db.select().from(s.posts).where(eq(s.posts.id,ownerId));
  if(!x||await authorBanned(x.userId))return false;
  if(x.hidden&&!(user&&(user.role==="admin"||x.userId===user.id)))return false;
  if(x.channel.startsWith("dm:")){
   const pair=parseDmChannel(x.channel);
   return pair?!!user&&pair.includes(user.id)
    :!!user&&x.userId===user.id;}
  if(x.channel.startsWith("group:"))
   return groupOk(Number(x.channel.slice(6)));
  if(x.channel.startsWith("wall:"))return true;
  return COMMUNITY_CHANNELS.includes(x.channel)
   ||!!(user&&x.userId===user.id);}
 return false;}
// Scanlator/uploader groups are verified production teams. Roles:
// Leader > Administrator > Uploader > Member. Only Uploader and above may
// publish under the group; plain Members can read, post, and chat but not
// upload. Friends groups never grant upload.
const UPLOAD_GROUP_TYPES=["Uploader","Scanlator"];
const GROUP_ROLES=["Leader","Administrator","Uploader","Member"];
const normRole=(r:string)=>r==="Moderator"?"Administrator":GROUP_ROLES.includes(r)?r:"Member";
const roleRank=(r:string)=>({Leader:4,Administrator:3,Moderator:3,Uploader:2,Member:1} as Record<string,number>)[r]||0;

// Statistik badge per user (agregat saja, bukan data mentah bookmark/
// history orang lain) + badge yang diaktifkan di setting Badges.
// Dipakai bootstrap (tampil di samping username) dan validasi equip:
// badge terkunci tidak bisa diaktifkan, dicek ulang di server.
async function loadBadgeData(ctx:Ctx,users:(typeof s.users.$inferSelect)[],
 premiumIds:Set<number>,premiumEnabled=true):Promise<Map<number,{stats:BadgeStats;equippedBadges:string[];showNameBadges:boolean}>>{
 const db=ctx.db<typeof s>();
 // Scope ke user yang diminta (audit #38): jalur non-bootstrap (profil
 // guest, badges, chat) tidak lagi memindai 15 tabel aktivitas penuh.
 // Bootstrap memang meminta semua user, hasilnya sama.
 const ids=users.map(u=>u.id);
 if(!ids.length)return new Map();
 const [bookmarks,ratings,reads,comments,posts,lists,moments,groupPosts,
  communityPosts,members,groups,chapters,equippedRows,showRows]=await Promise.all([
  db.select({userId:s.bookmarks.userId,seriesId:s.bookmarks.seriesId,status:s.bookmarks.status}).from(s.bookmarks).where(inArray(s.bookmarks.userId,ids)),
  db.select({userId:s.ratings.userId}).from(s.ratings).where(inArray(s.ratings.userId,ids)),
  db.select({userId:s.chapterReads.userId,finishedAt:s.chapterReads.finishedAt}).from(s.chapterReads).where(inArray(s.chapterReads.userId,ids)),
  db.select({userId:s.comments.userId,likes:s.comments.likes,hidden:s.comments.hidden,kind:s.comments.kind,createdAt:s.comments.createdAt}).from(s.comments).where(inArray(s.comments.userId,ids)),
  db.select({userId:s.posts.userId,channel:s.posts.channel,parentId:s.posts.parentId,likes:s.posts.likes,hidden:s.posts.hidden,createdAt:s.posts.createdAt}).from(s.posts).where(inArray(s.posts.userId,ids)),
  db.select({userId:s.lists.userId}).from(s.lists).where(inArray(s.lists.userId,ids)),
  db.select({userId:s.moments.userId,likes:s.moments.likes}).from(s.moments).where(inArray(s.moments.userId,ids)),
  db.select({userId:s.groupPosts.userId,likes:s.groupPosts.likes,createdAt:s.groupPosts.createdAt}).from(s.groupPosts).where(inArray(s.groupPosts.userId,ids)),
  db.select({userId:s.communityPosts.userId,likes:s.communityPosts.likes,hidden:s.communityPosts.hidden,createdAt:s.communityPosts.createdAt}).from(s.communityPosts).where(inArray(s.communityPosts.userId,ids)),
  db.select({userId:s.groupMembers.userId,groupId:s.groupMembers.groupId,role:s.groupMembers.role}).from(s.groupMembers).where(inArray(s.groupMembers.userId,ids)),
  db.select({id:s.groups.id,type:s.groups.type,ownerId:s.groups.ownerId}).from(s.groups).where(inArray(s.groups.ownerId,ids)),
  db.select({uploaderId:s.chapters.uploaderId,status:s.chapters.status}).from(s.chapters).where(inArray(s.chapters.uploaderId,ids)),
  db.select().from(s.prefs).where(and(eq(s.prefs.key,"equippedBadges"),inArray(s.prefs.userId,ids))),
  db.select().from(s.prefs).where(and(eq(s.prefs.key,"showNameBadges"),inArray(s.prefs.userId,ids)))]);
 const bookmarkSeriesIds=[...new Set(bookmarks.map(b=>b.seriesId))];
 const series=bookmarkSeriesIds.length
  ?await db.select({id:s.series.id,type:s.series.type,genres:s.series.genres})
   .from(s.series).where(inArray(s.series.id,bookmarkSeriesIds)):[];
 const seriesById=new Map(series.map(x=>[x.id,x]));
 const out=new Map<number,{stats:BadgeStats;equippedBadges:string[];showNameBadges:boolean}>();
 const groupIdsOf=new Map<number,Set<number>>();
 const typeCountsOf=new Map<number,Map<string,number>>();
 const genresOf=new Map<number,Set<string>>();
 const readChaptersOf=new Map<number,Set<number>>();
 const readDaysOf=new Map<number,Set<string>>();
 for(const u of users){
  const stats=emptyBadgeStats();
  stats.exp=u.exp||0;stats.premium=premiumIds.has(u.id)?1:0;stats.admin=u.role==="admin"?1:0;
  stats.trusted=u.trustedUploader?1:0;stats.early=u.id<=100?1:0;
  stats.veteranDays=Math.max(0,Math.floor((Date.now()-u.createdAt.getTime())/DAY));
  out.set(u.id,{stats,equippedBadges:[],showNameBadges:true});
  groupIdsOf.set(u.id,new Set());typeCountsOf.set(u.id,new Map());
  genresOf.set(u.id,new Set());readChaptersOf.set(u.id,new Set());
  readDaysOf.set(u.id,new Set());}
 const bump=(uid:number|null|undefined,fn:(st:BadgeStats)=>void)=>{
  if(uid==null)return;const row=out.get(uid);if(row)fn(row.stats);};
 // Baris aktivitas mentah per user buat formula reputasi hosted
 // (cap harian per jenis, skala poin 5x, chat per 5 pesan, dst).
 const repRows=new Map<number,RepRows>();
 const repOf=(uid:number)=>{let r=repRows.get(uid);if(!r){r=emptyRepRows();repRows.set(uid,r);}return r;};
 for(const b of bookmarks)bump(b.userId,st=>{
  st.bookmarks=(st.bookmarks||0)+1;if(b.status==="Completed")st.completed=(st.completed||0)+1;
  const ser=seriesById.get(b.seriesId);if(!ser)return;
  {const t=normalizeSeriesType(ser.type);const counts=typeCountsOf.get(b.userId)!;
   counts.set(t,(counts.get(t)||0)+1);}
  for(const g of String(ser.genres||"").split(",").map(x=>x.trim()).filter(Boolean)){
   genresOf.get(b.userId)!.add(g);
   const row=out.get(b.userId);if(row){const key="genre:"+g;row.stats[key]=(row.stats[key]||0)+1;}}});
 for(const r of ratings)bump(r.userId,st=>{st.ratings=(st.ratings||0)+1;});
 for(const r of reads)bump(r.userId,st=>{
  st.chaptersRead=(st.chaptersRead||0)+1;
  readDaysOf.get(r.userId)!.add(r.finishedAt.toISOString().slice(0,10));});
 // Night Owl dihitung jam Asia/Jakarta (zona default pembaca Suica),
 // sama dengan hosted. Konten hidden tidak ikut terhitung.
 const hourFmt=new Intl.DateTimeFormat("en-US",{hour:"numeric",hourCycle:"h23",timeZone:"Asia/Jakarta"});
 const isNight=(d:Date)=>{const h=Number(hourFmt.format(d));return h>=0&&h<4;};
 for(const c of comments)if(!c.hidden){repOf(c.userId).comments.push(c);bump(c.userId,st=>{
  st.comments=(st.comments||0)+1;st.likesReceived=(st.likesReceived||0)+(c.likes||0);
  if(c.kind==="review")st.reviews=(st.reviews||0)+1;
  if(isNight(c.createdAt))st.nightOwl=(st.nightOwl||0)+1;});}
 for(const x of posts)if(!x.hidden&&!x.channel.startsWith("dm:")){
  repOf(x.userId).posts.push(x);
  bump(x.userId,st=>{
  st.likesReceived=(st.likesReceived||0)+(x.likes||0);
  if(isNight(x.createdAt))st.nightOwl=(st.nightOwl||0)+1;});}
 for(const l of lists)bump(l.userId,st=>{st.lists=(st.lists||0)+1;});
 for(const m of moments){repOf(m.userId).momentLikes+=Math.max(0,m.likes||0);
  bump(m.userId,st=>{st.moments=(st.moments||0)+1;});}
 // Thread forum komunitas + post forum grup = bucket "thread" hosted
 // (+10, maks +30/hari, like +5). Self-host memisah tabelnya, formula sama.
 for(const x of groupPosts){repOf(x.userId).groupPosts.push(x);
  bump(x.userId,st=>{st.forumPosts=(st.forumPosts||0)+1;st.likesReceived=(st.likesReceived||0)+(x.likes||0);});}
 for(const x of communityPosts)if(!x.hidden){repOf(x.userId).groupPosts.push(x);
  bump(x.userId,st=>{
  st.forumPosts=(st.forumPosts||0)+1;st.likesReceived=(st.likesReceived||0)+(x.likes||0);
  if(isNight(x.createdAt))st.nightOwl=(st.nightOwl||0)+1;});}
 const ledBy=new Map<number,Set<number>>();
 const markLed=(uid:number|null|undefined,gid:number)=>{if(uid==null)return;
  let set=ledBy.get(uid);if(!set){set=new Set();ledBy.set(uid,set);}set.add(gid);};
 for(const m of members){groupIdsOf.get(m.userId)?.add(m.groupId);
  if(normRole(m.role)==="Leader")markLed(m.userId,m.groupId);}
 for(const g of groups){
  if(g.ownerId!=null)groupIdsOf.get(g.ownerId)?.add(g.id);
  if(UPLOAD_GROUP_TYPES.includes(g.type))markLed(g.ownerId,g.id);}
 for(const [uid,set] of ledBy)bump(uid,st=>{st.groupsLed=set.size;});
 for(const c of chapters)if(c.status==="published")
  bump(c.uploaderId,st=>{st.uploads=(st.uploads||0)+1;});
 for(const u of users){
  const row=out.get(u.id)!;const st=row.stats;
  const rows=repOf(u.id);
  rows.groupsJoined=members.filter(m=>m.userId===u.id).length;
  rows.groupsLed=st.groupsLed||0;
  st.groupsJoined=rows.groupsJoined;
  st.reputation=reputationScore(rows);
  for(const [type,n] of typeCountsOf.get(u.id)!)st["type:"+type]=n;
  st.genreExplorer=genresOf.get(u.id)!.size;
  const days=[...readDaysOf.get(u.id)!].sort();
  let run=0,best=0,prev=0;
  for(const d of days){const ts=Date.parse(d+"T00:00:00Z");
   run=ts-prev===86400000?run+1:1;prev=ts;best=Math.max(best,run);}
  st.streak=best;}
 const equippedOf=new Map(equippedRows.map(r=>[r.userId,r.value]));
 for(const r of showRows){const row=out.get(r.userId);if(row)row.showNameBadges=r.value!=="0";}
 for(const u of users){
  const row=out.get(u.id)!;
  const premium=premiumEnabled&&(!!row.stats.premium||!!row.stats.admin);
  const checked=validateEquippedBadges(equippedOf.get(u.id)||"",row.stats,premium);
  // Pref lama yang sekarang terkunci/kelebihan slot tidak ditampilkan.
  row.equippedBadges=checked.ok?checked.badges
   :parseEquippedBadges(equippedOf.get(u.id)||"")
     .filter(name=>validateEquippedBadges([name],row.stats,true).ok)
     .slice(0,badgeSlotLimit(premium));}
 return out;}
// Badge terpasang -> detail siap gambar di samping username (ikon tier,
// warna tier, nama tier). showNameBadges mati = daftar kosong.
function badgeDetail(stats:BadgeStats|undefined,equipped:string[],show=true){
 if(!show)return[];
 return equipped.map(id=>{const def=badgeDefById.get(id);if(!def)return null;
  const tierIdx=badgeTierIdx(stats,def);if(tierIdx<0)return null;
  return{id:def.id,name:def.name,icon:badgeTierIcon(def,tierIdx),
   color:badgeTierColor(def,tierIdx),baseColor:def.color,tier:tierIdx+1,
   tierName:def.steps[tierIdx]![1],value:Number(stats?.[def.stat]||0)};})
  .filter(Boolean);}
const UPLOAD_DENIED="Only uploaders can publish series and chapters: you need the Uploader role (or higher) in a scanlator/uploader group. Start your own group from Upload, or ask a group leader to invite you as an Uploader.";
async function groupRoleOf(ctx:Ctx,group:typeof s.groups.$inferSelect,user:typeof s.users.$inferSelect):Promise<string>{
 if(user.role==="admin")return "Leader";
 if(group.ownerId===user.id)return "Leader";
 const [mem]=await ctx.db<typeof s>().select().from(s.groupMembers)
  .where(and(eq(s.groupMembers.groupId,group.id),eq(s.groupMembers.userId,user.id)));
 return mem?normRole(mem.role):"";
}
// Rilis grup yang sudah published: hanya leader grup chapter itu atau
// user yang mengupload chapter tersebut (admin situs tetap bisa).
// Administrator/Uploader lain di grup yang sama tidak ikut dapat izin.
async function canManageReleaseChapter(ctx:Ctx,user:typeof s.users.$inferSelect,
 ch:typeof s.chapters.$inferSelect):Promise<boolean>{
 if(user.role==="admin"||ch.uploaderId===user.id)return true;
 const db=ctx.db<typeof s>();
 let groupId=ch.groupId;
 if(groupId==null){
  const [ser]=await db.select().from(s.series).where(eq(s.series.id,ch.seriesId));
  groupId=ser?.groupId??null;}
 if(groupId==null)return false;
 const [group]=await db.select().from(s.groups).where(eq(s.groups.id,groupId));
 if(!group)return false;
 return await groupRoleOf(ctx,group,user)==="Leader";
}
// Edit halaman chapter komik yang sudah ter-upload — satu jalur yang sama
// untuk edit rilis grup, edit antrean upload, dan edit Admin, supaya tidak
// ada beda kemampuan antar-editor. Client mengirim urutan final sebagai
// pageItems: {existingIdx} untuk halaman lama yang dipertahankan (idx baris
// chapter_pages chapter ini, bukan blobKey, jadi key tidak pernah terekspos
// atau bisa ditukar dengan halaman chapter lain) dan {key} untuk gambar
// baru yang baru di-upload lewat chapterPageUpload (replace = slot lama
// diganti {key}, remove = item dihilangkan, reorder = urutan diubah,
// add = {key} baru disisipkan). Tanpa pageItems halaman tidak disentuh.
type ChapterPageEdit={finalKeys:string[];removedKeys:string[]};
async function resolveChapterPageEdit(ctx:Ctx,site:SiteSettings,uid:number,
 ch:typeof s.chapters.$inferSelect,raw:unknown):
 Promise<{ok:true;edit:ChapterPageEdit|null}|{ok:false;message:string}>{
 if(raw===undefined)return{ok:true,edit:null};
 if(!Array.isArray(raw))
  return{ok:false,message:"That page list is not valid. Reload the editor and try again."};
 if(raw.length===0)
  return{ok:false,message:"A comic chapter needs at least one page image. Add a page, or cancel the edit."};
 if(raw.length>site.chapterMaxPages)
  return{ok:false,message:"A chapter can have at most "+site.chapterMaxPages+" pages."};
 const db=ctx.db<typeof s>();
 const rows=await db.select().from(s.chapterPages)
  .where(eq(s.chapterPages.chapterId,ch.id));
 const byIdx=new Map(rows.map(r=>[r.idx,r.blobKey]));
 const finalKeys:string[]=[];const seenExisting=new Set<number>();
 const seenNew=new Set<string>();const newKeys:string[]=[];
 for(const item of raw){
  if(!item||typeof item!=="object")
   return{ok:false,message:"That page list is not valid. Reload the editor and try again."};
  const hasExisting=(item as any).existingIdx!==undefined;
  const hasKey=(item as any).key!==undefined;
  if(hasExisting===hasKey)
   return{ok:false,message:"That page list is not valid. Reload the editor and try again."};
  if(hasExisting){
   const idx=Number((item as any).existingIdx);
   if(!Number.isInteger(idx)||!byIdx.has(idx)||seenExisting.has(idx))
    return{ok:false,message:"One of those pages no longer belongs to this chapter. Reload the editor and try again."};
   seenExisting.add(idx);finalKeys.push(byIdx.get(idx)!);
  }else{
   const key=String((item as any).key||"");
   if(!pageKeyOk(site,uid,key)||seenNew.has(key))
    return{ok:false,message:"Some page images didn't upload properly. Save again."};
   seenNew.add(key);newKeys.push(key);finalKeys.push(key);}}
 // Batas total chapter yang sama seperti createChapter. Ukuran halaman
 // baru wajib terbaca (bukti upload benar-benar tersimpan); halaman lama
 // yang ukurannya tidak terbaca tidak memblokir edit metadata/halaman.
 if(ctx.blobs.size){
  let totalBytes=0;let allKnown=true;
  for(const k of finalKeys){
   const sz=await ctx.blobs.size(k).catch(()=>null);
   if(sz===null||sz===undefined){
    if(newKeys.includes(k))
     return{ok:false,message:"Some page images didn't upload properly. Save again."};
    allKnown=false;continue;}
   totalBytes+=sz;}
  if(allKnown&&totalBytes>site.chapterMaxTotalMb*1000000)
   return{ok:false,message:"This chapter's pages total "+(totalBytes/1000000).toFixed(1)
    +" MB, over the "+site.chapterMaxTotalMb+" MB chapter limit. Compress the pages or split the chapter."};}
 const kept=new Set(finalKeys);
 const removedKeys=[...new Set(rows.map(r=>r.blobKey).filter(k=>!kept.has(k)))];
 return{ok:true,edit:{finalKeys,removedKeys}};}
// Terapkan urutan final: tulis ulang baris chapter_pages dengan idx rapat
// 0..n-1, lalu hapus berkas halaman yang dibuang/diganti. Berkas yang
// masih dipakai di urutan final tidak pernah dihapus.
async function applyChapterPageEdit(ctx:Ctx,chapterId:number,edit:ChapterPageEdit){
 const db=ctx.db<typeof s>();
 await db.delete(s.chapterPages).where(eq(s.chapterPages.chapterId,chapterId));
 for(let i=0;i<edit.finalKeys.length;i++)
  await db.insert(s.chapterPages).values({chapterId,idx:i,blobKey:edit.finalKeys[i]!});
 for(const k of edit.removedKeys)await ctx.blobs.delete(k).catch(()=>undefined);}
async function uploadGroupsForUser(ctx:Ctx,user:typeof s.users.$inferSelect){
 const db=ctx.db<typeof s>();
 const [allGroups,memberships]=await Promise.all([
  db.select().from(s.groups),
  db.select().from(s.groupMembers).where(eq(s.groupMembers.userId,user.id))]);
 const roleByGroup=new Map(memberships.map(m=>[m.groupId,normRole(m.role)]));
 return allGroups.filter(g=>UPLOAD_GROUP_TYPES.includes(g.type)
  &&(user.role==="admin"||g.ownerId===user.id||roleRank(roleByGroup.get(g.id)||"")>=2))
  .sort((a,b)=>a.id-b.id);
}
async function groupCountOf(ctx:Ctx,userId:number){
 const rows=await ctx.db<typeof s>().select().from(s.groupMembers)
  .where(eq(s.groupMembers.userId,userId));
 return rows.length;
}
// Chapter/series source chosen at upload: an uploader/scanlator group the
// uploader publishes under (Uploader role or higher), or — admins only —
// Official or a credited translator name. There is no "publish as myself":
// an explicit sourceType "user" is rejected. With no source/group chosen
// the default is the user's first uploader group. Existing series/chapters
// already published as a user are untouched and keep displaying as such.
// The same chapter number may exist once per source.
async function resolveSource(ctx:Ctx,user:typeof s.users.$inferSelect,p:any){
 const raw=String(p.sourceType||"");
 if(raw==="user")
  return{ok:false as const,message:"Publishing as yourself is not available. Publish under one of your uploader groups"+(user.role==="admin"?" (or as Official / a translator credit)":"")+".",group:null,sourceType:raw,sourceName:""};
 const type=["group","official","credit"].includes(raw)?raw:"group";
 if(type==="official"){
  if(user.role!=="admin")return{ok:false as const,message:"Only admins can publish as Official.",group:null,sourceType:type,sourceName:"Official"};
  return{ok:true as const,message:"",group:null,sourceType:type,sourceName:"Official"};}
 if(type==="credit"){
  // Credit tidak bypass gate grup: non-admin tetap harus punya grup
  // uploader; admin tanpa grup boleh credit/Official.
  if(user.role!=="admin"&&!(await uploadGroupsForUser(ctx,user)).length)
   return{ok:false as const,message:UPLOAD_DENIED,group:null,sourceType:type,sourceName:""};
  const name=String(p.sourceName||"").trim().slice(0,60);
  if(name.length<2)return{ok:false as const,message:"Enter the translator credit for this source (e.g. the scanlation team name).",group:null,sourceType:type,sourceName:name};
  // Kredit teks bebas tidak boleh menyamar jadi grup yang sudah ada
  // (audit #61), kecuali publisher memang anggota grup itu / admin.
  if(user.role!=="admin"){
   const clash=(await ctx.db<typeof s>().select().from(s.groups)
    .where(sql`lower(${s.groups.name})=${name.toLowerCase()}`))[0];
   if(clash&&!(await uploadGroupsForUser(ctx,user)).some(g=>g.id===clash.id))
    return{ok:false as const,message:"“"+clash.name+"” is an existing group. Publish under that group if you are a member, or use a different credit name.",group:null,sourceType:type,sourceName:name};}
  return{ok:true as const,message:"",group:null,sourceType:type,sourceName:name};}
 // Group source: an explicitly chosen group must be one the user can
 // publish under; no group chosen defaults to their first uploader group.
 const access=await requireUploadAccess(ctx,user,p.groupId);
 if(!access.ok)return{ok:false as const,message:access.message,group:null,sourceType:type,sourceName:""};
 if(!access.group)return{ok:false as const,message:"Choose one of your uploader groups as the source, or publish as Official / with a translator credit.",group:null,sourceType:type,sourceName:""};
 return{ok:true as const,message:"",group:access.group,sourceType:type,sourceName:access.group.name};
}
async function requireUploadAccess(ctx:Ctx,user:typeof s.users.$inferSelect,groupId?:unknown){
 const groups=await uploadGroupsForUser(ctx,user);
 if(user.role!=="admin"&&!groups.length)return{ok:false as const,message:UPLOAD_DENIED,group:null};
 const wanted=Number(groupId)||0;
 if(wanted){
  const group=groups.find(g=>g.id===wanted);
  if(!group)return{ok:false as const,message:"You need the Uploader role (or higher) in that group to publish under it.",group:null};
  return{ok:true as const,message:"",group};
 }
 // No group chosen: default to the first uploader group (admins included;
 // an admin with no uploader group gets null and must pick Official/credit).
 return{ok:true as const,message:"",group:groups[0]??null};
}
async function canManageSeries(ctx:Ctx,user:typeof s.users.$inferSelect,ser:typeof s.series.$inferSelect){
 if(user.role==="admin")return true;
 const groups=await uploadGroupsForUser(ctx,user);
 if(!groups.length)return false;
 return ser.uploaderId===user.id||groups.some(g=>g.id===ser.groupId);
}
// Delete stored files (local or cloud) for a set of rows before the rows go.
async function deleteStoredFiles(ctx:Ctx,values:(string|null|undefined)[]){
 for(const v of values)if(v)await ctx.blobs.delete(v).catch(()=>undefined);}
async function deleteSeriesCascade(ctx:Ctx,id:number){
 const db=ctx.db<typeof s>();
 const [ser]=await db.select().from(s.series).where(eq(s.series.id,id));
 if(ser?.coverBlobKey)await ctx.blobs.delete(ser.coverBlobKey).catch(()=>undefined);
 if(ser?.bannerBlobKey)await ctx.blobs.delete(ser.bannerBlobKey).catch(()=>undefined);
 const chs=await db.select().from(s.chapters).where(eq(s.chapters.seriesId,id));
 for(const c of chs){
  const pageRows=await db.select().from(s.chapterPages).where(eq(s.chapterPages.chapterId,c.id));
  for(const r of pageRows)await ctx.blobs.delete(r.blobKey).catch(()=>undefined);
  await db.delete(s.chapterPages).where(eq(s.chapterPages.chapterId,c.id));
  await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.chapterId,c.id));
  await db.delete(s.comments).where(eq(s.comments.chapterId,c.id));
  await db.delete(s.likedChapters).where(eq(s.likedChapters.chapterId,c.id));
  await db.delete(s.chapterReads).where(eq(s.chapterReads.chapterId,c.id));
  await db.delete(s.history).where(eq(s.history.chapterId,c.id));
 }
 await db.delete(s.chapters).where(eq(s.chapters.seriesId,id));
 await deleteStoredFiles(ctx,(await db.select().from(s.comments).where(eq(s.comments.seriesId,id))).map(c=>c.imageBlobKey));
 await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.seriesId,id));
 await db.delete(s.comments).where(eq(s.comments.seriesId,id));
 await db.delete(s.bookmarks).where(eq(s.bookmarks.seriesId,id));
 await db.delete(s.ratings).where(eq(s.ratings.seriesId,id));
 await db.delete(s.listItems).where(eq(s.listItems.seriesId,id));
 await deleteStoredFiles(ctx,(await db.select().from(s.moments).where(eq(s.moments.seriesId,id))).map(m=>m.imageBlobKey));
 await db.delete(s.moments).where(eq(s.moments.seriesId,id));
 await db.delete(s.history).where(eq(s.history.seriesId,id));
 const chars=await db.select().from(s.characters).where(eq(s.characters.seriesId,id));
 await deleteStoredFiles(ctx,chars.map(c=>c.imageBlobKey));
 for(const c of chars)await db.delete(s.favChars).where(eq(s.favChars.characterId,c.id));
 await db.delete(s.characters).where(eq(s.characters.seriesId,id));
 await db.delete(s.sourceVotes).where(eq(s.sourceVotes.seriesId,id));
 await db.delete(s.reports).where(and(eq(s.reports.targetType,"series"),eq(s.reports.targetId,id)));
 await db.delete(s.series).where(eq(s.series.id,id));
}
async function deleteUserCascade(ctx:Ctx,id:number){
 const db=ctx.db<typeof s>();
 const [u]=await db.select().from(s.users).where(eq(s.users.id,id));
 if(u?.avatarBlobKey)await ctx.blobs.delete(u.avatarBlobKey).catch(()=>undefined);
 if(u?.bannerBlobKey)await ctx.blobs.delete(u.bannerBlobKey).catch(()=>undefined);
 await deleteStoredFiles(ctx,(await db.select().from(s.comments).where(eq(s.comments.userId,id))).map(c=>c.imageBlobKey));
 await deleteStoredFiles(ctx,(await db.select().from(s.moments).where(eq(s.moments.userId,id))).map(m=>m.imageBlobKey));
 const myLists=await db.select().from(s.lists).where(eq(s.lists.userId,id));
 for(const l of myLists){
  await db.delete(s.listItems).where(eq(s.listItems.listId,l.id));
  await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.listId,l.id));
  await db.delete(s.comments).where(eq(s.comments.listId,l.id));
  await db.delete(s.lists).where(eq(s.lists.id,l.id));
 }
 await db.delete(s.bookmarks).where(eq(s.bookmarks.userId,id));
 await db.delete(s.ratings).where(eq(s.ratings.userId,id));
 await db.delete(s.notifications).where(eq(s.notifications.userId,id));
 await db.delete(s.history).where(eq(s.history.userId,id));
 await db.delete(s.groupMembers).where(eq(s.groupMembers.userId,id));
 await db.delete(s.groupFollows).where(eq(s.groupFollows.userId,id));
 await db.delete(s.userFollows).where(eq(s.userFollows.userId,id));
 await db.delete(s.userFollows).where(eq(s.userFollows.targetUserId,id));
 await db.delete(s.groupInvites).where(eq(s.groupInvites.toUserId,id));
 await db.delete(s.groupInvites).where(eq(s.groupInvites.fromUserId,id));
 await db.delete(s.sourceVotes).where(eq(s.sourceVotes.userId,id));
 await db.delete(s.chapterReads).where(eq(s.chapterReads.userId,id));
 await db.delete(s.favChars).where(eq(s.favChars.userId,id));
 await db.delete(s.likedChapters).where(eq(s.likedChapters.userId,id));
 await db.delete(s.prefs).where(eq(s.prefs.userId,id));
 await db.delete(s.moments).where(eq(s.moments.userId,id));
 await db.delete(s.blocked).where(eq(s.blocked.userId,id));
 const myCommunity=await db.select().from(s.communityPosts).where(eq(s.communityPosts.userId,id));
 for(const cp of myCommunity){
  await deleteStoredFiles(ctx,(await db.select().from(s.comments)
   .where(eq(s.comments.communityPostId,cp.id))).map(c=>c.imageBlobKey));
  await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.communityPostId,cp.id));
  await db.delete(s.comments).where(eq(s.comments.communityPostId,cp.id));
  if(cp.imageBlobKey)await ctx.blobs.delete(cp.imageBlobKey).catch(()=>undefined);}
 await deletePolls(ctx,"communityPost",myCommunity.map(cp=>cp.id));
 await db.delete(s.communityPosts).where(eq(s.communityPosts.userId,id));
 await deleteStoredFiles(ctx,(await db.select().from(s.posts)
  .where(eq(s.posts.userId,id))).map(x=>x.imageBlobKey));
 await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.userId,id));
 await deletePollsInScope(ctx,s.posts,"post",eq(s.posts.userId,id));
 await db.delete(s.comments).where(eq(s.comments.userId,id));
 await db.delete(s.posts).where(eq(s.posts.userId,id));
 await db.delete(s.pollVotes).where(eq(s.pollVotes.userId,id));
 await db.delete(s.reports).where(eq(s.reports.userId,id));
 await db.delete(s.uploaderGroupApplications).where(eq(s.uploaderGroupApplications.userId,id));
 await db.delete(s.seriesRequests).where(eq(s.seriesRequests.userId,id));
 await db.update(s.chapters).set({uploaderId:null}).where(eq(s.chapters.uploaderId,id));
 await db.delete(s.sessions).where(eq(s.sessions.userId,id));
 await db.update(s.groups).set({ownerId:null}).where(eq(s.groups.ownerId,id));
 await db.update(s.series).set({uploaderId:null}).where(eq(s.series.uploaderId,id));
 await db.delete(s.users).where(eq(s.users.id,id));
}

// Every uploaded-file reference in the DB, for Admin > Storage counts and
// local-to-cloud migration. Stored value = local key or cloud public URL.
type StorageRef={category:string;table:string;id:number;field:string;stored:string};
async function collectStorageRefs(ctx:Ctx):Promise<StorageRef[]>{
 const db=ctx.db<typeof s>();
 const [users,series,pages,comments,emojis,groups,moments,characters,chatPosts,forumPosts,siteEmojiRows]=await Promise.all([
  db.select().from(s.users),db.select().from(s.series),db.select().from(s.chapterPages),
  db.select().from(s.comments),db.select().from(s.groupEmojis),db.select().from(s.groups),
  db.select().from(s.moments),db.select().from(s.characters),
  db.select().from(s.posts),db.select().from(s.communityPosts),
  db.select().from(s.siteEmojis)]);
 const refs:StorageRef[]=[];
 const add=(category:string,table:string,id:number,field:string,stored:string|null)=>{
  if(stored)refs.push({category,table,id,field,stored});};
 for(const u of users){add("Avatars","users",u.id,"avatarBlobKey",u.avatarBlobKey);
  add("Profile banners","users",u.id,"bannerBlobKey",u.bannerBlobKey);}
 for(const x of series){add("Series covers","series",x.id,"coverBlobKey",x.coverBlobKey);
  add("Series banners","series",x.id,"bannerBlobKey",x.bannerBlobKey);}
 for(const r of pages)add("Chapter pages","chapterPages",r.id,"blobKey",r.blobKey);
 for(const c of comments)add("Comment images","comments",c.id,"imageBlobKey",c.imageBlobKey);
 for(const e of emojis)add("Group emojis","groupEmojis",e.id,"blobKey",e.blobKey);
 for(const e of siteEmojiRows)add("Site emojis","siteEmojis",e.id,"blobKey",e.blobKey);
 for(const g of groups){add("Group icons","groups",g.id,"iconBlobKey",g.iconBlobKey);
  add("Group banners","groups",g.id,"bannerBlobKey",g.bannerBlobKey);}
 for(const m of moments)add("Saved media / moments","moments",m.id,"imageBlobKey",m.imageBlobKey);
 for(const c of characters)add("Character images","characters",c.id,"imageBlobKey",c.imageBlobKey);
 for(const x of chatPosts)add("Community chat images","posts",x.id,"imageBlobKey",x.imageBlobKey);
 for(const x of forumPosts)add("Community forum images","communityPosts",x.id,"imageBlobKey",x.imageBlobKey);
 return refs;}
const isCloudRef=(stored:string)=>/^https?:\/\//.test(stored);
async function updateStorageRef(ctx:Ctx,ref:StorageRef,stored:string){
 const db=ctx.db<typeof s>();const set={[ref.field]:stored} as any;
 if(ref.table==="users")await db.update(s.users).set(set).where(eq(s.users.id,ref.id));
 else if(ref.table==="series")await db.update(s.series).set(set).where(eq(s.series.id,ref.id));
 else if(ref.table==="chapterPages")await db.update(s.chapterPages).set(set).where(eq(s.chapterPages.id,ref.id));
 else if(ref.table==="comments")await db.update(s.comments).set(set).where(eq(s.comments.id,ref.id));
 else if(ref.table==="groupEmojis")await db.update(s.groupEmojis).set(set).where(eq(s.groupEmojis.id,ref.id));
 else if(ref.table==="siteEmojis")await db.update(s.siteEmojis).set(set).where(eq(s.siteEmojis.id,ref.id));
 else if(ref.table==="groups")await db.update(s.groups).set(set).where(eq(s.groups.id,ref.id));
 else if(ref.table==="moments")await db.update(s.moments).set(set).where(eq(s.moments.id,ref.id));
 else if(ref.table==="characters")await db.update(s.characters).set(set).where(eq(s.characters.id,ref.id));
 else if(ref.table==="posts")await db.update(s.posts).set(set).where(eq(s.posts.id,ref.id));
 else if(ref.table==="communityPosts")await db.update(s.communityPosts).set(set).where(eq(s.communityPosts.id,ref.id));}
function storageCounts(refs:StorageRef[]){
 const byCategory:Record<string,{local:number;cloud:number}>={};
 let local=0,cloud=0;
 for(const r of refs){const bucket=byCategory[r.category]||(byCategory[r.category]={local:0,cloud:0});
  if(isCloudRef(r.stored)){bucket.cloud++;cloud++;}else{bucket.local++;local++;}}
 return{local,cloud,total:refs.length,byCategory};}

const ok=z.object({ok:z.boolean(),message:z.string(),token:z.string().optional(),data:z.string().optional()});
// Rate limit login/komentar mobile (in-memory, reset saat restart).
const mobileLoginHits=new Map<string,number[]>();
// Cache payload bootstrap guest 30 detik: bootstrap memuat banyak
// tabel penuh, jadi tamu berulang tidak boleh memaksa scan yang sama
// terus-menerus. Payload guest tidak bergantung user/IP, jadi satu
// salinan cukup; bentuk payload tidak berubah, hanya bisa basi maks
// 30 detik. User login tidak pernah kena cache ini.
let guestBootstrapCache:{at:number;data:string}|null=null;
export function clearGuestBootstrapCacheForTests(){
 guestBootstrapCache=null;}
// Akses handler sendiri (mobileApi -> bootstrap/act) lewat alias
// beranotasi supaya inferensi tipe Actions tidak sirkular.
const selfActions=():ActionsModule=>Actions;
export const Actions={
 bootstrap:defineAction({description:"Loads the full Suica catalog and the signed-in user's data.",request:z.object({token:z.string().max(200).default("")}),response:z.object({data:z.string()}),async handler(ctx,args){
  // Guest: rate limit per IP yang longgar (bootstrap web normal jauh
  // di bawah ini; app memakai mobile API) + cache singkat di atas.
  const guest=!args.token;
  if(guest){
   const key="bootstrap-guest:"+ipOf(ctx);
   if(rateExceeded(key,300,60000))
    throw new Error("Too many requests. Wait a minute and try again.");
   rateRecord(key,60000);
   if(guestBootstrapCache&&Date.now()-guestBootstrapCache.at<30000)
    return{data:guestBootstrapCache.data};}
  await promoteScheduled(ctx);await ensurePublicIds(ctx);const db=ctx.db<typeof s>();const user=await me(ctx,args.token);const site=await getSite(ctx);
  const [allSeries,allChapters,allUsers,allComments,allLists,allItems,allGroups,allChars,allPosts,allMoments,allGroupPosts,allGroupMembers,allGroupEmojis,allCommunityPosts]=await Promise.all([
   db.select().from(s.series).orderBy(desc(s.series.updatedAt)),db.select().from(s.chapters).orderBy(asc(s.chapters.number)),
   db.select().from(s.users).orderBy(desc(s.users.exp)),db.select().from(s.comments).orderBy(desc(s.comments.createdAt)).limit(600),
   db.select().from(s.lists).orderBy(desc(s.lists.createdAt)),db.select().from(s.listItems),db.select().from(s.groups),
   db.select().from(s.characters),db.select().from(s.posts).orderBy(desc(s.posts.createdAt)).limit(400),db.select().from(s.moments).orderBy(desc(s.moments.createdAt)).limit(200),
   db.select().from(s.groupPosts).orderBy(desc(s.groupPosts.createdAt)),db.select().from(s.groupMembers),
   db.select().from(s.groupEmojis).orderBy(asc(s.groupEmojis.name)),
   db.select().from(s.communityPosts).orderBy(desc(s.communityPosts.createdAt)).limit(300)]);
  const [allInvites,allVotes,allReads,allUserFollows]=await Promise.all([
   db.select().from(s.groupInvites).orderBy(desc(s.groupInvites.createdAt)),
   db.select().from(s.sourceVotes),db.select().from(s.chapterReads),
   db.select().from(s.userFollows).orderBy(desc(s.userFollows.createdAt))]);
  await migrateLegacyDms(ctx,allPosts,allUsers);
  // Uploader points: one per chapter a reader finished (90%+), credited to
  // the chapter's uploader and its group. Derived live, never double-counted
  // because chapter_reads holds one row per reader+chapter.
  const chapterById=new Map(allChapters.map(c=>[c.id,c]));
  const userPoints=new Map<number,number>();const groupPoints=new Map<number,number>();
  for(const r of allReads){const ch=chapterById.get(r.chapterId);if(!ch)continue;
   if(ch.uploaderId)userPoints.set(ch.uploaderId,(userPoints.get(ch.uploaderId)||0)+1);
   if(ch.groupId)groupPoints.set(ch.groupId,(groupPoints.get(ch.groupId)||0)+1);}
  const viewerPremium=await hasPremium(ctx,user);
  let mine:any={bookmarks:[],ratings:[],notifications:[],history:[],groupIds:[],groupFollowIds:[],followingUserIds:[],favCharIds:[],likedChapterIds:[],prefs:{},moments:[],blocked:[],uploaderApplications:[],seriesRequests:[],uploadGroupIds:[],canUpload:false,groupInvites:[],uploadStats:{trusted:false,submittedToday:0,cap:site.newUploaderDailyCap}};
  if(user){const uid=user.id;const [b,r,n,h,gm,fc,lc,p,mo,bl,gf,apps,reqs,uf]=await Promise.all([
   db.select().from(s.bookmarks).where(eq(s.bookmarks.userId,uid)),db.select().from(s.ratings).where(eq(s.ratings.userId,uid)),
   db.select().from(s.notifications).where(eq(s.notifications.userId,uid)).orderBy(desc(s.notifications.createdAt)).limit(100),
   db.select().from(s.history).where(eq(s.history.userId,uid)).orderBy(desc(s.history.updatedAt)),
   db.select().from(s.groupMembers).where(eq(s.groupMembers.userId,uid)),db.select().from(s.favChars).where(eq(s.favChars.userId,uid)),
   db.select().from(s.likedChapters).where(eq(s.likedChapters.userId,uid)),db.select().from(s.prefs).where(eq(s.prefs.userId,uid)),
   db.select().from(s.moments).where(eq(s.moments.userId,uid)).orderBy(desc(s.moments.createdAt)),db.select().from(s.blocked).where(eq(s.blocked.userId,uid)),
   db.select().from(s.groupFollows).where(eq(s.groupFollows.userId,uid)),
   db.select().from(s.uploaderGroupApplications).where(eq(s.uploaderGroupApplications.userId,uid)).orderBy(desc(s.uploaderGroupApplications.createdAt)),
   db.select().from(s.seriesRequests).where(eq(s.seriesRequests.userId,uid)).orderBy(desc(s.seriesRequests.createdAt)),
   db.select().from(s.userFollows).where(eq(s.userFollows.userId,uid))]);
   const myRoleByGroup=new Map(gm.map(m=>[m.groupId,normRole(m.role)]));
   const myUploadGroups=allGroups.filter(g=>UPLOAD_GROUP_TYPES.includes(g.type)
    &&(user.role==="admin"||g.ownerId===uid||roleRank(myRoleByGroup.get(g.id)||"")>=2));
   mine={bookmarks:b,ratings:r,notifications:n.map(x=>/\b(?:verification|reset) code is \d{6}\b/i.test(x.text)
     ?{...x,text:"An account code was sent to your email. Codes are never shown in notifications."}:x),history:h,groupIds:gm.map(x=>x.groupId),groupFollowIds:gf.map(x=>x.groupId),followingUserIds:uf.map(x=>x.targetUserId),favCharIds:fc.map(x=>x.characterId),likedChapterIds:lc.map(x=>x.chapterId),prefs:(()=>{const pp=publicPrefs(p);if(!viewerPremium&&pp.reader){try{const r=JSON.parse(pp.reader);if(PREMIUM_NOVEL_THEMES.includes(r.novelTheme))r.novelTheme="Midnight";if(PREMIUM_NOVEL_FONTS.includes(r.novelFont))r.novelFont="Serif";pp.reader=JSON.stringify(r);}catch{delete pp.reader;}}return pp;})(),moments:mo,blocked:bl.map(x=>x.name),
    uploaderApplications:apps,seriesRequests:reqs.map(r=>({...r,type:normalizeSeriesType(r.type)})),uploadGroupIds:myUploadGroups.map(g=>g.id),
    groupInvites:allInvites.filter(i=>i.status==="pending"&&(i.toUserId===uid||i.fromUserId===uid
     ||user.role==="admin"||allGroups.some(g=>g.id===i.groupId&&g.ownerId===uid)
     ||roleRank(myRoleByGroup.get(i.groupId)||"")>=3)),
    canUpload:user.role==="admin"||myUploadGroups.length>0,
    uploadStats:{trusted:isTrustedUploader(user),submittedToday:await submittedToday(ctx,uid),cap:site.newUploaderDailyCap}};}
  // Server-side visibility: adult series (and their chapters, comments,
  // and moments) go only to opted-in accounts; invite-only group content
  // only to members. The client mode toggle is display-only.
  const bannedIds=new Set(allUsers.filter(u=>u.banned).map(u=>u.id));
  const premiumIds=await premiumUserIds(ctx);
  const adultOk=await adultOptedIn(ctx,user);
  const memberGroupIds=new Set<number>(mine.groupIds||[]);
  const visibleSeries=allSeries.filter(x=>seriesVisibleTo(user,adultOk,x));
  const visibleSeriesIds=new Set(visibleSeries.map(x=>x.id));
  const chapterVisible=(c:typeof s.chapters.$inferSelect)=>
   visibleSeriesIds.has(c.seriesId)&&(c.status==="published"
    ||(c.status==="scheduled"&&(viewerPremium||!site.premiumEnabled))
    ||!!(user&&(user.role==="admin"||c.uploaderId===user.id
     ||(c.groupId!=null&&mine.uploadGroupIds.includes(c.groupId)))));
  const visibleChapterIds=new Set(allChapters.filter(chapterVisible).map(c=>c.id));
  const groupById=new Map(allGroups.map(g=>[g.id,g]));
  const groupPostById=new Map(allGroupPosts.map(x=>[x.id,x]));
  const forumAdult=await forumAdultOk(ctx,user);
  const communityById=new Map(allCommunityPosts.map(x=>[x.id,x]));
  const communityVisible=(cp:typeof s.communityPosts.$inferSelect)=>
   communityPostVisible(user,forumAdult,cp,bannedIds);
  const groupVisible=(gid:number)=>{const g=groupById.get(gid);
   return !!g&&groupContentVisible(user,g,memberGroupIds);};
  const momentById=new Map(allMoments.map(m=>[m.id,m]));
  const commentVisible=(c:typeof s.comments.$inferSelect)=>
   !bannedIds.has(c.userId)
   &&(!c.momentId||(()=>{const m=momentById.get(c.momentId);
     return !!m&&!bannedIds.has(m.userId)&&visibleSeriesIds.has(m.seriesId)
      &&(!m.chapterId||visibleChapterIds.has(m.chapterId));})())
   &&(!c.hidden||!!(user&&(user.role==="admin"||c.userId===user.id)))
   &&(!c.seriesId||visibleSeriesIds.has(c.seriesId))
   &&(!c.chapterId||visibleChapterIds.has(c.chapterId))
   &&(!c.groupId||groupVisible(c.groupId))
   &&(!c.groupPostId||(()=>{const post=groupPostById.get(c.groupPostId);
     return !!post&&groupVisible(post.groupId);})())
   &&(!c.communityPostId||(()=>{const cp=communityById.get(c.communityPostId);
     return !!cp&&communityVisible(cp);})());
  const PUBLIC_CHANNELS=new Set(COMMUNITY_CHANNELS);
  const postVisible=(x:typeof s.posts.$inferSelect)=>{
   if(bannedIds.has(x.userId))return false;
   if(x.hidden&&!(user&&(user.role==="admin"||x.userId===user.id)))return false;
   if(x.channel.startsWith("dm:")){
    const pair=parseDmChannel(x.channel);
    // Unmigrated legacy thread: only its author may read it.
    return pair?!!user&&pair.includes(user.id):!!user&&x.userId===user.id;}
   if(x.channel.startsWith("group:"))return groupVisible(Number(x.channel.slice(6)));
   if(x.channel.startsWith("wall:"))return true;
   return PUBLIC_CHANNELS.has(x.channel)||!!(user&&x.userId===user.id);};
  // Group reputation comes from real activity: forum posts and their
  // upvotes, wall comments, chat messages, followers, and member rows.
  // Invite-only groups only count content the viewer may see.
  const repOf=(gid:number)=>{
   const see=groupVisible(gid);
   const forum=see?allGroupPosts.filter(x=>x.groupId===gid):[];
   const wall=see?allComments.filter(c=>c.groupId===gid):[];
   const chat=see?allPosts.filter(x=>x.channel==="group:"+gid):[];
   const g=allGroups.find(x=>x.id===gid);
   return forum.reduce((n,x)=>n+50+x.likes*10,0)+wall.reduce((n,c)=>n+5+c.likes*2,0)
    +chat.length*2+(g?g.followers*3:0)+allGroupMembers.filter(m=>m.groupId===gid).length*20;};
  const groupsOut=await Promise.all(allGroups.map(async g=>({...g,
   iconUrl:g.iconBlobKey?await ctx.blobs.getUrl(g.iconBlobKey).catch(()=>null):null,
   bannerUrl:g.bannerBlobKey?await ctx.blobs.getUrl(g.bannerBlobKey).catch(()=>null):null,
   rep:repOf(g.id),points:groupPoints.get(g.id)||0,
   releases:allChapters.filter(c=>(c.groupId===g.id||allSeries.find(x=>x.id===c.seriesId)?.groupId===g.id)&&visibleChapterIds.has(c.id)).length})));
  // Most Bookmarked / Top Rated dari data asli: jumlah bookmark semua
  // user dan rata-rata rating semua user (kolom follows/rating lama
  // hanya seed, tidak pernah di-update saat bookmark/rate).
  const [allBookmarkRows,allRatingRows]=await Promise.all([
   db.select({seriesId:s.bookmarks.seriesId}).from(s.bookmarks),
   db.select({seriesId:s.ratings.seriesId,score:s.ratings.score}).from(s.ratings)]);
  const bookmarkCountOf=new Map<number,number>();
  for(const r of allBookmarkRows)bookmarkCountOf.set(r.seriesId,(bookmarkCountOf.get(r.seriesId)||0)+1);
  const ratingAggOf=new Map<number,{sum:number;n:number}>();
  for(const r of allRatingRows){const cur=ratingAggOf.get(r.seriesId)||{sum:0,n:0};
   cur.sum+=r.score;cur.n++;ratingAggOf.set(r.seriesId,cur);}
  const seriesOut=await Promise.all(visibleSeries.map(async x=>{
   const agg=ratingAggOf.get(x.id);const bookmarkCount=bookmarkCountOf.get(x.id)||0;
   return{...x,type:normalizeSeriesType(x.type),bookmarkCount,follows:bookmarkCount,
   ratingCount:agg?.n||0,rating:agg?Math.round(agg.sum/agg.n*10)/10:0,
   coverUrl:x.coverBlobKey?await ctx.blobs.getUrl(x.coverBlobKey).catch(()=>null):null,
   bannerUrl:x.bannerBlobKey?await ctx.blobs.getUrl(x.bannerBlobKey).catch(()=>null):null};}));
  const linkRows=await db.select().from(s.prefs).where(eq(s.prefs.key,"integrations"));
  const linksOf=new Map(linkRows.map(r=>{try{return[r.userId,JSON.parse(r.value)];}catch{return[r.userId,{}];}}));
  const visibleLists=allLists.filter(l=>l.isPublic===1||(user&&l.userId===user.id));
  const visibleListIds=new Set(visibleLists.map(l=>l.id));
  const badgeData=await loadBadgeData(ctx,allUsers,premiumIds,site.premiumEnabled);
  // Statistik badge lengkap hanya buat pemilik akun (halaman setting
  // Badges). Pembaca lain cuma menerima stat badge yang sedang di-equip
  // user itu, cukup buat menggambar ikon + tier di sebelah username.
  const fullBadgeStats=(uid:number)=>{
   const st={...(badgeData.get(uid)?.stats||{})};
   for(const d of badgeDefById.values())if(st[d.stat]===undefined)st[d.stat]=0;
   return st;};
  // Kartu profil (tap username) + kartu detail badge (tap ikon badge)
  // butuh daftar badge yang sudah earned tiap user, nilai stat badge
  // earned itu, rarity-nya, dan counter publik reputasi/komentar/bab
  // dibaca. Rarity = persen user aktif yang nilainya >= nilai user ini
  // untuk stat badge tersebut ("Top 6,9%"). Toggle showNameBadges mati
  // menyembunyikan daftar earned + rarity; counter publik tetap tampil
  // karena memang tampil di profil publik. Sama dengan hosted.
  const activeUsers=allUsers.filter(u=>!u.banned);
  const earnedOf=new Map(activeUsers.map(u=>{
   const st=badgeData.get(u.id)?.stats||{};
   return[u.id,badgeCatalog(st).filter(d=>d.earned).map(d=>d.id)] as const;}));
  const rarityOf=new Map(activeUsers.map(u=>{
   const st=badgeData.get(u.id)?.stats||{};
   const rarity:Record<string,number>={};
   for(const id of earnedOf.get(u.id)||[]){
    const def=badgeDefById.get(id);if(!def)continue;
    const mine=st[def.stat]||0;
    const holders=activeUsers.filter(x=>(badgeData.get(x.id)?.stats[def.stat]||0)>=mine).length;
    rarity[id]=activeUsers.length
     ?Math.round(holders/activeUsers.length*1000)/10:100;}
   return[u.id,rarity] as const;}));
  // Follow antar-user: grafnya publik (tombol Follow di profil/popup,
  // angka followers/following, daftar pengikut). Hanya relasi antar
  // user aktif yang dikirim; user banned tidak dihitung.
  const activeIds=new Set(activeUsers.map(u=>u.id));
  const userFollowsOut=allUserFollows
   .filter(f=>activeIds.has(f.userId)&&activeIds.has(f.targetUserId))
   .map(f=>({userId:f.userId,targetUserId:f.targetUserId}));
  const followerCountOf=new Map<number,number>();
  const followingCountOf=new Map<number,number>();
  for(const f of userFollowsOut){
   followerCountOf.set(f.targetUserId,(followerCountOf.get(f.targetUserId)||0)+1);
   followingCountOf.set(f.userId,(followingCountOf.get(f.userId)||0)+1);}
  const verifiedIds=await verifiedUserIds(ctx);
  const pubUsers=await Promise.all(activeUsers.map(async u=>{
   const row=badgeData.get(u.id);
   const equipped=row?.equippedBadges||[];
   const show=row?.showNameBadges!==false;
   const full=row?.stats||{};
   const visibleStats:BadgeStats={
    reputation:full.reputation||0,comments:full.comments||0,
    chaptersRead:full.chaptersRead||0};
   if(show)for(const id of earnedOf.get(u.id)||[]){
    const def=badgeDefById.get(id);
    if(def)visibleStats[def.stat]=full[def.stat]||0;}
   return{...(await pub(ctx,u,verifiedIds.has(u.id))),reputation:full.reputation||0,
   premium:premiumIds.has(u.id),
   badgeStats:user&&u.id===user.id?fullBadgeStats(u.id):visibleStats,
   equippedBadges:equipped,badges:badgeDetail(full,equipped,show),showNameBadges:show,
   earnedBadges:show?earnedOf.get(u.id)||[]:[],
   badgeRarity:show?rarityOf.get(u.id)||{}:{},
   links:linksOf.get(u.id)||{},uploaderPoints:userPoints.get(u.id)||0,
   followerCount:followerCountOf.get(u.id)||0,
   followingCount:followingCountOf.get(u.id)||0};}));
  const pubMeUser=user?{...(await pubMe(ctx,user,verifiedIds.has(user.id))),reputation:badgeData.get(user.id)?.stats.reputation||0,premium:premiumIds.has(user.id),
   badgeStats:fullBadgeStats(user.id),equippedBadges:badgeData.get(user.id)?.equippedBadges||[],badges:badgeDetail(badgeData.get(user.id)?.stats,badgeData.get(user.id)?.equippedBadges||[],badgeData.get(user.id)?.showNameBadges!==false),showNameBadges:badgeData.get(user.id)?.showNameBadges!==false,
   earnedBadges:earnedOf.get(user.id)||[],badgeRarity:rarityOf.get(user.id)||{},
   followerCount:followerCountOf.get(user.id)||0,
   followingCount:followingCountOf.get(user.id)||0,
   savedMediaQuota:savedMediaQuotaFor(site.savedMediaQuota,viewerPremium),
   totpEnabled:user.totpEnabled,trustedUploader:!!user.trustedUploader,
   googleLinked:!!user.googleSub,hasPassword:hasPassword(user),
   apiKeyPrefix:await getPref(ctx,user.id,"apiKeyPrefix"),
   apiKeyCreated:await getPref(ctx,user.id,"apiKeyCreated"),
   apiKeyLastUsed:await getPref(ctx,user.id,"apiKeyLastUsed")}:null;
  const pageRows=await db.select().from(s.chapterPages).orderBy(asc(s.chapterPages.idx));
  const pageMap=new Map<number,{idx:number;url:string}[]>();
  await Promise.all(pageRows.filter(r=>visibleChapterIds.has(r.chapterId)).map(async r=>{const url=await ctx.blobs.getUrl(r.blobKey).catch(()=>null);
   if(url){const arr=pageMap.get(r.chapterId)||[];arr.push({idx:r.idx,url});pageMap.set(r.chapterId,arr);}}));
  for(const arr of pageMap.values())arr.sort((a,b)=>a.idx-b.idx);
  const groupEmojisOut=await Promise.all(allGroupEmojis.filter(e=>groupVisible(e.groupId)).map(async e=>({id:e.id,groupId:e.groupId,
   name:e.name,url:await ctx.blobs.getUrl(e.blobKey).catch(()=>null),mime:e.mime,
   width:e.width,height:e.height,animated:!!e.animated,createdBy:e.createdBy,createdAt:e.createdAt.toISOString()})));
  // Alias vote semantik: likes lama = skor net (komentar/list/post/
  // forum grup/moment), communityPosts punya likes+dislikes terpisah.
  // Field lama tetap dikirim; score/myVote (+upvotes/downvotes di
  // komunitas) hanya tambahan, app lama tidak berubah perilakunya.
  const voteSet=(key:string)=>new Set(String(mine.prefs?.[key]||"").split(",").filter(Boolean));
  const myVoteOf=(up:Set<string>,down:Set<string>,id:number)=>
   up.has(String(id))?1:down.has(String(id))?-1:0;
  const vComments=[voteSet("likedComments"),voteSet("dislikedComments")] as const;
  const vLists=[voteSet("likedLists"),voteSet("dislikedLists")] as const;
  const vGroupPosts=[voteSet("likedGroupPosts"),voteSet("dislikedGroupPosts")] as const;
  const vPosts=[voteSet("likedPosts"),voteSet("dislikedPosts")] as const;
  const vCommunity=[voteSet("likedCommunityPosts"),voteSet("dislikedCommunityPosts")] as const;
  const vMoments=[voteSet("likedMoments"),voteSet("dislikedMoments")] as const;
  const commentsOut=await Promise.all(allComments
   .filter(c=>commentVisible(c)&&(!c.listId||visibleListIds.has(c.listId)))
   .map(async c=>({...c,score:c.likes,myVote:myVoteOf(vComments[0],vComments[1],c.id),
    imageUrl:c.imageBlobKey?await ctx.blobs.getUrl(c.imageBlobKey).catch(()=>null):null})));
  // Emoji situs: semua tampil untuk semua viewer (shortcode global).
  const [allSiteEmojis,allPolls,allPollVotes]=await Promise.all([
   db.select().from(s.siteEmojis).orderBy(asc(s.siteEmojis.name)),
   db.select().from(s.polls).orderBy(asc(s.polls.id)),
   db.select().from(s.pollVotes)]);
  const siteEmojisOut=await Promise.all(allSiteEmojis.map(async e=>({id:e.id,
   name:e.name,url:await ctx.blobs.getUrl(e.blobKey).catch(()=>null),
   animated:!!e.animated})));
  // Poll hanya dikirim bila owner-nya visible buat viewer ini (aturan
  // yang sama dengan komentar/post/forum di atas); owner lama di luar
  // jendela bootstrap dicek ulang per baris lewat pollOwnerVisible.
  const commentById=new Map(allComments.map(c=>[c.id,c]));
  const postById=new Map(allPosts.map(x=>[x.id,x]));
  const pollVisible=async(poll:typeof s.polls.$inferSelect)=>{
   if(poll.ownerType==="comment"){
    const c=commentById.get(poll.ownerId);
    return c?commentVisible(c)&&(!c.listId||visibleListIds.has(c.listId))
     :pollOwnerVisible(ctx,user,poll.ownerType,poll.ownerId);}
   if(poll.ownerType==="communityPost"){
    const cp=communityById.get(poll.ownerId);
    return cp?communityVisible(cp)
     :pollOwnerVisible(ctx,user,poll.ownerType,poll.ownerId);}
   if(poll.ownerType==="groupPost"){
    const gp=groupPostById.get(poll.ownerId);
    return gp?!bannedIds.has(gp.userId)&&groupVisible(gp.groupId)
     :pollOwnerVisible(ctx,user,poll.ownerType,poll.ownerId);}
   if(poll.ownerType==="post"){
    const x=postById.get(poll.ownerId);
    return x?postVisible(x)
     :pollOwnerVisible(ctx,user,poll.ownerType,poll.ownerId);}
   return false;};
  const pollsOut:any[]=[];
  for(const poll of allPolls){
   if(!await pollVisible(poll))continue;
   let optionTexts:string[]=[];
   try{const v=JSON.parse(poll.options);
    if(Array.isArray(v))optionTexts=v.map((o:unknown)=>String(o));}catch{/* poll rusak: lewati opsi */}
   const votes=allPollVotes.filter(v=>v.pollId===poll.id);
   pollsOut.push({id:poll.id,ownerType:poll.ownerType,ownerId:poll.ownerId,
    question:poll.question,
    options:optionTexts.map((text,idx)=>({text,
     votes:votes.filter(v=>v.optionIdx===idx).length})),
    multiple:!!poll.multiple,endsAt:poll.endsAt,
    myVotes:user?votes.filter(v=>v.userId===user.id)
     .map(v=>v.optionIdx).sort((a,b)=>a-b):[],
    totalVotes:votes.length});}
  // Chapter novel lama yang mungkin berisi HTML mentah disaring lagi di
  // jalan keluar; teks polos lama dikirim apa adanya untuk reader.
  const novelSeriesIds=new Set(allSeries.filter(x=>x.type==="Novel").map(x=>x.id));
  const payload=JSON.stringify({me:pubMeUser,site:publicSite(site,viewerPremium),series:seriesOut,
   chapters:allChapters.filter(c=>visibleChapterIds.has(c.id)).map(c=>({...c,
    // Catatan reviewer internal (audit #37): hanya admin, uploader
    // chapter, atau anggota grup upload-nya yang menerima isinya.
    reviewNote:user&&(user.role==="admin"||c.uploaderId===user.id
     ||(c.groupId!=null&&mine.uploadGroupIds.includes(c.groupId)))
     ?c.reviewNote:"",
    earlyAccess:c.status==="scheduled"&&site.premiumEnabled,
    // Nama grup pengunggah per chapter untuk badge daftar chapter;
    // null untuk Official/credit/uploader individu.
    groupName:(c.sourceType==="group"||!c.sourceType)&&c.groupId
     ?groupById.get(c.groupId)?.name||null:null,
    content:novelSeriesIds.has(c.seriesId)&&isNovelHtml(c.content)
     ?sanitizeNovelHtml(c.content,novelHtmlOpts(site)):c.content,
    // pageIdxs sejajar pageUrls: idx baris halaman untuk editor chapter
    // (existingIdx), tanpa mengekspos blobKey ke client.
    pageUrls:(pageMap.get(c.id)||[]).map(x=>x.url),
    pageIdxs:(pageMap.get(c.id)||[]).map(x=>x.idx)})),users:pubUsers,userFollows:userFollowsOut,
   comments:commentsOut,
   lists:visibleLists.filter(l=>!bannedIds.has(l.userId))
    .map(l=>({...l,score:l.likes,myVote:myVoteOf(vLists[0],vLists[1],l.id)})),listItems:allItems.filter(i=>visibleListIds.has(i.listId)&&visibleSeriesIds.has(i.seriesId)),
   groups:groupsOut,groupEmojis:groupEmojisOut,siteEmojis:siteEmojisOut,polls:pollsOut,groupPosts:allGroupPosts.filter(x=>!bannedIds.has(x.userId)&&groupVisible(x.groupId))
    .map(x=>({...x,score:x.likes,myVote:myVoteOf(vGroupPosts[0],vGroupPosts[1],x.id)})),groupMembers:allGroupMembers.filter(m=>!bannedIds.has(m.userId)).map(m=>({...m,role:normRole(m.role)})),characters:await Promise.all(allChars.filter(c=>visibleSeriesIds.has(c.seriesId))
    .sort((a,b)=>a.id-b.id).map(async c=>({id:c.id,seriesId:c.seriesId,name:c.name,role:normalizeCharacterRole(c.role),description:c.description||"",hue:c.hue,
     imageUrl:c.imageBlobKey?await ctx.blobs.getUrl(c.imageBlobKey).catch(()=>null):null}))),
   posts:await Promise.all(allPosts.filter(postVisible).map(async x=>{const{imageBlobKey,...rest}=x;
    return{...rest,score:x.likes,myVote:myVoteOf(vPosts[0],vPosts[1],x.id),
     reactions:parseReactions(x.reactions),
     imageUrl:imageBlobKey?await ctx.blobs.getUrl(imageBlobKey).catch(()=>null):null};})),
   communityPosts:await Promise.all(allCommunityPosts.filter(communityVisible)
    .map(async x=>{const{imageBlobKey,...rest}=x;
     return{...rest,adult:!!x.adult,pinned:!!x.pinned,closed:!!x.closed,hidden:!!x.hidden,
      tags:cleanForumTags(x.tags),score:(x.likes||0)-(x.dislikes||0),
      upvotes:x.likes||0,downvotes:x.dislikes||0,
      myVote:myVoteOf(vCommunity[0],vCommunity[1],x.id),
      // Body rich text disaring lagi di jalan keluar; teks polos lama utuh.
      body:isNovelHtml(x.body)?sanitizeNovelHtml(x.body,communityHtmlOpts(site)):x.body,
      commentCount:allComments.filter(c=>c.communityPostId===x.id&&commentVisible(c)).length,
      imageUrl:imageBlobKey?await ctx.blobs.getUrl(imageBlobKey).catch(()=>null):null};})),
   // Gambar moment: unggahan sendiri, atau halaman chapter yang
   // ditangkap di reader (pageIndex) — dirujuk, tidak diduplikasi,
   // supaya menghapus moment tidak ikut menghapus halaman chapter.
   allMoments:await Promise.all(allMoments.filter(m=>!bannedIds.has(m.userId)&&visibleSeriesIds.has(m.seriesId)&&(!m.chapterId||visibleChapterIds.has(m.chapterId))).map(async m=>({...m,score:m.likes,myVote:myVoteOf(vMoments[0],vMoments[1],m.id),spoiler:!!m.spoiler,
    imageUrl:m.imageBlobKey?await ctx.blobs.getUrl(m.imageBlobKey).catch(()=>null)
     :(m.chapterId&&m.pageIndex!==null&&m.pageIndex!==undefined
       ?(pageMap.get(m.chapterId)||[])[m.pageIndex]?.url||null:null)}))),
   sourceVotes:allVotes.filter(v=>!bannedIds.has(v.userId)&&visibleSeriesIds.has(v.seriesId)),...mine,
   bookmarks:(mine.bookmarks||[]).filter((b:any)=>visibleSeriesIds.has(b.seriesId)),
   ratings:(mine.ratings||[]).filter((r:any)=>visibleSeriesIds.has(r.seriesId)),
   history:(mine.history||[]).filter((h:any)=>visibleSeriesIds.has(h.seriesId)),
   likedChapterIds:(mine.likedChapterIds||[]).filter((id:number)=>visibleChapterIds.has(id)),
   moments:await Promise.all((mine.moments||[]).filter((m:any)=>visibleSeriesIds.has(m.seriesId)&&(!m.chapterId||visibleChapterIds.has(m.chapterId))).map(async (m:any)=>({...m,score:m.likes,myVote:myVoteOf(vMoments[0],vMoments[1],m.id),spoiler:!!m.spoiler,
    imageUrl:m.imageBlobKey?await ctx.blobs.getUrl(m.imageBlobKey).catch(()=>null)
     :(m.chapterId&&m.pageIndex!==null&&m.pageIndex!==undefined
       ?(pageMap.get(m.chapterId)||[])[m.pageIndex]?.url||null:null)})))});
  if(guest&&!user)guestBootstrapCache={at:Date.now(),data:payload};
  return{data:payload};
 }}),
 captchaChallenge:defineAction({description:"Issues a fresh slider verification challenge for sign-in/register (unused when Turnstile is configured).",request:z.object({}),response:z.object({ok:z.boolean(),message:z.string(),data:z.string().optional()}),async handler(ctx){
  const site=await getSite(ctx);
  if(turnstileConfigured(site))
   return{ok:true,message:"",data:JSON.stringify({mode:"turnstile",siteKey:site.turnstileSiteKey})};
  const key="captcha:"+ipOf(ctx);
  if(rateExceeded(key,60,10*60000))
   return{ok:false,message:"Too many captcha requests. Wait a few minutes and try again."};
  rateRecord(key,10*60000);
  const c=newCaptchaChallenge();
  return{ok:true,message:"",data:JSON.stringify({mode:"slider",id:c.id})};
 }}),
 auth:defineAction({description:"Registers or signs in a Suica account; the first account becomes admin. Forgot/resetLink handle password reset via an emailed link.",request:z.object({mode:z.enum(["register","login","reset","forgot","resetLink","verifyLink","resetInfo"]),username:z.string().trim().max(30).default(""),profileName:z.string().trim().max(60).default(""),email:z.string().trim().max(120).default(""),password:z.string().max(200).default(""),confirmPassword:z.string().max(200).default(""),code:z.string().trim().max(10).default(""),token:z.string().trim().max(200).default(""),captchaId:z.string().max(80).default(""),captchaHoneypot:z.string().max(200).default(""),captchaHoldMs:z.number().min(0).max(120000).default(0),turnstileToken:z.string().max(4000).default("")}),response:ok,async handler(ctx,args){
  const db=ctx.db<typeof s>();const site=await getSite(ctx);
  const acctKey=args.mode+":"+ipOf(ctx)+":"+args.username.toLowerCase();
  const ipKey=args.mode+":"+ipOf(ctx);
  // Lupa password: minta link reset ke email. Anti-enumerasi: jawaban
  // selalu sama ada/tidak ada akun dengan email itu (kecuali email
  // situs memang belum terhubung, itu fakta situs, bukan akun).
  if(args.mode==="forgot"){
   const email=args.email.trim().toLowerCase();
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return{ok:false,message:"Enter a valid email address."};
   const captchaProblem=await verifyCaptcha(ctx,site,args);
   if(captchaProblem)return{ok:false,message:captchaProblem};
   if(!emailConfigured(site))
    return{ok:false,message:"Email is not connected yet, so a reset link cannot be sent. An admin can connect Brevo or Resend in Admin → Email & payment."};
   // Site URL kosong: fakta situs (sama untuk semua email), bukan
   // enumerasi akun. Tanpa ini link tidak dikirim sama sekali.
   if(!site.siteUrl)
    return{ok:false,message:"The site address for reset links is not set yet. An admin can fill Site URL in Admin → Email & payment."};
   const mailKey="forgot:"+ipOf(ctx)+":"+email;
   const forgotIpKey="forgot:"+ipOf(ctx);
   if(rateExceeded(mailKey,3,60*60000)||rateExceeded(forgotIpKey,10,60*60000))
    return{ok:false,message:"Too many reset requests. Wait a while and try again."};
   rateRecord(mailKey,60*60000);rateRecord(forgotIpKey,60*60000);
   const all=await db.select().from(s.users);
   const u=all.find(x=>x.email.toLowerCase()===email&&!x.banned
    &&x.passHash!=="seeded-no-login");
   if(u)await sendPasswordResetLink(ctx,site,u);
   return{ok:true,message:"If an account uses that email, a password reset link is on its way. It works once and expires in 60 minutes — check your inbox and spam folder."};
  }
  // Tukar token link verifikasi: hash dicocokkan, token langsung
  // dibakar (sekali pakai walau kedaluwarsa), email ditandai verified.
  if(args.mode==="verifyLink"){
   if(rateExceeded(ipKey,20,15*60000))
    return{ok:false,message:"Too many verification attempts. Wait 15 minutes and try again."};
   const invalid={ok:false,message:"That verification link is invalid or has expired. Sign in and request a new one from Profile → Developers."};
   if(!/^[A-Za-z0-9_-]{32,128}$/.test(args.token)){rateRecord(ipKey,15*60000);return invalid;}
   const hash=await resetTokenHash(args.token);
   const [row]=await db.select().from(s.prefs)
    .where(and(eq(s.prefs.key,"verifyTokenHash"),eq(s.prefs.value,hash)));
   if(!row||!hashEquals(row.value,hash)){rateRecord(ipKey,15*60000);return invalid;}
   const exp=Number(await getPref(ctx,row.userId,"verifyTokenExp"))||0;
   await setPref(ctx,row.userId,"verifyTokenHash","");
   await setPref(ctx,row.userId,"verifyTokenExp","");
   if(Date.now()>exp){rateRecord(ipKey,15*60000);return invalid;}
   const [u]=await db.select().from(s.users).where(eq(s.users.id,row.userId));
   if(!u||u.banned)return invalid;
   const already=await getPref(ctx,u.id,"emailVerified")==="1";
   await setPref(ctx,u.id,"emailVerified","1");
   // Transisi belum-verifikasi -> terverifikasi pada akun berpassword:
   // password itu dibuat sebelum kepemilikan email terbukti, jadi
   // tandai supaya Google tidak auto-link (lihat resolveGoogleUser).
   // Akun yang sudah terverifikasi sebelumnya tidak ditandai, dan
   // login password tetap jalan seperti biasa.
   if(!already&&hasPassword(u))
    await setPref(ctx,u.id,"passwordPreVerify","1");
   await setPref(ctx,u.id,"verifyCode","");await setPref(ctx,u.id,"verifyCodeExp","");
   await setPref(ctx,u.id,"verifyAttempts","");rateClear(ipKey);
   if(!already)await addExp(ctx,u.id,20);
   ctx.invalidateQueries();
   return{ok:true,message:"Email verified. Developer and group creation are unlocked."};}
  // Info akun pemilik link reset (audit #42): form menampilkan akun
  // tujuan (username + email tersamar) SEBELUM password diganti, supaya
  // link milik orang lain tidak diam-diam membuat korban login sebagai
  // penyerang. Token tidak dibakar di sini; rate limit sama resetLink.
  if(args.mode==="resetInfo"){
   if(rateExceeded(ipKey,20,15*60000))
    return{ok:false,message:"Too many reset attempts. Wait 15 minutes and try again."};
   const invalid={ok:false,message:"That reset link is invalid or has expired. Request a new one from Sign in → Forgot password."};
   if(!/^[A-Za-z0-9_-]{32,128}$/.test(args.token)){rateRecord(ipKey,15*60000);return invalid;}
   const hash=await resetTokenHash(args.token);
   const [row]=await db.select().from(s.prefs)
    .where(and(eq(s.prefs.key,"resetTokenHash"),eq(s.prefs.value,hash)));
   if(!row||!hashEquals(row.value,hash)){rateRecord(ipKey,15*60000);return invalid;}
   const exp=Number(await getPref(ctx,row.userId,"resetTokenExp"))||0;
   if(Date.now()>exp){rateRecord(ipKey,15*60000);return invalid;}
   const [u]=await db.select().from(s.users).where(eq(s.users.id,row.userId));
   if(!u||u.banned)return invalid;
   const [local,dom]=u.email.split("@");
   const masked=(local!.slice(0,1)||"*")+"***@"+(dom||"");
   return{ok:true,message:"",data:JSON.stringify(
    {username:u.username,emailMasked:masked})};}
  // Tukar token link reset jadi password baru: hash dicocokkan, token
  // langsung dibakar (sekali pakai), semua sesi lama ditutup.
  if(args.mode==="resetLink"||args.mode==="reset"){
   const pwProblem=passwordProblem(args.password);
   if(pwProblem)return{ok:false,message:pwProblem};
   if(args.confirmPassword!==args.password)
    return{ok:false,message:"Those passwords don't match."};
   if(rateExceeded(ipKey,20,15*60000))
    return{ok:false,message:"Too many reset attempts. Wait 15 minutes and try again."};
   const invalid={ok:false,message:"That reset link is invalid or has expired. Request a new one from Sign in → Forgot password."};
   if(!/^[A-Za-z0-9_-]{32,128}$/.test(args.token)){rateRecord(ipKey,15*60000);return invalid;}
   const hash=await resetTokenHash(args.token);
   const [row]=await db.select().from(s.prefs)
    .where(and(eq(s.prefs.key,"resetTokenHash"),eq(s.prefs.value,hash)));
   if(!row||!hashEquals(row.value,hash)){rateRecord(ipKey,15*60000);return invalid;}
   const exp=Number(await getPref(ctx,row.userId,"resetTokenExp"))||0;
   // Bakar token sebelum apa pun: sekali pakai walau langkah berikut gagal.
   await setPref(ctx,row.userId,"resetTokenHash","");
   await setPref(ctx,row.userId,"resetTokenExp","");
   if(Date.now()>exp){rateRecord(ipKey,15*60000);return invalid;}
   const [u]=await db.select().from(s.users).where(eq(s.users.id,row.userId));
   if(!u||u.banned)return invalid;
   await db.update(s.users).set({passHash:await hashPassword(args.password)}).where(eq(s.users.id,u.id));
   await setPref(ctx,u.id,"resetCode","");await setPref(ctx,u.id,"resetCodeExp","");
   await setPref(ctx,u.id,"resetAttempts","");rateClear(ipKey);
   // Reset lewat link email membuktikan kepemilikan mailbox: tanda
   // passwordPreVerify bersih, dan semua kredensial lama dicabut
   // (sesi web, token mobile, API key) sebelum sesi baru dibuat.
   await setPref(ctx,u.id,"passwordPreVerify","");
   await revokeCredentials(ctx,u.id);
   // Tanpa auto-login (audit #42): sesi baru tidak diterbitkan dari
   // link reset; user masuk sendiri dengan password barunya.
   ctx.invalidateQueries();return{ok:true,message:"Password reset for @"+u.username+". Sign in with your new password."};
  }
  if(args.mode==="register"){
   if(!args.username||!args.password)return{ok:false,message:"Enter your username and password."};
   if(rateExceeded(ipKey,10,60*60000))
    return{ok:false,message:"Too many accounts created from here. Wait an hour and try again."};
   if(!USERNAME_RE.test(args.username))
    return{ok:false,message:"Username must be 3-30 characters: letters, numbers, dot, dash, or underscore."};
   const pwProblem=passwordProblem(args.password);
   if(pwProblem)return{ok:false,message:pwProblem};
   if(args.confirmPassword!==args.password)
    return{ok:false,message:"Those passwords don't match."};
   const profileName=cleanProfileName(args.profileName,args.username);
   if(profileName===null)
    return{ok:false,message:"Profile name must be 1-40 characters: letters, numbers, spaces, dot, dash, underscore, or apostrophe."};
   const captchaProblem=await verifyCaptcha(ctx,site,args);
   if(captchaProblem)return{ok:false,message:captchaProblem};
   const all=await db.select().from(s.users);const real=all.filter(u=>u.passHash!=="seeded-no-login");
   if(!site.registrationOpen&&real.length>0)return{ok:false,message:"Sign-ups are closed for now."};
   if(all.some(u=>u.username.toLowerCase()===args.username.toLowerCase()))return{ok:false,message:"That username is taken."};
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(args.email.trim()))return{ok:false,message:"Enter a valid email address."};
   if(all.some(u=>u.email.toLowerCase()===args.email.trim().toLowerCase()))
    return{ok:false,message:"That email is already registered. Sign in, or reset your password from Sign in → Forgot password."};
   rateRecord(ipKey,60*60000);
   const passHash=await hashPassword(args.password);
   // Klaim username/email + slot admin pertama di dalam mutex dengan
   // cek ulang (audit #25): dua register bersamaan tidak bisa sama-
   // sama jadi admin / duplikat; unique index jadi backstop.
   const u=await withAuthLock(async()=>{
    const rows=await db.select().from(s.users);
    if(rows.some(x=>x.username.toLowerCase()===args.username.toLowerCase()
     ||x.email.toLowerCase()===args.email.trim().toLowerCase()))return null;
    const realNow=rows.filter(x=>x.passHash!=="seeded-no-login");
    const [row]=await withPublicId(publicId=>db.insert(s.users).values({publicId,username:args.username,profileName,email:args.email,passHash,role:realNow.length===0?"admin":"user",hue:265,exp:100}).returning());
    return row??null;}).catch(()=>null);
   if(!u)return{ok:false,message:"That username or email is already registered. Sign in, or reset your password from Sign in → Forgot password."};
   const token=crypto.randomUUID();await db.insert(s.sessions).values({token,userId:u.id});
   await notify(ctx,u.id,u.role==="admin"?"Welcome to Suica! You are the first account, so you have admin access.":"Welcome to Suica! Bookmark a series to start your library.","Account");
   let verifyNote="";
   if(site.emailVerificationRequired&&emailConfigured(site)&&u.role!=="admin"){
    const sent=await sendVerifyEmailLink(ctx,site,u);
    verifyNote=sent.ok
     ?" We emailed a verification link to "+u.email+" — open it within 60 minutes to unlock posting and uploads."
     :" We could not email a verification link just now — request a new one from Profile → Developers.";}
   ctx.invalidateQueries();return{ok:true,message:(real.length===0?"Account created. You are the admin.":"Account created. Welcome to Suica!")+verifyNote,token};
  }
  if(!args.username||!args.password)return{ok:false,message:"Enter your username and password."};
  if(rateExceeded(acctKey,10,15*60000)||rateExceeded(ipKey,30,15*60000))
   return{ok:false,message:"Too many sign-in attempts. Wait 15 minutes and try again."};
  const captchaProblem=await verifyCaptcha(ctx,site,args);
  if(captchaProblem)return{ok:false,message:captchaProblem};
  const [u]=await db.select().from(s.users).where(eq(s.users.username,args.username));
  if(!u||!await verifyPassword(u.passHash,args.password)){
   rateRecord(acctKey,15*60000);rateRecord(ipKey,15*60000);
   return{ok:false,message:"Wrong username or password."};}
  if(u.banned)return{ok:false,message:"This account has been banned by an admin."};
  if(u.totpEnabled&&u.totpSecret){
   if(!args.code.trim())return{ok:false,message:"Enter the 6-digit code from your authenticator app.",data:"totp-required"};
   if(!await verifyTotp(ctx,u.id,u.totpSecret,args.code)){
    rateRecord(acctKey,15*60000);rateRecord(ipKey,15*60000);
    return{ok:false,message:"That authenticator code is not valid. Try the next code.",data:"totp-required"};}}
  rateClear(acctKey);
  if(isLegacyHash(u.passHash))
   await db.update(s.users).set({passHash:await hashPassword(args.password)}).where(eq(s.users.id,u.id));
  const token=crypto.randomUUID();await db.insert(s.sessions).values({token,userId:u.id});ctx.invalidateQueries();
  return{ok:true,message:"Welcome back, "+displayName(u)+"!",token};
 }}),
 appAuthCode:defineAction({description:"Issues a one-time code so the Suica Android app can finish a web sign-in (Turnstile stays on the web).",request:z.object({token:z.string().max(200),state:z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),challenge:z.string().regex(/^[A-Za-z0-9_-]{16,128}$/).optional()}),response:ok,async handler(ctx,args){
  const user=await me(ctx,args.token);
  if(!user||user.banned)return{ok:false,message:"Sign in on the web first, then return to the app."};
  const key="app-auth-code:"+user.id;
  if(rateExceeded(key,10,10*60000))return{ok:false,message:"Too many app sign-in attempts. Wait a few minutes and try again."};
  rateRecord(key,10*60000);
  const code=appAuthRandom(),now=Date.now();
  for(const[k,v]of appAuthCodes)if(v.exp<now)appAuthCodes.delete(k);
  appAuthCodes.set(await appAuthHash(code),{userId:user.id,stateHash:await appAuthHash(args.state),challengeHash:args.challenge?args.challenge.toLowerCase():undefined,exp:now+2*60000});
  return{ok:true,message:"Returning to the Suica app…",data:code};
 }}),
 appAuthExchange:defineAction({description:"Exchanges a one-time web sign-in code from the Android deep link for an app session.",request:z.object({code:z.string().min(20).max(128),state:z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),verifier:z.string().regex(/^[A-Za-z0-9_-]{16,128}$/).optional()}),response:ok,async handler(ctx,args){
  const key="app-auth-exchange:"+ipOf(ctx);
  if(rateExceeded(key,20,10*60000))return{ok:false,message:"Too many app sign-in attempts. Wait a few minutes and try again."};
  rateRecord(key,10*60000);
  const hash=await appAuthHash(args.code),entry=appAuthCodes.get(hash);
  if(entry)appAuthCodes.delete(hash); // sekali pakai, sukses atau gagal
  if(!entry||entry.exp<Date.now()||entry.stateHash!==await appAuthHash(args.state)
   ||(entry.challengeHash&&(!args.verifier
     ||!hashEquals(await appAuthHash(args.verifier),entry.challengeHash))))
   return{ok:false,message:"That app sign-in link expired. Tap Masuk lewat web in the app and try again."};
  const db=ctx.db<typeof s>();
  const [u]=await db.select().from(s.users).where(eq(s.users.id,entry.userId));
  if(!u||u.banned)return{ok:false,message:"This account cannot sign in."};
  const token=crypto.randomUUID();
  await db.insert(s.sessions).values({token,userId:u.id});
  ctx.invalidateQueries();
  return{ok:true,message:"Welcome back, "+displayName(u)+"!",token};
 }}),
 googleExchange:defineAction({description:"Exchanges the one-time Google sign-in code from the web callback redirect for a web session (or a TOTP pending step).",request:z.object({code:z.string().min(20).max(128)}),response:ok,async handler(ctx,args){
  const key="google-exchange:"+ipOf(ctx);
  if(rateExceeded(key,20,10*60000))return{ok:false,message:"Terlalu banyak percobaan login Google. Tunggu beberapa menit lalu coba lagi ya."};
  rateRecord(key,10*60000);
  const userId=await consumeGoogleCode(args.code,"web",ctx);
  if(!userId)return{ok:false,message:"Kode login Google kedaluwarsa atau sudah dipakai. Coba login Google lagi ya."};
  const db=ctx.db<typeof s>();
  const [u]=await db.select().from(s.users).where(eq(s.users.id,userId));
  if(!u||u.banned)return{ok:false,message:"Akun ini tidak bisa masuk."};
  if(u.totpEnabled&&u.totpSecret){
   const pending=await issueGoogleCode(u.id,"totp-web",
    ctx.googleBind?{bindHash:await appAuthHash(ctx.googleBind)}:undefined);
   return{ok:false,message:"Masukkan kode authenticator kamu untuk menyelesaikan login Google.",data:JSON.stringify({totpRequired:true,pendingCode:pending})};}
  const token=appAuthRandom();await db.insert(s.sessions).values({token,userId:u.id});
  ctx.invalidateQueries();
  return{ok:true,message:"Selamat datang, "+displayName(u)+"!",token};
 }}),
 googleTotp:defineAction({description:"Finishes a Google sign-in that is waiting on the authenticator (TOTP) step, issuing a web session.",request:z.object({pendingCode:z.string().min(20).max(128),code:z.string().trim().max(10)}),response:ok,async handler(ctx,args){
  const r=await finishGoogleTotp(ctx,args.pendingCode,args.code,"totp-web");
  if("error" in r)return{ok:false,message:r.error,data:"totp-required"};
  const token=appAuthRandom();
  await ctx.db<typeof s>().insert(s.sessions).values({token,userId:r.user.id});
  ctx.invalidateQueries();
  return{ok:true,message:"Selamat datang, "+displayName(r.user)+"!",token};
 }}),
 act:defineAction({description:"Performs a signed-in Suica interaction such as bookmarking, rating, commenting, listing, uploading, or joining a group. seriesView/chapterView also work for guests.",request:z.object({token:z.string().max(200),kind:z.string().max(60),payload:z.string().max(40000000)}),response:ok,async handler(ctx,args){
  // Logout web: hapus baris sesi untuk token yang dipresentasikan saja
  // (sesi lain akun yang sama tetap hidup). Idempoten — token kosong,
  // salah, atau sudah dicabut tetap ok, dan jalan juga saat maintenance
  // atau akun banned supaya sign-out selalu bisa mengakhiri sesi.
  if(args.kind==="logout"){
   if(args.token)await ctx.db<typeof s>().delete(s.sessions)
    .where(eq(s.sessions.token,args.token));
   ctx.invalidateQueries();
   return{ok:true,message:"Signed out."};}
  const user=await me(ctx,args.token);
  // View counts jalan juga buat guest (kartu seri nunjukin views, jadi
  // pembaca tanpa akun tetap kehitung). Hanya konten yang memang bisa
  // dilihat pengunjung itu yang dihitung: seri adult/hidden/draft dan
  // chapter belum terbit tidak pernah naik angkanya dari guest/free.
  if(args.kind==="seriesView"||args.kind==="chapterView"){
   if(user?.banned)return{ok:false,message:"This account has been banned by an admin."};
   const db=ctx.db<typeof s>();let p:any={};
   try{p=JSON.parse(args.payload||"{}");}catch{return{ok:false,message:"Bad request."};}
   const site=await getSite(ctx);
   if(site.maintenance&&user?.role!=="admin")return{ok:true,message:"View not counted."};
   const id=Number(p.id);
   if(!Number.isInteger(id)||id<=0)return{ok:false,message:"Bad request."};
   const viewer=viewerKeyOf(p,user,ctx);
   if(args.kind==="seriesView"){
    const [ser]=await db.select().from(s.series).where(eq(s.series.id,id));
    if(!ser||!seriesVisibleTo(user,await adultOptedIn(ctx,user),ser))
     return{ok:true,message:"View not counted."};
    if(claimView("series:"+id+":"+viewer)){
     await db.update(s.series).set({views:sql`${s.series.views}+1`}).where(eq(s.series.id,id));
     await recordSeriesViewDay(ctx,id);}
    return{ok:true,message:"View counted."};}
   const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,id));
   if(!ch)return{ok:true,message:"View not counted."};
   const readable=user?await canViewChapter(ctx,user,ch)
    :await (async()=>{const [ser]=await db.select().from(s.series)
       .where(eq(s.series.id,ch.seriesId));
      return !!ser&&seriesVisibleTo(null,false,ser)
       &&(ch.status==="published"
        ||(ch.status==="scheduled"&&(!site.premiumEnabled
         ||(!!ch.scheduledAt&&ch.scheduledAt.getTime()<=Date.now()))));})();
   if(!readable)return{ok:true,message:"View not counted."};
   if(claimView("chapter:"+id+":"+viewer)){
    await db.update(s.chapters).set({views:sql`${s.chapters.views}+1`})
     .where(eq(s.chapters.id,id));
    // Baca chapter = view seri juga, kecuali seri yang sama baru saja
    // kehitung dari halaman serinya (claim yang sama, tidak dobel).
    if(claimView("series:"+ch.seriesId+":"+viewer)){
     await db.update(s.series).set({views:sql`${s.series.views}+1`})
      .where(eq(s.series.id,ch.seriesId));
     await recordSeriesViewDay(ctx,ch.seriesId);}}
   return{ok:true,message:"View counted."};}
  // Feedback: guest boleh kirim tanpa akun (nama/email kontak opsional,
  // member yang login otomatis terikat akunnya). Anti-spam: honeypot
  // (field tersembunyi "website" harus kosong) + rate limit per IP/akun.
  // Isinya hanya bisa dibaca admin lewat adminData.
  if(args.kind==="feedback"){
   if(user?.banned)return{ok:false,message:"This account has been banned by an admin."};
   let p:any={};try{p=JSON.parse(args.payload||"{}");}catch{return{ok:false,message:"Bad request."};}
   if(String(p.website||"").trim())return{ok:true,message:"Thanks! Your feedback is on its way."};
   const fbKey="feedback:"+(user?"u:"+user.id:"ip:"+ipOf(ctx));
   if(rateExceeded(fbKey,5,60*60000))
    return{ok:false,message:"You've sent a few messages already. Give us a bit to read them, then try again in an hour."};
   const category=["Bug","Idea","Content","Account","Other"].includes(String(p.category))?String(p.category):"Other";
   const message=String(p.message||"").trim().slice(0,2000);
   if(message.length<10)return{ok:false,message:"Tell us a little more (at least 10 characters) so we can actually help."};
   const name=String(p.name||"").trim().slice(0,60);
   const email=String(p.email||"").trim().slice(0,160);
   if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return{ok:false,message:"That contact email doesn't look right. Fix it or leave it empty."};
   const page=String(p.page||"").trim().slice(0,200);
   const db=ctx.db<typeof s>();
   await db.insert(s.feedback).values({userId:user?.id??null,
    name:user?displayName(user):name,email:user?user.email:email,category,message,page});
   rateRecord(fbKey,60*60000);ctx.invalidateQueries();
   return{ok:true,message:"Thanks! Your feedback is on its way."};}
  if(!user)return{ok:false,message:"Sign in first."};
  if(user.banned)return{ok:false,message:"This account has been banned by an admin."};
  const db=ctx.db<typeof s>();const p=JSON.parse(args.payload||"{}");const uid=user.id;let message="Done.";
  const site=await getSite(ctx);
  if(site.maintenance&&user.role!=="admin")return{ok:false,message:site.maintenanceMessage||"Suica is under maintenance."};
  // Rate limit generik per user (audit #35/#46): vote/like, posting,
  // dan report tidak bisa di-spam tanpa batas; batas longgar untuk
  // pemakaian normal.
  const actRate=(bucket:string,limit:number)=>{
   const key="act:"+bucket+":"+uid;
   if(rateExceeded(key,limit,10*60000))return true;
   rateRecord(key,10*60000);return false;};
  if(/^(like|dislike|vote|pollVote|sourceVote)/.test(args.kind)
   &&actRate("vote",240))
   return{ok:false,message:"Too many votes in a short time. Wait a few minutes and try again."};
  if(["comment","post","groupPost","communityPost"].includes(args.kind)
   &&actRate("post",120))
   return{ok:false,message:"Too many posts in a short time. Wait a few minutes and try again."};
  if(args.kind==="report"&&actRate("report",30))
   return{ok:false,message:"Too many reports in a short time. Wait a few minutes and try again."};
  // Mandatory email verification only bites while the email provider can actually send
  // the code; reading, bookmarking, and verifying itself stay open.
  if(site.emailVerificationRequired&&emailConfigured(site)&&user.role!=="admin"
   &&["comment","post","groupPost","communityPost","createGroup","requestUploaderGroup","requestSeries",
    "groupUpdate","communityPostEdit","groupPostEdit",
    "createSeries","createChapter","chapterPageUpload","updateUploadChapter","publishReady","communityImageUpload",
    "updateSeries","seriesCharacterSave","seriesCharacterDelete"]
    .includes(args.kind)
   &&await getPref(ctx,uid,"emailVerified")!=="1")
   return{ok:false,message:"Verify your email first (Profile, Developers). Posting, groups, series requests, and uploads need a verified email on this site."};
  try{
  switch(args.kind){
   case "bookmark":{const [bser]=await db.select().from(s.series).where(eq(s.series.id,p.seriesId));
     if(p.status&&(!bser||!await canViewSeries(ctx,user,bser)))return{ok:false,message:"That series is not available."};
     // Catatan bookmark dipertahankan saat status diganti; hanya ikut
     // terhapus bila bookmark-nya sendiri dihapus.
     const [prevBm]=await db.select().from(s.bookmarks).where(and(eq(s.bookmarks.userId,uid),eq(s.bookmarks.seriesId,p.seriesId)));
     await db.delete(s.bookmarks).where(and(eq(s.bookmarks.userId,uid),eq(s.bookmarks.seriesId,p.seriesId)));if(p.status){await db.insert(s.bookmarks).values({userId:uid,seriesId:p.seriesId,status:p.status,note:prevBm?.note||""}).onConflictDoNothing();await addExp(ctx,uid,5);message="Saved as "+p.status+".";}else message="Bookmark removed.";break;}
   case "bookmarkNote":{const [nser]=await db.select().from(s.series).where(eq(s.series.id,p.seriesId));
     if(!nser||!await canViewSeries(ctx,user,nser))return{ok:false,message:"That series is not available."};
     // Catatan hanya untuk bookmark milik sendiri; tanpa bookmark, tolak.
     const note=String(p.note??"").slice(0,2000);
     const [ownBm]=await db.select().from(s.bookmarks).where(and(eq(s.bookmarks.userId,uid),eq(s.bookmarks.seriesId,p.seriesId)));
     if(!ownBm)return{ok:false,message:"Bookmark this series first, then add a note."};
     await db.update(s.bookmarks).set({note}).where(eq(s.bookmarks.id,ownBm.id));
     message=note.trim()?"Note saved.":"Note cleared.";break;}
   case "rate":{const [rser]=await db.select().from(s.series).where(eq(s.series.id,p.seriesId));
     if(!rser||!await canViewSeries(ctx,user,rser))return{ok:false,message:"That series is not available."};
     // Skor hanya bilangan bulat 1-10 (UI bintang/select); nilai lain
     // (9999, 0, desimal, string) ditolak supaya rata-rata Top Rated
     // tidak bisa dimanipulasi dari payload mentah.
     const score=Number(p.score);
     if(!Number.isInteger(score)||score<1||score>10)
      return{ok:false,message:"Rating must be a whole number from 1 to 10."};
     const [prevRating]=await db.select().from(s.ratings)
      .where(and(eq(s.ratings.userId,uid),eq(s.ratings.seriesId,p.seriesId)));
     await db.delete(s.ratings).where(and(eq(s.ratings.userId,uid),eq(s.ratings.seriesId,p.seriesId)));
     // created_at buat sort rating per timeframe (API-1); rating lama
     // NULL = periode tidak diketahui, tidak ikut hitungan periode.
     await db.insert(s.ratings).values({userId:uid,seriesId:p.seriesId,score,createdAt:new Date()}).onConflictDoNothing();
     if(!prevRating)await addExp(ctx,uid,3);
     message="Rated "+score+"/10.";break;}
   case "comment":{if(!site.commentsOpen&&user.role!=="admin")return{ok:false,message:"Comments are off for now."};
     // Series and chapter comments are fully separate scopes: the series page
     // shows only comments with no chapterId, the reader only that chapter's.
     // A reply inherits its parent's scope, a chapter comment derives its
     // series from the chapter row, and exactly one scope survives whatever
     // the client sent, so the two can never leak into each other.
     let seriesId=p.seriesId??null,chapterId=p.chapterId??null,listId=p.listId??null,
      groupId=p.groupId??null,groupPostId=p.groupPostId??null,
      communityPostId=p.communityPostId??null,momentId=p.momentId??null,
      kind=String(p.kind||"comment");
     if(p.parentId){const [parent]=await db.select().from(s.comments).where(eq(s.comments.id,p.parentId));
      if(!parent||!await canViewComment(ctx,user,parent))return{ok:false,message:"That comment no longer exists."};
      seriesId=parent.seriesId;chapterId=parent.chapterId;listId=parent.listId;
      groupId=parent.groupId;groupPostId=parent.groupPostId;
      communityPostId=parent.communityPostId;momentId=parent.momentId;
      kind=parent.kind==="review"?"comment":parent.kind;}
     else if(momentId){const [m]=await db.select().from(s.moments).where(eq(s.moments.id,momentId));
      if(!m)return{ok:false,message:"That moment no longer exists."};
      const [mser]=await db.select().from(s.series).where(eq(s.series.id,m.seriesId));
      if(!mser||!await canViewSeries(ctx,user,mser))return{ok:false,message:"That moment no longer exists."};
      if(m.chapterId){const [mch]=await db.select().from(s.chapters).where(eq(s.chapters.id,m.chapterId));
       if(!mch||!await canViewChapter(ctx,user,mch))return{ok:false,message:"That moment no longer exists."};}
      const [mAuthor]=await db.select().from(s.users).where(eq(s.users.id,m.userId));
      if(!mAuthor||mAuthor.banned)return{ok:false,message:"That moment no longer exists."};
      seriesId=m.seriesId;chapterId=null;listId=null;groupId=null;groupPostId=null;
      communityPostId=null;kind="moment";}
     else if(chapterId){const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,chapterId));
      if(!ch)return{ok:false,message:"That chapter no longer exists."};
      seriesId=ch.seriesId;listId=null;groupId=null;groupPostId=null;kind="comment";}
     else if(listId){seriesId=null;groupId=null;groupPostId=null;momentId=null;kind="listcomment";}
     else if(communityPostId){seriesId=null;groupId=null;groupPostId=null;momentId=null;kind="communityforum";}
     else if(groupPostId){seriesId=null;groupId=null;momentId=null;kind="forumpost";}
     else if(groupId){seriesId=null;momentId=null;kind="wall";}
     else if(seriesId){const [ser]=await db.select().from(s.series).where(eq(s.series.id,seriesId));
      if(!ser)return{ok:false,message:"That series no longer exists."};
      kind=kind==="review"?"review":"comment";}
     else return{ok:false,message:"Choose where to post this comment."};
     if(chapterId){const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,chapterId));
       if(!ch||!await canViewChapter(ctx,user,ch))return{ok:false,message:"That chapter is not available."};}
     else if(seriesId){const [ser]=await db.select().from(s.series).where(eq(s.series.id,seriesId));
       if(!ser||!await canViewSeries(ctx,user,ser))return{ok:false,message:"That series is not available."};}
     if(listId){const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,listId));if(!lst||(!lst.isPublic&&lst.userId!==uid))return{ok:false,message:"That list no longer exists."};}
     if(groupId){const [g]=await db.select().from(s.groups).where(eq(s.groups.id,groupId));if(!g)return{ok:false,message:"That group no longer exists."};
       const [mem]=await db.select().from(s.groupMembers).where(and(eq(s.groupMembers.groupId,groupId),eq(s.groupMembers.userId,uid)));
       if(!mem&&g.ownerId!==uid&&user.role!=="admin")return{ok:false,message:"Join "+g.name+" to write on its wall."};}
     if(groupPostId){const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,groupPostId));if(!post)return{ok:false,message:"That forum post no longer exists."};
       const [fg]=await db.select().from(s.groups).where(eq(s.groups.id,post.groupId));
       if(!fg)return{ok:false,message:"That group no longer exists."};
       const [fmem]=await db.select().from(s.groupMembers).where(and(eq(s.groupMembers.groupId,fg.id),eq(s.groupMembers.userId,uid)));
       if(!fmem&&fg.ownerId!==uid&&user.role!=="admin")return{ok:false,message:"Join "+fg.name+" to reply in its forum."};
       if(post.closed&&user.role!=="admin"){const [pg]=await db.select().from(s.groups).where(eq(s.groups.id,post.groupId));
        if(!pg||roleRank(await groupRoleOf(ctx,pg,user))<3)
         return{ok:false,message:"This thread is closed by the group moderators."};}}
     if(communityPostId){const [cp]=await db.select().from(s.communityPosts)
       .where(eq(s.communityPosts.id,communityPostId));
      if(!cp||!await canViewCommunityPost(ctx,user,cp))
       return{ok:false,message:"That forum post no longer exists."};
      if(cp.closed&&user.role!=="admin")
       return{ok:false,message:"This thread is closed by the moderators."};
      if(!site.communityPostingEnabled&&user.role!=="admin")
       return{ok:false,message:"Community posting is off for now."};
      const [cpAuthor]=await db.select().from(s.users).where(eq(s.users.id,cp.userId));
      const blocks=cpAuthor?await db.select().from(s.blocked)
       .where(or(eq(s.blocked.userId,uid),eq(s.blocked.userId,cpAuthor.id))):[];
      if(cpAuthor&&cpAuthor.id!==uid&&blocks.some(b=>
        (b.userId===uid&&b.name.toLowerCase()===cpAuthor.username.toLowerCase())
        ||(b.userId===cpAuthor.id&&b.name.toLowerCase()===user.username.toLowerCase())))
       return{ok:false,message:"You can't reply to this post."};}
     // Poll + gambar markdown divalidasi sebelum gambar diupload,
     // supaya penolakan tidak meninggalkan blob yatim.
     const pollParsed=parsePollInput(p.poll);
     if("error" in pollParsed)return{ok:false,message:pollParsed.error};
     const gifProblem=markdownImageProblem(site,String(p.body||""));
     if(gifProblem)return{ok:false,message:gifProblem};
     let imageBlobKey:string|null=null;let imageNote="";
     if(p.imageBase64&&!site.commentImageAttachmentsEnabled&&user.role!=="admin")
      return{ok:false,message:"Image attachments on comments are off for now."};
     if(p.imageBase64){const mime=String(p.imageMimeType||"");const ext=AVATAR_TYPES[mime];
      if(!ext)return{ok:false,message:"Comment images must be JPG, PNG, WebP, or GIF."};
      const data=String(p.imageBase64||"");
      if(data.length>Math.ceil(AVATAR_MAX_BYTES*4/3)+8)return{ok:false,message:"That image is too big. Pick one under 2.5 MB."};
      let bytes:Uint8Array;try{bytes=fromBase64(data);}catch{return{ok:false,message:"We couldn't read that image. Try a different file."};}
      if(bytes.length>AVATAR_MAX_BYTES)return{ok:false,message:"That image is too big. Pick one under 2.5 MB."};
      if(sniffImage(bytes)!==mime)return{ok:false,message:"That file is not a valid "+ext.toUpperCase()+" image."};
      const put=await ctx.blobs.put("comment-images/"+uid+"/"+crypto.randomUUID()+"."+ext,bytes,{contentType:mime});
      imageBlobKey=put.stored;if(put.note)imageNote=" "+put.note;}
     const commentBody=String(p.body||"");
     if(commentBody.length>site.commentMaxLength)
      return{ok:false,message:"Comments are limited to "+site.commentMaxLength+" characters (yours is "+commentBody.length+"). Shorten it and post again."};
     // Body boleh kosong bila ada poll valid (atau gambar): komentar
     // poll-only memang tidak punya teks.
     const [newComment]=await db.insert(s.comments).values({userId:uid,seriesId,chapterId,listId,groupId,groupPostId,communityPostId,momentId,parentId:p.parentId??null,kind,body:commentBody,imageBlobKey}).returning();
     if(newComment)await insertPoll(ctx,"comment",newComment.id,pollParsed.poll);
     await addExp(ctx,uid,10);
     const notified=new Set<number>();
     // Target navigasi notifikasi dari scope komentar (list/moment tanpa
     // format sendiri: moment jatuh ke series-nya, list kosong).
     const commentTarget=communityPostId?"suica://forum/"+communityPostId
      :chapterId?"suica://chapter/"+chapterId
      :groupId?"suica://group/"+groupId
      :seriesId?"suica://series/"+seriesId:"";
     if(communityPostId&&!p.parentId){const [cp]=await db.select().from(s.communityPosts)
       .where(eq(s.communityPosts.id,communityPostId));
      if(cp&&cp.userId!==uid){await notify(ctx,cp.userId,
       displayName(user)+" commented on your forum post “"+cp.title+"”.","Social",false,commentTarget);
       notified.add(cp.userId);}}
     if(p.parentId){const [parent]=await db.select().from(s.comments).where(eq(s.comments.id,p.parentId));if(parent&&parent.userId!==uid){await notify(ctx,parent.userId,displayName(user)+" replied to your comment.","Social",false,commentTarget);notified.add(parent.userId);}}
     if(momentId&&!p.parentId){const [m]=await db.select().from(s.moments).where(eq(s.moments.id,momentId));
      if(m&&m.userId!==uid){await notify(ctx,m.userId,displayName(user)+" commented on your moment.","Social",false,commentTarget);
       notified.add(m.userId);}}
     if(listId){const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,listId));if(lst&&lst.userId!==uid){await notify(ctx,lst.userId,displayName(user)+" commented on your list “"+lst.name+"”.","Social");notified.add(lst.userId);}}
     if(newComment)await notifyMentions(ctx,user,commentBody,"in a comment",
      notified,async target=>canViewComment(ctx,target,newComment),commentTarget);
     message=(kind==="review"?"Review":"Comment")+" posted."+imageNote;break;}
   case "commentEdit":{const [c]=await db.select().from(s.comments).where(eq(s.comments.id,Number(p.id)||0));
     if(!c||c.userId!==uid)return{ok:false,message:"You can only edit your own comments."};
     if(!site.commentsOpen&&user.role!=="admin")return{ok:false,message:"Comments are off for now."};
     const body=String(p.body??"").trim();
     if(!body&&!c.imageBlobKey)return{ok:false,message:"Write something first."};
     if(body.length>site.commentMaxLength)
      return{ok:false,message:"Comments are limited to "+site.commentMaxLength+" characters (yours is "+body.length+"). Shorten it and post again."};
     const gifProblem=markdownImageProblem(site,body);
     if(gifProblem)return{ok:false,message:gifProblem};
     await db.update(s.comments).set({body}).where(eq(s.comments.id,c.id));
     message=(c.kind==="review"?"Review":"Comment")+" updated.";break;}
   case "listView":{const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,p.id));if(lst&&(lst.isPublic||lst.userId===uid))await db.update(s.lists).set({views:lst.views+1}).where(eq(s.lists.id,p.id));message="View counted.";break;}
   // Upvote/downvote list: kolom likes lama = skor net (tanpa migrasi);
   // pref likedLists/dislikedLists lama tetap dipakai apa adanya.
   case "likeList":{const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,p.id));if(!lst||(!lst.isPublic&&lst.userId!==uid))return{ok:false,message:"That list no longer exists."};
     const on=await toggleIdPref(ctx,uid,"likedLists",p.id);let delta=on?1:-1;
     if(on&&await removeIdPref(ctx,uid,"dislikedLists",p.id))delta+=1;
     await db.update(s.lists).set({likes:lst.likes+delta}).where(eq(s.lists.id,p.id));
     message=on?"Upvoted.":"Upvote removed.";break;}
   case "dislikeList":{const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,p.id));if(!lst||(!lst.isPublic&&lst.userId!==uid))return{ok:false,message:"That list no longer exists."};
     const on=await toggleIdPref(ctx,uid,"dislikedLists",p.id);let delta=on?-1:1;
     if(on&&await removeIdPref(ctx,uid,"likedLists",p.id))delta-=1;
     await db.update(s.lists).set({likes:lst.likes+delta}).where(eq(s.lists.id,p.id));
     message=on?"Downvoted.":"Downvote removed.";break;}
   case "saveList":{const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,p.id));if(!lst||(!lst.isPublic&&lst.userId!==uid))return{ok:false,message:"That list no longer exists."};
     const on=await toggleIdPref(ctx,uid,"savedLists",p.id);
     await db.update(s.lists).set({saves:Math.max(0,lst.saves+(on?1:-1))}).where(eq(s.lists.id,p.id));
     message=on?"List saved to your library.":"Removed from saved lists.";break;}
   case "forkList":{const [src]=await db.select().from(s.lists).where(eq(s.lists.id,p.id));if(!src||(!src.isPublic&&src.userId!==uid))return{ok:false,message:"That list no longer exists."};
     if(src.userId===uid)return{ok:false,message:"This is already your list."};
     const [copy]=await withPublicId(publicId=>db.insert(s.lists).values({publicId,userId:uid,name:(src.name+" (fork)").slice(0,80),description:src.description,isPublic:1}).returning());
     if(copy){const items=await db.select().from(s.listItems).where(eq(s.listItems.listId,src.id));
      for(const it of items){const [iser]=await db.select().from(s.series).where(eq(s.series.id,it.seriesId));
       if(iser&&await canViewSeries(ctx,user,iser))await db.insert(s.listItems).values({listId:copy.id,seriesId:it.seriesId});}
      await notify(ctx,src.userId,displayName(user)+" forked your list “"+src.name+"”.","Social");await addExp(ctx,uid,15);}
     message="Forked to your lists.";break;}
   case "likeComment":{const [c]=await db.select().from(s.comments).where(eq(s.comments.id,p.id));if(!c||!await canViewComment(ctx,user,c))return{ok:false,message:"That comment no longer exists."};
     const on=await toggleIdPref(ctx,uid,"likedComments",p.id);let delta=on?1:-1;
     if(on&&await removeIdPref(ctx,uid,"dislikedComments",p.id))delta+=1;
     await db.update(s.comments).set({likes:c.likes+delta}).where(eq(s.comments.id,p.id));
     message=on?"Upvoted.":"Upvote removed.";break;}
   case "dislikeComment":{const [c]=await db.select().from(s.comments).where(eq(s.comments.id,p.id));if(!c||!await canViewComment(ctx,user,c))return{ok:false,message:"That comment no longer exists."};
     const on=await toggleIdPref(ctx,uid,"dislikedComments",p.id);let delta=on?-1:1;
     if(on&&await removeIdPref(ctx,uid,"likedComments",p.id))delta-=1;
     await db.update(s.comments).set({likes:c.likes+delta}).where(eq(s.comments.id,p.id));
     message=on?"Downvoted.":"Downvote removed.";break;}
   case "deleteComment":{const [c]=await db.select().from(s.comments).where(eq(s.comments.id,p.id));
     if(c&&(c.userId===uid||user.role==="admin")){
      // Replies go with their parent so chapter/series counts stay exact.
      const replies=await db.select().from(s.comments).where(eq(s.comments.parentId,p.id));
      await deletePolls(ctx,"comment",[c.id,...replies.map(r=>r.id)]);
      await db.delete(s.comments).where(eq(s.comments.parentId,p.id));
      await db.delete(s.comments).where(eq(s.comments.id,p.id));
      for(const r of[c,...replies])if(r.imageBlobKey)await ctx.blobs.delete(r.imageBlobKey).catch(()=>undefined);}
     message="Deleted.";break;}
   case "createList":{if(p.seriesId){const [cser]=await db.select().from(s.series).where(eq(s.series.id,p.seriesId));
      if(!cser||!await canViewSeries(ctx,user,cser))return{ok:false,message:"That series is not available."};}
     const [l]=await withPublicId(publicId=>db.insert(s.lists).values({publicId,userId:uid,name:String(p.name).slice(0,80),description:String(p.description||"").slice(0,300),isPublic:p.isPublic?1:0}).returning());if(l&&p.seriesId)await db.insert(s.listItems).values({listId:l.id,seriesId:p.seriesId});message="List created.";break;}
   case "toggleListItem":{const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,p.listId));
     if(!lst||lst.userId!==uid)return{ok:false,message:"That list no longer exists."};
     const [ex]=await db.select().from(s.listItems).where(and(eq(s.listItems.listId,p.listId),eq(s.listItems.seriesId,p.seriesId)));
     if(ex){await db.delete(s.listItems).where(eq(s.listItems.id,ex.id));message="Removed from list.";}
     else{const [iser]=await db.select().from(s.series).where(eq(s.series.id,p.seriesId));
      if(!iser||!await canViewSeries(ctx,user,iser))return{ok:false,message:"That series is not available."};
      await db.insert(s.listItems).values({listId:p.listId,seriesId:p.seriesId}).onConflictDoNothing();message="Added to list.";}break;}
   case "deleteList":{const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,p.id));
     if(!lst||lst.userId!==uid)return{ok:false,message:"That list no longer exists."};
     await db.delete(s.listItems).where(eq(s.listItems.listId,p.id));
     await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.listId,p.id));
     await db.delete(s.comments).where(eq(s.comments.listId,p.id));
     await db.delete(s.lists).where(eq(s.lists.id,p.id));message="List deleted.";break;}
   case "editList":{const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,p.id));
     if(!lst||lst.userId!==uid)return{ok:false,message:"That list no longer exists."};
     const name=String(p.name??lst.name).trim().slice(0,80);
     if(!name)return{ok:false,message:"Give the list a name first."};
     await db.update(s.lists).set({name,
      description:String(p.description??lst.description).slice(0,300),
      isPublic:p.isPublic===undefined?lst.isPublic:(p.isPublic?1:0)})
      .where(eq(s.lists.id,p.id));
     message="List updated.";break;}
   case "searchCandidates":{
     const access=await requireUploadAccess(ctx,user,p.groupId);
     if(!access.ok)return{ok:false,message:access.message};
     const candKey="searchCandidates:"+uid;
     if(rateExceeded(candKey,30,10*60000))
      return{ok:false,message:"Too many candidate searches. Wait a few minutes and try again."};
     rateRecord(candKey,10*60000);
     const q=String(p.query||"").trim().slice(0,120);
     if(q.length<2)return{ok:false,message:"Type at least 2 characters to search."};
     const out:any[]=[];
     const fetchJson=async(url:string):Promise<any>=>{
      const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),9000);
      try{const r=await fetch(url,{signal:ctl.signal,headers:{accept:"application/json","user-agent":"Suica/1.0 (series duplicate check)"}});
       if(!r.ok){await r.body?.cancel().catch(()=>undefined);return null;}
       return JSON.parse(await readTextCapped(r,2097152));}catch{return null;}finally{clearTimeout(timer);}};
     // Comics: MangaDex public API (metadata only; the series is created on Suica).
     const md=await fetchJson("https://api.mangadex.org/manga?limit=8&title="+encodeURIComponent(q)
      +"&includes[]=author&includes[]=artist&includes[]=cover_art"
      +"&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica&contentRating[]=pornographic"
      +"&order[relevance]=desc");
     for(const m of (md?.data||[])){
      const a=m.attributes||{};const rel=m.relationships||[];
      const nameOf=(type:string)=>rel.find((r:any)=>r.type===type)?.attributes?.name||"";
      const coverFile=rel.find((r:any)=>r.type==="cover_art")?.attributes?.fileName||"";
      const title=a.title?.en||Object.values(a.title||{})[0]||"";
      if(!title)continue;
      const alt=[...new Set((a.altTitles||[]).flatMap((x:any)=>Object.values(x)))].slice(0,6).join(", ");
      const genres=(a.tags||[]).filter((x:any)=>x.attributes?.group==="genre")
       .map((x:any)=>x.attributes?.name?.en).filter(Boolean).slice(0,8);
      const lang=a.originalLanguage||"";
      out.push({source:"MangaDex",externalId:m.id,title:String(title),altTitles:alt,
       type:lang==="ko"?"Manhwa":lang==="zh"||lang==="zh-hk"?"Manhua":"Manga",format:"Comic",
       status:a.status==="completed"?"Completed":a.status==="hiatus"||a.status==="cancelled"?"Hiatus":"Ongoing",
       author:nameOf("author"),artist:nameOf("artist"),year:a.year||0,
       contentRating:normalizeContentRating({contentRating:String(a.contentRating||"").replace(/^./,x=>x.toUpperCase())}),
       genres:genres.join(","),tags:"",synopsis:String(a.description?.en||"").replace(/\[[^\]]*\]/g,"").trim().slice(0,2000),
       adult:a.contentRating==="erotica"||a.contentRating==="pornographic",demographic:normalizeDemographic(a.publicationDemographic),
       coverUrl:coverFile?"https://uploads.mangadex.org/covers/"+m.id+"/"+coverFile+".512.jpg":""});}
     // Manhwa: Naver Webtoon public search JSON (metadata only, no
     // chapter scraping; failure just yields no Naver candidates).
     const naver=await fetchJson("https://comic.naver.com/api/search/all?keyword="+encodeURIComponent(q));
     out.push(...parseNaverCandidates(naver));
     // WEBTOON Inggris Originals: search HTML lalu halaman seri tiap
     // kandidat (maks 6) untuk genre/sinopsis/status; gagal = lewati.
     const fetchText=async(url:string):Promise<string>=>{
      const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),9000);
      try{const r=await fetch(url,{signal:ctl.signal,headers:{accept:"text/html",
       "user-agent":"Suica/1.0 (series duplicate check)"}});
       if(!r.ok){await r.body?.cancel().catch(()=>undefined);return "";}
       return await readTextCapped(r,2097152);}catch{return "";}finally{clearTimeout(timer);}};
     const enCards=parseWebtoonEnCandidates(await fetchText(
      "https://www.webtoons.com/en/search/originals?keyword="+encodeURIComponent(q)));
     for(const c of enCards){
      const detail=c.detailUrl?await fetchText(c.detailUrl):"";
      out.push(detail?enrichWebtoonEnCandidate(c,detail)
       :(()=>{const{detailUrl,...rest}=c;return rest;})());}
     // Novel: AniList + Syosetu (web novel Jepang) + Google Books +
     // Kitsu (light novel) + Open Library, urutan sama persis hosted
     // (prioritas dedupe judul), diambil bareng supaya tidak saling
     // menunggu; metadata saja, gagal di satu sumber tidak menggagalkan lain.
     const fetchJsonPost=async(url:string,body:any):Promise<any>=>{
      const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),9000);
      try{const r=await fetch(url,{method:"POST",signal:ctl.signal,
       headers:{accept:"application/json","content-type":"application/json",
        "user-agent":"Suica/1.0 (series duplicate check)"},
       body:JSON.stringify(body)});
       if(!r.ok){await r.body?.cancel().catch(()=>undefined);return null;}
       return JSON.parse(await readTextCapped(r,2097152));}catch{return null;}
      finally{clearTimeout(timer);}};
     const [anilist,kitsu,syosetu,googleBooks,ol]=await Promise.all([
      fetchJsonPost("https://graphql.anilist.co",{
       query:"query($search:String){Page(perPage:6){media(search:$search,type:MANGA,format:NOVEL,sort:SEARCH_MATCH){id title{english romaji native} synonyms description(asHtml:false) status startDate{year} genres tags{name rank isMediaSpoiler isGeneralSpoiler} isAdult coverImage{extraLarge large} staff(perPage:8){edges{role node{name{full}}}}}}}",
       variables:{search:q}}),
      fetchJson("https://kitsu.io/api/edge/manga?filter%5Btext%5D="+encodeURIComponent(q)
       +"&filter%5Bsubtype%5D=novel&page%5Blimit%5D=6&include=categories,genres"),
      fetchJson("https://api.syosetu.com/novelapi/api/?out=json&lim=6&order=hyoka&title=1&word="
       +encodeURIComponent(q)),
      fetchJson("https://www.googleapis.com/books/v1/volumes?maxResults=5&printType=books&orderBy=relevance"
       +"&fields=items(id,volumeInfo(title,subtitle,authors,publishedDate,categories,description,imageLinks,maturityRating))"
       +"&q="+encodeURIComponent("intitle:"+q)),
      fetchJson("https://openlibrary.org/search.json?limit=5&title="+encodeURIComponent(q)
       +"&fields=key,title,author_name,first_publish_year,cover_i,subject")]);
     out.push(...parseAniListNovelCandidates(anilist));
     out.push(...parseSyosetuCandidates(syosetu));
     out.push(...parseGoogleBooksCandidates(googleBooks));
     out.push(...parseKitsuNovelCandidates(kitsu));
     for(const d of (ol?.docs||[])){
      if(!d.title)continue;
      const known=["Action","Adventure","Comedy","Drama","Fantasy","Historical","Horror","Martial Arts","Music","Mystery","Romance","School","Sci-Fi","Slice of Life","Supernatural"];
      const genres=known.filter(g=>(d.subject||[]).some((x:string)=>String(x).toLowerCase().includes(g.toLowerCase())));
      out.push({source:"Open Library",externalId:String(d.key||d.title),title:String(d.title),altTitles:"",
       type:"Novel",format:"Novel",status:"Ongoing",author:(d.author_name||[])[0]||"",artist:"",
       year:d.first_publish_year||0,contentRating:"Safe",genres:(genres.length?genres:["Fantasy"]).join(","),
       tags:"",synopsis:"",adult:false,
       coverUrl:d.cover_i?"https://covers.openlibrary.org/b/id/"+d.cover_i+"-L.jpg":""});}
     const adultOk=user.role==="admin"||await adultOptedIn(ctx,user);
     const filtered=adultOk?out:out.filter(c=>!c.adult&&!forcesAdult(c));
     // Judul sama dari beberapa katalog (mis. AniList + Kitsu)
     // cukup tampil sekali; yang pertama (paling kaya metadata) menang.
     const seenTitles=new Set<string>();const visible:any[]=[];
     for(const c of filtered){
      const key=String(c.format||"")+"|"+String(c.title||"").toLowerCase()
       .replace(/[^\p{L}\p{N}]+/gu," ").trim();
      if(seenTitles.has(key))continue;seenTitles.add(key);visible.push(c);}
     return{ok:true,message:visible.length?visible.length+" external candidate(s) found.":"No external candidates found for that title.",
      data:JSON.stringify(visible)};}
   case "createSeries":{const access=await resolveSource(ctx,user,p);
     if(!access.ok)return{ok:false,message:access.message};
     const title=String(p.title||"").trim().slice(0,120);
     if(title.length<2)return{ok:false,message:"Give the series a title first."};
     const all=await db.select().from(s.series);
     if(all.some(x=>x.title.toLowerCase()===title.toLowerCase()))
      return{ok:false,message:"“"+title+"” is already on Suica. Open it from the duplicate check and upload chapters there instead."};
     const type=normalizeSeriesType(p.type);
     // Optional cover: uploaded with the form (cropped 2:3 + compressed in the
     // browser), or fetched once from the external candidate and stored as
     // Suica's own blob. Only the known candidate hosts are allowed
     // (MangaDex, Open Library, Naver thumbnails; see CANDIDATE_COVER_HOSTS).
     let coverBytes:Uint8Array|null=null;let coverExt="";let coverMime="";
     const coverData=String(p.coverDataBase64||"");
     if(coverData){
      const mime=String(p.coverMimeType||"");const ext=AVATAR_TYPES[mime];
      if(!ext||mime==="image/gif")return{ok:false,message:"Cover must be a JPG, PNG, or WebP image."};
      const maxBytes=4000000;
      if(coverData.length>Math.ceil(maxBytes*4/3)+8)return{ok:false,message:"That cover image is too large after compression. Try a smaller one."};
      try{coverBytes=fromBase64(coverData);}catch{return{ok:false,message:"That cover image could not be read. Try another file."};}
      if(coverBytes.length>maxBytes)return{ok:false,message:"That cover image is too large after compression. Try a smaller one."};
      if(sniffImage(coverBytes)!==mime)return{ok:false,message:"That cover file is not a valid image."};
      coverExt=ext;coverMime=mime;}
     else if(p.candidateCoverUrl){
      // Fetch cover eksternal dibatasi per akun (batch C lanjutan):
      // katalog/cover tidak bisa dipakai menghabiskan bandwidth server.
      const coverKey="candidateCover:"+uid;
      if(rateExceeded(coverKey,20,60*60000))
       return{ok:false,message:"Too many cover imports. Wait a while and try again."};
      rateRecord(coverKey,60*60000);
      try{
       const allowed=allowedCandidateCoverUrl(p.candidateCoverUrl);
       if(!allowed)throw new Error("host");
       const u=new URL(allowed);
       const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),9000);
       // Thumbnail Naver menolak hotlink tanpa Referer comic.naver.com
       // (403); host kandidat lain tidak perlu header tambahan.
       const r=await fetch(u.toString(),{signal:ctl.signal,redirect:"error",
        headers:u.hostname.endsWith("pstatic.net")?{referer:u.hostname==="image-comic.pstatic.net"?"https://comic.naver.com/":"https://www.webtoons.com/"}:undefined});
       clearTimeout(timer);
       if(!r.ok)throw new Error("fetch");
       const buf=await readBodyCapped(r,4000000);
       const mime=sniffImage(buf);
       if(!mime||mime==="image/gif"||buf.length>4000000)throw new Error("image");
       coverBytes=buf;coverMime=mime;coverExt=AVATAR_TYPES[mime]!;
      }catch{coverBytes=null;}}
     // New uploaders go through admin review; trusted uploaders publish directly.
     const needsApproval=!isTrustedUploader(user)||(site.uploadApproval&&user.role!=="admin");
     const [row]=await withPublicId(publicId=>db.insert(s.series).values({publicId,title,altTitles:String(p.altTitles||"").slice(0,300),type,
      status:["Ongoing","Completed","Hiatus"].includes(String(p.status))?String(p.status):"Ongoing",
      genres:String(p.genres||"Fantasy").slice(0,200),tags:String(p.tags||"").slice(0,200),
      synopsis:String(p.synopsis||"").slice(0,2000),author:String(p.author||displayName(user)).slice(0,80),
      artist:type==="Novel"?"":String(p.artist||"").slice(0,80),
      year:Number(p.year)>0?Math.min(2100,Math.max(1900,Number(p.year))):0,hue:212,rating:0,views:0,follows:0,
      adult:forcesAdult(p)?1:0,contentRating:normalizeContentRating(p),demographic:normalizeDemographic(p.demographic),approved:needsApproval?0:1,uploaderId:uid,groupId:access.group?.id??null,
      aiAssistance:type==="Novel"?String(p.aiAssistance||"").slice(0,80):"",
      externalSource:String(p.externalSource||"").trim().slice(0,40)||"Manual",externalId:String(p.externalId||"").slice(0,80)}).returning());
     if(!row)return{ok:false,message:"The series could not be created. Try again."};
     let coverNote="";
     if(coverBytes){
      const put=await ctx.blobs.put("covers/"+row.id+"/"+crypto.randomUUID()+"."+coverExt,coverBytes,{contentType:coverMime});
      if(put.note)coverNote=" "+put.note;
      await db.update(s.series).set({coverBlobKey:put.stored}).where(eq(s.series.id,row.id));}
     // Karakter tidak dibuat otomatis: pengelola menambahkannya sendiri
     // di Edit Series, jadi seri baru tampil tanpa section Characters.
     await addExp(ctx,uid,50);
     if(needsApproval)await notifyAdmins(ctx,displayName(user)+" submitted new series “"+title+"” for review.","Upload Reviews");
     return{ok:true,data:String(row.id),
      message:(needsApproval?"Series submitted for admin review. Edit its details and add its characters here; chapters can be added as drafts meanwhile."
       :"Series published"+(access.group?" under "+access.group.name:access.sourceType==="official"?" as Official":access.sourceType==="credit"?" with credit to "+access.sourceName:"")+". Edit its details and add its characters here.")+coverNote};}
   case "chapterPageUpload":{
     // Upload halaman untuk chapter yang sudah ada (edit rilis grup /
     // antrean / Admin, termasuk gambar di chapter novel): izinnya izin
     // edit chapter itu sendiri — leader grup atau uploader chapter
     // (admin tetap bisa) — bukan sekadar akses upload grup, supaya
     // member lain tidak bisa menyiapkan halaman untuk chapter orang lain
     // dan uploader yang rolenya turun tetap bisa memperbaiki rilisnya.
     // Tanpa chapterId: upload chapter baru seperti semula.
     if(p.chapterId!==undefined&&p.chapterId!==null&&p.chapterId!==""){
      const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,Number(p.chapterId)));
      if(!ch)return{ok:false,message:"That chapter no longer exists."};
      const allowed=ch.status==="published"
       ?await canManageReleaseChapter(ctx,user,ch)
       :(user.role==="admin"||ch.uploaderId===uid
        ||(ch.groupId!=null&&(await uploadGroupsForUser(ctx,user)).some(g=>g.id===ch.groupId)));
      if(!allowed)
       return{ok:false,message:"Only the group leader or the user who uploaded this chapter can edit it."};}
     else{
      const access=await requireUploadAccess(ctx,user,p.groupId);
      if(!access.ok)return{ok:false,message:access.message};}
     const mime=String(p.mimeType||"");const ext=AVATAR_TYPES[mime];
     if(!ext)return{ok:false,message:"Page images must be JPG, PNG, WebP, or GIF."};
     const uploadId=String(p.uploadId||"").replace(/[^a-zA-Z0-9-]/g,"").slice(0,64);
     const index=Math.floor(Number(p.index));
     if(!uploadId||!(index>=0&&index<site.chapterMaxPages))return{ok:false,message:"That page upload is not valid. A chapter can have at most "+site.chapterMaxPages+" pages."};
     const data=String(p.dataBase64||"");
     const pageMaxBytes=site.chapterPageMaxMb*1000000;
     if(!data||data.length>Math.ceil(pageMaxBytes*4/3)+8)return{ok:false,message:"That page image is too large even after compression (max "+site.chapterPageMaxMb+" MB per page)."};
     let bytes:Uint8Array;try{bytes=fromBase64(data);}catch{return{ok:false,message:"That page image could not be read. Try another file."};}
     if(bytes.length>pageMaxBytes)return{ok:false,message:"That page image is too large even after compression (max "+site.chapterPageMaxMb+" MB per page)."};
     if(sniffImage(bytes)!==mime)return{ok:false,message:"That file is not a valid "+ext.toUpperCase()+" image."};
     // Kuota + cleanup orphan (audit #34): upload yang belum menempel
     // ke chapter dicatat; maks 3x batas halaman per chapter yang
     // belum terpakai per user, orphan >24 jam dibuang (blob+baris,
     // maks 50 per upload) sebelum upload baru diterima.
     const cutoff=new Date(Date.now()-DAY);
     const stale=await db.select().from(s.chapterPageUploads)
      .where(sql`${s.chapterPageUploads.createdAt} < ${cutoff.getTime()}`)
      .limit(50);
     for(const row of stale){
      const [ref]=await db.select({id:s.chapterPages.id}).from(s.chapterPages)
       .where(eq(s.chapterPages.blobKey,row.blobKey));
      if(!ref)await ctx.blobs.delete(row.blobKey).catch(()=>undefined);
      await db.delete(s.chapterPageUploads)
       .where(eq(s.chapterPageUploads.id,row.id));}
     const pending=await db.select({id:s.chapterPageUploads.id})
      .from(s.chapterPageUploads).where(eq(s.chapterPageUploads.userId,uid));
     if(pending.length>=site.chapterMaxPages*3)
      return{ok:false,message:"Too many page uploads are waiting to be published. Publish or discard the current chapter draft first, then upload more pages."};
     const put=await ctx.blobs.put("chapter-pages/"+uid+"/"+uploadId+"/"+index+"."+ext,bytes,{contentType:mime});
     await db.insert(s.chapterPageUploads).values({userId:uid,blobKey:put.stored});
     return{ok:true,message:"Page "+(index+1)+" uploaded."+(put.note?" "+put.note:""),data:put.stored};}
   case "createChapter":{const access=await resolveSource(ctx,user,p);
     if(!access.ok)return{ok:false,message:access.message};
     const [ser0]=await db.select().from(s.series).where(eq(s.series.id,p.seriesId));
     if(!ser0)return{ok:false,message:"Choose a series first."};
     const pageKeys:string[]=Array.isArray(p.pageKeys)?p.pageKeys.map(String):[];
     if(pageKeys.length>site.chapterMaxPages)return{ok:false,message:"A chapter can have at most "+site.chapterMaxPages+" pages."};
     if(pageKeys.some(k=>!pageKeyOk(site,uid,k)))return{ok:false,message:"Some page images didn't upload properly. Publish again."};
     const isNovel=ser0.type==="Novel";
     if(!isNovel&&pageKeys.length===0)return{ok:false,message:"Add at least one page image (or a .cbz/.zip of images) for this chapter."};
     // Chapter novel disimpan sebagai HTML allowlist; teks polos dari
     // client lama diubah jadi paragraf. Melebihi batas ditolak jelas,
     // bukan dipotong diam-diam di tengah tag.
     const rawContent=String(p.content||"");
     if(isNovel&&rawContent.length>NOVEL_CONTENT_MAX)
      return{ok:false,message:"That chapter is too long ("+rawContent.length.toLocaleString()+" characters, max "+NOVEL_CONTENT_MAX.toLocaleString()+"). Split it into two chapters."};
     const content=isNovel?normalizeNovelContent(rawContent,novelHtmlOpts(site)):"";
     if(isNovel&&!novelContentToText(content)&&!/<img[\s>]/.test(content))
      return{ok:false,message:"Write the chapter text first."};
     const intent=["draft","ready","publish"].includes(String(p.intent))?String(p.intent):"publish";
     const edition=EDITIONS.includes(String(p.edition))?String(p.edition):"Standard";
     const volume=p.volume===""||p.volume==null||Number.isNaN(Number(p.volume))?null:Number(p.volume);
     const scheduledAt=p.scheduledAt?new Date(String(p.scheduledAt)):null;
     if(scheduledAt&&Number.isNaN(scheduledAt.getTime()))return{ok:false,message:"That scheduled release time is not valid."};
     if(scheduledAt&&scheduledAt.getTime()>Date.now()&&!site.scheduledReleasesEnabled)
      return{ok:false,message:"Scheduled releases are off for now. Publish now, or save it as a draft or Ready."};
     if(pageKeys.length&&ctx.blobs.size){
      let totalBytes=0;
      for(const k of pageKeys){const sz=await ctx.blobs.size(k).catch(()=>null);
       if(sz===null||sz===undefined)return{ok:false,message:"Some page images didn't upload properly. Publish again."};
       totalBytes+=sz;}
      if(totalBytes>site.chapterMaxTotalMb*1000000)
       return{ok:false,message:"This chapter's pages total "+(totalBytes/1000000).toFixed(1)+" MB, over the "+site.chapterMaxTotalMb+" MB chapter limit. Compress the pages or split the chapter."};}
     if(intent!=="draft"&&!isTrustedUploader(user)){
      const used=await submittedToday(ctx,uid);
      if(used>=site.newUploaderDailyCap)
       return{ok:false,message:"Daily cap reached: new uploaders can submit "+site.newUploaderDailyCap+" chapters per day ("+used+" today). Save it as a draft and publish tomorrow, or ask an admin for trusted uploader status."};}
     const pages=isNovel?Math.max(1,novelBlocks(content,novelHtmlOpts(site)).length):pageKeys.length;
     const status=intent==="draft"?"draft":intent==="ready"?"ready":publishLanding(user,scheduledAt,site);
     const [ch]=await withPublicId(publicId=>db.insert(s.chapters).values({publicId,seriesId:p.seriesId,number:Number(p.number)||1,
      title:String(p.title||"").slice(0,120),pages,content:isNovel?content:"",uploaderId:uid,
      groupId:access.group?.id??null,sourceType:access.sourceType,sourceName:access.sourceName,edition,volume,status,
      scheduledAt:status==="scheduled"||status==="review"?scheduledAt:null,
      submittedAt:intent==="draft"?null:new Date()}).returning());
     if(!ch)return{ok:false,message:"The chapter could not be saved. Try again."};
     for(let i=0;i<pageKeys.length;i++)await db.insert(s.chapterPages).values({chapterId:ch.id,idx:i,blobKey:pageKeys[i]!});
     if(status==="published"){await publishChapterRow(ctx,ch);await addExp(ctx,uid,30);}
     else if(status==="review")await notifyAdmins(ctx,displayName(user)+" submitted "+ser0.title+" Ch. "+ch.number+" ("+edition+") for review.","Upload Reviews");
     const siblings=await db.select().from(s.chapters).where(eq(s.chapters.seriesId,p.seriesId));
     const sameSource=(c:typeof ch)=>c.sourceType===ch.sourceType
      &&(ch.sourceType==="group"?c.groupId===ch.groupId
       :ch.sourceType==="user"?c.uploaderId===ch.uploaderId&&!c.groupId
       :ch.sourceType==="official"?true
       :c.sourceName.toLowerCase()===ch.sourceName.toLowerCase());
     const dup=siblings.some(c=>c.id!==ch.id&&c.number===ch.number&&c.edition===edition
      &&c.status==="published"&&sameSource(c));
     const otherSources=new Set(siblings.filter(c=>c.id!==ch.id&&c.number===ch.number&&c.status==="published"&&!sameSource(c))
      .map(c=>c.sourceName||"another source")).size;
     const label=status==="draft"?"Draft saved":status==="ready"?"Added to the Ready to publish queue"
      :status==="review"?"Submitted for admin review":status==="scheduled"?"Scheduled for "+scheduledAt!.toLocaleString()
      :"Chapter published"+(access.group?" under "+access.group.name:access.sourceType==="official"?" as Official":access.sourceType==="credit"?" with credit to "+access.sourceName:"");
     return{ok:true,data:String(ch.id),message:label+" — Ch. "+ch.number+" ("+edition+") with "+pages+(isNovel?" paragraph":" page")+(pages===1?"":"s")+"."
      +(site.storageProvider!=="local"&&pageKeys.some(k=>!/^https?:\/\//.test(k))
       ?" Note: some pages were saved to local storage because cloud storage was unavailable; an admin can migrate them from Admin Dashboard > Storage.":"")
      +(dup?" Note: this source already has a published "+edition+" Ch. "+ch.number+" on this series.":"")
      +(otherSources?" Ch. "+ch.number+" now has "+(otherSources+1)+" sources readers can switch between.":"")};}
   case "updateUploadChapter":{
     const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,p.id));
     if(!ch)return{ok:false,message:"That upload no longer exists."};
     // Chapter published (rilis grup): edit hanya leader grup / uploader
     // chapter itu, status tetap published. Antrean draft seperti semula.
     const editingPublished=ch.status==="published";
     if(editingPublished){
      if(!await canManageReleaseChapter(ctx,user,ch))
       return{ok:false,message:"Only the group leader or the user who uploaded this chapter can edit it."};}
     else{
      const access=await requireUploadAccess(ctx,user,p.groupId);
      if(!access.ok)return{ok:false,message:access.message};
      if(user.role!=="admin"&&ch.uploaderId!==uid&&!(ch.groupId!=null&&(await uploadGroupsForUser(ctx,user)).some(g=>g.id===ch.groupId)))
       return{ok:false,message:"You can only edit your own uploads."};}
     const intent=editingPublished?"keep"
      :["draft","ready","publish","keep"].includes(String(p.intent))?String(p.intent):"keep";
     const scheduledAt=p.scheduledAt?new Date(String(p.scheduledAt)):ch.scheduledAt;
     if(scheduledAt&&Number.isNaN(scheduledAt.getTime()))return{ok:false,message:"That scheduled release time is not valid."};
     if(p.scheduledAt&&scheduledAt&&scheduledAt.getTime()>Date.now()&&!site.scheduledReleasesEnabled)
      return{ok:false,message:"Scheduled releases are off for now. Publish now, or save it as a draft or Ready."};
     let status=ch.status;
     if(intent==="draft")status="draft";
     else if(intent==="ready")status="ready";
     else if(intent==="publish")status=publishLanding(user,scheduledAt,site);
     if((intent==="ready"||intent==="publish")&&!ch.submittedAt&&!isTrustedUploader(user)
      &&await submittedToday(ctx,uid)>=site.newUploaderDailyCap)
      return{ok:false,message:"Daily cap reached: new uploaders can submit "+site.newUploaderDailyCap+" chapters per day. Keep it as a draft for now."};
     const [ser]=await db.select().from(s.series).where(eq(s.series.id,ch.seriesId));
     const set:any={number:p.number!==undefined?Number(p.number)||ch.number:ch.number,
      title:p.title!==undefined?String(p.title).slice(0,120):ch.title,
      edition:EDITIONS.includes(String(p.edition))?String(p.edition):ch.edition,
      // Volume yang tidak dikirim dipertahankan, bukan dihapus.
      volume:p.volume===undefined?ch.volume:(p.volume===""||p.volume==null?null:Number(p.volume)),
      status,scheduledAt:status==="scheduled"||status==="review"?scheduledAt:null,
      submittedAt:intent==="draft"?ch.submittedAt:(ch.submittedAt||new Date())};
     // Editor yang sama di semua jalur: novel = rich text HTML allowlist,
     // komik = halaman gambar (pageItems) tanpa field content. Payload
     // tanpa content tidak menyentuh kolom content (nilai lama
     // dipertahankan); content hanya berubah bila dikirim eksplisit. Grup,
     // uploader, dan source chapter tidak pernah diubah jalur ini, dan
     // chapter published tetap published (intent dipaksa "keep" di atas,
     // jadi tidak bisa di-unpublish dari editor).
     let pageEdit:ChapterPageEdit|null=null;
     if(p.content!==undefined&&ser?.type==="Novel"){
      const rawContent=String(p.content||"");
      if(rawContent.length>NOVEL_CONTENT_MAX)
       return{ok:false,message:"That chapter is too long ("+rawContent.length.toLocaleString()+" characters, max "+NOVEL_CONTENT_MAX.toLocaleString()+"). Split it into two chapters."};
      set.content=normalizeNovelContent(rawContent,novelHtmlOpts(site));
      if(!novelContentToText(set.content)&&!/<img[\s>]/.test(set.content))
       return{ok:false,message:"Write the chapter text first."};
      set.pages=Math.max(1,novelBlocks(set.content,novelHtmlOpts(site)).length);}
     else if(ser?.type!=="Novel"){
      if(p.content!==undefined)set.content=String(p.content||"").slice(0,20000);
      const resolved=await resolveChapterPageEdit(ctx,site,uid,ch,p.pageItems);
      if(!resolved.ok)return{ok:false,message:resolved.message};
      pageEdit=resolved.edit;
      if(pageEdit)set.pages=pageEdit.finalKeys.length;}
     await db.update(s.chapters).set(set).where(eq(s.chapters.id,ch.id));
     if(pageEdit)await applyChapterPageEdit(ctx,ch.id,pageEdit);
     if(status==="published"&&ch.status!=="published"){await publishChapterRow(ctx,{...ch,...set});await addExp(ctx,uid,30);}
     else if(status==="review"&&ch.status!=="review")
      await notifyAdmins(ctx,displayName(user)+" submitted "+(ser?.title||"a series")+" Ch. "+set.number+" ("+set.edition+") for review.","Upload Reviews");
     message=editingPublished?"Chapter updated.":status==="draft"?"Draft saved.":status==="ready"?"Moved to Ready to publish."
      :status==="review"?"Submitted for admin review.":status==="scheduled"?"Scheduled for release.":"Chapter published.";
     break;}
   case "publishReady":{
     const access=await requireUploadAccess(ctx,user,p.groupId);
     if(!access.ok)return{ok:false,message:access.message};
     const mine=(await db.select().from(s.chapters).where(eq(s.chapters.uploaderId,uid)))
      .filter(c=>c.status==="ready").sort((a,b)=>a.seriesId-b.seriesId||a.number-b.number);
     if(!mine.length)return{ok:false,message:"Nothing is in your Ready to publish queue yet."};
     let batch=mine;
     if(!isTrustedUploader(user)){
      const left=site.newUploaderDailyCap-await submittedToday(ctx,uid);
      // Ready items already counted when queued; only block when over the cap.
      if(left<0)batch=mine.slice(0,Math.max(0,site.newUploaderDailyCap));}
     let published=0,review=0,scheduled=0;
     for(const ch of batch){
      const landing=publishLanding(user,ch.scheduledAt,site);
      await db.update(s.chapters).set({status:landing,submittedAt:ch.submittedAt||new Date()}).where(eq(s.chapters.id,ch.id));
      if(landing==="published"){await publishChapterRow(ctx,ch);published++;await addExp(ctx,uid,30);}
      else if(landing==="scheduled")scheduled++;
      else{review++;const [ser]=await db.select().from(s.series).where(eq(s.series.id,ch.seriesId));
       await notifyAdmins(ctx,displayName(user)+" submitted "+(ser?.title||"a series")+" Ch. "+ch.number+" ("+ch.edition+") for review.","Upload Reviews");}}
     const parts=[published?published+" published":"",scheduled?scheduled+" scheduled":"",review?review+" sent to admin review":""].filter(Boolean);
     message="Ready queue processed: "+parts.join(", ")+".";break;}
   case "deleteUploadChapter":{
     const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,p.id));
     if(!ch)return{ok:false,message:"That upload no longer exists."};
     // Published: hanya leader grup / uploader chapter itu. Draft antrean:
     // pemilik upload seperti semula.
     if(ch.status==="published"){
      if(!await canManageReleaseChapter(ctx,user,ch))
       return{ok:false,message:"Only the group leader or the user who uploaded this chapter can delete it."};}
     else if(user.role!=="admin"&&ch.uploaderId!==uid)
      return{ok:false,message:"You can only delete your own uploads."};
     const pageRows=await db.select().from(s.chapterPages).where(eq(s.chapterPages.chapterId,ch.id));
     for(const r of pageRows)await ctx.blobs.delete(r.blobKey).catch(()=>undefined);
     await db.delete(s.chapterPages).where(eq(s.chapterPages.chapterId,ch.id));
     await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.chapterId,ch.id));
     await db.delete(s.comments).where(eq(s.comments.chapterId,ch.id));
     await db.delete(s.likedChapters).where(eq(s.likedChapters.chapterId,ch.id));
     await db.delete(s.chapterReads).where(eq(s.chapterReads.chapterId,ch.id));
     await db.delete(s.history).where(eq(s.history.chapterId,ch.id));
     await db.delete(s.chapters).where(eq(s.chapters.id,ch.id));
     message=ch.status==="published"?"Chapter deleted.":"Upload deleted.";break;}
   case "deleteSeries":{const [ser]=await db.select().from(s.series).where(eq(s.series.id,p.id));
     if(!ser||!await canManageSeries(ctx,user,ser))
      return{ok:false,message:"Only an uploader-group member who manages this series, or an admin, can delete it."};
     const strong=await strongDeleteOk(ctx,user,ser.title,p);
     if(strong)return strong;
     await deleteSeriesCascade(ctx,p.id);message="Series deleted.";break;}
   case "history":{const [hch]=await db.select().from(s.chapters).where(eq(s.chapters.id,p.chapterId));
     if(!hch||hch.seriesId!==Number(p.seriesId)||!await canViewChapter(ctx,user,hch))
      return{ok:false,message:"That chapter is not available."};
     await db.delete(s.history).where(and(eq(s.history.userId,uid),eq(s.history.seriesId,p.seriesId)));await db.insert(s.history).values({userId:uid,seriesId:p.seriesId,chapterId:p.chapterId,progress:Number(p.progress)||0}).onConflictDoNothing();await addExp(ctx,uid,2);
     if((Number(p.progress)||0)>=90){const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,p.chapterId));
      if(ch){const [done]=await db.select().from(s.chapterReads)
        .where(and(eq(s.chapterReads.userId,uid),eq(s.chapterReads.chapterId,ch.id)));
       if(!done)await db.insert(s.chapterReads).values({userId:uid,chapterId:ch.id}).onConflictDoNothing();}}
     message="Progress saved.";break;}
   case "notifRead":{if(p.id)await db.update(s.notifications).set({isRead:1}).where(and(eq(s.notifications.id,p.id),eq(s.notifications.userId,uid)));else await db.update(s.notifications).set({isRead:1}).where(eq(s.notifications.userId,uid));message="Notifications updated.";break;}
   case "joinGroup":{const [ex]=await db.select().from(s.groupMembers).where(and(eq(s.groupMembers.groupId,p.id),eq(s.groupMembers.userId,uid)));const [g]=await db.select().from(s.groups).where(eq(s.groups.id,p.id));
     if(!g)return{ok:false,message:"That group no longer exists."};
     if(ex){await db.delete(s.groupMembers).where(eq(s.groupMembers.id,ex.id));await db.update(s.groups).set({members:Math.max(0,g.members-1)}).where(eq(s.groups.id,p.id));message="Left "+g.name+".";}
     else if(UPLOAD_GROUP_TYPES.includes(g.type)&&g.ownerId!==uid&&user.role!=="admin"){
      return{ok:false,message:g.name+" is a scanlator/uploader group, so membership is invite-only. Follow it for releases, ask its leader for an invite, or start your own uploader group from Upload."};}
     else if(await groupCountOf(ctx,uid)>=site.groupCapPerUser){
      return{ok:false,message:"You are already in "+site.groupCapPerUser+" groups, the maximum. Leave one before joining another."};}
     else{await db.insert(s.groupMembers).values({groupId:p.id,userId:uid,role:g.ownerId===uid?"Leader":"Member",joinedAt:new Date()});await db.update(s.groups).set({members:g.members+1}).where(eq(s.groups.id,p.id));await addExp(ctx,uid,5);
      if(g.ownerId&&g.ownerId!==uid)await notify(ctx,g.ownerId,displayName(user)+" joined your group "+g.name+".","Group Joins",false,"suica://group/"+g.id);
      message="Joined "+g.name+".";}break;}
   case "followGroup":{const [g]=await db.select().from(s.groups).where(eq(s.groups.id,p.id));
     if(!g)return{ok:false,message:"That group no longer exists."};
     const [ex]=await db.select().from(s.groupFollows).where(and(eq(s.groupFollows.groupId,p.id),eq(s.groupFollows.userId,uid)));
     if(ex){await db.delete(s.groupFollows).where(eq(s.groupFollows.id,ex.id));await db.update(s.groups).set({followers:Math.max(0,g.followers-1)}).where(eq(s.groups.id,p.id));message="Unfollowed "+g.name+".";}
     else{await db.insert(s.groupFollows).values({groupId:p.id,userId:uid}).onConflictDoNothing();await db.update(s.groups).set({followers:g.followers+1}).where(eq(s.groups.id,p.id));message="Following "+g.name+".";}break;}
   case "createGroup":{if(!site.groupCreationEnabled&&user.role!=="admin")
     return{ok:false,message:"Group creation is off for now. You can still join and follow existing groups."};
     const name=String(p.name||"").trim().slice(0,80);
     if(!name)return{ok:false,message:"Give your group a name first."};
     if(await groupCountOf(ctx,uid)>=site.groupCapPerUser)
      return{ok:false,message:"You are already in "+site.groupCapPerUser+" groups, the maximum. Leave one before creating another."};
     const nameClash=(await db.select().from(s.groups)
      .where(sql`lower(${s.groups.name})=${name.toLowerCase()}`))[0];
     if(nameClash)
      return{ok:false,message:"A group with that name already exists. Choose another name."};
     const type=["Scanlator","Uploader","Friends"].includes(String(p.type))?String(p.type):"Friends";
     if(UPLOAD_GROUP_TYPES.includes(type)&&user.role!=="admin")
      return{ok:false,message:"Uploader and scanlator groups need admin approval. Use Upload → Start an uploader group."};
     const rawLink=String(p.link||"").trim().slice(0,300);
     const link=/^https:\/\/[^\s]+\.[^\s]+$/.test(rawLink)?rawLink:"";
     if(rawLink&&!link)return{ok:false,message:"External link must be a full https:// URL."};
     const [g]=await withPublicId(publicId=>db.insert(s.groups).values({publicId,name,description:String(p.description||"").slice(0,300),hue:Number(p.hue)||212,members:1,type,tag:String(p.tag||"").trim().slice(0,24),followers:0,link,verified:UPLOAD_GROUP_TYPES.includes(type)?1:0,translates:UPLOAD_GROUP_TYPES.includes(type)?String(p.description||"").slice(0,300):"",ownerId:uid}).returning());
     if(g)await db.insert(s.groupMembers).values({groupId:g.id,userId:uid,role:"Leader",joinedAt:new Date()});
     await addExp(ctx,uid,25);message="Group created.";break;}
   case "requestUploaderGroup":{
     if(!site.groupCreationEnabled)return{ok:false,message:"Group creation is off for now, so uploader group applications are paused too."};
     if(user.role==="admin")return{ok:false,message:"Admins can already upload and create uploader groups directly."};
     const existingGroups=await uploadGroupsForUser(ctx,user);
     if(existingGroups.length)return{ok:false,message:"You already publish under "+existingGroups[0]!.name+" (Uploader role or higher), so you can upload series and chapters."};
     if(await groupCountOf(ctx,uid)>=site.groupCapPerUser)
      return{ok:false,message:"You are already in "+site.groupCapPerUser+" groups, the maximum. Leave one before starting another."};
     const name=String(p.name||"").trim().slice(0,80);
     const link=String(p.link||"").trim().slice(0,300);
     const description=String(p.description||"").trim().slice(0,1000);
     if(name.length<2)return{ok:false,message:"Enter your group name."};
     if(description.length<8)return{ok:false,message:"Tell the admin what your group translates or uploads."};
     const [pending]=await db.select().from(s.uploaderGroupApplications)
      .where(and(eq(s.uploaderGroupApplications.userId,uid),eq(s.uploaderGroupApplications.status,"pending")));
     if(pending)return{ok:false,message:"Your uploader group application for “"+pending.name+"” is already waiting for admin approval."};
     const allGroups=await db.select().from(s.groups);
     if(allGroups.some(g=>g.name.toLowerCase()===name.toLowerCase()))
      return{ok:false,message:"A group with that name already exists. Choose another name."};
     await db.insert(s.uploaderGroupApplications).values({userId:uid,name,link,description});
     const admins=(await db.select().from(s.users)).filter(u=>u.role==="admin"&&!u.banned);
     for(const a of admins)await notify(ctx,a.id,displayName(user)+" applied to start uploader group “"+name+"”. Review it in Admin Dashboard → Uploader groups.","Group Applications");
     message="Application sent. An admin will review “"+name+"”; once approved you become its leader and can upload.";break;}
   case "requestSeries":{
     if(!site.seriesRequestsEnabled&&user.role!=="admin")
      return{ok:false,message:"Series requests are off for now."};
     const title=String(p.title||"").trim().slice(0,160);
     const type=normalizeSeriesType(p.type);
     const link=String(p.link||"").trim().slice(0,500);
     const note=String(p.note||"").trim().slice(0,1000);
     if(title.length<2)return{ok:false,message:"Search for the series title first, then send the request."};
     if(link&&!/^https:\/\/[^\s]+\.[^\s]+$/.test(link))return{ok:false,message:"The series link must be a full https:// URL, or leave it empty."};
     const allSeries=await db.select().from(s.series);
     const existing=allSeries.find(x=>x.title.toLowerCase()===title.toLowerCase()
      ||String(x.altTitles||"").split(",").some(a=>a.trim().toLowerCase()===title.toLowerCase()));
     if(existing)return{ok:false,message:"“"+existing.title+"” is already on Suica. Open it from the search results instead."};
     const mineReqs=await db.select().from(s.seriesRequests).where(eq(s.seriesRequests.userId,uid));
     if(mineReqs.some(r=>["Open","Looking into it","Queued"].includes(r.status)&&r.title.toLowerCase()===title.toLowerCase()))
      return{ok:false,message:"You already requested “"+title+"”. Its status is in Your requests below."};
     const year=p.year?Math.min(2100,Math.max(1900,Number(p.year)||0))||null:null;
     await db.insert(s.seriesRequests).values({userId:uid,title,type,link,note,status:"Open",
      altTitles:String(p.altTitles||"").slice(0,300),author:String(p.author||"").slice(0,80),
      year,genres:String(p.genres||"").slice(0,200)});
     const priority=await hasPremium(ctx,user);
     await notifyAdmins(ctx,(priority?"[Premium priority] ":"")+displayName(user)+" requested series “"+title+"” ("+type+"). Review it in Admin Dashboard → Uploader groups.","Upload Reviews");
     message="Series request sent for “"+title+"” (status: Open"+(priority?", Premium priority":"")+"). You can track it under Your requests.";break;}
   case "groupAddMember":case "groupInvite":{
     const [g]=await db.select().from(s.groups).where(eq(s.groups.id,p.groupId));
     if(!g)return{ok:false,message:"That group no longer exists."};
     const myRole=await groupRoleOf(ctx,g,user);
     if(roleRank(myRole)<3)return{ok:false,message:"Only the group leader or an administrator can invite members."};
     const username=String(p.username||"").trim().slice(0,60);
     if(!username)return{ok:false,message:"Enter the username to invite."};
     const allUsers=await db.select().from(s.users);
     const target=allUsers.find(u=>u.username.toLowerCase()===username.toLowerCase());
     if(!target||target.passHash==="seeded-no-login")return{ok:false,message:"No Suica account with that username."};
     if(target.banned)return{ok:false,message:"That account is banned, so it can't be invited."};
     if(target.id===uid)return{ok:false,message:"You are already in this group."};
     const role=GROUP_ROLES.includes(String(p.role))&&p.role!=="Leader"?String(p.role):"Member";
     if(role==="Administrator"&&myRole!=="Leader"&&user.role!=="admin")
      return{ok:false,message:"Only the group leader can invite someone as Administrator."};
     const [ex]=await db.select().from(s.groupMembers)
      .where(and(eq(s.groupMembers.groupId,g.id),eq(s.groupMembers.userId,target.id)));
     if(ex)return{ok:false,message:displayName(target)+" is already a member of "+g.name+"."};
     if(await getPref(ctx,target.id,"allowGroupInvites")==="0")
      return{ok:false,message:displayName(target)+" has turned off group invites (Allow group invites is off)."};
     if(await groupCountOf(ctx,target.id)>=site.groupCapPerUser)
      return{ok:false,message:displayName(target)+" is already in "+site.groupCapPerUser+" groups, the maximum."};
     const [pending]=await db.select().from(s.groupInvites)
      .where(and(eq(s.groupInvites.groupId,g.id),eq(s.groupInvites.toUserId,target.id),eq(s.groupInvites.status,"pending")));
     if(pending)return{ok:false,message:displayName(target)+" already has a pending invite to "+g.name+"."};
     await db.insert(s.groupInvites).values({groupId:g.id,fromUserId:uid,toUserId:target.id,role});
     await notify(ctx,target.id,displayName(user)+" invited you to join "+g.name+" as "+role
      +(UPLOAD_GROUP_TYPES.includes(g.type)&&roleRank(role)>=2?". Accepting lets you upload series and chapters under this group.":".")
      +" Accept or decline it from Groups or My groups.","Group Invitations",false,"suica://group/"+g.id);
     message="Invite sent to "+displayName(target)+" ("+role+"). They join once they accept.";break;}
   case "groupInviteRespond":{
     const [inv]=await db.select().from(s.groupInvites).where(eq(s.groupInvites.id,p.id));
     if(!inv||inv.status!=="pending")return{ok:false,message:"That invite is no longer pending."};
     const [g]=await db.select().from(s.groups).where(eq(s.groups.id,inv.groupId));
     if(!g)return{ok:false,message:"That group no longer exists."};
     if(p.accept){
      if(inv.toUserId!==uid)return{ok:false,message:"Only the invited user can accept this invite."};
      const [ex]=await db.select().from(s.groupMembers)
       .where(and(eq(s.groupMembers.groupId,g.id),eq(s.groupMembers.userId,uid)));
      if(ex){await db.update(s.groupInvites).set({status:"accepted"}).where(eq(s.groupInvites.id,inv.id));
       message="You are already a member of "+g.name+".";break;}
      if(await groupCountOf(ctx,uid)>=site.groupCapPerUser)
       return{ok:false,message:"You are already in "+site.groupCapPerUser+" groups, the maximum. Leave one before accepting."};
      await db.insert(s.groupMembers).values({groupId:g.id,userId:uid,role:normRole(inv.role),joinedAt:new Date()});
      await db.update(s.groups).set({members:g.members+1}).where(eq(s.groups.id,g.id));
      await db.update(s.groupInvites).set({status:"accepted"}).where(eq(s.groupInvites.id,inv.id));
      await addExp(ctx,uid,5);
      if(g.ownerId&&g.ownerId!==uid)await notify(ctx,g.ownerId,displayName(user)+" accepted the invite and joined "+g.name+" as "+normRole(inv.role)+".","Group Joins",false,"suica://group/"+g.id);
      if(inv.fromUserId!==uid&&inv.fromUserId!==g.ownerId)
       await notify(ctx,inv.fromUserId,displayName(user)+" accepted your invite to "+g.name+".","Group Joins",false,"suica://group/"+g.id);
      message="Joined "+g.name+" as "+normRole(inv.role)+"."
       +(UPLOAD_GROUP_TYPES.includes(g.type)&&roleRank(inv.role)>=2?" You can now upload under this group.":"");
     }else{
      const myRole=await groupRoleOf(ctx,g,user);
      if(inv.toUserId!==uid&&inv.fromUserId!==uid&&roleRank(myRole)<3)
       return{ok:false,message:"Only the invited user or a group administrator can cancel this invite."};
      await db.update(s.groupInvites).set({status:inv.toUserId===uid?"declined":"cancelled"})
       .where(eq(s.groupInvites.id,inv.id));
      if(inv.toUserId===uid&&inv.fromUserId!==uid)
       await notify(ctx,inv.fromUserId,displayName(user)+" declined the invite to "+g.name+".","Group Invitations",false,"suica://group/"+g.id);
      message=inv.toUserId===uid?"Invite to "+g.name+" declined.":"Invite cancelled.";
     }break;}
   case "groupRemoveMember":{
     const [g]=await db.select().from(s.groups).where(eq(s.groups.id,p.groupId));
     if(!g)return{ok:false,message:"That group no longer exists."};
     const myRole=await groupRoleOf(ctx,g,user);
     if(roleRank(myRole)<3)return{ok:false,message:"Only the group leader or an administrator can kick members."};
     if(Number(p.userId)===g.ownerId)return{ok:false,message:"The group leader can't be kicked."};
     const [ex]=await db.select().from(s.groupMembers)
      .where(and(eq(s.groupMembers.groupId,g.id),eq(s.groupMembers.userId,Number(p.userId))));
     if(!ex)return{ok:false,message:"That user is not a member of this group."};
     if(roleRank(ex.role)>=roleRank(myRole)&&user.role!=="admin")
      return{ok:false,message:"You can't kick a member with an equal or higher role."};
     const [target]=await db.select().from(s.users).where(eq(s.users.id,Number(p.userId)));
     await db.delete(s.groupMembers).where(eq(s.groupMembers.id,ex.id));
     await db.update(s.groups).set({members:Math.max(0,g.members-1)}).where(eq(s.groups.id,g.id));
     if(target)await notify(ctx,target.id,"You were removed from "+g.name+".","General",false,"suica://group/"+g.id);
     message=(target?displayName(target):"Member")+" kicked from "+g.name+".";break;}
   case "groupPing":{
     const [g]=await db.select().from(s.groups).where(eq(s.groups.id,p.groupId));
     if(!g)return{ok:false,message:"That group no longer exists."};
     if(g.ownerId!==uid&&user.role!=="admin")
      return{ok:false,message:"Only the group leader can ping the whole group."};
     const body=String(p.body||"").trim().slice(0,300);
     if(!body)return{ok:false,message:"Write the ping message first."};
     const [members,followers]=await Promise.all([
      db.select().from(s.groupMembers).where(eq(s.groupMembers.groupId,g.id)),
      db.select().from(s.groupFollows).where(eq(s.groupFollows.groupId,g.id))]);
     const targets=new Set([...members.map(m=>m.userId),...followers.map(f=>f.userId)]);
     targets.delete(uid);
     for(const targetId of targets)
      await notify(ctx,targetId,"📣 "+g.name+": "+body,"Group Pings",false,"suica://group/"+g.id);
     await db.insert(s.posts).values({userId:uid,channel:"group:"+g.id,body:"📣 "+body});
     message="Ping sent to "+targets.size+" member"+(targets.size===1?"":"s")+" and follower"+(targets.size===1?"":"s")+" of "+g.name+".";break;}
   case "sourceVote":{
     const [ser]=await db.select().from(s.series).where(eq(s.series.id,p.seriesId));
     if(!ser||!await canViewSeries(ctx,user,ser))return{ok:false,message:"That series no longer exists."};
     const key=String(p.sourceKey||"").slice(0,120);
     if(!/^(group:\d+|user:\d+|official|credit:.+)$/.test(key))
      return{ok:false,message:"That translation source is not valid."};
     const [ex]=await db.select().from(s.sourceVotes)
      .where(and(eq(s.sourceVotes.userId,uid),eq(s.sourceVotes.seriesId,ser.id)));
     if(ex&&ex.sourceKey===key){
      await db.delete(s.sourceVotes).where(eq(s.sourceVotes.id,ex.id));
      message="Translation vote removed.";}
     else{
      if(ex)await db.delete(s.sourceVotes).where(eq(s.sourceVotes.id,ex.id));
      await db.insert(s.sourceVotes).values({userId:uid,seriesId:ser.id,sourceKey:key}).onConflictDoNothing();
      message="Voted for this translation source on "+ser.title+".";}
     break;}
   case "groupEmojiUpload":{const [g]=await db.select().from(s.groups).where(eq(s.groups.id,Number(p.groupId)));
     if(!g)return{ok:false,message:"That group no longer exists."};
     // Leader (group owner / Leader role) or site admin only — server-enforced.
     if(await groupRoleOf(ctx,g,user)!=="Leader")
      return{ok:false,message:"Only the group leader or an admin can upload group emojis."};
     const name=sanitizeEmojiName(String(p.name||""));
     if(!name||!/^[a-z0-9][a-z0-9_-]*$/.test(name))
      return{ok:false,message:"Give the emoji a name with letters or numbers, e.g. :wave_cat:."};
     const existing=await db.select().from(s.groupEmojis).where(eq(s.groupEmojis.groupId,g.id));
     if(existing.length>=EMOJI_MAX_PER_GROUP)
      return{ok:false,message:g.name+" already has "+EMOJI_MAX_PER_GROUP+" emojis (the limit). Delete one first."};
     if(existing.some(e=>e.name===name))
      return{ok:false,message:":"+name+": already exists in "+g.name+". Pick another name."};
     const mime=String(p.mimeType||"");const ext=AVATAR_TYPES[mime];
     if(!ext)return{ok:false,message:"Group emojis must be JPG, PNG, WebP, or GIF."};
     const data=String(p.dataBase64||"");
     if(!data||data.length>Math.ceil(EMOJI_MAX_BYTES*4/3)+8)
      return{ok:false,message:"That emoji is too large. Choose one under 2 MB."};
     let bytes:Uint8Array;try{bytes=fromBase64(data);}catch{return{ok:false,message:"We couldn't read that image. Try a different file."};}
     if(bytes.length>EMOJI_MAX_BYTES)return{ok:false,message:"That emoji is too large. Choose one under 2 MB."};
     if(sniffImage(bytes)!==mime)return{ok:false,message:"That file is not a valid "+ext.toUpperCase()+" image."};
     const size=imageSize(bytes,mime);
     if(!size||size.width<EMOJI_MIN_DIM||size.height<EMOJI_MIN_DIM)
      return{ok:false,message:"That image is too small or unreadable. Emojis need at least "+EMOJI_MIN_DIM+"×"+EMOJI_MIN_DIM+" px."};
     if(size.width>EMOJI_MAX_DIM||size.height>EMOJI_MAX_DIM)
      return{ok:false,message:"That emoji is "+size.width+"×"+size.height+" px. Emojis can be at most "+EMOJI_MAX_DIM+"×"+EMOJI_MAX_DIM+" px."};
     const animated=isAnimatedImage(bytes,mime)?1:0;
     const put=await ctx.blobs.put("group-emojis/"+g.id+"/"+crypto.randomUUID()+"."+ext,bytes,{contentType:mime});
     try{await db.insert(s.groupEmojis).values({groupId:g.id,name,blobKey:put.stored,mime,
      width:size.width,height:size.height,animated,createdBy:uid});}
     catch(e){await ctx.blobs.delete(put.stored).catch(()=>undefined);
      return{ok:false,message:":"+name+": already exists in "+g.name+". Pick another name."};}
     message="Emoji :"+name+": added to "+g.name+(animated?" (animated)":"")+". Type :"+name+": to use it."+(put.note?" "+put.note:"");break;}
   case "groupEmojiDelete":{const [e]=await db.select().from(s.groupEmojis).where(eq(s.groupEmojis.id,Number(p.id)));
     if(!e)return{ok:false,message:"That emoji no longer exists."};
     const [g]=await db.select().from(s.groups).where(eq(s.groups.id,e.groupId));
     if(!g||await groupRoleOf(ctx,g,user)!=="Leader")
      return{ok:false,message:"Only the group leader or an admin can delete group emojis."};
     await db.delete(s.groupEmojis).where(eq(s.groupEmojis.id,e.id));
     await ctx.blobs.delete(e.blobKey).catch(()=>undefined);
     message="Emoji :"+e.name+": deleted from "+g.name+".";break;}
   // Emoji custom situs: hanya admin yang upload/hapus, shortcode-nya
   // berlaku di semua composer. Validasi sama persis emoji grup.
   case "siteEmojiUpload":{
     if(user.role!=="admin")
      return{ok:false,message:"Only an admin can upload site emojis."};
     const name=sanitizeEmojiName(String(p.name||""));
     if(!name||!/^[a-z0-9][a-z0-9_-]*$/.test(name))
      return{ok:false,message:"Give the emoji a name with letters or numbers, e.g. :wave_cat:."};
     const existing=await db.select().from(s.siteEmojis);
     if(existing.length>=500)
      return{ok:false,message:"The site already has 500 emojis (the limit). Delete one first."};
     if(existing.some(e=>e.name===name))
      return{ok:false,message:":"+name+": already exists on this site. Pick another name."};
     const mime=String(p.mimeType||"");const ext=AVATAR_TYPES[mime];
     if(!ext)return{ok:false,message:"Site emojis must be JPG, PNG, WebP, or GIF."};
     const data=String(p.dataBase64||"");
     if(!data||data.length>Math.ceil(EMOJI_MAX_BYTES*4/3)+8)
      return{ok:false,message:"That emoji is too large. Choose one under 2 MB."};
     let bytes:Uint8Array;try{bytes=fromBase64(data);}catch{return{ok:false,message:"We couldn't read that image. Try a different file."};}
     if(bytes.length>EMOJI_MAX_BYTES)return{ok:false,message:"That emoji is too large. Choose one under 2 MB."};
     if(sniffImage(bytes)!==mime)return{ok:false,message:"That file is not a valid "+ext.toUpperCase()+" image."};
     const size=imageSize(bytes,mime);
     if(!size||size.width<EMOJI_MIN_DIM||size.height<EMOJI_MIN_DIM)
      return{ok:false,message:"That image is too small or unreadable. Emojis need at least "+EMOJI_MIN_DIM+"×"+EMOJI_MIN_DIM+" px."};
     if(size.width>EMOJI_MAX_DIM||size.height>EMOJI_MAX_DIM)
      return{ok:false,message:"That emoji is "+size.width+"×"+size.height+" px. Emojis can be at most "+EMOJI_MAX_DIM+"×"+EMOJI_MAX_DIM+" px."};
     const animated=isAnimatedImage(bytes,mime)?1:0;
     const put=await ctx.blobs.put("site-emojis/"+crypto.randomUUID()+"."+ext,bytes,{contentType:mime});
     try{await db.insert(s.siteEmojis).values({name,blobKey:put.stored,mime,
      width:size.width,height:size.height,animated,createdBy:uid});}
     catch(e){await ctx.blobs.delete(put.stored).catch(()=>undefined);
      return{ok:false,message:":"+name+": already exists on this site. Pick another name."};}
     message="Emoji :"+name+": added to the site"+(animated?" (animated)":"")+". Type :"+name+": to use it."+(put.note?" "+put.note:"");break;}
   case "siteEmojiDelete":{
     if(user.role!=="admin")
      return{ok:false,message:"Only an admin can delete site emojis."};
     const [e]=await db.select().from(s.siteEmojis).where(eq(s.siteEmojis.id,Number(p.id)));
     if(!e)return{ok:false,message:"That emoji no longer exists."};
     await db.delete(s.siteEmojis).where(eq(s.siteEmojis.id,e.id));
     await ctx.blobs.delete(e.blobKey).catch(()=>undefined);
     message="Emoji :"+e.name+": deleted from the site.";break;}
   // Vote poll: toggle opsi yang sama = cabut; poll pilihan tunggal
   // mencabut vote opsi lain dulu. Owner dicek ulang visibility-nya.
   case "pollVote":{
     const pollId=Number(p.pollId),optionIdx=Number(p.optionIdx);
     const [poll]=await db.select().from(s.polls).where(eq(s.polls.id,pollId));
     if(!poll)return{ok:false,message:"That poll no longer exists."};
     let optionTexts:string[]=[];
     try{const v=JSON.parse(poll.options);
      if(Array.isArray(v))optionTexts=v.map((o:unknown)=>String(o));}catch{/* opsi rusak */}
     if(!Number.isInteger(optionIdx)||optionIdx<0||optionIdx>=optionTexts.length)
      return{ok:false,message:"Pick one of the poll options."};
     if(poll.endsAt!==null&&poll.endsAt<=Date.now())
      return{ok:false,message:"This poll has ended."};
     if(!await pollOwnerVisible(ctx,user,poll.ownerType,poll.ownerId))
      return{ok:false,message:"That poll no longer exists."};
     const voteKey="pollVote:"+uid;
     if(rateExceeded(voteKey,60,10*60000))
      return{ok:false,message:"Too many votes too fast. Wait a few minutes and try again."};
     rateRecord(voteKey,10*60000);
     const mine=await db.select().from(s.pollVotes)
      .where(and(eq(s.pollVotes.pollId,poll.id),eq(s.pollVotes.userId,uid)));
     if(mine.some(v=>v.optionIdx===optionIdx)){
      await db.delete(s.pollVotes).where(and(eq(s.pollVotes.pollId,poll.id),
       eq(s.pollVotes.userId,uid),eq(s.pollVotes.optionIdx,optionIdx)));
      message="Vote removed.";}
     else{
      if(!poll.multiple)
       await db.delete(s.pollVotes).where(and(eq(s.pollVotes.pollId,poll.id),
        eq(s.pollVotes.userId,uid)));
      await db.insert(s.pollVotes).values({pollId:poll.id,userId:uid,optionIdx});
      message="Vote counted.";}
     break;}
   // Pencarian GIF lewat GIPHY dari server: kunci API tidak pernah ke
   // client, tidak di-log, dan tidak ikut di pesan error.
   case "gifSearch":{
     const key=site.giphyApiKey.trim();
     if(!key)return{ok:false,message:"GIF search is not set up yet — an admin can add a GIPHY API key in Admin settings."};
     const gifKey="gifSearch:"+uid;
     if(rateExceeded(gifKey,60,10*60000))
      return{ok:false,message:"Too many GIF searches too fast. Wait a few minutes and try again."};
     rateRecord(gifKey,10*60000);
     const query=String(p.query||"").trim().slice(0,100);
     const params=new URLSearchParams({api_key:key,limit:"24",rating:"pg-13"});
     if(query)params.set("q",query);
     let res:Response;
     try{res=await fetch("https://api.giphy.com/v1/gifs/"
       +(query?"search":"trending")+"?"+params.toString(),
       {signal:AbortSignal.timeout(8000)});}
     catch{return{ok:false,message:"Could not reach GIPHY. Check the connection and try again."};}
     if(!res.ok)
      return{ok:false,message:"GIF search failed (GIPHY returned "+res.status+"). Try again later."};
     const data=await res.json().catch(()=>null) as any;
     const rows=Array.isArray(data?.data)?data.data:[];
     const results=rows.map((g:any)=>{
      const images=g?.images||{};
      const url=images.original?.url||images.downsized?.url||"";
      const preview=images.fixed_width_small?.url
       ||images.fixed_height_small?.url||url;
      return{id:String(g?.id||""),title:String(g?.title||""),url,preview,
       width:Number(images.original?.width)||0,
       height:Number(images.original?.height)||0};})
      .filter((r:any)=>r.id&&/^https:\/\//.test(r.url));
     return{ok:true,message:"",data:JSON.stringify({results})};}
   case "groupArtUpload":case "groupArtRemove":{
     const [g]=await db.select().from(s.groups).where(eq(s.groups.id,Number(p.groupId)));
     if(!g)return{ok:false,message:"That group no longer exists."};
     if(roleRank(await groupRoleOf(ctx,g,user))<3)
      return{ok:false,message:"Only the group leader, a group administrator, or a site admin can change group art."};
     const isIcon=p.artKind!=="banner";
     const old=isIcon?g.iconBlobKey:g.bannerBlobKey;
     if(args.kind==="groupArtRemove"){
      if(old)await ctx.blobs.delete(old).catch(()=>undefined);
      await db.update(s.groups).set(isIcon?{iconBlobKey:null}:{bannerBlobKey:null}).where(eq(s.groups.id,g.id));
      message=(isIcon?"Group icon":"Group banner")+" removed from "+g.name+".";break;}
     const mime=String(p.mimeType||"");const ext=AVATAR_TYPES[mime];
     if(!ext)return{ok:false,message:"Group art must be JPG, PNG, WebP, or GIF."};
     const data=String(p.dataBase64||"");const maxBytes=4000000;
     if(!data||data.length>Math.ceil(maxBytes*4/3)+8)return{ok:false,message:"That image is too big. Pick one under 4 MB."};
     let bytes:Uint8Array;try{bytes=fromBase64(data);}catch{return{ok:false,message:"We couldn't read that image. Try a different file."};}
     if(bytes.length>maxBytes)return{ok:false,message:"That image is too big. Pick one under 4 MB."};
     if(sniffImage(bytes)!==mime)return{ok:false,message:"That file is not a valid "+ext.toUpperCase()+" image."};
     const put=await ctx.blobs.put((isIcon?"group-icons/":"group-banners/")+g.id+"/"+crypto.randomUUID()+"."+ext,bytes,{contentType:mime});
     await db.update(s.groups).set(isIcon?{iconBlobKey:put.stored}:{bannerBlobKey:put.stored}).where(eq(s.groups.id,g.id));
     if(old&&old!==put.stored)await ctx.blobs.delete(old).catch(()=>undefined);
     message=(isIcon?"Group icon":"Group banner")+" updated for "+g.name+"."+(put.note?" "+put.note:"");break;}
   // Edit metadata grup oleh leader/administrator grup (rank>=3, sama
   // groupArtUpload; admin situs = Leader). Beda dari adminAction
   // groupUpdate (admin saja, id+name/description/link): kind act ini
   // buat app/web user, field parsial, tag+translates ikut. Type,
   // verified, owner, members/followers tidak bisa diubah dari sini.
   case "groupUpdate":{
     const [g]=await db.select().from(s.groups)
      .where(eq(s.groups.id,Number(p.groupId)||Number(p.id)||0));
     if(!g)return{ok:false,message:"That group no longer exists."};
     if(roleRank(await groupRoleOf(ctx,g,user))<3)
      return{ok:false,message:"Only the group leader, a group administrator, or a site admin can edit this group."};
     const patch:any={};
     if(p.name!==undefined){
      const name=String(p.name||"").trim().slice(0,80);
      if(!name)return{ok:false,message:"Give your group a name first."};
      patch.name=name;}
     if(p.description!==undefined)
      patch.description=String(p.description||"").slice(0,300);
     if(p.tag!==undefined)patch.tag=String(p.tag||"").trim().slice(0,24);
     if(p.translates!==undefined)
      patch.translates=String(p.translates||"").slice(0,1000);
     if(p.link!==undefined){
      const rawLink=String(p.link||"").trim().slice(0,300);
      const link=/^https:\/\/[^\s]+\.[^\s]+$/.test(rawLink)?rawLink:"";
      if(rawLink&&!link)
       return{ok:false,message:"External link must be a full https:// URL."};
      patch.link=link;}
     if(Object.keys(patch).length)
      await db.update(s.groups).set(patch).where(eq(s.groups.id,g.id));
     const next={...g,...patch};
     return{ok:true,message:"Group updated.",
      data:JSON.stringify({group:{id:next.id,name:next.name,
       description:next.description,tag:next.tag,link:next.link||"",
       translates:next.translates,type:next.type}})};}
   case "groupPost":{const [g]=await db.select().from(s.groups).where(eq(s.groups.id,p.groupId));
     if(!g)return{ok:false,message:"That group no longer exists."};
     const [mem]=await db.select().from(s.groupMembers).where(and(eq(s.groupMembers.groupId,p.groupId),eq(s.groupMembers.userId,uid)));
     if(!mem&&g.ownerId!==uid&&user.role!=="admin")return{ok:false,message:"Join "+g.name+" to post in its forum."};
     const title=String(p.title||"").trim().slice(0,140);
     if(!title)return{ok:false,message:"Give your forum post a title first."};
     const category=["Discussion","Recommendations","Question","Announcement","Media","Memes","Spoilers"].includes(String(p.category))?String(p.category):"Discussion";
     const body=String(p.body||"").slice(0,4000);
     const pollParsed=parsePollInput(p.poll);
     if("error" in pollParsed)return{ok:false,message:pollParsed.error};
     const gifProblem=markdownImageProblem(site,body);
     if(gifProblem)return{ok:false,message:gifProblem};
     const [newGroupPost]=await withPublicId(publicId=>db.insert(s.groupPosts).values({publicId,groupId:p.groupId,userId:uid,category,title,body,tag:String(p.tag||"").trim().slice(0,24)}).returning());
     if(newGroupPost)await insertPoll(ctx,"groupPost",newGroupPost.id,pollParsed.poll);
     await notifyMentions(ctx,user,body,"in a group post",new Set(),
      async target=>canViewGroupContent(ctx,target,g),"suica://group/"+g.id);
     await addExp(ctx,uid,10);message="Forum post published.";break;}
   case "groupPostLike":{const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,p.id));
     if(!post)return{ok:false,message:"That forum post no longer exists."};
     const [pg]=await db.select().from(s.groups).where(eq(s.groups.id,post.groupId));
     if(!pg||!await canViewGroupContent(ctx,user,pg))return{ok:false,message:"That forum post no longer exists."};
     const on=await toggleIdPref(ctx,uid,"likedGroupPosts",p.id);let delta=on?1:-1;
     if(on&&await removeIdPref(ctx,uid,"dislikedGroupPosts",p.id))delta+=1;
     await db.update(s.groupPosts).set({likes:post.likes+delta}).where(eq(s.groupPosts.id,p.id));
     message=on?"Upvoted.":"Upvote removed.";break;}
   case "groupPostDislike":{const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,p.id));
     if(!post)return{ok:false,message:"That forum post no longer exists."};
     const [pg]=await db.select().from(s.groups).where(eq(s.groups.id,post.groupId));
     if(!pg||!await canViewGroupContent(ctx,user,pg))return{ok:false,message:"That forum post no longer exists."};
     const on=await toggleIdPref(ctx,uid,"dislikedGroupPosts",p.id);let delta=on?-1:1;
     if(on&&await removeIdPref(ctx,uid,"likedGroupPosts",p.id))delta-=1;
     await db.update(s.groupPosts).set({likes:post.likes+delta}).where(eq(s.groupPosts.id,p.id));
     message=on?"Downvoted.":"Downvote removed.";break;}
   case "groupPostView":{const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,p.id));
     const [vg]=post?await db.select().from(s.groups).where(eq(s.groups.id,post.groupId)):[undefined];
     if(post&&vg&&await canViewGroupContent(ctx,user,vg))await db.update(s.groupPosts).set({views:(post.views||0)+1}).where(eq(s.groupPosts.id,p.id));
     message="View counted.";break;}
   case "groupPostSave":{const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,p.id));
     if(!post)return{ok:false,message:"That forum post no longer exists."};
     const [pg]=await db.select().from(s.groups).where(eq(s.groups.id,post.groupId));
     if(!pg||!await canViewGroupContent(ctx,user,pg))return{ok:false,message:"That forum post no longer exists."};
     const on=await toggleIdPref(ctx,uid,"savedGroupPosts",p.id);
     message=on?"Forum post saved.":"Removed from saved posts.";break;}
   case "groupPostPin":{const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,p.id));
     if(!post)return{ok:false,message:"That forum post no longer exists."};
     const [g]=await db.select().from(s.groups).where(eq(s.groups.id,post.groupId));
     if(!g||roleRank(await groupRoleOf(ctx,g,user))<3)return{ok:false,message:"Only the group leader or an administrator can pin forum posts."};
     await db.update(s.groupPosts).set({pinned:post.pinned?0:1}).where(eq(s.groupPosts.id,p.id));
     message=post.pinned?"Post unpinned.":"Post pinned.";break;}
   case "groupPostClose":{const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,p.id));
     if(!post)return{ok:false,message:"That forum post no longer exists."};
     const [g]=await db.select().from(s.groups).where(eq(s.groups.id,post.groupId));
     if(!g||roleRank(await groupRoleOf(ctx,g,user))<3)return{ok:false,message:"Only the group leader or an administrator can close threads."};
     await db.update(s.groupPosts).set({closed:post.closed?0:1}).where(eq(s.groupPosts.id,p.id));
     message=post.closed?"Thread reopened.":"Thread closed. Members can no longer reply.";break;}
   case "groupPostTag":{const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,p.id));
     if(!post)return{ok:false,message:"That forum post no longer exists."};
     const [g]=await db.select().from(s.groups).where(eq(s.groups.id,post.groupId));
     if(!g||roleRank(await groupRoleOf(ctx,g,user))<3)return{ok:false,message:"Only the group leader or an administrator can tag threads."};
     const tag=String(p.tag||"").trim().slice(0,24);
     await db.update(s.groupPosts).set({tag}).where(eq(s.groupPosts.id,p.id));
     message=tag?"Thread tagged “"+tag+"”.":"Thread tag removed.";break;}
   case "groupPostDelete":{const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,p.id));
     if(!post)return{ok:false,message:"That forum post no longer exists."};
     const [g]=await db.select().from(s.groups).where(eq(s.groups.id,post.groupId));
     if(post.userId!==uid&&(!g||roleRank(await groupRoleOf(ctx,g,user))<3))return{ok:false,message:"Only the author, group leader, or an administrator can delete this post."};
     await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.groupPostId,p.id));
     await deletePolls(ctx,"groupPost",[post.id]);
     await db.delete(s.comments).where(eq(s.comments.groupPostId,p.id));
     await db.delete(s.groupPosts).where(eq(s.groupPosts.id,p.id));
     message="Forum post deleted.";break;}
   // Edit post forum grup: penulis, leader/administrator grup, atau
   // admin situs (sama groupPostDelete). Validasi sama create
   // (groupPost): judul wajib maks 140, kategori whitelist fallback
   // Discussion, body maks 4000 + cek gambar markdown, tag maks 24.
   // Field parsial; poll/pin/closed/likes tidak disentuh.
   case "groupPostEdit":{const [post]=await db.select().from(s.groupPosts)
      .where(eq(s.groupPosts.id,Number(p.id)||0));
     if(!post)return{ok:false,message:"That forum post no longer exists."};
     const [g]=await db.select().from(s.groups).where(eq(s.groups.id,post.groupId));
     if(post.userId!==uid&&(!g||roleRank(await groupRoleOf(ctx,g,user))<3))
      return{ok:false,message:"Only the author, group leader, or an administrator can edit this post."};
     const patch:any={};
     if(p.title!==undefined){
      const title=String(p.title||"").trim().slice(0,140);
      if(!title)return{ok:false,message:"Give your forum post a title first."};
      patch.title=title;}
     if(p.category!==undefined)
      patch.category=["Discussion","Recommendations","Question","Announcement","Media","Memes","Spoilers"].includes(String(p.category))?String(p.category):"Discussion";
     if(p.body!==undefined){
      const body=String(p.body||"").slice(0,4000);
      const gifProblem=markdownImageProblem(site,body);
      if(gifProblem)return{ok:false,message:gifProblem};
      patch.body=body;}
     if(p.tag!==undefined)patch.tag=String(p.tag||"").trim().slice(0,24);
     if(Object.keys(patch).length)
      await db.update(s.groupPosts).set(patch).where(eq(s.groupPosts.id,post.id));
     const next={...post,...patch};
     return{ok:true,message:"Forum post updated.",
      data:JSON.stringify({post:{id:next.id,groupId:next.groupId,
       title:next.title,body:next.body,category:next.category,
       tag:next.tag}})};}
   // ---------- Community forum (kategori tetap, Safe/18+) ----------
   case "communityPost":{
     if(!site.communityPostingEnabled&&user.role!=="admin")
      return{ok:false,message:"Community posting is off for now."};
     const category=FORUM_CATEGORIES.includes(String(p.category))?String(p.category):"General";
     const title=String(p.title||"").trim().slice(0,140);
     if(title.length<3)return{ok:false,message:"Give your post a title (at least 3 characters)."};
     // Body rich text (editor forum): HTML allowlist yang sama dengan
     // chapter novel, disanitasi server; teks polos lama tetap diterima.
     const rawBody=String(p.body||"").trim().slice(0,30000);
     const pollParsed=parsePollInput(p.poll);
     if("error" in pollParsed)return{ok:false,message:pollParsed.error};
     const gifProblem=markdownImageProblem(site,rawBody);
     if(gifProblem)return{ok:false,message:gifProblem};
     const body=isNovelHtml(rawBody)
      ?sanitizeNovelHtml(rawBody,communityHtmlOpts(site)).slice(0,20000)
      :rawBody.slice(0,8000);
     // Judul tetap wajib; body boleh kosong bila ada poll valid.
     if(!novelContentToText(body)&&!/<img[\s>]/.test(body)&&!p.imageBase64&&!pollParsed.poll)
      return{ok:false,message:"Write something for your post first."};
     const tags=cleanForumTags(p.tags).join(",");
     const adult=p.adult===true||p.adult===1||p.adult==="1";
     // Post 18+ hanya dari akun yang sudah konfirmasi umur; safeMode
     // penulis tidak menghalangi membuat, tapi bootstrap menyembunyikan
     // dari yang safeMode-nya menyala (termasuk penulis non-admin? tidak:
     // penulis selalu melihat post sendiri).
     if(adult&&user.role!=="admin"
      &&await getPref(ctx,uid,"adultOptIn")!=="1")
      return{ok:false,message:"Confirm you are 18+ (switch to 18+ mode) before posting 18+ threads."};
     const img=await storeCommunityImage(ctx,uid,p,"community-forum-images");
     if("error" in img)return{ok:false,message:img.error};
     const [newCommunityPost]=await withPublicId(publicId=>db.insert(s.communityPosts).values(
      {publicId,userId:uid,category,title,body,tags,imageBlobKey:img.key,
       adult:adult?1:0}).returning());
     if(newCommunityPost){
      await insertPoll(ctx,"communityPost",newCommunityPost.id,pollParsed.poll);
      await notifyMentions(ctx,user,body,"in a forum post",new Set(),
       async target=>canViewCommunityPost(ctx,target,newCommunityPost),
       "suica://forum/"+newCommunityPost.id);}
     await addExp(ctx,uid,10);message="Forum post published."+img.note;break;}
   // Vote forum: up (like lama) / down, saling eksklusif per user.
   // Skor tampil = likes - dislikes; toggle arah yang sama = batal.
   case "communityPostLike":case "communityPostVote":{const [cp]=await db.select().from(s.communityPosts)
      .where(eq(s.communityPosts.id,Number(p.id)));
     if(!cp||!await canViewCommunityPost(ctx,user,cp))
      return{ok:false,message:"That forum post no longer exists."};
     const dir=args.kind==="communityPostLike"||Number(p.dir)!==-1?1:-1;
     const liked=(await getPref(ctx,uid,"likedCommunityPosts")).split(",").filter(Boolean);
     const disliked=(await getPref(ctx,uid,"dislikedCommunityPosts")).split(",").filter(Boolean);
     const was=liked.includes(String(cp.id))?1:disliked.includes(String(cp.id))?-1:0;
     const next=was===dir?0:dir;
     await setPref(ctx,uid,"likedCommunityPosts",
      [...liked.filter(x=>x!==String(cp.id)),...(next===1?[String(cp.id)]:[])].join(","));
     await setPref(ctx,uid,"dislikedCommunityPosts",
      [...disliked.filter(x=>x!==String(cp.id)),...(next===-1?[String(cp.id)]:[])].join(","));
     await db.update(s.communityPosts).set({
      likes:Math.max(0,cp.likes+(next===1?1:0)-(was===1?1:0)),
      dislikes:Math.max(0,cp.dislikes+(next===-1?1:0)-(was===-1?1:0))})
      .where(eq(s.communityPosts.id,cp.id));
     message=next===1?"Upvoted.":next===-1?"Downvoted.":"Vote removed.";break;}
   // Gambar inline editor forum: upload dulu, sisipkan URL-nya ke body.
   // Gate sama dengan membuat post (posting on / email terverifikasi).
   case "communityImageUpload":{
     if(!site.communityPostingEnabled&&user.role!=="admin")
      return{ok:false,message:"Community posting is off for now."};
     if(!p.imageBase64)return{ok:false,message:"Choose an image first."};
     const img=await storeCommunityImage(ctx,uid,p,"community-forum-images");
     if("error" in img)return{ok:false,message:img.error};
     return{ok:true,message:"Image uploaded."+img.note,
      data:/^https?:\/\//.test(img.key||"")?img.key!:"/blobs/"+img.key};}
   // Follow user: tombol Follow di profil publik + popup username,
   // angka followers/following, daftar pengikut, notifikasi Social,
   // dan feed Following forum memakai relasi yang sama. Block dua
   // arah menutup follow (dan memutus relasi lama, lihat case block).
   case "followUser":{const [target]=await db.select().from(s.users)
      .where(eq(s.users.id,Number(p.id)));
     if(!target||target.banned||target.id===uid)
      return{ok:false,message:"That reader is not available."};
     const blockRows=await db.select().from(s.blocked).where(or(
      and(eq(s.blocked.userId,uid),eq(s.blocked.name,target.username)),
      and(eq(s.blocked.userId,target.id),eq(s.blocked.name,user.username))));
     if(blockRows.length)
      return{ok:false,message:"You cannot follow "+displayName(target)+"."};
     const [ex]=await db.select().from(s.userFollows).where(and(
      eq(s.userFollows.userId,uid),eq(s.userFollows.targetUserId,target.id)));
     if(ex){await db.delete(s.userFollows).where(eq(s.userFollows.id,ex.id));
      message="Unfollowed "+displayName(target)+".";}
     else{await db.insert(s.userFollows).values({userId:uid,targetUserId:target.id});
      await notify(ctx,target.id,displayName(user)+" started following you.","Social",false,"suica://profile/"+user.username);
      message="Following "+displayName(target)+".";}
     break;}
   case "communityPostSave":{const [cp]=await db.select().from(s.communityPosts)
      .where(eq(s.communityPosts.id,Number(p.id)));
     if(!cp||!await canViewCommunityPost(ctx,user,cp))
      return{ok:false,message:"That forum post no longer exists."};
     const on=await toggleIdPref(ctx,uid,"savedCommunityPosts",cp.id);
     message=on?"Post bookmarked.":"Bookmark removed.";break;}
   case "communityPostView":{const [cp]=await db.select().from(s.communityPosts)
      .where(eq(s.communityPosts.id,Number(p.id)));
     if(cp&&await canViewCommunityPost(ctx,user,cp))
      await db.update(s.communityPosts).set({views:(cp.views||0)+1})
       .where(eq(s.communityPosts.id,cp.id));
     message="View counted.";break;}
   case "communityPostDelete":{const [cp]=await db.select().from(s.communityPosts)
      .where(eq(s.communityPosts.id,Number(p.id)));
     if(!cp||(cp.userId!==uid&&user.role!=="admin"))
      return{ok:false,message:"That forum post no longer exists."};
     await deleteStoredFiles(ctx,(await db.select().from(s.comments)
      .where(eq(s.comments.communityPostId,cp.id))).map(c=>c.imageBlobKey));
     await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.communityPostId,cp.id));
     await deletePolls(ctx,"communityPost",[cp.id]);
     await db.delete(s.comments).where(eq(s.comments.communityPostId,cp.id));
     if(cp.imageBlobKey)await ctx.blobs.delete(cp.imageBlobKey).catch(()=>undefined);
     await db.delete(s.reports).where(and(eq(s.reports.targetType,"communityPost"),
      eq(s.reports.targetId,cp.id)));
     await db.delete(s.communityPosts).where(eq(s.communityPosts.id,cp.id));
     message="Forum post deleted.";break;}
   // Edit thread forum komunitas: penulis atau admin situs (sama
   // communityPostDelete). Validasi sama create (communityPost):
   // judul min 3 maks 140, kategori whitelist fallback General, body
   // rich-text disanitasi allowlist yang sama / teks polos maks 8000,
   // tags cleanForumTags maks 3. Field parsial; adult/hidden/pin/
   // closed/poll/gambar tidak disentuh (adult tidak bisa dinaikkan
   // lewat edit). Body hasil akhir tidak boleh kosong kecuali post
   // sudah punya gambar/poll (sama aturan create).
   case "communityPostEdit":{const [cp]=await db.select().from(s.communityPosts)
      .where(eq(s.communityPosts.id,Number(p.id)||0));
     if(!cp||(cp.userId!==uid&&user.role!=="admin"))
      return{ok:false,message:"That forum post no longer exists."};
     const patch:any={};
     if(p.title!==undefined){
      const title=String(p.title||"").trim().slice(0,140);
      if(title.length<3)
       return{ok:false,message:"Give your post a title (at least 3 characters)."};
      patch.title=title;}
     if(p.category!==undefined)
      patch.category=FORUM_CATEGORIES.includes(String(p.category))?String(p.category):"General";
     if(p.tags!==undefined)patch.tags=cleanForumTags(p.tags).join(",");
     if(p.body!==undefined){
      const rawBody=String(p.body||"").trim().slice(0,30000);
      const gifProblem=markdownImageProblem(site,rawBody);
      if(gifProblem)return{ok:false,message:gifProblem};
      patch.body=isNovelHtml(rawBody)
       ?sanitizeNovelHtml(rawBody,communityHtmlOpts(site)).slice(0,20000)
       :rawBody.slice(0,8000);}
     const nextBody=patch.body!==undefined?patch.body:cp.body;
     if(!novelContentToText(nextBody)&&!/<img[\s>]/.test(nextBody)
      &&!cp.imageBlobKey){
      const [poll]=await db.select().from(s.polls).where(and(
       eq(s.polls.ownerType,"communityPost"),eq(s.polls.ownerId,cp.id)));
      if(!poll)return{ok:false,message:"Write something for your post first."};}
     patch.updatedAt=new Date();
     await db.update(s.communityPosts).set(patch)
      .where(eq(s.communityPosts.id,cp.id));
     const next={...cp,...patch};
     return{ok:true,message:"Forum post updated.",
      data:JSON.stringify({post:{id:next.id,title:next.title,
       body:next.body,category:next.category,
       tags:cleanForumTags(next.tags),adult:!!next.adult}})};}
   case "communityPostPin":case "communityPostClose":{
     if(user.role!=="admin")
      return{ok:false,message:"Only an admin can pin or close forum posts."};
     const [cp]=await db.select().from(s.communityPosts)
      .where(eq(s.communityPosts.id,Number(p.id)));
     if(!cp)return{ok:false,message:"That forum post no longer exists."};
     if(args.kind==="communityPostPin"){
      await db.update(s.communityPosts).set({pinned:cp.pinned?0:1})
       .where(eq(s.communityPosts.id,cp.id));
      message=cp.pinned?"Post unpinned.":"Post pinned.";}
     else{await db.update(s.communityPosts).set({closed:cp.closed?0:1})
       .where(eq(s.communityPosts.id,cp.id));
      message=cp.closed?"Thread reopened.":"Thread closed. Readers can no longer reply.";}
     break;}
   case "groupRole":{const [g]=await db.select().from(s.groups).where(eq(s.groups.id,p.groupId));
     if(!g)return{ok:false,message:"That group no longer exists."};
     const myRole=await groupRoleOf(ctx,g,user);
     if(roleRank(myRole)<3)return{ok:false,message:"Only the group leader or an administrator can change member roles."};
     const role=GROUP_ROLES.includes(String(p.role))?String(p.role):"Member";
     if(role==="Leader")return{ok:false,message:"The Leader role belongs to the group owner and can't be assigned."};
     if(role==="Administrator"&&myRole!=="Leader"&&user.role!=="admin")
      return{ok:false,message:"Only the group leader can promote someone to Administrator."};
     if(Number(p.userId)===g.ownerId)return{ok:false,message:"The group leader's role can't be changed."};
     const [ex]=await db.select().from(s.groupMembers)
      .where(and(eq(s.groupMembers.groupId,g.id),eq(s.groupMembers.userId,Number(p.userId))));
     if(!ex)return{ok:false,message:"That user is not a member of this group."};
     if(roleRank(ex.role)>=roleRank(myRole)&&user.role!=="admin")
      return{ok:false,message:"You can't change the role of a member with an equal or higher role."};
     await db.update(s.groupMembers).set({role}).where(eq(s.groupMembers.id,ex.id));
     const [target]=await db.select().from(s.users).where(eq(s.users.id,Number(p.userId)));
     if(target&&target.id!==uid)await notify(ctx,target.id,"Your role in "+g.name+" is now "+role
      +(UPLOAD_GROUP_TYPES.includes(g.type)?roleRank(role)>=2?". You can upload series and chapters under this group.":". You can no longer upload under this group.":"."),"Group Invitations",false,"suica://group/"+g.id);
     message="Member role updated to "+role+".";break;}
   case "post":{let channel=String(p.channel||"general").slice(0,80);
     if(channel.startsWith("dm:")&&!site.dmEnabled&&user.role!=="admin")
      return{ok:false,message:"Direct messages are off for now."};
     if(!channel.startsWith("dm:")&&!channel.startsWith("group:")
      &&!site.communityPostingEnabled&&user.role!=="admin")
      return{ok:false,message:"Community posting is off for now."};
     if(channel.startsWith("dm:")){
      if(await getPref(ctx,uid,"dmAttested")!=="1")
       return{ok:false,message:"Confirm the direct-message safety notice before messaging."};
      // New ID channel, or legacy username channel from an old client
      // (sender must be one of the two names; stored ID-based either way).
      let targetId=0;const pair=parseDmChannel(channel);
      if(pair){if(!pair.includes(uid))return{ok:false,message:"That conversation is not yours."};
       targetId=pair[0]===uid?pair[1]!:pair[0]!;}
      else{const parts=channel.slice(3).split(":");
       if(parts.length!==2||!parts.some(n=>n.toLowerCase()===user.username.toLowerCase()))
        return{ok:false,message:"That conversation is not yours."};
       const other=parts.find(n=>n.toLowerCase()!==user.username.toLowerCase())||"";
       const [tgt]=await db.select().from(s.users).where(eq(s.users.username,other));
       if(!tgt)return{ok:false,message:"That reader no longer exists."};
       targetId=tgt.id;channel=dmChannel(uid,targetId);}
      const [target]=await db.select().from(s.users).where(eq(s.users.id,targetId));
      if(!target||target.banned||target.id===uid)return{ok:false,message:"That reader is not available."};
      const blocks=await db.select().from(s.blocked)
       .where(or(eq(s.blocked.userId,uid),eq(s.blocked.userId,target.id)));
      if(blocks.some(b=>(b.userId===uid&&b.name.toLowerCase()===target.username.toLowerCase())
        ||(b.userId===target.id&&b.name.toLowerCase()===user.username.toLowerCase())))
       return{ok:false,message:"Direct messages are unavailable between you and "+displayName(target)+"."};}
     else if(channel.startsWith("wall:")){
      if(channel!=="wall:"+user.username)
       return{ok:false,message:"You can only post on your own wall."};}
     else if(!channel.startsWith("group:")&&!COMMUNITY_CHANNELS.includes(channel))
      return{ok:false,message:"That channel does not exist."};
     if(channel==="announcements"&&user.role!=="admin")
      return{ok:false,message:"Only admins can post in Announcements."};
     if(channel.startsWith("group:")){
      const gid=Number(channel.slice(6));
      const [g]=await db.select().from(s.groups).where(eq(s.groups.id,gid));
      if(!g)return{ok:false,message:"That group no longer exists."};
      const [mem]=await db.select().from(s.groupMembers).where(and(eq(s.groupMembers.groupId,gid),eq(s.groupMembers.userId,uid)));
      if(!mem&&g.ownerId!==uid&&user.role!=="admin")return{ok:false,message:"Join "+g.name+" to chat with its members."};
      if(user.role!=="admin"){
       const rep=(await loadBadgeData(ctx,[user],new Set())).get(uid)?.stats.reputation||0;
       if(rep<=site.groupChatReputationGate)return{ok:false,message:"You need more than "+site.groupChatReputationGate+" reputation to chat here."};}}
     const body=String(p.body||"").trim().slice(0,1000);
     const pollParsed=parsePollInput(p.poll);
     if("error" in pollParsed)return{ok:false,message:pollParsed.error};
     const gifProblem=markdownImageProblem(site,body);
     if(gifProblem)return{ok:false,message:gifProblem};
     if(!body&&!p.imageBase64&&!pollParsed.poll)return{ok:false,message:"Write a message first."};
     // Reply-to harus pesan di channel yang sama persis (bukan DM/grup lain).
     let parentId:number|null=null;
     const notified=new Set<number>();
     if(p.parentId){const [parent]=await db.select().from(s.posts)
       .where(eq(s.posts.id,Number(p.parentId)));
      if(!parent||parent.channel!==channel||parent.hidden)
       return{ok:false,message:"That message no longer exists in this room."};
      parentId=parent.id;
      if(parent.userId!==uid){await notify(ctx,parent.userId,
       displayName(user)+" replied to your message in #"+channel+".","Social",false,
       channel.startsWith("dm:")?"suica://dm/"+uid
        :channel.startsWith("group:")?"suica://group/"+channel.slice(6)
        :channel.startsWith("wall:")?"suica://profile/"+channel.slice(5):"");
       notified.add(parent.userId);}}
     const img=await storeCommunityImage(ctx,uid,p,"community-chat-images");
     if("error" in img)return{ok:false,message:img.error};
     const [newPost]=await db.insert(s.posts).values({userId:uid,channel,body,parentId,
      imageBlobKey:img.key}).returning();
     if(newPost)await insertPoll(ctx,"post",newPost.id,pollParsed.poll);
     // Mention di DM tidak dinotifikasi ke pihak ketiga (privasi DM).
     if(!channel.startsWith("dm:"))
      await notifyMentions(ctx,user,body,
       channel.startsWith("group:")?"in a group chat"
        :channel.startsWith("wall:")?"in a post":"in #"+channel,
       notified,async target=>{
        if(!channel.startsWith("group:"))return true;
        const [mg]=await db.select().from(s.groups)
         .where(eq(s.groups.id,Number(channel.slice(6))));
        return !!mg&&await canViewGroupContent(ctx,target,mg);},
       channel.startsWith("group:")?"suica://group/"+channel.slice(6)
        :channel.startsWith("wall:")?"suica://profile/"+channel.slice(5):"");
     await addExp(ctx,uid,8);
     message="Posted."+img.note;break;}
   case "postReact":{const [x]=await db.select().from(s.posts).where(eq(s.posts.id,Number(p.id)));
     if(!x||(x.hidden&&user.role!=="admin"&&x.userId!==uid))
      return{ok:false,message:"That message no longer exists."};
     const emoji=String(p.emoji||"");
     if(!REACTION_EMOJIS.includes(emoji))
      return{ok:false,message:"That reaction is not available."};
     if(x.channel.startsWith("dm:")){const pair=parseDmChannel(x.channel);
      if(!pair||!pair.includes(uid))return{ok:false,message:"That message no longer exists."};}
     else if(x.channel.startsWith("group:")){
      const [rg]=await db.select().from(s.groups).where(eq(s.groups.id,Number(x.channel.slice(6))));
      if(!rg||!await canViewGroupContent(ctx,user,rg))
       return{ok:false,message:"That message no longer exists."};}
     else if(x.channel.startsWith("wall:")||!COMMUNITY_CHANNELS.includes(x.channel))
      return{ok:false,message:"Reactions are only for community chat rooms."};
     const reactions=parseReactions(x.reactions);
     const ids=reactions[emoji]||[];const on=!ids.includes(uid);
     const next=on?[...ids,uid]:ids.filter(i=>i!==uid);
     if(next.length)reactions[emoji]=next;else delete reactions[emoji];
     await db.update(s.posts).set({reactions:JSON.stringify(reactions)})
      .where(eq(s.posts.id,x.id));
     message=on?"Reaction added.":"Reaction removed.";break;}
   case "postDeleteOwn":{const [x]=await db.select().from(s.posts).where(eq(s.posts.id,Number(p.id)));
     if(!x||(x.userId!==uid&&user.role!=="admin"))
      return{ok:false,message:"That message no longer exists."};
     if(x.imageBlobKey)await ctx.blobs.delete(x.imageBlobKey).catch(()=>undefined);
     await deletePolls(ctx,"post",[x.id]);
     await db.delete(s.posts).where(eq(s.posts.id,x.id));
     message="Message deleted.";break;}
   case "postPin":{const [x]=await db.select().from(s.posts).where(eq(s.posts.id,Number(p.id)));
     if(!x||!COMMUNITY_CHANNELS.includes(x.channel))
      return{ok:false,message:"That message no longer exists in this room."};
     if(user.role!=="admin")
      return{ok:false,message:"Only an admin can pin chat messages."};
     await db.update(s.posts).set({pinned:x.pinned?0:1}).where(eq(s.posts.id,x.id));
     message=x.pinned?"Message unpinned.":"Message pinned.";break;}
   // Mute chat per akun/channel: pref web yang sama
   // (commMutedRooms, koma channel) — tanpa migrasi, web+app sinkron.
   // Channel yang boleh: room komunitas, chat grup yang kontennya
   // terlihat user ini, DM sendiri. Wall/unknown ditolak.
   case "chatMute":{
     const channel=String(p.channel||"").trim().slice(0,80);
     const muted=p.muted===true||p.muted===1||p.muted==="1"?true
      :p.muted===false||p.muted===0||p.muted==="0"?false:null;
     if(muted===null)
      return{ok:false,message:"Say whether to mute or unmute this channel."};
     if(channel.startsWith("dm:")){
      const pair=parseDmChannel(channel);
      if(!pair||!pair.includes(uid))
       return{ok:false,message:"That conversation is not yours."};}
     else if(channel.startsWith("group:")){
      const [g]=await db.select().from(s.groups)
       .where(eq(s.groups.id,Number(channel.slice(6))||0));
      if(!g||!await canViewGroupContent(ctx,user,g))
       return{ok:false,message:"That channel does not exist."};}
     else if(!COMMUNITY_CHANNELS.includes(channel))
      return{ok:false,message:"That channel does not exist."};
     const valid=(c:string)=>COMMUNITY_CHANNELS.includes(c)
      ||/^group:\d+$/.test(c)||!!parseDmChannel(c);
     const cur=(await getPref(ctx,uid,"commMutedRooms")).split(",")
      .map(x=>x.trim()).filter(x=>x&&valid(x));
     const next=(muted?[...new Set([...cur,channel])]
      :cur.filter(x=>x!==channel)).slice(0,100);
     await setPref(ctx,uid,"commMutedRooms",next.join(","));
     return{ok:true,message:muted?"Channel muted.":"Channel unmuted.",
      data:JSON.stringify({channel,muted,mutedChannels:next})};}
   // DM requests persis web: request = DM masuk dari user yang
   // username-nya belum ada di pref dmAccepted dan tidak diblokir.
   // Accept menambah username ke dmAccepted; decline di web adalah
   // Block (memutus follow dua arah), jadi accept:false = block —
   // bukan folder declined baru. Hanya untuk request yang benar ada.
   case "dmRequestRespond":{
     const [target]=await db.select().from(s.users)
      .where(eq(s.users.id,Number(p.userId)||0));
     if(!target||target.banned||target.id===uid)
      return{ok:false,message:"That reader is not available."};
     const accept=p.accept===true||p.accept===1||p.accept==="1";
     const accepted=(await getPref(ctx,uid,"dmAccepted")).split(",")
      .map(x=>x.trim()).filter(Boolean);
     const [incoming]=await db.select().from(s.posts).where(and(
      eq(s.posts.channel,dmChannel(uid,target.id)),
      eq(s.posts.userId,target.id))).limit(1);
     if(!incoming||accepted.includes(target.username))
      return{ok:false,message:"No message request from "+displayName(target)+"."};
     if(accept){
      const next=[...new Set([...accepted,target.username])].slice(0,500);
      await setPref(ctx,uid,"dmAccepted",next.join(","));
      return{ok:true,message:"Message request accepted.",
       data:JSON.stringify({userId:target.id,accepted:true,blocked:false})};}
     const [exBlock]=await db.select().from(s.blocked).where(and(
      eq(s.blocked.userId,uid),eq(s.blocked.name,target.username)));
     if(!exBlock)await db.insert(s.blocked)
      .values({userId:uid,name:target.username});
     await db.delete(s.userFollows).where(or(
      and(eq(s.userFollows.userId,uid),
       eq(s.userFollows.targetUserId,target.id)),
      and(eq(s.userFollows.userId,target.id),
       eq(s.userFollows.targetUserId,uid))));
     return{ok:true,message:"Blocked "+target.username+".",
      data:JSON.stringify({userId:target.id,accepted:false,blocked:true})};}
   // Upvote/downvote post (wall/chat): likes lama = skor net, toggle
   // per akun lewat pref likedPosts/dislikedPosts (dulu likePost +1
   // tanpa batas/toggle). DM privat tidak bisa divote.
   case "likePost":case "dislikePost":{const [x]=await db.select().from(s.posts).where(eq(s.posts.id,p.id));
     if(!x||(x.hidden&&user.role!=="admin"&&x.userId!==uid))return{ok:false,message:"That post no longer exists."};
     if(x.channel.startsWith("dm:"))return{ok:false,message:"That post no longer exists."};
     if(x.channel.startsWith("group:")){
      const [lg]=await db.select().from(s.groups).where(eq(s.groups.id,Number(x.channel.slice(6))));
      if(!lg||!await canViewGroupContent(ctx,user,lg))return{ok:false,message:"That post no longer exists."};}
     const up=args.kind==="likePost";
     const on=await toggleIdPref(ctx,uid,up?"likedPosts":"dislikedPosts",x.id);
     let delta=up?(on?1:-1):(on?-1:1);
     if(on&&await removeIdPref(ctx,uid,up?"dislikedPosts":"likedPosts",x.id))
      delta+=up?1:-1;
     await db.update(s.posts).set({likes:x.likes+delta}).where(eq(s.posts.id,x.id));
     message=on?(up?"Upvoted.":"Downvoted."):(up?"Upvote removed.":"Downvote removed.");break;}
   case "likeChapter":{const [lch]=await db.select().from(s.chapters).where(eq(s.chapters.id,p.id));
     if(!lch||!await canViewChapter(ctx,user,lch))return{ok:false,message:"That chapter is not available."};
     const [ex]=await db.select().from(s.likedChapters).where(and(eq(s.likedChapters.userId,uid),eq(s.likedChapters.chapterId,p.id)));if(ex){await db.delete(s.likedChapters).where(eq(s.likedChapters.id,ex.id));message="Chapter unliked.";}else{await db.insert(s.likedChapters).values({userId:uid,chapterId:p.id}).onConflictDoNothing();message="Chapter liked.";}break;}
   case "favChar":{const [fchar]=await db.select().from(s.characters).where(eq(s.characters.id,p.id));
     const [fser]=fchar?await db.select().from(s.series).where(eq(s.series.id,fchar.seriesId)):[undefined];
     if(!fchar||!fser||!await canViewSeries(ctx,user,fser))return{ok:false,message:"That character is not available."};
     const [ex]=await db.select().from(s.favChars).where(and(eq(s.favChars.userId,uid),eq(s.favChars.characterId,p.id)));if(ex){await db.delete(s.favChars).where(eq(s.favChars.id,ex.id));message="Removed from favorite characters.";}else{await db.insert(s.favChars).values({userId:uid,characterId:p.id}).onConflictDoNothing();message="Added to favorite characters.";}break;}
   case "adultOptIn":{if(p.confirm!==true)return{ok:false,message:"Confirm you are at least 18 years old first."};
     await setPref(ctx,uid,"adultOptIn","1");await setPref(ctx,uid,"safeMode","0");
     message="18+ mode on — only 18+ series are shown.";break;}
   case "dmAttest":{if(p.confirm!==true)return{ok:false,message:"Confirm the direct-message safety notice first."};
     await setPref(ctx,uid,"dmAttested","1");message="Direct messages unlocked.";break;}
   case "pref":{const key=String(p.key||"").slice(0,60);
     if(["apiKey","apiKeyHash","mobileTokens","apiKeyPrefix","apiKeyCreated","apiKeyLastUsed","twoFactor","passkey","premium","emailVerified","verifyCode","verifyCodeExp","verifyAttempts","verifyTokenHash","verifyTokenExp","resetCode","resetCodeExp","resetAttempts","resetTokenHash","resetTokenExp","adultOptIn","dmAttested","integrations","passwordPreVerify","pushTokens"].includes(key))return{ok:false,message:"That setting is managed by its own secure flow."};
     let value=String(p.value??"");
     if(JSON_PREF_KEYS.has(key)){
      if(value.length>6000)return{ok:false,message:"That preference is too large to save."};
      if(value){try{JSON.parse(value);}catch{return{ok:false,message:"That preference could not be saved."};}}}
     else value=value.slice(0,500);
     // Bahasa UI hanya "id" atau "en" (default klien: Indonesia).
     if(key==="language"&&!["id","en"].includes(value))return{ok:false,message:"Language must be id or en."};
     if(key==="theme"&&!SITE_THEME_NAMES.includes(value))
      return{ok:false,message:"That theme does not exist."};
     if(key==="showNameBadges"&&!["0","1"].includes(value))
      return{ok:false,message:"That setting only accepts on or off."};
     // Badge terkunci tidak bisa diaktifkan: nama harus dikenal,
     // sudah earned dari statistik asli, dan dalam slot (gratis 2/Premium 5).
     if(key==="equippedBadges"){
      const premiumIds=await premiumUserIds(ctx);
      const stats=(await loadBadgeData(ctx,[user],premiumIds,site.premiumEnabled)).get(uid)?.stats;
      const checked=validateEquippedBadges(value,stats,await hasPremium(ctx,user));
      if(!checked.ok)return{ok:false,message:checked.message};
      value=checked.badges.join(",");}
     if(key==="reader"&&value){
      let r:any;try{r=JSON.parse(value);}catch{return{ok:false,message:"That preference could not be saved."};}
      if((PREMIUM_NOVEL_THEMES.includes(r?.novelTheme)||PREMIUM_NOVEL_FONTS.includes(r?.novelFont))
       &&!await hasPremium(ctx,user))
       return{ok:false,message:"That reader theme/font is Premium-only. "+PREMIUM_ONLY_MSG};}
     await setPref(ctx,uid,key,value);message="Saved.";break;}
   // Moment dari reader: halaman komik (pageIndex), kutipan novel
   // (quote), catatan pembaca, dan tanda spoiler. Visibilitas series/
   // chapter dicek ulang di server (termasuk gerbang Safe/18+), jadi
   // moment 18+ tidak bisa dibuat/dilihat akun yang belum opt-in.
   case "moment":{
     const [mser]=await db.select().from(s.series).where(eq(s.series.id,p.seriesId));
     if(!mser||!await canViewSeries(ctx,user,mser))return{ok:false,message:"That series is not available."};
     let mch:typeof s.chapters.$inferSelect|undefined;
     if(p.chapterId){[mch]=await db.select().from(s.chapters).where(eq(s.chapters.id,p.chapterId));
      if(!mch||mch.seriesId!==mser.id||!await canViewChapter(ctx,user,mch))
       return{ok:false,message:"That chapter is not available."};}
     // Halaman yang ditangkap harus halaman chapter itu sendiri.
     let pageIndex:number|null=null;
     if(p.pageIndex!==undefined&&p.pageIndex!==null){
      if(!mch||!Number.isInteger(p.pageIndex)||p.pageIndex<0||p.pageIndex>=Math.max(1,mch.pages))
       return{ok:false,message:"That page is not part of this chapter."};
      pageIndex=p.pageIndex;}
     let imageBlobKey:string|null=null;let imageNote="";
     if(p.imageBase64){const mime=String(p.imageMimeType||"");const ext=AVATAR_TYPES[mime];
      if(!ext)return{ok:false,message:"Saved media images must be JPG, PNG, WebP, or GIF."};
      const data=String(p.imageBase64||"");
      if(data.length>Math.ceil(AVATAR_MAX_BYTES*4/3)+8)return{ok:false,message:"That image is too big. Pick one under 2.5 MB."};
      let bytes:Uint8Array;try{bytes=fromBase64(data);}catch{return{ok:false,message:"We couldn't read that image. Try a different file."};}
      if(bytes.length>AVATAR_MAX_BYTES)return{ok:false,message:"That image is too big. Pick one under 2.5 MB."};
      if(sniffImage(bytes)!==mime)return{ok:false,message:"That file is not a valid "+ext.toUpperCase()+" image."};
      const put=await ctx.blobs.put("moments/"+uid+"/"+crypto.randomUUID()+"."+ext,bytes,{contentType:mime});
      imageBlobKey=put.stored;if(put.note)imageNote=" "+put.note;}
     await db.insert(s.moments).values({userId:uid,seriesId:p.seriesId,chapterId:p.chapterId??null,
      note:String(p.note||"Saved moment").trim().slice(0,300)||"Saved moment",imageBlobKey,pageIndex,
      // Spoiler default menyala: panel/kutipan dari chapter mana pun
      // dianggap spoiler sampai pembaca sendiri mematikannya.
      spoiler:p.spoiler===false||p.spoiler===0?0:1,
      quote:String(p.quote||"").trim().slice(0,1000)});
     // Saved-media quota: keep the newest N moments, drop the oldest past it.
     const mineMoments=await db.select().from(s.moments).where(eq(s.moments.userId,uid)).orderBy(desc(s.moments.createdAt),desc(s.moments.id));
     const quota=savedMediaQuotaFor(site.savedMediaQuota,await hasPremium(ctx,user));
     for(const old of mineMoments.slice(quota)){
      if(old.imageBlobKey)await ctx.blobs.delete(old.imageBlobKey).catch(()=>undefined);
      await db.delete(s.moments).where(eq(s.moments.id,old.id));}
     message="Moment saved."+imageNote;break;}
   case "momentDelete":{const [m]=await db.select().from(s.moments).where(eq(s.moments.id,Number(p.id)));
     if(!m||(m.userId!==uid&&user.role!=="admin"))return{ok:false,message:"That saved moment no longer exists."};
     const mComments=await db.select().from(s.comments).where(eq(s.comments.momentId,m.id));
     await deletePolls(ctx,"comment",mComments.map(c=>c.id));
     for(const c of mComments)if(c.imageBlobKey)await ctx.blobs.delete(c.imageBlobKey).catch(()=>undefined);
     await db.delete(s.comments).where(eq(s.comments.momentId,m.id));
     if(m.imageBlobKey)await ctx.blobs.delete(m.imageBlobKey).catch(()=>undefined);
     await db.delete(s.moments).where(eq(s.moments.id,m.id));
     message="Saved moment deleted.";break;}
   // Upvote/downvote moment (sortir Top): likes lama = skor net,
   // toggle per akun lewat pref likedMoments/dislikedMoments.
   case "likeMoment":case "dislikeMoment":{const [m]=await db.select().from(s.moments).where(eq(s.moments.id,Number(p.id)));
     if(!m)return{ok:false,message:"That saved moment no longer exists."};
     const [ser]=await db.select().from(s.series).where(eq(s.series.id,m.seriesId));
     if(!ser||!await canViewSeries(ctx,user,ser))
      return{ok:false,message:"That saved moment no longer exists."};
     const up=args.kind==="likeMoment";
     const on=await toggleIdPref(ctx,uid,up?"likedMoments":"dislikedMoments",m.id);
     let delta=up?(on?1:-1):(on?-1:1);
     if(on&&await removeIdPref(ctx,uid,up?"dislikedMoments":"likedMoments",m.id))
      delta+=up?1:-1;
     await db.update(s.moments).set({likes:(m.likes||0)+delta})
      .where(eq(s.moments.id,m.id));
     message=on?(up?"Upvoted.":"Downvoted."):(up?"Upvote removed.":"Downvote removed.");break;}
   case "block":{const [ex]=await db.select().from(s.blocked).where(and(eq(s.blocked.userId,uid),eq(s.blocked.name,String(p.name))));if(ex){await db.delete(s.blocked).where(eq(s.blocked.id,ex.id));message="Unblocked "+p.name+".";}else{await db.insert(s.blocked).values({userId:uid,name:String(p.name).slice(0,60)});
     // Block memutus follow dua arah supaya feed Following dan angka
     // followers langsung bersih.
     const [blockedUser]=await db.select().from(s.users).where(eq(s.users.username,String(p.name)));
     if(blockedUser){await db.delete(s.userFollows).where(or(
      and(eq(s.userFollows.userId,uid),eq(s.userFollows.targetUserId,blockedUser.id)),
      and(eq(s.userFollows.userId,blockedUser.id),eq(s.userFollows.targetUserId,uid))));}
     message="Blocked "+p.name+".";}break;}
   case "profile":{
     const patch:{bio:string;hue:number;profileName?:string}={bio:String(p.bio??user.bio).slice(0,500),hue:Number(p.hue??user.hue)};
     if(p.profileName!==undefined){
      const profileName=cleanProfileName(p.profileName,user.username);
      if(profileName===null)return{ok:false,message:"Profile name must be 1-40 characters: letters, numbers, spaces, dot, dash, underscore, or apostrophe."};
      patch.profileName=profileName;}
     await db.update(s.users).set(patch).where(eq(s.users.id,uid));message="Profile updated.";break;}
   case "avatarUpload":{const mime=String(p.mimeType||"");const ext=AVATAR_TYPES[mime];
     if(!ext)return{ok:false,message:"Choose a JPG, PNG, WebP, or GIF image."};
     const data=String(p.dataBase64||"");
     if(!data||data.length>Math.ceil(AVATAR_MAX_BYTES*4/3)+8)return{ok:false,message:"That image is too big. Pick one under 2.5 MB."};
     let bytes:Uint8Array;try{bytes=fromBase64(data);}catch{return{ok:false,message:"We couldn't read that image. Try a different file."};}
     if(bytes.length>AVATAR_MAX_BYTES)return{ok:false,message:"That image is too big. Pick one under 2.5 MB."};
     if(sniffImage(bytes)!==mime)return{ok:false,message:"That file is not a valid "+ext.toUpperCase()+" image."};
     const put=await ctx.blobs.put("avatars/"+uid+"/"+crypto.randomUUID()+"."+ext,bytes,{contentType:mime});
     await db.update(s.users).set({avatarBlobKey:put.stored}).where(eq(s.users.id,uid));
     if(user.avatarBlobKey&&user.avatarBlobKey!==put.stored)await ctx.blobs.delete(user.avatarBlobKey).catch(()=>undefined);
     message="Avatar updated."+(put.note?" "+put.note:"");break;}
   case "avatarRemove":{if(user.avatarBlobKey)await ctx.blobs.delete(user.avatarBlobKey).catch(()=>undefined);
     await db.update(s.users).set({avatarBlobKey:null}).where(eq(s.users.id,uid));
     message="Avatar removed.";break;}
   case "profileBannerUpload":{const mime=String(p.mimeType||"");const ext=AVATAR_TYPES[mime];
     if(!ext)return{ok:false,message:"Choose a JPG, PNG, WebP, or GIF image."};
     const data=String(p.dataBase64||"");
     if(!data||data.length>Math.ceil(AVATAR_MAX_BYTES*4/3)+8)return{ok:false,message:"That image is too big. Pick one under 2.5 MB."};
     let bytes:Uint8Array;try{bytes=fromBase64(data);}catch{return{ok:false,message:"We couldn't read that image. Try a different file."};}
     if(bytes.length>AVATAR_MAX_BYTES)return{ok:false,message:"That image is too big. Pick one under 2.5 MB."};
     if(sniffImage(bytes)!==mime)return{ok:false,message:"That file is not a valid "+ext.toUpperCase()+" image."};
     const put=await ctx.blobs.put("profile-banners/"+uid+"/"+crypto.randomUUID()+"."+ext,bytes,{contentType:mime});
     await db.update(s.users).set({bannerBlobKey:put.stored}).where(eq(s.users.id,uid));
     if(user.bannerBlobKey&&user.bannerBlobKey!==put.stored)await ctx.blobs.delete(user.bannerBlobKey).catch(()=>undefined);
     message="Profile banner updated."+(put.note?" "+put.note:"");break;}
   case "profileBannerRemove":{if(user.bannerBlobKey)await ctx.blobs.delete(user.bannerBlobKey).catch(()=>undefined);
     await db.update(s.users).set({bannerBlobKey:null}).where(eq(s.users.id,uid));
     message="Profile banner removed.";break;}
   case "offlineDownload":{
     if(!await hasPremium(ctx,user))return{ok:false,message:"Offline library is Premium-only. "+PREMIUM_ONLY_MSG};
     const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,Number(p.chapterId)));
     if(!ch||!await canViewChapter(ctx,user,ch))return{ok:false,message:"That chapter is not available."};
     const [ser]=await db.select().from(s.series).where(eq(s.series.id,ch.seriesId));
     const pageRows=await db.select().from(s.chapterPages)
      .where(eq(s.chapterPages.chapterId,ch.id)).orderBy(asc(s.chapterPages.idx));
     const pageUrls:string[]=[];
     for(const r of pageRows){const url=await ctx.blobs.getUrl(r.blobKey).catch(()=>null);if(url)pageUrls.push(url);}
     return{ok:true,message:"Chapter downloaded to your offline library.",data:JSON.stringify({
      chapterId:ch.id,seriesId:ch.seriesId,seriesTitle:ser?.title||"",seriesType:ser?.type||"",
      number:ch.number,title:ch.title,pages:ch.pages,pageUrls,
      content:ser?.type==="Novel"&&isNovelHtml(ch.content)
       ?sanitizeNovelHtml(ch.content,novelHtmlOpts(site)):ch.content,
      downloadedAt:new Date().toISOString()})};}
   case "listen":{
     if(!await hasPremium(ctx,user))return{ok:false,message:"Listen mode is Premium-only. "+PREMIUM_ONLY_MSG};
     const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,Number(p.chapterId)));
     if(!ch||!await canViewChapter(ctx,user,ch))return{ok:false,message:"That chapter is not available."};
     return{ok:true,message:"Listen mode on."};}
   case "premium":case "giftPremium":{
     if(!site.premiumEnabled)return{ok:false,message:"Premium is currently disabled by the admin, so it cannot be bought, gifted, or activated right now."};
     return{ok:false,message:"Premium checkout is not available yet — no payment gateway is connected, so Premium cannot be activated or gifted here. An admin can grant Premium from the dashboard."};}
   case "verifySend":{
     const sendKey="verifySend:"+ipOf(ctx)+":"+uid;
     if(rateExceeded(sendKey,5,60*60000))
      return{ok:false,message:"Too many verification links requested. Wait an hour and try again."};
     if(!emailConfigured(site))
      return{ok:false,message:"Email is not connected yet, so a verification link cannot be sent. An admin can connect Brevo or Resend in Admin → Email. Links are never shown in notifications."};
     rateRecord(sendKey,60*60000);
     const sent=await sendVerifyEmailLink(ctx,site,user);
     if(!sent.ok)return{ok:false,message:sent.message};
     message="Verification link emailed to "+user.email+". It works once and expires in 60 minutes.";break;}
   case "notifDelete":{await db.delete(s.notifications).where(and(eq(s.notifications.id,p.id),eq(s.notifications.userId,uid)));message="Notification dismissed.";break;}
   case "changeEmail":{const reauth=await reauthOk(ctx,user,String(p.password||""));if(reauth)return reauth;
     const email=String(p.email||"").trim();if(!email.includes("@"))return{ok:false,message:"Enter a valid email address."};
     const allUsers=await db.select().from(s.users);
     if(allUsers.some(u=>u.id!==uid&&u.email.toLowerCase()===email.toLowerCase()))
      return{ok:false,message:"That email is already registered to another account."};
     try{await db.update(s.users).set({email}).where(eq(s.users.id,uid));}
     catch{return{ok:false,message:"That email is already registered to another account."};}
     await setPref(ctx,uid,"emailVerified","");
     await setPref(ctx,uid,"verifyCode","");await setPref(ctx,uid,"verifyCodeExp","");
     await setPref(ctx,uid,"verifyAttempts","");
     await setPref(ctx,uid,"verifyTokenHash","");await setPref(ctx,uid,"verifyTokenExp","");
     // Link reset ke email lama tidak boleh hidup sesudah ganti email.
     await clearResetPrefs(ctx,uid);
     message="Email updated. Verify the new address to keep developer access.";break;}
   case "changeUsername":{const reauth=await reauthOk(ctx,user,String(p.password||""));if(reauth)return reauth;
     const name=String(p.username||"").trim();if(!USERNAME_RE.test(name))return{ok:false,message:"Username must be 3-30 characters: letters, numbers, dot, dash, or underscore."};
     const all=await db.select().from(s.users);
     if(all.some(u=>u.id!==uid&&u.username.toLowerCase()===name.toLowerCase()))return{ok:false,message:"That username is taken."};
     try{await db.update(s.users).set(displayName(user)===user.username
      ?{username:name,profileName:name}:{username:name}).where(eq(s.users.id,uid));}
     catch{return{ok:false,message:"That username is taken."};}
     message="Username updated to "+name+".";break;}
   case "changePassword":{// Akun Google tanpa password: set password pertama tanpa password lama.
     {const reauth=await reauthOk(ctx,user,String(p.oldPassword||""),
       "Old password is incorrect.");if(reauth)return reauth;}
     const np=String(p.newPassword||"");const pwProblem=passwordProblem(np);
     if(pwProblem)return{ok:false,message:pwProblem};
     if(String(p.confirmPassword||"")!==np)
      return{ok:false,message:"Those passwords don't match."};
     await db.update(s.users).set({passHash:await hashPassword(np)}).where(eq(s.users.id,uid));
     // Sesi sekarang dipertahankan; sesi lain, token mobile, dan API
     // key dicabut, link reset yang beredar dimatikan.
     await revokeCredentials(ctx,uid,args.token);
     await clearResetPrefs(ctx,uid);
     message="Password changed. Other sessions were signed out.";break;}
   case "deleteAccount":{const reauth=await reauthOk(ctx,user,String(p.password||""));if(reauth)return reauth;
     await deleteStoredFiles(ctx,(await db.select().from(s.moments).where(eq(s.moments.userId,uid))).map(m=>m.imageBlobKey));
     await db.delete(s.bookmarks).where(eq(s.bookmarks.userId,uid));
     await db.delete(s.ratings).where(eq(s.ratings.userId,uid));
     await db.delete(s.notifications).where(eq(s.notifications.userId,uid));
     await db.delete(s.history).where(eq(s.history.userId,uid));
     await db.delete(s.groupMembers).where(eq(s.groupMembers.userId,uid));
     await db.delete(s.uploaderGroupApplications).where(eq(s.uploaderGroupApplications.userId,uid));
     await db.delete(s.seriesRequests).where(eq(s.seriesRequests.userId,uid));
     await db.update(s.chapters).set({uploaderId:null}).where(eq(s.chapters.uploaderId,uid));
     await db.update(s.series).set({uploaderId:null}).where(eq(s.series.uploaderId,uid));
     await db.update(s.groups).set({ownerId:null}).where(eq(s.groups.ownerId,uid));
     await db.delete(s.favChars).where(eq(s.favChars.userId,uid));
     await db.delete(s.likedChapters).where(eq(s.likedChapters.userId,uid));
     await db.delete(s.prefs).where(eq(s.prefs.userId,uid));
     await db.delete(s.moments).where(eq(s.moments.userId,uid));
     await db.delete(s.blocked).where(eq(s.blocked.userId,uid));
     await db.delete(s.pollVotes).where(eq(s.pollVotes.userId,uid));
     const myLists=await db.select().from(s.lists).where(eq(s.lists.userId,uid));
     for(const l of myLists){await db.delete(s.listItems).where(eq(s.listItems.listId,l.id));await db.delete(s.lists).where(eq(s.lists.id,l.id));}
     await db.delete(s.sessions).where(eq(s.sessions.userId,uid));
     if(user.avatarBlobKey)await ctx.blobs.delete(user.avatarBlobKey).catch(()=>undefined);
     if(user.bannerBlobKey)await ctx.blobs.delete(user.bannerBlobKey).catch(()=>undefined);
     await db.delete(s.users).where(eq(s.users.id,uid));
     message="Account deleted.";break;}
   case "deleteHistory":{await db.delete(s.history).where(and(eq(s.history.id,p.id),eq(s.history.userId,uid)));message="Removed from history.";break;}
   case "clearHistory":{await db.delete(s.history).where(eq(s.history.userId,uid));message="History cleared.";break;}
   case "unmarkChapter":{const chapterId=Number(p.chapterId)||Number(p.id)||0;
     if(!Number.isInteger(chapterId)||chapterId<=0)
      return{ok:false,message:"That chapter is not available."};
     // Unmark web selama ini cuma localStorage readChapters; act ini
     // padanan servernya buat app: hapus tanda selesai (chapter_reads)
     // + progress/history chapter itu, hanya milik sendiri. Tanpa gate
     // visibilitas: baris sendiri selalu boleh dihapus (seri jadi
     // hidden/18+ tidak mengunci unread), chapter tak dikenal pun
     // idempoten ok. History seri yang menunjuk chapter lain utuh;
     // like/bookmark/EXP tidak disentuh (poin uploader + badge
     // chaptersRead turunan chapter_reads ikut turun sendiri).
     await db.delete(s.chapterReads)
      .where(and(eq(s.chapterReads.userId,uid),eq(s.chapterReads.chapterId,chapterId)));
     await db.delete(s.history)
      .where(and(eq(s.history.userId,uid),eq(s.history.chapterId,chapterId)));
     message="Chapter marked as unread.";break;}
   case "report":{const targetType=["comment","post","series","user","communityPost","groupPost","moment"].includes(p.targetType)?p.targetType:"comment";
     if(targetType==="communityPost"){const [cp]=await db.select().from(s.communityPosts)
       .where(eq(s.communityPosts.id,Number(p.targetId)));
      if(!cp||!await canViewCommunityPost(ctx,user,cp))
       return{ok:false,message:"That forum post no longer exists."};
      if(cp.userId===uid)return{ok:false,message:"You can't report your own post."};}
     if(targetType==="groupPost"){const [gp]=await db.select().from(s.groupPosts)
       .where(eq(s.groupPosts.id,Number(p.targetId)));
      const [gg]=gp?await db.select().from(s.groups).where(eq(s.groups.id,gp.groupId)):[undefined];
      if(!gp||!gg||!await canViewGroupContent(ctx,user,gg))
       return{ok:false,message:"That forum post no longer exists."};
      if(gp.userId===uid)return{ok:false,message:"You can't report your own post."};}
     if(targetType==="moment"){const [mm]=await db.select().from(s.moments)
       .where(eq(s.moments.id,Number(p.targetId)));
      const [mser]=mm?await db.select().from(s.series).where(eq(s.series.id,mm.seriesId)):[undefined];
      const [mch]=mm?.chapterId?await db.select().from(s.chapters).where(eq(s.chapters.id,mm.chapterId)):[undefined];
      if(!mm||!mser||!await canViewSeries(ctx,user,mser)
       ||(mm.chapterId&&(!mch||!await canViewChapter(ctx,user,mch))))
       return{ok:false,message:"That moment no longer exists."};
      if(mm.userId===uid)return{ok:false,message:"You can't report your own moment."};}
     if(targetType==="comment"){const [cm]=await db.select().from(s.comments)
       .where(eq(s.comments.id,Number(p.targetId)));
      if(!cm||!await canViewComment(ctx,user,cm))
       return{ok:false,message:"That comment no longer exists."};
      if(cm.userId===uid)return{ok:false,message:"You can't report your own comment."};}
     if(targetType==="post"){const [pp]=await db.select().from(s.posts)
       .where(eq(s.posts.id,Number(p.targetId)));
      const postOk=pp&&!pp.hidden&&(pp.channel.startsWith("group:")
       ?await (async()=>{const [gg]=await db.select().from(s.groups)
          .where(eq(s.groups.id,Number(pp.channel.slice(6))));
         return !!gg&&await canViewGroupContent(ctx,user,gg);})()
       :!pp.channel.startsWith("dm:"));
      if(!postOk)return{ok:false,message:"That post no longer exists."};
      if(pp!.userId===uid)return{ok:false,message:"You can't report your own post."};}
     if(targetType==="series"){const [ss]=await db.select().from(s.series)
       .where(eq(s.series.id,Number(p.targetId)));
      if(!ss||!await canViewSeries(ctx,user,ss))
       return{ok:false,message:"That series no longer exists."};
      if(ss.uploaderId===uid)return{ok:false,message:"You can't report your own series."};}
     if(targetType==="user"){const [tu]=await db.select().from(s.users)
       .where(eq(s.users.id,Number(p.targetId)));
      if(!tu||tu.banned||tu.passHash==="seeded-no-login")
       return{ok:false,message:"That reader no longer exists."};
      if(tu.id===uid)return{ok:false,message:"You can't report yourself."};}
     const [existing]=await db.select().from(s.reports).where(and(eq(s.reports.userId,uid),eq(s.reports.targetType,targetType),eq(s.reports.targetId,Number(p.targetId)),eq(s.reports.status,"open")));
     if(existing)return{ok:false,message:"You already reported this. An admin will review it."};
     await db.insert(s.reports).values({userId:uid,targetType,targetId:Number(p.targetId),reason:String(p.reason||"").slice(0,300)}).onConflictDoNothing();
     message="Report sent. An admin will review it.";
     if(site.autoHideReportThreshold>0&&targetType!=="user"){
      const open=(await db.select().from(s.reports)
       .where(and(eq(s.reports.targetType,targetType),eq(s.reports.targetId,Number(p.targetId)),eq(s.reports.status,"open")))).length;
      if(open>=site.autoHideReportThreshold&&await hideReportedTarget(ctx,targetType,Number(p.targetId))){
       await notifyAdmins(ctx,"A reported "+targetType+" (#"+p.targetId+") was auto-hidden after "+open+" open reports. Review it in Admin Dashboard, Moderation tab.","Moderation");
       message="Report sent. This "+targetType+" reached "+site.autoHideReportThreshold+" reports and is hidden pending admin review.";}}
     break;}
   case "coverUpload":case "bannerUpload":{
     const isCover=args.kind==="coverUpload";
     const [ser]=await db.select().from(s.series).where(eq(s.series.id,p.seriesId));
     if(!ser)return{ok:false,message:"Series not found."};
     if(!await canManageSeries(ctx,user,ser))return{ok:false,message:"Only an uploader-group member who manages this series, or an admin, can change its art."};
     const mime=String(p.mimeType||"");const ext=AVATAR_TYPES[mime];
     if(!ext||mime==="image/gif")return{ok:false,message:"Choose a JPG, PNG, or WebP image."};
     const data=String(p.dataBase64||"");const maxBytes=4000000;
     if(!data||data.length>Math.ceil(maxBytes*4/3)+8)return{ok:false,message:"That image is too large after compression. Try a smaller one."};
     let bytes:Uint8Array;try{bytes=fromBase64(data);}catch{return{ok:false,message:"That image could not be read."};}
     if(bytes.length>maxBytes)return{ok:false,message:"That image is too large after compression. Try a smaller one."};
     if(sniffImage(bytes)!==mime)return{ok:false,message:"That file is not a valid image."};
     const put=await ctx.blobs.put((isCover?"covers/":"banners/")+ser.id+"/"+crypto.randomUUID()+"."+ext,bytes,{contentType:mime});
     const old=isCover?ser.coverBlobKey:ser.bannerBlobKey;
     await db.update(s.series).set(isCover?{coverBlobKey:put.stored}:{bannerBlobKey:put.stored}).where(eq(s.series.id,ser.id));
     if(old&&old!==put.stored)await ctx.blobs.delete(old).catch(()=>undefined);
     message=(isCover?"Cover":"Banner")+" updated for "+ser.title+"."+(put.note?" "+put.note:"");break;}
   case "coverRemove":case "bannerRemove":{
     const isCover=args.kind==="coverRemove";
     const [ser]=await db.select().from(s.series).where(eq(s.series.id,p.seriesId));
     if(!ser)return{ok:false,message:"Series not found."};
     if(!await canManageSeries(ctx,user,ser))return{ok:false,message:"Only an uploader-group member who manages this series, or an admin, can change its art."};
     const old=isCover?ser.coverBlobKey:ser.bannerBlobKey;
     if(old)await ctx.blobs.delete(old).catch(()=>undefined);
     await db.update(s.series).set(isCover?{coverBlobKey:null}:{bannerBlobKey:null}).where(eq(s.series.id,ser.id));
     message=(isCover?"Cover":"Banner")+" removed.";break;}
   // Edit Series (halaman /series/<publicId>/edit): field metadata yang
   // sama seperti form Edit di Admin, tapi izinnya canManageSeries
   // (admin / anggota uploader grup pengelola seri / pengupload seri).
   // Field khusus admin (approved/hidden/featured/trendingPin) tidak
   // pernah disentuh jalur ini, apa pun yang dikirim client.
   case "updateSeries":{
     const [ser]=await db.select().from(s.series).where(eq(s.series.id,Number(p.id)));
     if(!ser)return{ok:false,message:"Series not found."};
     if(!await canManageSeries(ctx,user,ser))
      return{ok:false,message:"Only an uploader-group member who manages this series, or an admin, can edit it."};
     const title=String(p.title??ser.title).trim().slice(0,120);
     if(title.length<2)return{ok:false,message:"Give the series a title first."};
     const allSeriesRows=await db.select().from(s.series);
     if(allSeriesRows.some(x=>x.id!==ser.id&&x.title.toLowerCase()===title.toLowerCase()))
      return{ok:false,message:"“"+title+"” is already on Suica. Series titles must stay unique."};
     const genres=String(p.genres??ser.genres).slice(0,300);
     const tags=String(p.tags??ser.tags).slice(0,300);
     const nextType=p.type===undefined?normalizeSeriesType(ser.type):normalizeSeriesType(p.type);
     await db.update(s.series).set({title,type:nextType,
      status:["Ongoing","Completed","Hiatus"].includes(String(p.status))?String(p.status):ser.status,
      genres,tags,altTitles:String(p.altTitles??ser.altTitles).slice(0,300),
      synopsis:String(p.synopsis??ser.synopsis).slice(0,2000),
      author:String(p.author??ser.author).slice(0,80),
      artist:nextType==="Novel"?"":String(p.artist??ser.artist).slice(0,80),
      aiAssistance:nextType==="Novel"?String(p.aiAssistance??ser.aiAssistance).slice(0,80):"",
      externalSource:p.externalSource===undefined?ser.externalSource
       :(String(p.externalSource).trim().slice(0,40)||"Manual"),
      year:p.year===undefined?ser.year:(Number(p.year)>0?Math.min(2100,Math.max(1900,Number(p.year))):0),
      adult:forcesAdult({genres,tags,adult:p.adult,contentRating:p.contentRating})?1:(p.adult===undefined?ser.adult:(p.adult?1:0)),
      contentRating:p.contentRating===undefined&&p.adult===undefined?ser.contentRating:normalizeContentRating({genres,tags,adult:p.adult,contentRating:p.contentRating}),
      demographic:p.demographic===undefined?ser.demographic:normalizeDemographic(p.demographic),
      updatedAt:new Date()}).where(eq(s.series.id,ser.id));
     message="Series updated.";break;}
   // Karakter seri dari Edit Series: tambah (tanpa characterId) atau
   // ubah nama/role/gambar karakter yang sudah ada. Nama wajib, gambar
   // opsional (base64 JPG/PNG/WebP seperti cover, maks 4 MB); kirim
   // removeImage untuk menghapus gambar tanpa menggantinya. Izin sama
   // seperti edit seri, dicek ulang di server untuk setiap aksi.
   case "seriesCharacterSave":{
     const [ser]=await db.select().from(s.series).where(eq(s.series.id,Number(p.seriesId)));
     if(!ser)return{ok:false,message:"Series not found."};
     if(!await canManageSeries(ctx,user,ser))
      return{ok:false,message:"Only an uploader-group member who manages this series, or an admin, can edit its characters."};
     const name=String(p.name||"").trim().slice(0,80);
     if(!name)return{ok:false,message:"Give the character a name first."};
     // Role karakter hanya Main/Supporting; label lama dari client
     // lama tetap diterima lalu dipetakan (Protagonist/Deuteragonist
     // jadi Main, sisanya Supporting).
     const role=normalizeCharacterRole(p.role);
     const description=p.description===undefined?undefined:String(p.description||"").trim().slice(0,1000);
     const existing=p.characterId
      ?(await db.select().from(s.characters).where(eq(s.characters.id,Number(p.characterId))))[0]
      :undefined;
     if(p.characterId&&(!existing||existing.seriesId!==ser.id))
      return{ok:false,message:"That character no longer belongs to this series. Reload Edit Series and try again."};
     const siblings=await db.select().from(s.characters).where(eq(s.characters.seriesId,ser.id));
     if(!existing&&siblings.length>=60)
      return{ok:false,message:"A series can have at most 60 characters. Remove one before adding another."};
     if(siblings.some(c=>c.id!==existing?.id&&c.name.toLowerCase()===name.toLowerCase()))
      return{ok:false,message:"“"+name+"” is already a character on this series."};
     // Gambar baru (opsional): validasi sama seperti cover seri.
     let imageBytes:Uint8Array|null=null;let imageExt="";let imageMime="";
     const imageData=String(p.imageDataBase64||"");
     if(imageData){
      const mime=String(p.imageMimeType||"");const ext=AVATAR_TYPES[mime];
      if(!ext||mime==="image/gif")return{ok:false,message:"Character image must be a JPG, PNG, or WebP image."};
      const maxBytes=4000000;
      if(imageData.length>Math.ceil(maxBytes*4/3)+8)return{ok:false,message:"That character image is too large after compression. Try a smaller one."};
      try{imageBytes=fromBase64(imageData);}catch{return{ok:false,message:"That character image could not be read. Try another file."};}
      if(imageBytes.length>maxBytes)return{ok:false,message:"That character image is too large after compression. Try a smaller one."};
      if(sniffImage(imageBytes)!==mime)return{ok:false,message:"That character file is not a valid image."};
      imageExt=ext;imageMime=mime;}
     let characterId=existing?.id??0;
     if(existing){
      await db.update(s.characters).set({name,role,description:description??existing.description??""}).where(eq(s.characters.id,existing.id));
     }else{
      const [row]=await db.insert(s.characters)
       .values({seriesId:ser.id,name,role,description:description||"",hue:[...name].reduce((a,c)=>a+c.charCodeAt(0),0)%360}).returning();
      if(!row)return{ok:false,message:"The character could not be added. Try again."};
      characterId=row.id;}
     let imageNote="";
     if(imageBytes){
      const put=await ctx.blobs.put("characters/"+ser.id+"/"+characterId+"/"+crypto.randomUUID()+"."+imageExt,
       imageBytes,{contentType:imageMime});
      if(put.note)imageNote=" "+put.note;
      const old=existing?.imageBlobKey;
      await db.update(s.characters).set({imageBlobKey:put.stored}).where(eq(s.characters.id,characterId));
      if(old&&old!==put.stored)await ctx.blobs.delete(old).catch(()=>undefined);}
     else if(p.removeImage&&existing?.imageBlobKey){
      await ctx.blobs.delete(existing.imageBlobKey).catch(()=>undefined);
      await db.update(s.characters).set({imageBlobKey:null}).where(eq(s.characters.id,characterId));}
     await db.update(s.series).set({updatedAt:new Date()}).where(eq(s.series.id,ser.id));
     return{ok:true,data:String(characterId),
      message:(existing?"Character updated: ":"Character added: ")+name+"."+imageNote};}
   // Hapus karakter seri (beserta favorit pembaca + file gambarnya).
   case "seriesCharacterDelete":{
     const [ser]=await db.select().from(s.series).where(eq(s.series.id,Number(p.seriesId)));
     if(!ser)return{ok:false,message:"Series not found."};
     if(!await canManageSeries(ctx,user,ser))
      return{ok:false,message:"Only an uploader-group member who manages this series, or an admin, can edit its characters."};
     const [ch]=await db.select().from(s.characters).where(eq(s.characters.id,Number(p.characterId)));
     if(!ch||ch.seriesId!==ser.id)
      return{ok:false,message:"That character no longer belongs to this series. Reload Edit Series and try again."};
     if(ch.imageBlobKey)await ctx.blobs.delete(ch.imageBlobKey).catch(()=>undefined);
     await db.delete(s.favChars).where(eq(s.favChars.characterId,ch.id));
     await db.delete(s.characters).where(eq(s.characters.id,ch.id));
     await db.update(s.series).set({updatedAt:new Date()}).where(eq(s.series.id,ser.id));
     message="Character removed: "+ch.name+".";break;}
   case "googleUnlink":{
     if(!user.googleSub)return{ok:false,message:"Akun ini belum tertaut ke Google."};
     if(!hasPassword(user))
      return{ok:false,message:"Atur password dulu di Pengaturan, baru tautan Google bisa dilepas. Tanpa password kamu tidak bisa masuk lagi."};
     await db.update(s.users).set({googleSub:null}).where(eq(s.users.id,uid));
     // Sesi/token yang mungkin diterbitkan lewat Google ikut dicabut;
     // sesi sekarang (yang melepas tautan) dipertahankan.
     await revokeCredentials(ctx,uid,args.token);
     message="Tautan Google dilepas. Masuk berikutnya pakai username dan password ya.";break;}
   case "totpSetup":{
     if(user.totpEnabled)return{ok:false,message:"Two-factor authentication is already on. Turn it off first to re-set it up."};
     const secret=base32Encode(crypto.getRandomValues(new Uint8Array(20)));
     await db.update(s.users).set({totpSecret:secret,totpEnabled:0}).where(eq(s.users.id,uid));await setPref(ctx,uid,"totpLastCounter","");
     const uri="otpauth://totp/"+encodeURIComponent(site.siteName+":"+user.username)+"?secret="+secret+"&issuer="+encodeURIComponent(site.siteName)+"&digits=6&period=30";
     ctx.invalidateQueries();
     return{ok:true,message:"Scan the QR code, then enter a code to confirm.",data:JSON.stringify({secret,uri})};}
   case "totpEnable":{
     const totpKey="totp:"+ipOf(ctx)+":"+uid;
     if(rateExceeded(totpKey,5,15*60000))return{ok:false,message:"Too many authenticator attempts. Wait 15 minutes and try again."};
     if(!user.totpSecret)return{ok:false,message:"Start the setup first to get a secret."};
     if(!await verifyTotp(ctx,uid,user.totpSecret,String(p.code||""))){rateRecord(totpKey,15*60000);
      return{ok:false,message:"That code does not match. Check your authenticator app and try the next code."};}
     rateClear(totpKey);
     await db.update(s.users).set({totpEnabled:1}).where(eq(s.users.id,uid));
     // Kredensial lama tidak melewati faktor kedua: cabut sesi lain,
     // token mobile, dan API key; sesi sekarang dipertahankan.
     await revokeCredentials(ctx,uid,args.token);
     await notify(ctx,uid,"Two-factor authentication was turned on for your account.","Account");
     message="Two-factor authentication is on. You will need your authenticator code at sign-in.";break;}
   case "totpDisable":{
     if(site.adminTwoFactorRequired&&user.role==="admin")
      return{ok:false,message:"Two-factor authentication is required for admins on this site, so it cannot be turned off."};
     {const reauth=await reauthOk(ctx,user,String(p.password||""));if(reauth)return reauth;}
     const totpKey="totp:"+ipOf(ctx)+":"+uid;
     if(rateExceeded(totpKey,5,15*60000))return{ok:false,message:"Too many authenticator attempts. Wait 15 minutes and try again."};
     if(user.totpEnabled&&user.totpSecret&&!await verifyTotp(ctx,uid,user.totpSecret,String(p.code||""))){
      rateRecord(totpKey,15*60000);
      return{ok:false,message:"Enter a valid authenticator code to turn 2FA off."};}
     rateClear(totpKey);
     await db.update(s.users).set({totpSecret:null,totpEnabled:0}).where(eq(s.users.id,uid));await setPref(ctx,uid,"totpLastCounter","");
     message="Two-factor authentication is off.";break;}
   case "apiKeyCreate":{
     if(!site.publicApiKeysEnabled)return{ok:false,message:"Public API keys are off for now."};
     if(await getPref(ctx,uid,"emailVerified")!=="1")return{ok:false,message:"Verify your email first (Developers page)."};
     const key="sk-suica-"+[...crypto.getRandomValues(new Uint8Array(24))].map(b=>b.toString(16).padStart(2,"0")).join("");
     await setPref(ctx,uid,"apiKeyHash",await sha256Hex(key));
     await setPref(ctx,uid,"apiKeyPrefix",key.slice(0,16)+"…");
     await setPref(ctx,uid,"apiKeyCreated",new Date().toISOString());
     await setPref(ctx,uid,"apiKeyLastUsed","");
     ctx.invalidateQueries();
     return{ok:true,message:"API key created. Copy it now — it is shown only once.",data:key};}
   case "apiKeyRevoke":{
     await setPref(ctx,uid,"apiKeyHash","");await setPref(ctx,uid,"apiKeyPrefix","");
     await setPref(ctx,uid,"apiKeyCreated","");await setPref(ctx,uid,"apiKeyLastUsed","");
     message="API key revoked. Tools using it will stop working.";break;}
   case "integrationsSave":{
     const allowed=["anilist","myanimelist","discord","twitter","github","website","kitsu","comick","mangabaka","toraka"];
     const links:Record<string,string>={};
     for(const k of allowed){const v=String((p.links||{})[k]||"").trim().slice(0,120);
      if(!v)continue;
      if(k==="website"){if(!/^https:\/\//i.test(v))return{ok:false,message:"Website must start with https://"};links[k]=v;}
      else{if(!/^[A-Za-z0-9_.-]+$/.test(v))return{ok:false,message:"Usernames can only contain letters, numbers, dots, dashes, and underscores."};links[k]=v;}}
     await setPref(ctx,uid,"integrations",JSON.stringify(links));
     message="Linked accounts saved. They show on your public profile.";break;}
   default:return{ok:false,message:"Unknown action."};
  }}catch(e){return{ok:false,message:e instanceof Error?e.message:"Something went wrong."};}
  ctx.invalidateQueries();return{ok:true,message};
 }}),
 adminData:defineAction({description:"Admin only: site statistics, settings, users, moderation queues, reports, and audit log.",request:z.object({token:z.string().max(200)}),response:z.object({ok:z.boolean(),message:z.string(),data:z.string()}),async handler(ctx,args){
  const user=await me(ctx,args.token);
  if(!user||user.role!=="admin")return{ok:false,message:"Admin access only.",data:""};
  const db=ctx.db<typeof s>();const site=await getSite(ctx);
  if(site.adminTwoFactorRequired&&!user.totpEnabled)
   return{ok:false,message:"Two-factor authentication is required for admins. Turn it on in Profile → Settings, then reopen the dashboard.",data:""};
  const [allUsers,allSeries,allChapters,allComments,allPosts,allLists,allGroups,allReports,allAudit,premiumPrefs,allGroupApps,allSeriesReqs,allFeedback]=await Promise.all([
   db.select().from(s.users),db.select().from(s.series),db.select().from(s.chapters),
   db.select().from(s.comments).orderBy(desc(s.comments.createdAt)).limit(150),
   db.select().from(s.posts).orderBy(desc(s.posts.createdAt)).limit(150),
   db.select().from(s.lists),db.select().from(s.groups),
   db.select().from(s.reports).orderBy(desc(s.reports.createdAt)).limit(200),
   db.select().from(s.auditLog).orderBy(desc(s.auditLog.createdAt)).limit(200),
   db.select().from(s.prefs).where(eq(s.prefs.key,"premium")),
   db.select().from(s.uploaderGroupApplications).orderBy(desc(s.uploaderGroupApplications.createdAt)),
   db.select().from(s.seriesRequests).orderBy(desc(s.seriesRequests.createdAt)),
   db.select().from(s.feedback).orderBy(desc(s.feedback.createdAt)).limit(200)]);
  const premiumOf=new Map(premiumPrefs.map(p=>[p.userId,p.value]));
  const [hiddenCommentRows,hiddenPostRows,allCommunityPosts,allGroupPosts,allMoments]=await Promise.all([
   db.select().from(s.comments).where(eq(s.comments.hidden,1)),
   db.select().from(s.posts).where(eq(s.posts.hidden,1)),
   db.select().from(s.communityPosts).orderBy(desc(s.communityPosts.createdAt)).limit(150),
   db.select().from(s.groupPosts).orderBy(desc(s.groupPosts.createdAt)).limit(150),
   db.select().from(s.moments).orderBy(desc(s.moments.createdAt)).limit(150)]);
  const hiddenCommentIds=new Set(hiddenCommentRows.map(c=>c.id));
  const hiddenPostIds=new Set(hiddenPostRows.map(x=>x.id));
  const nameOf=(id:number|null|undefined)=>allUsers.find(u=>u.id===id)?.username||"—";
  const displayOf=(id:number|null|undefined)=>{const u=allUsers.find(x=>x.id===id);return u?displayName(u):"—";};
  const weekAgo=Date.now()-7*DAY;
  const stats={
   users:allUsers.length,realUsers:allUsers.filter(u=>u.passHash!=="seeded-no-login").length,
   admins:allUsers.filter(u=>u.role==="admin").length,banned:allUsers.filter(u=>u.banned).length,
   premium:premiumPrefs.length,series:allSeries.length,
   pendingSeries:allSeries.filter(x=>!x.approved).length,
   chapters:allChapters.length,comments:allComments.length,posts:allPosts.length,
   lists:allLists.length,groups:allGroups.length,
   openReports:allReports.filter(r=>r.status==="open").length,
   pendingUploaderGroups:allGroupApps.filter(a=>a.status==="pending").length,
   pendingSeriesRequests:allSeriesReqs.filter(r=>["Open","Looking into it"].includes(r.status)).length,
   pendingChapterReviews:allChapters.filter(c=>c.status==="review").length,
   newFeedback:allFeedback.filter(f=>f.status==="new").length,
   totalViews:allSeries.reduce((n,x)=>n+(x.views||0),0),
   newUsers7d:allUsers.filter(u=>u.createdAt.getTime()>weekAgo).length,
   newChapters7d:allChapters.filter(c=>c.createdAt.getTime()>weekAgo).length,
   topSeries:[...allSeries].sort((a,b)=>b.views-a.views).slice(0,5).map(x=>({id:x.id,title:x.title,views:x.views,rating:x.rating})),
   byType:SERIES_TYPES.map(t=>({type:t,count:allSeries.filter(x=>normalizeSeriesType(x.type)===t).length})),
  };
  const mask=(v:string)=>({has:!!v,last4:v?v.slice(-4):""});
  const settings={...publicSite(site),adCode:site.adCode,adJsCode:site.adJsCode,
   emailProvider:site.emailProvider,emailSenderName:site.emailSenderName,emailSenderEmail:site.emailSenderEmail,
   emailApiKey:mask(site.emailApiKey),emailResendApiKey:mask(site.emailResendApiKey),siteUrl:site.siteUrl,smtpHost:site.smtpHost,smtpPort:site.smtpPort,smtpUser:site.smtpUser,smtpPass:mask(site.smtpPass),
   paymentProvider:site.paymentProvider,paymentPublicKey:site.paymentPublicKey,paymentSecretKey:mask(site.paymentSecretKey),
   storageProvider:site.storageProvider,
   storageS3Endpoint:site.storageS3Endpoint,storageS3Region:site.storageS3Region,
   storageS3Bucket:site.storageS3Bucket,storageS3AccessKey:mask(site.storageS3AccessKey),
   storageS3SecretKey:mask(site.storageS3SecretKey),
   storageS3PublicBaseUrl:site.storageS3PublicBaseUrl,storageS3PathPrefix:site.storageS3PathPrefix,
   storageBunnyZoneName:site.storageBunnyZoneName,storageBunnyZonePassword:mask(site.storageBunnyZonePassword),
   storageBunnyRegionEndpoint:site.storageBunnyRegionEndpoint,
   storageBunnyCdnHostname:site.storageBunnyCdnHostname,storageBunnyPathPrefix:site.storageBunnyPathPrefix,
   turnstileSiteKey:site.turnstileSiteKey,turnstileSecretKey:mask(site.turnstileSecretKey),
   giphyApiKey:mask(site.giphyApiKey),
   googleAuthEnabled:site.googleAuthEnabled,googleClientId:site.googleClientId,
   googleClientSecret:mask(site.googleClientSecret),
   pushEnabled:site.pushEnabled,fcmProjectId:site.fcmProjectId,
   fcmServiceAccount:mask(site.fcmServiceAccount)};
  const storageRefs=await collectStorageRefs(ctx);
  const lastTest=async(key:string)=>{try{
   const [row]=await db.select().from(s.siteSettings).where(eq(s.siteSettings.key,key));
   return row?JSON.parse(row.value):null;}catch{return null;}};
  const storage={provider:site.storageProvider,
   s3Configured:!!(site.storageS3Bucket&&site.storageS3AccessKey&&site.storageS3SecretKey&&(site.storageS3Endpoint||site.storageS3Region)),
   bunnyConfigured:!!(site.storageBunnyZoneName&&site.storageBunnyZonePassword&&site.storageBunnyCdnHostname),
   counts:storageCounts(storageRefs),
   lastTestS3:await lastTest("storageLastTestS3"),
   lastTestBunny:await lastTest("storageLastTestBunny")};
  const verifiedAdminIds=await verifiedUserIds(ctx);
  const users=allUsers.map(u=>({id:u.id,username:u.username,profileName:displayName(u),email:u.email,emailVerified:verifiedAdminIds.has(u.id),role:u.role,banned:u.banned,
   exp:u.exp,premium:premiumOf.get(u.id)||"",totpEnabled:u.totpEnabled,seeded:u.passHash==="seeded-no-login",
   trustedUploader:!!u.trustedUploader,createdAt:u.createdAt.toISOString(),
   seriesCount:allSeries.filter(x=>x.uploaderId===u.id).length,
   chapterCount:allChapters.filter(x=>x.uploaderId===u.id).length,
   commentCount:allComments.filter(c=>c.userId===u.id).length}));
  const series=allSeries.map(x=>({id:x.id,title:x.title,altTitles:x.altTitles,type:normalizeSeriesType(x.type),status:x.status,genres:x.genres,tags:x.tags,
   synopsis:x.synopsis,author:x.author,artist:x.artist,year:x.year,adult:x.adult,contentRating:x.contentRating,
   demographic:x.demographic,externalSource:x.externalSource,aiAssistance:x.aiAssistance,featured:x.featured,
   trendingPin:x.trendingPin,approved:x.approved,hidden:x.hidden,views:x.views,rating:x.rating,follows:x.follows,
   uploader:nameOf(x.uploaderId),uploaderProfileName:displayOf(x.uploaderId),groupId:x.groupId,
   group:allGroups.find(g=>g.id===x.groupId)?.name||"",
   chapterCount:allChapters.filter(c=>c.seriesId===x.id).length,
   hasCover:!!x.coverBlobKey,hasBanner:!!x.bannerBlobKey,updatedAt:x.updatedAt.toISOString()}));
  const preview=(r:typeof s.reports.$inferSelect)=>{
   if(r.targetType==="comment")return allComments.find(c=>c.id===r.targetId)?.body.slice(0,200)||"(deleted)";
   if(r.targetType==="post")return allPosts.find(p=>p.id===r.targetId)?.body.slice(0,200)||"(deleted)";
   if(r.targetType==="communityPost"){const cp=allCommunityPosts.find(x=>x.id===r.targetId);
    return cp?cp.title+" — "+cp.body.slice(0,160):"(deleted)";}
   if(r.targetType==="groupPost")return allGroupPosts.find(x=>x.id===r.targetId)?.title||"(deleted)";
   if(r.targetType==="moment")return allMoments.find(x=>x.id===r.targetId)?.note.slice(0,200)||"(deleted)";
   if(r.targetType==="series")return allSeries.find(x=>x.id===r.targetId)?.title||"(deleted)";
   if(r.targetType==="user")return nameOf(r.targetId);
   return "";};
  const reports=allReports.map(r=>({id:r.id,reporter:nameOf(r.userId),reporterProfileName:displayOf(r.userId),targetType:r.targetType,targetId:r.targetId,
   reason:r.reason,status:r.status,preview:preview(r),createdAt:r.createdAt.toISOString(),
   targetHidden:r.targetType==="comment"?hiddenCommentIds.has(r.targetId)
    :r.targetType==="post"?hiddenPostIds.has(r.targetId)
    :r.targetType==="communityPost"?!!allCommunityPosts.find(x=>x.id===r.targetId)?.hidden
    :r.targetType==="series"?!!allSeries.find(x=>x.id===r.targetId)?.hidden:false}));
  const taxonomy=(field:"genres"|"tags")=>{
   const counts=new Map<string,number>();
   for(const x of allSeries)for(const g of String(x[field]).split(",").map(v=>v.trim()).filter(Boolean))
    counts.set(g,(counts.get(g)||0)+1);
   return[...counts.entries()].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count);};
  return{ok:true,message:"",data:JSON.stringify({stats,settings,storage,users,series,reports,
   comments:allComments.map(c=>({id:c.id,username:nameOf(c.userId),profileName:displayOf(c.userId),kind:c.kind,body:c.body,likes:c.likes,score:c.likes,hidden:c.hidden,
    seriesTitle:c.seriesId?allSeries.find(x=>x.id===c.seriesId)?.title||"":"",createdAt:c.createdAt.toISOString()})),
   posts:allPosts.filter(p=>!p.channel.startsWith("dm:")).map(p=>({id:p.id,username:nameOf(p.userId),profileName:displayOf(p.userId),channel:p.channel,body:p.body,likes:p.likes,score:p.likes,hidden:p.hidden,createdAt:p.createdAt.toISOString()})),
   groups:allGroups.map(g=>({id:g.id,name:g.name,description:g.description,link:g.link||"",members:g.members,owner:nameOf(g.ownerId),ownerProfileName:displayOf(g.ownerId),type:g.type,tag:g.tag||"",verified:!!g.verified,translates:g.translates||""})),
   uploaderApplications:allGroupApps.map(a=>({id:a.id,username:nameOf(a.userId),profileName:displayOf(a.userId),name:a.name,link:a.link,description:a.description,
    status:a.status,groupId:a.groupId,group:allGroups.find(g=>g.id===a.groupId)?.name||"",
    createdAt:a.createdAt.toISOString(),reviewedAt:a.reviewedAt?a.reviewedAt.toISOString():""})),
   seriesRequests:[...allSeriesReqs].sort((a,b)=>
     Number(site.premiumEnabled&&premiumOf.has(b.userId))-Number(site.premiumEnabled&&premiumOf.has(a.userId))
     ||b.createdAt.getTime()-a.createdAt.getTime())
    .map(r=>({id:r.id,username:nameOf(r.userId),profileName:displayOf(r.userId),premium:site.premiumEnabled&&premiumOf.has(r.userId),title:r.title,type:normalizeSeriesType(r.type),link:r.link,note:r.note,
    altTitles:r.altTitles,author:r.author,year:r.year,genres:r.genres,adminNote:r.adminNote,
    status:r.status,createdAt:r.createdAt.toISOString(),reviewedAt:r.reviewedAt?r.reviewedAt.toISOString():""})),
   uploadReviews:allChapters.filter(c=>c.status==="review").map(c=>({id:c.id,seriesId:c.seriesId,
    seriesTitle:allSeries.find(x=>x.id===c.seriesId)?.title||"(deleted series)",
    seriesApproved:allSeries.find(x=>x.id===c.seriesId)?.approved??0,
    number:c.number,title:c.title,edition:c.edition,volume:c.volume,pages:c.pages,
    uploader:nameOf(c.uploaderId),uploaderProfileName:displayOf(c.uploaderId),group:allGroups.find(g=>g.id===c.groupId)?.name||"",
    scheduledAt:c.scheduledAt?c.scheduledAt.toISOString():"",
    createdAt:c.createdAt.toISOString()})),
   feedback:allFeedback.map(f=>({id:f.id,userId:f.userId,username:f.userId?nameOf(f.userId):"",name:f.name,email:f.email,
    category:f.category,message:f.message,page:f.page,status:f.status,createdAt:f.createdAt.toISOString()})),
   genres:taxonomy("genres"),tags:taxonomy("tags"),
   audit:allAudit.map(a=>({id:a.id,admin:nameOf(a.adminId),adminProfileName:displayOf(a.adminId),action:a.action,detail:a.detail,createdAt:a.createdAt.toISOString()}))})};
 }}),
 admin:defineAction({description:"Admin only: change site settings and manage series, chapters, users, moderation, groups, taxonomy, premium, and email.",request:z.object({token:z.string().max(200),kind:z.string().max(60),payload:z.string().max(2000000)}),response:ok,async handler(ctx,args){
  const user=await me(ctx,args.token);
  if(!user||user.role!=="admin")return{ok:false,message:"Admin access only. This action was rejected."};
  const db=ctx.db<typeof s>();const p=JSON.parse(args.payload||"{}");
  const siteNow=await getSite(ctx);
  if(siteNow.adminTwoFactorRequired&&!user.totpEnabled)
   return{ok:false,message:"Two-factor authentication is required for admins. Turn it on in Profile → Settings first."};
  const done=async(action:string,detail:string,message:string,data?:string)=>{
   await audit(ctx,user.id,action,detail);ctx.invalidateQueries();
   return data!==undefined?{ok:true,message,data}:{ok:true,message};};
  try{
  switch(args.kind){
   case "saveSettings":{
    const patch=p.patch||{};
    const strKeys:Record<string,number>={siteName:60,tagline:300,announcement:500,maintenanceMessage:500,
     defaultContent:10,emailProvider:20,emailSenderName:80,emailSenderEmail:160,siteUrl:300,smtpHost:160,smtpUser:160,
     paymentProvider:20,paymentPublicKey:200,seoDescription:300,seoKeywords:300,
     storageProvider:10,storageS3Endpoint:300,storageS3Region:60,storageS3Bucket:120,
     storageS3PublicBaseUrl:500,storageS3PathPrefix:120,storageBunnyZoneName:120,
     storageBunnyRegionEndpoint:300,storageBunnyCdnHostname:300,storageBunnyPathPrefix:120,
     footerText:500,rulesText:8000,defaultTheme:30,premiumPriceText:200,turnstileSiteKey:200,googleClientId:200,fcmProjectId:120,adText:300,adLink:500,
     adMode:10,adImageUrl:500,adCode:8000,adJsCode:20000,
     logoUrl:500,faviconUrl:500,footerLinks:2000,guideText:8000,premiumPerksText:2000};
    const boolKeys=["announcementOn","maintenance","registrationOpen","uploadApproval","commentsOpen",
     "dmEnabled","communityPostingEnabled","leaderboardEnabled","publicApiKeysEnabled",
     "premiumEnabled","premiumPageEnabled","adsEnabled","adsReaderEnabled","adsBelowEnabled","adJsEnabled",
     "commentImageAttachmentsEnabled","adminTwoFactorRequired",
     "scheduledReleasesEnabled","seriesRequestsEnabled","groupCreationEnabled",
     "notificationsEnabled","notifNewChaptersEnabled","notifUploadReviewsEnabled",
     "notifGroupsEnabled","notifSocialEnabled","notifAccountEnabled",
     "emailVerificationRequired","googleAuthEnabled","pushEnabled"];
    const numKeys:Record<string,[number,number,number]>={chapterMaxPages:[200,1,1000],
     chapterPageMaxMb:[4,1,25],chapterMaxTotalMb:[300,1,2000],
     newUploaderDailyCap:[5,0,100],trustedAutoApprovedChapters:[0,0,1000],
     groupCapPerUser:[50,1,500],groupChatReputationGate:[50,0,100000],
     savedMediaQuota:[2000,1,100000],commentMaxLength:[2000,50,10000],
     adReaderEveryPages:[5,1,50],adReaderEveryParagraphs:[8,1,50],
     adReaderCloseSeconds:[5,0,60],
     autoHideReportThreshold:[0,0,100],sessionLifetimeDays:[30,0,365]};
    if(patch.adminTwoFactorRequired&&!user.totpEnabled)
     return{ok:false,message:"Turn on two-factor authentication for your own account first (Profile → Settings), then require it for admins."};
    if(patch.defaultTheme!==undefined
     &&!["Classic","Midnight","Void","Graphite","Plum","Ash","Jade","Snowfall","Gingerbread"].includes(String(patch.defaultTheme)))
     return{ok:false,message:"That default theme is not available."};
    // Iklan (Admin > Ads): mode dikenal saja; link dan gambar hanya
    // https penuh atau kosong. Kode kustom disanitasi saat disimpan
    // (lihat loop strKeys) dan lagi saat dibaca.
    if(patch.adMode!==undefined&&!isAdMode(String(patch.adMode)))
     return{ok:false,message:"Ad mode must be Text, Image, Safe HTML, or JavaScript."};
    // Mode JS butuh opt-in eksplisit admin (toggle peringatan di
    // Admin > Ads). Tanpa opt-in tersimpan/baru, mode JS ditolak
    // server, bukan hanya disembunyikan client.
    if(patch.adMode==="js"&&!patch.adJsEnabled&&!siteNow.adJsEnabled)
     return{ok:false,message:"JavaScript ads need the explicit opt-in in Admin > Ads first. Read the warning, turn on the opt-in, then save."};
    for(const k of["adLink","adImageUrl"])if(patch[k]!==undefined){
     const v=String(patch[k]).trim();
     if(v&&!safeAdHttpsUrl(v))
      return{ok:false,message:"The "+(k==="adLink"?"ad link":"ad image URL")
       +" must be a full https:// URL, or empty."};}
    for(const k of["logoUrl","faviconUrl"])if(patch[k]!==undefined){
     const v=String(patch[k]).trim();
     if(v&&!/^https:\/\/[^\s]+\.[^\s]+$/.test(v))
      return{ok:false,message:"The "+(k==="logoUrl"?"logo":"favicon")+" must be a full https:// image URL, or empty."};}
    if(patch.footerLinks!==undefined){
     const lines=String(patch.footerLinks).split("\n").map(x=>x.trim()).filter(Boolean);
     if(lines.length>8)return{ok:false,message:"Footer links are limited to 8 lines (Label | https://example.com)."};
     for(const line of lines){
      const [label,url]=line.split("|").map(x=>x?.trim());
      if(!label||!url||!/^https:\/\/[^\s]+\.[^\s]+$/.test(url))
       return{ok:false,message:"Each footer link must look like: Label | https://example.com"};}}
    if(patch.siteUrl!==undefined){const v=String(patch.siteUrl).trim().replace(/\/+$/,"");
     if(v&&!/^https:\/\/[^\s/]+$/.test(v)&&!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(v))
      return{ok:false,message:"Site URL must be a full https:// address (e.g. https://suica.web.id), or empty."};}
    if(patch.turnstileSiteKey!==undefined){const v=String(patch.turnstileSiteKey).trim();
     if(v&&!/^[A-Za-z0-9_-]+$/.test(v))
      return{ok:false,message:"Turnstile site key may only contain letters, numbers, - and _."};}
    if(patch.googleClientId!==undefined){const v=String(patch.googleClientId).trim();
     if(v&&!/^[A-Za-z0-9._-]+$/.test(v))
      return{ok:false,message:"Google Client ID may only contain letters, numbers, dot, dash, and underscore."};}
    if(patch.fcmProjectId!==undefined){const v=String(patch.fcmProjectId).trim();
     if(v&&!/^[a-z0-9][a-z0-9-]*$/.test(v))
      return{ok:false,message:"FCM Project ID may only contain lowercase letters, numbers, and dashes."};}
    if(typeof patch.fcmServiceAccount==="string"&&patch.fcmServiceAccount.trim()){
     let sa:any=null;try{sa=JSON.parse(patch.fcmServiceAccount);}catch{/* below */}
     if(!sa?.client_email||!sa?.private_key)
      return{ok:false,message:"FCM service account must be the full JSON file content from Firebase (with client_email and private_key). Paste it in Admin only, never in chat."};
     const proj=String(patch.fcmProjectId??siteNow.fcmProjectId).trim();
     if(sa.project_id&&proj&&String(sa.project_id)!==proj)
      return{ok:false,message:"FCM service account project_id does not match the FCM Project ID field."};}
    if(patch.storageProvider!==undefined&&!["local","s3","bunny"].includes(String(patch.storageProvider)))
     return{ok:false,message:"Storage provider must be Local, S3-compatible, or Bunny Storage."};
    for(const k of["storageS3Endpoint","storageS3PublicBaseUrl","storageBunnyRegionEndpoint","storageBunnyCdnHostname"])
     if(patch[k]!==undefined){const v=String(patch[k]).trim();
      if(v&&!/^(https?:\/\/)?[^\s/]+\.[^\s/]+(\/[^\s]*)?$/.test(v)&&!/^(https?:\/\/)?(localhost|127\.0\.0\.1)(:\d+)?(\/[^\s]*)?$/.test(v))
       return{ok:false,message:k+" must be a hostname or full http(s) URL, or empty."};}
    for(const k of["storageS3PathPrefix","storageBunnyPathPrefix"])
     if(patch[k]!==undefined){const v=String(patch[k]).trim();
      if(v&&(!/^[A-Za-z0-9][A-Za-z0-9/_.-]*$/.test(v)||v.includes("..")))
       return{ok:false,message:"Path prefix may only contain letters, numbers, - _ . and / (no leading slash, no ..)."};}
    for(const k of["storageS3Bucket","storageBunnyZoneName","storageS3Region"])
     if(patch[k]!==undefined){const v=String(patch[k]).trim();
      if(v&&!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v))
       return{ok:false,message:k+" contains characters that are not allowed here."};}
    if(patch.homeRailsDefault!==undefined&&!Array.isArray(patch.homeRailsDefault))
     return{ok:false,message:"Home rails default must be a list of sections."};
    const changed:string[]=[];
    for(const[k,max]of Object.entries(strKeys))if(patch[k]!==undefined){
     let v=String(patch[k]).slice(0,max);
     if(k==="defaultContent")v=v==="adult"?"adult":"safe";
     if(k==="adCode")v=sanitizeAdHtml(v);
     if(k==="adJsCode")v=cleanAdJsCode(v);
     if(k==="siteName"&&!v.trim())return{ok:false,message:"Site name cannot be empty."};
     await setSite(ctx,k,v);changed.push(k);}
    for(const k of boolKeys)if(patch[k]!==undefined){await setSite(ctx,k,patch[k]?"1":"0");changed.push(k);}
    if(patch.smtpPort!==undefined){await setSite(ctx,"smtpPort",String(Math.min(65535,Math.max(1,Number(patch.smtpPort)||587))));changed.push("smtpPort");}
    for(const[k,[def,min,max]]of Object.entries(numKeys))if(patch[k]!==undefined){
     const v=Math.floor(Number(patch[k]));
     await setSite(ctx,k,String(Number.isFinite(v)?Math.min(max,Math.max(min,v)):def));changed.push(k);}
    for(const k of["customGenres","customTags"])if(Array.isArray(patch[k])){
     await setSite(ctx,k,JSON.stringify(patch[k].map((x:unknown)=>String(x).slice(0,60)).slice(0,100)));changed.push(k);}
    if(Array.isArray(patch.homeRailsDefault)){
     const seen=new Set<string>();const rails:{id:string;on:boolean}[]=[];
     for(const x of patch.homeRailsDefault){const id=String(x?.id||"");
      if(HOME_RAIL_IDS.includes(id)&&!seen.has(id)){seen.add(id);rails.push({id,on:x?.on!==false});}}
     await setSite(ctx,"homeRailsDefault",JSON.stringify(rails));changed.push("homeRailsDefault");}
    // Secrets: only overwritten when a new value is typed, or explicitly cleared.
    for(const k of["emailApiKey","emailResendApiKey","smtpPass","paymentSecretKey","storageS3AccessKey","storageS3SecretKey","storageBunnyZonePassword","turnstileSecretKey","giphyApiKey","googleClientSecret","fcmServiceAccount"]){
     if(patch[k+"Clear"]){await setSite(ctx,k,"");changed.push(k+" (cleared)");}
     else if(typeof patch[k]==="string"&&patch[k].trim()){await setSite(ctx,k,patch[k].trim().slice(0,k==="fcmServiceAccount"?12000:500));changed.push(k);}}
    if(!changed.length)return{ok:false,message:"Nothing to save."};
    // Lowering a threshold applies to existing content/uploaders right away.
    let extra="";
    if(patch.trustedAutoApprovedChapters!==undefined){
     const promoted=await sweepAutoTrust(ctx);
     if(promoted)extra+=" "+promoted+" uploader(s) became trusted.";}
    if(patch.autoHideReportThreshold!==undefined){
     const hiddenNow=await sweepAutoHide(ctx);
     if(hiddenNow)extra+=" "+hiddenNow+" reported item(s) were auto-hidden.";}
    return done("settings.update","Changed: "+changed.join(", "),"Settings saved and applied to the site."+extra);}
   case "pushTest":{
    const site=await getSite(ctx);
    if(!fcmConfigured(site))
     return{ok:false,message:"Push FCM belum aktif: nyalakan toggle, isi Project ID + service account JSON di Admin → Email & payment → Push FCM, lalu simpan."};
    const devs=await loadPushDevs(ctx,user.id);
    if(!devs.length)
     return{ok:false,message:"Belum ada device terdaftar untuk akun admin ini. Buka app (build native dengan expo-notifications + google-services.json), masuk, izinkan notifikasi, lalu coba lagi."};
    const r=await sendPush(ctx,site,user.id,"Test push dari Suica. Tap untuk membuka notifikasi.","Account","suica://notifications");
    await audit(ctx,user.id,"push.test","sent "+r.sent+" failed "+r.failed);
    ctx.invalidateQueries();
    return{ok:r.sent>0,message:r.sent>0
     ?"Test push terkirim ke "+r.sent+" device."+(r.failed?" "+r.failed+" gagal.":"")
     :"Test push gagal terkirim ("+r.failed+" device). Cek service account + google-services.json satu project Firebase yang sama."};}
   case "emailTest":{
    const site=await getSite(ctx);
    const to=String(p.to||user.email).trim();
    if(!to.includes("@"))return{ok:false,message:"Enter a valid test recipient email."};
    const r=await sendEmail(site,to,site.siteName+" test email",
     "This is a test email from "+site.siteName+". If you can read this, transactional email is connected.");
    await audit(ctx,user.id,"email.test","To "+to+": "+(r.ok?"sent":"failed"));
    ctx.invalidateQueries();
    return{ok:r.ok,message:r.message};}
   case "storageTest":{
    const provider=p.provider==="bunny"?"bunny":"s3";
    const overrides:Record<string,string>={};
    for(const[k,v]of Object.entries(p.patch||{}))
     if(k.startsWith("storage")&&typeof v==="string")overrides[k]=v;
    const r=await ctx.blobs.storageTest(provider,overrides);
    await setSite(ctx,provider==="s3"?"storageLastTestS3":"storageLastTestBunny",
     JSON.stringify({ok:r.ok,at:new Date().toISOString(),message:r.message}));
    await audit(ctx,user.id,"storage.test",provider+": "+(r.ok?"ok":"failed"));
    ctx.invalidateQueries();
    return{ok:r.ok,message:r.message,data:JSON.stringify(r)};}
   case "storageMigrate":{
    const site=await getSite(ctx);
    if(site.storageProvider==="local")
     return{ok:false,message:"Choose S3-compatible or Bunny Storage as the active provider, save, and run Test Connection before migrating."};
    const limit=Math.min(50,Math.max(1,Math.floor(Number(p.limit))||20));
    const refs=await collectStorageRefs(ctx);
    const localRefs=refs.filter(r=>!isCloudRef(r.stored));
    let migrated=0,failed=0,missing=0;
    const report:{category:string;from:string;to?:string;ok:boolean;error?:string}[]=[];
    for(const ref of localRefs){
     if(migrated+failed>=limit)break;
     const size=ctx.blobs.size?await ctx.blobs.size(ref.stored).catch(()=>null):null;
     if(size===null||size===undefined){missing++;
      if(report.length<50)report.push({category:ref.category,from:ref.stored,ok:false,error:"Local file is missing on disk; skipped."});
      continue;}
     try{
      const bytes=await ctx.blobs.readLocal(ref.stored);
      if(!bytes)throw new Error("Local file could not be read.");
      const url=await ctx.blobs.putCloud(ref.stored,bytes);
      if(!await ctx.blobs.verifyPublicUrl(url)){
       await ctx.blobs.delete(url).catch(()=>undefined);
       throw new Error("Uploaded, but the public URL did not verify, so the local copy was kept. Check public access / CDN settings.");}
      await updateStorageRef(ctx,ref,url);
      await ctx.blobs.deleteLocal(ref.stored);
      migrated++;
      if(report.length<50)report.push({category:ref.category,from:ref.stored,to:url,ok:true});
     }catch(e){failed++;
      if(report.length<50)report.push({category:ref.category,from:ref.stored,ok:false,
       error:e instanceof Error?e.message:String(e)});}}
    const after=storageCounts(await collectStorageRefs(ctx));
    const result={migrated,failed,missing,remaining:after.local,counts:after,report};
    await audit(ctx,user.id,"storage.migrate",
     site.storageProvider+": migrated "+migrated+", failed "+failed+", missing "+missing+", remaining local "+after.local);
    ctx.invalidateQueries();
    return{ok:failed===0&&missing===0,
     message:"Migration batch: "+migrated+" migrated to "+(site.storageProvider==="s3"?"S3":"Bunny")+
      (failed?", "+failed+" failed":"")+(missing?", "+missing+" missing local file(s) skipped":"")+
      ". "+after.local+" local file(s) remaining, "+after.cloud+" on cloud.",
     data:JSON.stringify(result)};}
   case "seriesUpdate":{
    const [ser]=await db.select().from(s.series).where(eq(s.series.id,p.id));
    if(!ser)return{ok:false,message:"Series not found."};
    const f=p.fields||{};const set:Record<string,unknown>={};
    if(f.title!==undefined){if(!String(f.title).trim())return{ok:false,message:"Title cannot be empty."};set.title=String(f.title).slice(0,120);}
    if(f.type!==undefined)set.type=normalizeSeriesType(f.type);
    if(f.status!==undefined)set.status=["Ongoing","Completed","Hiatus"].includes(f.status)?f.status:ser.status;
    for(const k of["genres","tags"] as const)if(f[k]!==undefined)set[k]=String(f[k]).slice(0,300);
    if(f.altTitles!==undefined)set.altTitles=String(f.altTitles).slice(0,300);
    if(f.synopsis!==undefined)set.synopsis=String(f.synopsis).slice(0,2000);
    if(f.author!==undefined)set.author=String(f.author).slice(0,80);
    if(f.artist!==undefined)set.artist=(set.type??ser.type)==="Novel"?"":String(f.artist).slice(0,80);
    if(f.aiAssistance!==undefined)set.aiAssistance=(set.type??ser.type)==="Novel"?String(f.aiAssistance).slice(0,80):"";
    if(f.externalSource!==undefined)set.externalSource=String(f.externalSource).trim().slice(0,40)||"Manual";
    if(f.demographic!==undefined)set.demographic=normalizeDemographic(f.demographic);
    if(f.year!==undefined)set.year=Number(f.year)>0?Math.min(2100,Math.max(1900,Number(f.year))):0;
    if(f.adult!==undefined)set.adult=f.adult?1:0;
    if(f.contentRating!==undefined||f.adult!==undefined)set.contentRating=normalizeContentRating({genres:f.genres??ser.genres,tags:f.tags??ser.tags,adult:f.adult,contentRating:f.contentRating});
    if(forcesAdult({genres:f.genres??ser.genres,tags:f.tags??ser.tags,adult:f.adult,contentRating:f.contentRating}))set.adult=1;
    if(f.featured!==undefined)set.featured=f.featured?1:0;
    if(f.trendingPin!==undefined)set.trendingPin=f.trendingPin?1:0;
    if(f.approved!==undefined)set.approved=f.approved?1:0;
    if(f.hidden!==undefined)set.hidden=f.hidden?1:0;
    set.updatedAt=new Date();
    await db.update(s.series).set(set).where(eq(s.series.id,p.id));
    if(f.approved&&!ser.approved&&ser.uploaderId)await notify(ctx,ser.uploaderId,"Your series “"+ser.title+"” was approved and is now public.","Upload Reviews",false,"suica://series/"+ser.id);
    return done("series.update","#"+p.id+" "+ser.title+" ("+Object.keys(set).join(", ")+")","Series updated.");}
   case "seriesDelete":{
    const [ser]=await db.select().from(s.series).where(eq(s.series.id,p.id));
    if(!ser)return{ok:false,message:"Series not found."};
    const strong=await strongDeleteOk(ctx,user,ser.title,p);
    if(strong)return strong;
    await deleteSeriesCascade(ctx,p.id);
    return done("series.delete","#"+p.id+" "+ser.title,"Series deleted.");}
   case "chapterUpdate":{
    const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,p.id));
    if(!ch)return{ok:false,message:"Chapter not found."};
    const f=p.fields||{};
    const [chSeries]=await db.select().from(s.series).where(eq(s.series.id,ch.seriesId));
    const isNovelChapter=chSeries?.type==="Novel";
    // Editor Admin memakai komponen dan jalur halaman yang sama persis
    // dengan edit rilis grup / antrean: novel rich text HTML allowlist,
    // komik pageItems (replace/remove/reorder/add halaman) tanpa field
    // content — fields tanpa content mempertahankan nilai tersimpan.
    let nextContent=ch.content;
    if(f.content!==undefined){
     if(isNovelChapter){
      if(String(f.content).length>NOVEL_CONTENT_MAX)
       return{ok:false,message:"That chapter is too long (max "+NOVEL_CONTENT_MAX.toLocaleString()+" characters). Split it into two chapters."};
      nextContent=normalizeNovelContent(String(f.content),novelHtmlOpts(siteNow));
      if(!novelContentToText(nextContent)&&!/<img[\s>]/.test(nextContent))
       return{ok:false,message:"Write the chapter text first."};
     }else nextContent=String(f.content).slice(0,20000);}
    let pageEdit:ChapterPageEdit|null=null;
    if(!isNovelChapter){
     const resolved=await resolveChapterPageEdit(ctx,siteNow,user.id,ch,f.pageItems);
     if(!resolved.ok)return{ok:false,message:resolved.message};
     pageEdit=resolved.edit;}
    const pageCount=(await db.select().from(s.chapterPages).where(eq(s.chapterPages.chapterId,p.id))).length;
    await db.update(s.chapters).set({
     number:f.number!==undefined?Number(f.number)||ch.number:ch.number,
     title:f.title!==undefined?String(f.title).slice(0,120):ch.title,
     edition:EDITIONS.includes(String(f.edition))?String(f.edition):ch.edition,
     volume:f.volume===undefined?ch.volume:(f.volume===""||f.volume==null?null:Number(f.volume)),
     pages:pageEdit?pageEdit.finalKeys.length
      :pageCount||(isNovelChapter&&f.content!==undefined
       ?Math.max(1,novelBlocks(nextContent,novelHtmlOpts(siteNow)).length)
       :(f.pages!==undefined?Math.min(siteNow.chapterMaxPages,Math.max(1,Number(f.pages)||ch.pages)):ch.pages)),
     content:nextContent,
    }).where(eq(s.chapters.id,p.id));
    if(pageEdit)await applyChapterPageEdit(ctx,ch.id,pageEdit);
    return done("chapter.update","Chapter #"+p.id+" of series #"+ch.seriesId,"Chapter updated.");}
   case "chapterDelete":{
    const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,p.id));
    if(!ch)return{ok:false,message:"Chapter not found."};
    const pageRows=await db.select().from(s.chapterPages).where(eq(s.chapterPages.chapterId,p.id));
    for(const r of pageRows)await ctx.blobs.delete(r.blobKey).catch(()=>undefined);
    await db.delete(s.chapterPages).where(eq(s.chapterPages.chapterId,p.id));
    await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.chapterId,p.id));
    await db.delete(s.comments).where(eq(s.comments.chapterId,p.id));
    await db.delete(s.likedChapters).where(eq(s.likedChapters.chapterId,p.id));
    await db.delete(s.history).where(eq(s.history.chapterId,p.id));
    await db.delete(s.chapters).where(eq(s.chapters.id,p.id));
    return done("chapter.delete","Chapter "+ch.number+" of series #"+ch.seriesId,"Chapter deleted.");}
   case "userRole":{
    const [target]=await db.select().from(s.users).where(eq(s.users.id,p.id));
    if(!target)return{ok:false,message:"User not found."};
    const role=p.role==="admin"?"admin":"user";
    if(role==="admin"&&siteNow.adminTwoFactorRequired&&!target.totpEnabled)
     return{ok:false,message:displayName(target)+" must turn on two-factor authentication before becoming an admin (it is required for admins on this site)."};
    if(target.id===user.id&&role!=="admin")return{ok:false,message:"You can't demote yourself."};
    if(target.role==="admin"&&role==="user"){
     const admins=(await db.select().from(s.users)).filter(u=>u.role==="admin");
     if(admins.length<=1)return{ok:false,message:"The site needs at least one admin."};}
    await db.update(s.users).set({role}).where(eq(s.users.id,p.id));
    await notify(ctx,target.id,role==="admin"?"You are now a Suica admin. The Admin Dashboard is in your account menu.":"Your admin access was removed.","Account");
    return done("user.role",target.username+" → "+role,displayName(target)+" is now "+role+".");}
   case "userBan":{
    const [target]=await db.select().from(s.users).where(eq(s.users.id,p.id));
    if(!target)return{ok:false,message:"User not found."};
    if(target.id===user.id)return{ok:false,message:"You can't ban yourself."};
    if(target.role==="admin")return{ok:false,message:"Demote this admin before banning them."};
    await db.update(s.users).set({banned:p.banned?1:0}).where(eq(s.users.id,p.id));
    if(p.banned)await revokeCredentials(ctx,p.id);
    return done(p.banned?"user.ban":"user.unban",target.username,displayName(target)+(p.banned?" banned. Their content is hidden and sessions ended.":" unbanned."));}
   case "userResetLink":
   case "userResetCode":{ // nama lama diterima, isinya sekarang link email
    const [target]=await db.select().from(s.users).where(eq(s.users.id,p.id));
    if(!target)return{ok:false,message:"User not found."};
    const site=await getSite(ctx);
    const sent=await sendPasswordResetLink(ctx,site,target);
    if(sent.ok)await notify(ctx,target.id,"An admin sent a password reset link to your email. It works once and expires in 60 minutes.","Account");
    return done("user.resetLink",target.username+(sent.ok?" (emailed)":" (not emailed)"),
     sent.ok?"Password reset link emailed to "+displayName(target)+" (@"+target.username+"). It works once and expires in 60 minutes."
      :"Could not email a reset link to "+displayName(target)+": "+sent.message);}
   case "userDelete":{
    const [target]=await db.select().from(s.users).where(eq(s.users.id,p.id));
    if(!target)return{ok:false,message:"User not found."};
    if(target.id===user.id)return{ok:false,message:"You can't delete your own account from here."};
    if(target.role==="admin"){
     const admins=(await db.select().from(s.users)).filter(u=>u.role==="admin");
     if(admins.length<=1)return{ok:false,message:"The site needs at least one admin."};}
    await deleteUserCascade(ctx,p.id);
    return done("user.delete",target.username,"User "+displayName(target)+" (@"+target.username+") deleted.");}
   case "commentDelete":{
    const [c]=await db.select().from(s.comments).where(eq(s.comments.id,p.id));
    if(!c)return{ok:false,message:"Comment not found."};
    await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.parentId,p.id));
    await deletePolls(ctx,"comment",[c.id]);
    await db.delete(s.comments).where(eq(s.comments.parentId,p.id));
    await db.delete(s.comments).where(eq(s.comments.id,p.id));
    return done("comment.delete","Comment #"+p.id+" by user #"+c.userId,"Comment deleted.");}
   case "postDelete":{
    const [post]=await db.select().from(s.posts).where(eq(s.posts.id,p.id));
    if(!post)return{ok:false,message:"Post not found."};
    if(post.imageBlobKey)await ctx.blobs.delete(post.imageBlobKey).catch(()=>undefined);
    await deletePolls(ctx,"post",[post.id]);
    await db.delete(s.posts).where(eq(s.posts.id,p.id));
    return done("post.delete","Post #"+p.id+" in #"+post.channel,"Post deleted.");}
   case "reportAction":{
    const [r]=await db.select().from(s.reports).where(eq(s.reports.id,p.id));
    if(!r)return{ok:false,message:"Report not found."};
    if(p.action==="unhide"){
     if(r.targetType==="comment")await db.update(s.comments).set({hidden:0}).where(eq(s.comments.id,r.targetId));
     else if(r.targetType==="post")await db.update(s.posts).set({hidden:0}).where(eq(s.posts.id,r.targetId));
     else if(r.targetType==="series")await db.update(s.series).set({hidden:0}).where(eq(s.series.id,r.targetId));
     else if(r.targetType==="communityPost")await db.update(s.communityPosts).set({hidden:0}).where(eq(s.communityPosts.id,r.targetId));
     else return{ok:false,message:"Only comments, posts, and series can be unhidden."};
     // Dismiss the open reports on this target so the auto-hide threshold
     // does not immediately hide it again on the next save/report.
     const openRows=await db.select().from(s.reports)
      .where(and(eq(s.reports.targetType,r.targetType),eq(s.reports.targetId,r.targetId),eq(s.reports.status,"open")));
     for(const row of openRows)await db.update(s.reports).set({status:"dismissed"}).where(eq(s.reports.id,row.id));
     return done("report.unhide",r.targetType+" #"+r.targetId,
      "Unhidden. The "+r.targetType+" is visible again and its open reports were dismissed.");}
    if(p.action==="deleteContent"){
     if(r.targetType==="comment"){await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.parentId,r.targetId));await deletePolls(ctx,"comment",[r.targetId]);await db.delete(s.comments).where(eq(s.comments.parentId,r.targetId));await db.delete(s.comments).where(eq(s.comments.id,r.targetId));}
     else if(r.targetType==="post"){const [rp]=await db.select().from(s.posts).where(eq(s.posts.id,r.targetId));
      if(rp?.imageBlobKey)await ctx.blobs.delete(rp.imageBlobKey).catch(()=>undefined);
      await deletePolls(ctx,"post",[r.targetId]);
      await db.delete(s.posts).where(eq(s.posts.id,r.targetId));}
     else if(r.targetType==="communityPost"){const [cp]=await db.select().from(s.communityPosts).where(eq(s.communityPosts.id,r.targetId));
      await deleteStoredFiles(ctx,(await db.select().from(s.comments)
       .where(eq(s.comments.communityPostId,r.targetId))).map(c=>c.imageBlobKey));
      await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.communityPostId,r.targetId));
      await deletePolls(ctx,"communityPost",[r.targetId]);
      await db.delete(s.comments).where(eq(s.comments.communityPostId,r.targetId));
      if(cp?.imageBlobKey)await ctx.blobs.delete(cp.imageBlobKey).catch(()=>undefined);
      await db.delete(s.communityPosts).where(eq(s.communityPosts.id,r.targetId));}
     else if(r.targetType==="groupPost"){
      await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.groupPostId,r.targetId));
      await deletePolls(ctx,"groupPost",[r.targetId]);
      await db.delete(s.comments).where(eq(s.comments.groupPostId,r.targetId));
      await db.delete(s.groupPosts).where(eq(s.groupPosts.id,r.targetId));}
     else if(r.targetType==="moment"){const [mm]=await db.select().from(s.moments).where(eq(s.moments.id,r.targetId));
      await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.momentId,r.targetId));
      await db.delete(s.comments).where(eq(s.comments.momentId,r.targetId));
      if(mm?.imageBlobKey)await ctx.blobs.delete(mm.imageBlobKey).catch(()=>undefined);
      await db.delete(s.moments).where(eq(s.moments.id,r.targetId));}
     else if(r.targetType==="series"){
      const [ser]=await db.select().from(s.series).where(eq(s.series.id,r.targetId));
      if(ser){const strong=await strongDeleteOk(ctx,user,ser.title,p);
       if(strong)return strong;}
      await deleteSeriesCascade(ctx,r.targetId);}
     else if(r.targetType==="user"){
      const [target]=await db.select().from(s.users).where(eq(s.users.id,r.targetId));
      if(target&&target.role!=="admin"){await db.update(s.users).set({banned:1}).where(eq(s.users.id,r.targetId));
       await revokeCredentials(ctx,r.targetId);}}
     await db.update(s.reports).set({status:"resolved"}).where(eq(s.reports.id,p.id));
     return done("report.deleteContent","Report #"+p.id+" ("+r.targetType+" #"+r.targetId+")",
      r.targetType==="user"?"User banned and report resolved.":"Content deleted and report resolved.");}
    const status=p.action==="dismiss"?"dismissed":"resolved";
    await db.update(s.reports).set({status}).where(eq(s.reports.id,p.id));
    return done("report."+status,"Report #"+p.id,"Report "+status+".");}
   case "groupUpdate":{
    const [g]=await db.select().from(s.groups).where(eq(s.groups.id,p.id));
    if(!g)return{ok:false,message:"Group not found."};
    await db.update(s.groups).set({
     name:p.name!==undefined&&String(p.name).trim()?String(p.name).slice(0,80):g.name,
     description:p.description!==undefined?String(p.description).slice(0,300):g.description,
     link:p.link!==undefined?(/^https:\/\/[^\s]+\.[^\s]+$/.test(String(p.link).trim())?String(p.link).trim().slice(0,300):""):(g.link||""),
    }).where(eq(s.groups.id,p.id));
    return done("group.update",g.name,"Group updated.");}
   case "groupDelete":{
    const [g]=await db.select().from(s.groups).where(eq(s.groups.id,p.id));
    if(!g)return{ok:false,message:"Group not found."};
    await deleteStoredFiles(ctx,[g.iconBlobKey,g.bannerBlobKey]);
    await db.delete(s.groupMembers).where(eq(s.groupMembers.groupId,p.id));
    await db.delete(s.groupFollows).where(eq(s.groupFollows.groupId,p.id));
    await db.delete(s.groupInvites).where(eq(s.groupInvites.groupId,p.id));
     const deadEmojis=await db.select().from(s.groupEmojis).where(eq(s.groupEmojis.groupId,p.id));
     await db.delete(s.groupEmojis).where(eq(s.groupEmojis.groupId,p.id));
     for(const e of deadEmojis)await ctx.blobs.delete(e.blobKey).catch(()=>undefined);
    // Poll di forum/chat/wall grup ikut terhapus bersama grupnya.
    const deadGroupPosts=await db.select({id:s.groupPosts.id}).from(s.groupPosts)
     .where(eq(s.groupPosts.groupId,p.id));
    if(deadGroupPosts.length)
     await deletePollsInScope(ctx,s.comments,"comment",
      inArray(s.comments.groupPostId,deadGroupPosts.map(x=>x.id)));
    await deletePolls(ctx,"groupPost",deadGroupPosts.map(x=>x.id));
    await deletePollsInScope(ctx,s.comments,"comment",eq(s.comments.groupId,p.id));
    await deletePollsInScope(ctx,s.posts,"post",eq(s.posts.channel,"group:"+p.id));
    await db.delete(s.groupPosts).where(eq(s.groupPosts.groupId,p.id));
    await db.delete(s.comments).where(eq(s.comments.groupId,p.id));
    await db.delete(s.posts).where(eq(s.posts.channel,"group:"+p.id));
    await db.update(s.series).set({groupId:null}).where(eq(s.series.groupId,p.id));
    await db.update(s.chapters).set({groupId:null}).where(eq(s.chapters.groupId,p.id));
    await db.update(s.uploaderGroupApplications).set({groupId:null}).where(eq(s.uploaderGroupApplications.groupId,p.id));
    await db.delete(s.groups).where(eq(s.groups.id,p.id));
    return done("group.delete",g.name,"Group deleted.");}
   case "uploaderGroupReview":{
    const [app]=await db.select().from(s.uploaderGroupApplications).where(eq(s.uploaderGroupApplications.id,p.id));
    if(!app)return{ok:false,message:"Application not found."};
    if(app.status!=="pending")return{ok:false,message:"This application was already "+app.status+"."};
    const [applicant]=await db.select().from(s.users).where(eq(s.users.id,app.userId));
    if(!applicant)return{ok:false,message:"The applicant account no longer exists."};
    if(p.decision!=="approve"){
     await db.update(s.uploaderGroupApplications)
      .set({status:"rejected",reviewedBy:user.id,reviewedAt:new Date()})
      .where(eq(s.uploaderGroupApplications.id,app.id));
     await notify(ctx,applicant.id,"Your uploader group application for “"+app.name+"” was not approved. You can apply again from Upload with more detail about your group.","Group Applications");
     return done("uploaderGroup.reject",app.name+" by "+displayName(applicant),
      "Rejected "+displayName(applicant)+"'s uploader group application for “"+app.name+"”.");}
    const allGroups=await db.select().from(s.groups);
    if(allGroups.some(g=>g.name.toLowerCase()===app.name.toLowerCase()))
     return{ok:false,message:"A group named “"+app.name+"” already exists, so this application cannot be approved with that name."};
    const rawLink=app.link.trim();
    const link=/^https:\/\/[^\s]+\.[^\s]+$/.test(rawLink)?rawLink
     :/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+\/?[^\s]*$/.test(rawLink)?"https://"+rawLink:"";
    const description=(app.description+(rawLink&&!link?"\nSite / Discord / X: "+rawLink:"")).slice(0,1000);
    let hue=212;for(const c of app.name)hue=(hue*31+c.charCodeAt(0))%360;
    const [g]=await withPublicId(publicId=>db.insert(s.groups).values({publicId,name:app.name,description,hue,members:1,
     type:"Uploader",tag:"Uploader",followers:0,link,verified:1,translates:app.description.slice(0,1000),
     ownerId:applicant.id}).returning());
    if(!g)return{ok:false,message:"The group could not be created. Try approving again."};
    const [ex]=await db.select().from(s.groupMembers)
     .where(and(eq(s.groupMembers.groupId,g.id),eq(s.groupMembers.userId,applicant.id)));
    if(!ex)await db.insert(s.groupMembers).values({groupId:g.id,userId:applicant.id,role:"Leader",joinedAt:new Date()});
    await db.update(s.uploaderGroupApplications)
     .set({status:"approved",groupId:g.id,reviewedBy:user.id,reviewedAt:new Date()})
     .where(eq(s.uploaderGroupApplications.id,app.id));
    await addExp(ctx,applicant.id,50);
    await notify(ctx,applicant.id,"Your uploader group “"+g.name+"” was approved. You are its leader and can now upload series and chapters under it.","Group Applications",false,"suica://group/"+g.id);
    return done("uploaderGroup.approve",g.name+" led by "+displayName(applicant),
     "Approved. "+displayName(applicant)+" now leads uploader group “"+g.name+"” and can upload.");}
   case "seriesRequestReview":{
    const [req]=await db.select().from(s.seriesRequests).where(eq(s.seriesRequests.id,p.id));
    if(!req)return{ok:false,message:"Series request not found."};
    const statuses=["Open","Looking into it","Queued","Added","Can't add","Duplicate"];
    const status=statuses.includes(String(p.status))?String(p.status)
     :p.decision==="approve"?"Queued":p.decision==="reject"?"Can't add":req.status;
    const adminNote=p.adminNote!==undefined?String(p.adminNote).slice(0,500):req.adminNote;
    await db.update(s.seriesRequests).set({status,adminNote,reviewedBy:user.id,reviewedAt:new Date()})
     .where(eq(s.seriesRequests.id,req.id));
    await notify(ctx,req.userId,"Your series request “"+req.title+"” is now: "+status+"."
     +(adminNote?" Admin note: "+adminNote:""),"Upload Reviews");
    return done("seriesRequest.status",req.title+" → "+status,
     "Series request “"+req.title+"” marked "+status+".");}
   case "chapterReview":{
    const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,p.id));
    if(!ch)return{ok:false,message:"Chapter not found."};
    if(ch.status!=="review")return{ok:false,message:"This chapter is not waiting for review (status: "+ch.status+")."};
    const [ser]=await db.select().from(s.series).where(eq(s.series.id,ch.seriesId));
    const note=String(p.note||"").slice(0,500);
    if(p.decision!=="approve"){
     await db.update(s.chapters).set({status:"rejected",reviewNote:note}).where(eq(s.chapters.id,ch.id));
     if(ch.uploaderId)await notify(ctx,ch.uploaderId,"Your upload "+(ser?.title||"")+" Ch. "+ch.number
      +" was not approved."+(note?" Reviewer note: "+note:" Fix it in Upload and submit again."),"Upload Reviews");
     return done("chapterReview.reject",(ser?.title||"")+" Ch. "+ch.number,
      "Rejected "+(ser?.title||"")+" Ch. "+ch.number+". The uploader was notified.");}
    if(ser&&!ser.approved)
     return{ok:false,message:"Approve the series “"+ser.title+"” first (Admin → Series), then approve its chapters."};
    const scheduled=siteNow.scheduledReleasesEnabled&&ch.scheduledAt&&ch.scheduledAt.getTime()>Date.now();
    await db.update(s.chapters).set({status:scheduled?"scheduled":"published",reviewNote:note,
     scheduledAt:scheduled?ch.scheduledAt:null}).where(eq(s.chapters.id,ch.id));
    if(!scheduled)await publishChapterRow(ctx,ch);
    if(ch.uploaderId)await notify(ctx,ch.uploaderId,"Your upload "+(ser?.title||"")+" Ch. "+ch.number
     +(scheduled?" was approved and is scheduled for "+ch.scheduledAt!.toLocaleString()+".":" was approved and is now published."),"Upload Reviews",false,scheduled?"":"suica://chapter/"+ch.id);
    return done("chapterReview.approve",(ser?.title||"")+" Ch. "+ch.number,
     (scheduled?"Approved and scheduled ":"Approved and published ")+(ser?.title||"")+" Ch. "+ch.number+".");}
   case "trustedUploader":{
    const [target]=await db.select().from(s.users).where(eq(s.users.id,p.id));
    if(!target)return{ok:false,message:"User not found."};
    const on=!!p.trusted;
    await db.update(s.users).set({trustedUploader:on?1:0}).where(eq(s.users.id,target.id));
    await notify(ctx,target.id,on
     ?"You are now a trusted uploader: your series and chapters publish without admin review and without the daily cap."
     :"Your trusted uploader status was removed. New uploads go through admin review again.","Upload Reviews");
    return done("uploader.trusted",target.username+" → "+(on?"trusted":"standard"),
     displayName(target)+(on?" is now a trusted uploader (skips review + daily cap).":" is back to standard uploader review."));}
   case "taxonomy":{
    const kind=p.taxKind==="tags"?"tags":"genres";
    const site=await getSite(ctx);
    const customKey=kind==="genres"?"customGenres":"customTags";
    const custom=kind==="genres"?[...site.customGenres]:[...site.customTags];
    const name=String(p.name||"").trim().slice(0,60);
    if(p.op==="add"){
     if(!name)return{ok:false,message:"Enter a name."};
     if(!custom.some(x=>x.toLowerCase()===name.toLowerCase()))custom.push(name);
     await setSite(ctx,customKey,JSON.stringify(custom));
     return done("taxonomy.add",kind+": "+name,name+" added to "+kind+". It now appears in filters and upload.");}
    if(!name)return{ok:false,message:"Missing name."};
    const to=p.op==="rename"?String(p.to||"").trim().slice(0,60):"";
    if(p.op==="rename"&&!to)return{ok:false,message:"Enter the new name."};
    const all=await db.select().from(s.series);let touched=0;
    for(const ser of all){
     const parts=String(ser[kind]).split(",").map(x=>x.trim()).filter(Boolean);
     if(!parts.some(x=>x.toLowerCase()===name.toLowerCase()))continue;
     const next=[...new Set(parts.map(x=>x.toLowerCase()===name.toLowerCase()?to:x).filter(Boolean))];
     await db.update(s.series).set({[kind]:next.join(",")}).where(eq(s.series.id,ser.id));touched++;}
    const nextCustom=custom.map(x=>x.toLowerCase()===name.toLowerCase()?to:x).filter(Boolean);
    await setSite(ctx,customKey,JSON.stringify([...new Set(nextCustom)]));
    return done("taxonomy."+p.op,kind+": "+name+(to?" → "+to:"")+" ("+touched+" series)",
     p.op==="rename"?name+" renamed to "+to+" on "+touched+" series.":name+" removed from "+touched+" series.");}
   case "premiumGrant":{
    if(!siteNow.premiumEnabled)return{ok:false,message:"Premium feature is disabled. Turn it on in Site settings → Premium & API before granting Premium."};
    const [target]=await db.select().from(s.users).where(eq(s.users.id,p.id));
    if(!target)return{ok:false,message:"User not found."};
    const plan=["Monthly","Yearly","Lifetime"].includes(p.plan)?p.plan:"Monthly";
    await setPref(ctx,target.id,"premium",plan+" (admin grant)");
    await notify(ctx,target.id,"An admin granted you Suica Premium ("+plan+"). Enjoy!","Account");
    return done("premium.grant",target.username+" ("+plan+")","Premium ("+plan+") granted to "+displayName(target)+".");}
   case "premiumRevoke":{
    const [target]=await db.select().from(s.users).where(eq(s.users.id,p.id));
    if(!target)return{ok:false,message:"User not found."};
    await setPref(ctx,target.id,"premium","");
    await notify(ctx,target.id,"Your Suica Premium was removed by an admin.","Account");
    return done("premium.revoke",target.username,"Premium revoked for "+displayName(target)+".");}
   // Feedback masuk: admin tandai terbaca / hapus (popup di client).
   case "feedbackRead":{
    await db.update(s.feedback).set({status:"read"}).where(eq(s.feedback.id,p.id));
    return done("feedback.read","#"+p.id,"Feedback marked as read.");}
   case "feedbackDelete":{
    await db.delete(s.feedback).where(eq(s.feedback.id,p.id));
    return done("feedback.delete","#"+p.id,"Feedback deleted.");}
   default:return{ok:false,message:"Unknown admin action."};
  }}catch(e){return{ok:false,message:e instanceof Error?e.message:"Something went wrong."};}
 }}),
 // ---------- Mobile API (app Android) ----------
 // Kontrak sama hosted/self-host: satu action mobileApi {op,token,payload}
 // -> {ok,message,status,data(JSON string)}. Self-host juga memetakannya ke
 // REST /api/mobile/* (index.ts). Token device "smt_..." disimpan HASH di
 // pref mobileTokens (JSON, maks 10 device, expiry 90 hari, lastUsed).
 // API key read-only sk-suica- (publicApi) tidak disentuh.
 mobileApi:defineAction({description:"Mobile app API: device-token login (password+TOTP), Google sign-in exchange (googleExchange/googleTotp), slider-captcha register/forgot (Turnstile sites stay on the web), rich series/chapter/comments/reviews/moments, explore filters, badges, themes, composer (mention/emoji/poll/GIF/image), push FCM register/unregister, bookmark export/import + unread count/note/personal rating (bookmarkUnread/bookmarkNote/ratingSet, API-2), reader-plus (chapterUnmark + translation sources with switch target in chapter payload), community feed + per-channel unread + reputation leaderboard + search timeframe/cursor/trending/facets + searchEntities (list/user/group/character publik), activity/reading stats + calendar/streak + my comments/posts + saved + liked chapters (profileStats/myComments/myPosts/saved/likedChapters, API-3) + profile activity, group management + group/post edit + chat mute/search + DM requests + follower/following lists (chatSearch/profileFollows + whitelisted groupUpdate/communityPostEdit/groupPostEdit/chatMute/dmRequestRespond acts, fase5), account recovery + standing + devices + push test (resetPassword/verifyEmail token-link redeem, verifyResend, accountStanding, revokeOtherDevices, pushTest, fase6), group-only upload (uploadInfo/uploadCreateSeries/uploadPage incl. existing-chapter pages/uploadCreateChapter/uploadUpdateChapter/uploadPublishReady/uploadDeleteChapter + fase7 edit-series uploadUpdateSeries/uploadSeriesArt/uploadCharacterSave/uploadCharacterDelete delegating to the web upload/edit handlers, integrationsSave linked accounts via act whitelist, announcement/rules/guide/footer in home + extras site).",request:z.object({op:z.string().max(40),token:z.string().max(300).default(""),payload:z.string().max(6000000).default("{}")}),response:z.object({ok:z.boolean(),message:z.string(),status:z.number(),data:z.string()}),async handler(ctx,args){
  const db=ctx.db<typeof s>();const site=await getSite(ctx);
  let p:any={};try{p=JSON.parse(args.payload||"{}");}catch{return{ok:false,message:"Bad request.",status:400,data:""};}
  const done=(data:any,message="")=>({ok:true,message,status:200,data:JSON.stringify(data)});
  const fail=(status:number,message:string,data:any=null)=>({ok:false,message,status,data:data?JSON.stringify(data):""});
  const now=Date.now(),DAY_MS=86400000;
  // Rate limit baca guest (audit #39): home/search/filters/dll tanpa
  // token memindai katalog; batas per IP longgar untuk app normal.
  if(!args.token&&["home","search","searchEntities","filters","series",
   "seriesExtras","chapter","profile","group","themes","composer",
   "moments","comments","reviews","leaderboard","communityFeed",
   "recentComments"].includes(args.op)){
   const gk="mobile-guest:"+ipOf(ctx);
   if(rateExceeded(gk,300,60000))
    return fail(429,"Too many requests. Wait a minute and try again.");
   rateRecord(gk,60000);}
  type MDev={id:string;hash:string;name:string;createdAt:number;expiresAt:number;lastUsedAt:number};
  const loadDevs=async(uid:number):Promise<MDev[]>=>{try{const v=JSON.parse(await getPref(ctx,uid,"mobileTokens")||"[]");return Array.isArray(v)?v.filter(d=>d&&d.hash&&d.expiresAt>now):[];}catch{return[];}};
  const saveDevs=async(uid:number,devs:MDev[])=>setPref(ctx,uid,"mobileTokens",devs.length?JSON.stringify(devs.slice(-10)):"");
  const pubDev=(d:MDev)=>({id:d.id,name:d.name,createdAt:new Date(d.createdAt).toISOString(),expiresAt:new Date(d.expiresAt).toISOString(),lastUsedAt:d.lastUsedAt?new Date(d.lastUsedAt).toISOString():null});
  let verifiedCache:Set<number>|null=null;
  const isVerified=async(uid:number)=>{if(!verifiedCache)verifiedCache=await verifiedUserIds(ctx);return verifiedCache.has(uid);};
  const meOut=async(u:typeof s.users.$inferSelect)=>{
   const bd=(await loadBadgeData(ctx,[u],await premiumUserIds(ctx),site.premiumEnabled)).get(u.id);
   const themePref=await getPref(ctx,u.id,"theme");
   // Fase7 linked accounts: nilai awal form app (publik juga di
   // extras users[].links); simpan lewat act integrationsSave.
   let links:any={};try{links=JSON.parse(await getPref(ctx,u.id,"integrations")||"{}");}
   catch{links={};}
   return{id:u.id,publicId:u.publicId,username:u.username,profileName:displayName(u),
    email:u.email,role:u.role,bio:u.bio,hue:u.hue,
    avatarUrl:(u.avatarBlobKey?await ctx.blobs.getUrl(u.avatarBlobKey).catch(()=>null):null),
    bannerUrl:(u.bannerBlobKey?await ctx.blobs.getUrl(u.bannerBlobKey).catch(()=>null):null),
    premium:await hasPremium(ctx,u),premiumEnabled:site.premiumEnabled,
    emailVerified:await isVerified(u.id),
    googleLinked:!!u.googleSub,hasPassword:hasPassword(u),
    totpEnabled:!!u.totpEnabled,
    reputation:bd?.stats.reputation||0,exp:u.exp,
    equippedBadges:bd?.equippedBadges||[],
    badges:badgeDetail(bd?.stats,bd?.equippedBadges||[],bd?.showNameBadges!==false),
    showNameBadges:bd?.showNameBadges!==false,links,
    theme:SITE_THEME_NAMES.includes(themePref)?themePref:site.defaultTheme,
    createdAt:u.createdAt.toISOString()};};
  // Token device smt_ (hash saja, 90 hari, maks 10 device): satu jalur
  // untuk login + register mobile. Register tidak membuat sesi web.
  const issueDev=async(u:typeof s.users.$inferSelect)=>{
   const rb=new Uint8Array(48);crypto.getRandomValues(rb);
   const raw=btoa(String.fromCharCode(...rb)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
   const token="smt_"+raw;
   const dev:MDev={id:crypto.randomUUID(),hash:await sha256Hex(token),
    name:String(p.deviceName||"Android app").slice(0,60)||"Android app",
    createdAt:now,expiresAt:now+90*DAY_MS,lastUsedAt:now};
   await saveDevs(u.id,[...(await loadDevs(u.id)),dev]);
   return{token,device:pubDev(dev)};};
  // Captcha app hanya slider server sekali pakai (verifyCaptcha persis
  // web). Turnstile tidak bisa jalan di app: tandai registerViaWeb dan
  // jangan lemahkan verifikasinya; secret tidak pernah keluar.
  const captchaArgs={captchaId:String(p.captchaId||"").slice(0,80),
   captchaHoneypot:String(p.captchaHoneypot||"").slice(0,200),
   captchaHoldMs:Number(p.captchaHoldMs)||0};
  if(args.op==="captcha"){
   if(turnstileConfigured(site))
    return done({mode:"turnstile",registerViaWeb:true,googleEnabled:googleConfigured(site)});
   const key="captcha:"+ipOf(ctx);
   if(rateExceeded(key,60,10*60000))
    return fail(429,"Too many captcha requests. Wait a few minutes and try again.");
   rateRecord(key,10*60000);
   return done({mode:"slider",id:newCaptchaChallenge().id,googleEnabled:googleConfigured(site)});}
  if(args.op==="register"){
   if(turnstileConfigured(site))
    return fail(400,"Daftar akun lewat web dulu ya (ada captcha Turnstile), lalu masuk di app dengan akun itu.",{registerViaWeb:true});
   // Validasi, urutan cek, dan rate limit persis auth register web
   // (ipKey yang sama, jadi kuota 10/jam/IP dibagi web + app).
   const username=String(p.username||"").trim();
   const password=String(p.password||"");
   const email=String(p.email||"").trim();
   if(!username||!password)return fail(400,"Enter your username and password.");
   const ipKey="register:"+ipOf(ctx);
   if(rateExceeded(ipKey,10,60*60000))
    return fail(429,"Too many accounts created from here. Wait an hour and try again.");
   if(!USERNAME_RE.test(username))
    return fail(400,"Username must be 3-30 characters: letters, numbers, dot, dash, or underscore.");
   if(password.length>200)return fail(400,"Password is too long.");
   const pwProblem=passwordProblem(password);
   if(pwProblem)return fail(400,pwProblem);
   if(String(p.confirmPassword||"")!==password)
    return fail(400,"Those passwords don't match.");
   const profileName=cleanProfileName(String(p.profileName||"").slice(0,60),username);
   if(profileName===null)
    return fail(400,"Profile name must be 1-40 characters: letters, numbers, spaces, dot, dash, underscore, or apostrophe.");
   const captchaProblem=await verifyCaptcha(ctx,site,captchaArgs);
   if(captchaProblem)return fail(400,captchaProblem);
   const all=await db.select().from(s.users);const real=all.filter(u=>u.passHash!=="seeded-no-login");
   if(!site.registrationOpen&&real.length>0)return fail(403,"Sign-ups are closed for now.");
   if(all.some(u=>u.username.toLowerCase()===username.toLowerCase()))
    return fail(400,"That username is taken.");
   if(email.length>120||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return fail(400,"Enter a valid email address.");
   if(all.some(u=>u.email.toLowerCase()===email.toLowerCase()))
    return fail(400,"That email is already registered. Sign in, or reset your password from Sign in → Forgot password.");
   rateRecord(ipKey,60*60000);
   const passHash=await hashPassword(password);
   const u=await withAuthLock(async()=>{
    const rows=await db.select().from(s.users);
    if(rows.some(x=>x.username.toLowerCase()===username.toLowerCase()
     ||x.email.toLowerCase()===email.toLowerCase()))return null;
    const realNow=rows.filter(x=>x.passHash!=="seeded-no-login");
    const [row]=await withPublicId(publicId=>db.insert(s.users).values({publicId,username,profileName,email,passHash,role:realNow.length===0?"admin":"user",hue:265,exp:100}).returning());
    return row??null;}).catch(()=>null);
   if(!u)return fail(400,"That username or email is already registered. Sign in, or reset your password from Sign in → Forgot password.");
   await notify(ctx,u.id,u.role==="admin"?"Welcome to Suica! You are the first account, so you have admin access.":"Welcome to Suica! Bookmark a series to start your library.","Account");
   let verifyNote="";
   if(site.emailVerificationRequired&&emailConfigured(site)&&u.role!=="admin"){
    const sent=await sendVerifyEmailLink(ctx,site,u);
    verifyNote=sent.ok
     ?" We emailed a verification link to "+u.email+" — open it within 60 minutes to unlock posting and uploads."
     :" We could not email a verification link just now — request a new one from Profile → Developers.";}
   const issued=await issueDev(u);
   ctx.invalidateQueries();
   return done({...issued,user:await meOut(u)},
    (u.role==="admin"?"Account created. You are the admin.":"Account created. Welcome to Suica!")+verifyNote);}
  if(args.op==="forgot"){
   if(turnstileConfigured(site))
    return fail(400,"Reset password lewat web dulu ya (ada captcha Turnstile).",{registerViaWeb:true});
   // Persis auth forgot web: captcha, emailConfigured jujur, rate limit,
   // anti-enumerasi (jawaban sama ada/tidak ada akunnya).
   const email=String(p.email||"").trim().toLowerCase();
   if(email.length>120||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return fail(400,"Enter a valid email address.");
   const captchaProblem=await verifyCaptcha(ctx,site,captchaArgs);
   if(captchaProblem)return fail(400,captchaProblem);
   if(!emailConfigured(site))
    return fail(400,"Email is not connected yet, so a reset link cannot be sent. An admin can connect Brevo or Resend in Admin → Email & payment.");
   if(!site.siteUrl)
    return fail(400,"The site address for reset links is not set yet. An admin can fill Site URL in Admin → Email & payment.");
   const mailKey="forgot:"+ipOf(ctx)+":"+email;
   const forgotIpKey="forgot:"+ipOf(ctx);
   if(rateExceeded(mailKey,3,60*60000)||rateExceeded(forgotIpKey,10,60*60000))
    return fail(429,"Too many reset requests. Wait a while and try again.");
   rateRecord(mailKey,60*60000);rateRecord(forgotIpKey,60*60000);
   const all=await db.select().from(s.users);
   const u=all.find(x=>x.email.toLowerCase()===email&&!x.banned
    &&x.passHash!=="seeded-no-login");
   if(u)await sendPasswordResetLink(ctx,site,u);
   return done({},"If an account uses that email, a password reset link is on its way. It works once and expires in 60 minutes — check your inbox and spam folder.");}
  // Fase6: tukar token link reset dari email di app (deep link
  // /reset-password?token=...). Semantik persis auth resetLink web:
  // bucket rate yang sama, token dibakar sekali pakai, semua
  // kredensial lama dicabut; bedanya balasan token device smt_
  // (bukan sesi web). Token mentah tidak pernah disimpan/dibalas.
  if(args.op==="resetPassword"){
   const password=String(p.password||"");
   if(password.length>200)return fail(400,"Password is too long.");
   const pwProblem=passwordProblem(password);
   if(pwProblem)return fail(400,pwProblem);
   if(String(p.confirmPassword||"")!==password)
    return fail(400,"Those passwords don't match.");
   const ipKey="resetLink:"+ipOf(ctx);
   if(rateExceeded(ipKey,20,15*60000))
    return fail(429,"Too many reset attempts. Wait 15 minutes and try again.");
   const invalid=()=>fail(400,"That reset link is invalid or has expired. Request a new one from Sign in → Forgot password.");
   const rawToken=String(p.token||p.resetToken||"").trim();
   if(!/^[A-Za-z0-9_-]{32,128}$/.test(rawToken)){rateRecord(ipKey,15*60000);return invalid();}
   const hash=await resetTokenHash(rawToken);
   const [row]=await db.select().from(s.prefs)
    .where(and(eq(s.prefs.key,"resetTokenHash"),eq(s.prefs.value,hash)));
   if(!row||!hashEquals(row.value,hash)){rateRecord(ipKey,15*60000);return invalid();}
   const exp=Number(await getPref(ctx,row.userId,"resetTokenExp"))||0;
   await setPref(ctx,row.userId,"resetTokenHash","");
   await setPref(ctx,row.userId,"resetTokenExp","");
   if(Date.now()>exp){rateRecord(ipKey,15*60000);return invalid();}
   const [u]=await db.select().from(s.users).where(eq(s.users.id,row.userId));
   if(!u||u.banned)return invalid();
   await db.update(s.users).set({passHash:await hashPassword(password)}).where(eq(s.users.id,u.id));
   await setPref(ctx,u.id,"resetCode","");await setPref(ctx,u.id,"resetCodeExp","");
   await setPref(ctx,u.id,"resetAttempts","");rateClear(ipKey);
   await setPref(ctx,u.id,"passwordPreVerify","");
   await revokeCredentials(ctx,u.id);
   // Tanpa auto-login (audit #42), sama dengan web resetLink.
   ctx.invalidateQueries();
   return done({reset:true,username:u.username},
    "Password reset for @"+u.username+". Sign in with your new password.");}
  // resetInfo app (batch B #42): sama persis auth resetInfo web —
  // username + email tersamar sebelum password diganti, token tidak
  // dibakar, bucket rate yang sama. Reset sukses tidak auto-login.
  if(args.op==="resetInfo"){
   const ipKey="resetLink:"+ipOf(ctx);
   if(rateExceeded(ipKey,20,15*60000))
    return fail(429,"Too many reset attempts. Wait 15 minutes and try again.");
   const invalid=()=>fail(400,"That reset link is invalid or has expired. Request a new one from Sign in → Forgot password.");
   const rawToken=String(p.token||p.resetToken||"").trim();
   if(!/^[A-Za-z0-9_-]{32,128}$/.test(rawToken)){rateRecord(ipKey,15*60000);return invalid();}
   const hash=await resetTokenHash(rawToken);
   const [row]=await db.select().from(s.prefs)
    .where(and(eq(s.prefs.key,"resetTokenHash"),eq(s.prefs.value,hash)));
   if(!row||!hashEquals(row.value,hash)){rateRecord(ipKey,15*60000);return invalid();}
   const exp=Number(await getPref(ctx,row.userId,"resetTokenExp"))||0;
   if(Date.now()>exp){rateRecord(ipKey,15*60000);return invalid();}
   const [u]=await db.select().from(s.users).where(eq(s.users.id,row.userId));
   if(!u||u.banned)return invalid();
   const [local,dom]=u.email.split("@");
   return done({username:u.username,
    emailMasked:(local!.slice(0,1)||"*")+"***@"+(dom||"")});}
  // appAuth app (batch B #22/#23): kode sekali pakai dari konfirmasi
  // eksplisit di web, terikat state + verifier PKCE app. Balasan token
  // device smt_ (bukan sesi web appAuthExchange lama).
  if(args.op==="appAuthExchange"){
   const key="app-auth-exchange:"+ipOf(ctx);
   if(rateExceeded(key,20,10*60000))
    return fail(429,"Too many app sign-in attempts. Wait a few minutes and try again.");
   rateRecord(key,10*60000);
   const code=String(p.code||""),state=String(p.state||"");
   const verifier=String(p.verifier||"");
   const hash=await appAuthHash(code),entry=appAuthCodes.get(hash);
   if(entry)appAuthCodes.delete(hash); // sekali pakai, sukses atau gagal
   if(!entry||entry.exp<Date.now()
    ||!/^[A-Za-z0-9_-]{16,128}$/.test(state)
    ||entry.stateHash!==await appAuthHash(state)
    ||(entry.challengeHash&&(!/^[A-Za-z0-9_-]{16,128}$/.test(verifier)
     ||!hashEquals(await appAuthHash(verifier),entry.challengeHash))))
    return fail(401,"That app sign-in link expired. Tap Masuk lewat web in the app and try again.");
   const [u]=await db.select().from(s.users).where(eq(s.users.id,entry.userId));
   if(!u||u.banned)return fail(403,"This account cannot sign in.");
   const issued=await issueDev(u);
   ctx.invalidateQueries();
   return done({...issued,user:await meOut(u)},"Welcome back, "+displayName(u)+"!");}
  // Fase6: tukar token link verifikasi email di app. Persis auth
  // verifyLink web (bucket sama, bakar token, passwordPreVerify,
  // +20 EXP transisi pertama). Tanpa sesi/token baru diterbitkan.
  if(args.op==="verifyEmail"){
   const ipKey="verifyLink:"+ipOf(ctx);
   if(rateExceeded(ipKey,20,15*60000))
    return fail(429,"Too many verification attempts. Wait 15 minutes and try again.");
   const invalid=()=>fail(400,"That verification link is invalid or has expired. Sign in and request a new one from Profile → Developers.");
   const rawToken=String(p.token||p.verifyToken||"").trim();
   if(!/^[A-Za-z0-9_-]{32,128}$/.test(rawToken)){rateRecord(ipKey,15*60000);return invalid();}
   const hash=await resetTokenHash(rawToken);
   const [row]=await db.select().from(s.prefs)
    .where(and(eq(s.prefs.key,"verifyTokenHash"),eq(s.prefs.value,hash)));
   if(!row||!hashEquals(row.value,hash)){rateRecord(ipKey,15*60000);return invalid();}
   const exp=Number(await getPref(ctx,row.userId,"verifyTokenExp"))||0;
   await setPref(ctx,row.userId,"verifyTokenHash","");
   await setPref(ctx,row.userId,"verifyTokenExp","");
   if(Date.now()>exp){rateRecord(ipKey,15*60000);return invalid();}
   const [u]=await db.select().from(s.users).where(eq(s.users.id,row.userId));
   if(!u||u.banned)return invalid();
   const already=await getPref(ctx,u.id,"emailVerified")==="1";
   await setPref(ctx,u.id,"emailVerified","1");
   if(!already&&hasPassword(u))
    await setPref(ctx,u.id,"passwordPreVerify","1");
   await setPref(ctx,u.id,"verifyCode","");await setPref(ctx,u.id,"verifyCodeExp","");
   await setPref(ctx,u.id,"verifyAttempts","");rateClear(ipKey);
   if(!already)await addExp(ctx,u.id,20);
   ctx.invalidateQueries();
   return done({emailVerified:true,alreadyVerified:already},
    "Email verified. Developer and group creation are unlocked.");}
  if(args.op==="login"){
   const ident=String(p.identifier||p.username||"").trim().toLowerCase();
   const password=String(p.password||"");
   if(!ident||!password)return fail(400,"Enter your username/email and password.");
   const rlKey="mobile-login:"+ident;
   // Bucket per-IP juga, supaya password spraying ke banyak akun dari
   // satu IP tetap kena batas (web: 30 gagal/15 menit per IP).
   const ipKey="mobile-login-ip:"+ipOf(ctx);
   const hits=(mobileLoginHits.get(rlKey)||[]).filter(t=>now-t<15*60000);
   const ipHits=(mobileLoginHits.get(ipKey)||[]).filter(t=>now-t<15*60000);
   if(hits.length>=10||ipHits.length>=30)
    return fail(429,"Too many sign-in attempts. Wait 15 minutes and try again.");
   const recordFail=()=>{hits.push(now);mobileLoginHits.set(rlKey,hits);
    ipHits.push(now);mobileLoginHits.set(ipKey,ipHits);};
   const all=await db.select().from(s.users);
   const u=all.find(x=>x.username.toLowerCase()===ident||x.email.toLowerCase()===ident);
   if(!u||u.passHash==="seeded-no-login"||!await verifyPassword(u.passHash,password)){
    recordFail();
    return fail(401,"Wrong username/email or password.");}
   if(u.banned)return fail(403,"This account has been banned by an admin.");
   if(u.totpEnabled&&u.totpSecret){
    if(!String(p.code||"").trim())return fail(401,"Enter the 6-digit code from your authenticator app.",{totpRequired:true});
    if(!await verifyTotp(ctx,u.id,u.totpSecret,String(p.code))){
     recordFail();
     return fail(401,"That authenticator code is not valid. Try the next code.",{totpRequired:true});}}
   mobileLoginHits.delete(rlKey);
   const issued=await issueDev(u);
   ctx.invalidateQueries();
   return done({...issued,user:await meOut(u)},"Welcome back, "+displayName(u)+"!");}
  // Login Google app: browser sistem membuka /api/auth/google/start?mode=app,
  // callback redirect suica://auth/google?code=<sekali pakai>, app menukar
  // di sini jadi token device smt_ persis login biasa. TOTP aktif ->
  // {totpRequired:true,pendingCode}, selesaikan di op googleTotp.
  if(args.op==="googleExchange"){
   const key="google-exchange:"+ipOf(ctx);
   if(rateExceeded(key,20,10*60000))
    return fail(429,"Terlalu banyak percobaan login Google. Tunggu beberapa menit lalu coba lagi ya.");
   rateRecord(key,10*60000);
   const userId=await consumeGoogleCode(String(p.code||""),"app",ctx,
    String(p.verifier||"")||undefined);
   if(!userId)
    return fail(401,"Kode login Google kedaluwarsa atau sudah dipakai. Coba login Google lagi ya.");
   const [u]=await db.select().from(s.users).where(eq(s.users.id,userId));
   if(!u||u.banned)return fail(403,"Akun ini tidak bisa masuk.");
   if(u.totpEnabled&&u.totpSecret){
    const pending=await issueGoogleCode(u.id,"totp-app",
     p.verifier?{challengeHash:await appAuthHash(String(p.verifier))}:undefined);
    return fail(401,"Masukkan kode authenticator kamu untuk menyelesaikan login Google.",
     {totpRequired:true,pendingCode:pending});}
   const issued=await issueDev(u);
   ctx.invalidateQueries();
   return done({...issued,user:await meOut(u)},"Selamat datang, "+displayName(u)+"!");}
  if(args.op==="googleTotp"){
   const r=await finishGoogleTotp(ctx,String(p.pendingCode||""),
    String(p.totpCode||p.code||""),"totp-app",
    String(p.verifier||"")||undefined);
   if("error" in r)return fail(401,r.error,{totpRequired:true});
   const issued=await issueDev(r.user);
   ctx.invalidateQueries();
   return done({...issued,user:await meOut(r.user)},
    "Selamat datang, "+displayName(r.user)+"!");}
  // Auth: token device smt_... atau token sesi web (untuk kelola device
  // dari web). Guest hanya boleh op baca.
  let user:typeof s.users.$inferSelect|null=null;let devId="";
  if(args.token.startsWith("smt_")){
   const smtFailKey="smt-fail:"+ipOf(ctx);
   if(rateExceeded(smtFailKey,30,10*60000))
    return fail(429,"Too many sign-in attempts. Wait a few minutes and try again.");
   const hash=await sha256Hex(args.token);
   const rows=await db.select().from(s.prefs).where(eq(s.prefs.key,"mobileTokens"));
   for(const row of rows){
    let devs:MDev[]=[];try{devs=JSON.parse(row.value||"[]");}catch{continue;}
    const dev=Array.isArray(devs)?devs.find(d=>d.hash===hash):null;
    if(!dev)continue;
    if(dev.expiresAt<=now)return fail(401,"Session expired. Sign in again.");
    const [u]=await db.select().from(s.users).where(eq(s.users.id,row.userId));
    if(!u)return fail(401,"Invalid token. Sign in again.");
    user=u;devId=dev.id;
    if(now-dev.lastUsedAt>3600000){dev.lastUsedAt=now;await saveDevs(u.id,devs.filter(d=>d.expiresAt>now));}
    break;}
   if(!user){rateRecord(smtFailKey,10*60000);
    return fail(401,"Invalid or revoked token. Sign in again.");}}
  else if(args.token){user=await me(ctx,args.token);
   if(!user)return fail(401,"Invalid or expired session. Sign in again.");}
  if(user?.banned)return fail(403,"This account has been banned by an admin.");
  const WRITE_OPS=["logout","revokeDevice","revokeOtherDevices","verifyResend","pushTest","bookmarkSet","bookmarkNote","ratingSet","progressSet","chapterUnmark","commentPost","commentDelete","commentLike","commentDislike","commentEdit","reviewSet","reviewDelete","act","notificationRead","notificationDelete","pushRegister","pushUnregister","bookmarkImport","unreadMark","report","pollVote","gifSearch","postCreate","postDelete","postReact","postLike","postPin","communityPin","communityClose","groupPostPin","groupPostClose","momentCreate","momentDelete","momentLike","momentDislike","postDislike",
   "commentUpvote","commentDownvote","momentUpvote","momentDownvote",
   "postUpvote","postDownvote","uploadInfo","uploadCreateSeries","uploadPage","uploadCreateChapter","uploadUpdateChapter","uploadPublishReady","uploadDeleteChapter","uploadUpdateSeries","uploadSeriesArt","uploadCharacterSave","uploadCharacterDelete","uploadSearchCandidates","uploadDeleteSeries","adminSummary","adminReports","adminReportAction","adminSettings","adminSaveSettings"];
  if(WRITE_OPS.includes(args.op)&&!user)return fail(401,"Sign in first.");
  if(site.maintenance&&user?.role!=="admin"&&args.op!=="logout")
   return fail(503,site.maintenanceMessage||"Suica is under maintenance.");
  const adultOk=user?await adultOptedIn(ctx,user):false;
  const serVisible=(x:typeof s.series.$inferSelect)=>
   (user?.role==="admin"||x.uploaderId===user?.id||!x.hidden)&&seriesVisibleTo(user,adultOk,x);
  const chapterReadable=async(ch:typeof s.chapters.$inferSelect):Promise<boolean>=>{
   const [ser]=await db.select().from(s.series).where(eq(s.series.id,ch.seriesId));
   if(!ser||!serVisible(ser))return false;
   if(ch.status==="published")return true;
   if(user&&(user.role==="admin"||ch.uploaderId===user.id))return true;
   if(user&&ch.groupId!=null){
    // Sama seperti canViewChapter web: hanya grup upload/scanlator,
    // dan hanya owner atau role Uploader ke atas. Member biasa tidak
    // boleh membaca draft/review/rejected lewat app.
    const [g]=await db.select().from(s.groups).where(eq(s.groups.id,ch.groupId));
    if(g&&UPLOAD_GROUP_TYPES.includes(g.type)){
     if(g.ownerId===user.id)return true;
     const [mem]=await db.select().from(s.groupMembers)
      .where(and(eq(s.groupMembers.groupId,ch.groupId),eq(s.groupMembers.userId,user.id)));
     if(mem&&roleRank(normRole(mem.role))>=2)return true;}}
   if(ch.status==="scheduled"){
    if(ch.scheduledAt&&ch.scheduledAt.getTime()<=now)return true;
    if(!site.premiumEnabled)return true;
    return hasPremium(ctx,user);}
   return false;};
  // Agregat asli sekali per request: rating dari baris ratings (bukan
   // kolom seed), bookmark count, jumlah chapter terbit/terjadwal.
  let aggCache:any=null;
  const aggData=async()=>{if(aggCache)return aggCache;
   const [ratingRows,bmRows,chRows]=await Promise.all([
    db.select({seriesId:s.ratings.seriesId,score:s.ratings.score,createdAt:s.ratings.createdAt}).from(s.ratings),
    db.select({seriesId:s.bookmarks.seriesId}).from(s.bookmarks),
    db.select({seriesId:s.chapters.seriesId,status:s.chapters.status,createdAt:s.chapters.createdAt}).from(s.chapters)]);
   const rating=new Map<number,{sum:number;n:number}>();
   for(const r of ratingRows){const c=rating.get(r.seriesId)||{sum:0,n:0};
    c.sum+=r.score;c.n++;rating.set(r.seriesId,c);}
   const bookmarks=new Map<number,number>();
   for(const r of bmRows)bookmarks.set(r.seriesId,(bookmarks.get(r.seriesId)||0)+1);
   const chapters=new Map<number,number>();
   const latestChapterAt=new Map<number,Date>();
   for(const r of chRows){
    if(r.status==="published"||r.status==="scheduled")
     chapters.set(r.seriesId,(chapters.get(r.seriesId)||0)+1);
    // Updates For You web: chapter published terbaru saja (scheduled
    // tidak ikut), buat urutan rail bookmark di app.
    if(r.status==="published"&&(!latestChapterAt.has(r.seriesId)||
     r.createdAt>latestChapterAt.get(r.seriesId)!))
     latestChapterAt.set(r.seriesId,r.createdAt);}
   aggCache={rating,bookmarks,chapters,latestChapterAt,ratingRows};return aggCache;};
  const splitList=(v:string)=>String(v||"").split(",").map(x=>x.trim()).filter(Boolean);
  const card=async(x:typeof s.series.$inferSelect,bm?:string|null)=>{
   const agg=await aggData();const r=agg.rating.get(x.id);
   return{id:x.id,publicId:x.publicId,title:x.title,
    altTitles:splitList(x.altTitles),type:normalizeSeriesType(x.type),status:x.status,
    demographic:x.demographic||"",contentRating:x.contentRating||"",
    genres:splitList(x.genres),tags:splitList(x.tags),
    synopsis:x.synopsis,author:x.author,artist:x.artist,year:x.year,
    rating:r?Math.round(r.sum/r.n*10)/10:0,ratingCount:r?.n||0,
    views:x.views,bookmarkCount:agg.bookmarks.get(x.id)||0,
    follows:agg.bookmarks.get(x.id)||0,chapterCount:agg.chapters.get(x.id)||0,
    adult:!!x.adult,featured:!!x.featured,
    coverUrl:(x.coverBlobKey?await ctx.blobs.getUrl(x.coverBlobKey).catch(()=>null):null),
    bannerUrl:(x.bannerBlobKey?await ctx.blobs.getUrl(x.bannerBlobKey).catch(()=>null):null),
    createdAt:x.createdAt.toISOString(),updatedAt:x.updatedAt.toISOString(),
    latestChapterAt:agg.latestChapterAt.get(x.id)?.toISOString()??null,
    bookmarkStatus:bm??null};};
  const visibleSeries=async()=>(await db.select().from(s.series)).filter(serVisible);
  const bookmarkMap=async()=>{const m=new Map<number,string>();
   if(user)for(const b of await db.select().from(s.bookmarks).where(eq(s.bookmarks.userId,user.id)))m.set(b.seriesId,b.status);
   return m;};
  // API-2: statistik unread bookmark per seri. Total = chapter
  // published/scheduled yang terbaca akun ini (scheduled early hanya
  // bila chapterReadable: premium/admin/uploader/grup upload, atau
  // premium mati; draft/rejected tidak pernah ikut, sama chaptersOf
  // web). Read = chapter_reads (selesai >=90%) + chapter history
  // terakhir per seri — cermin bmReadSet web tanpa localStorage
  // readChapters (itu hanya ada di browser, tidak bisa direplikasi
  // server). Pemanggil wajib memastikan seri terlihat akun ini.
  const bookmarkStats=async(seriesIds:number[])=>{
   const out=new Map<number,{chaptersTotal:number;chaptersRead:number;
    unreadCount:number;nextChapter:{id:number;number:number}|null}>();
   if(!user||!seriesIds.length)return out;
   const [chRows,readRows,histRows]=await Promise.all([
    db.select().from(s.chapters).where(inArray(s.chapters.seriesId,seriesIds)),
    db.select().from(s.chapterReads).where(eq(s.chapterReads.userId,user.id)),
    db.select().from(s.history).where(eq(s.history.userId,user.id))]);
   const readSet=new Set([...readRows.map(r=>r.chapterId),
    ...histRows.map(h=>h.chapterId)]);
   const histBySeries=new Map(histRows.map(h=>[h.seriesId,h.chapterId]));
   const bySeries=new Map<number,typeof chRows>();
   for(const c of chRows){const arr=bySeries.get(c.seriesId)||[];
    arr.push(c);bySeries.set(c.seriesId,arr);}
   for(const sid of seriesIds){
    const chs=(bySeries.get(sid)||[])
     .filter(c=>c.status==="published"||c.status==="scheduled")
     .sort((a,b)=>a.number-b.number||a.id-b.id);
    const readable:typeof chs=[];
    for(const c of chs)
     if(c.status==="published"||await chapterReadable(c))readable.push(c);
    const read=readable.filter(c=>readSet.has(c.id)).length;
    // Bab berikutnya sama web: unread pertama setelah posisi history,
    // bila tidak ada (lompat bab) unread pertama.
    const cur=readable.find(c=>c.id===histBySeries.get(sid));
    const next=readable.find(c=>!readSet.has(c.id)&&(!cur||c.number>cur.number))
     ||readable.find(c=>!readSet.has(c.id));
    out.set(sid,{chaptersTotal:readable.length,chaptersRead:read,
     unreadCount:readable.length-read,
     nextChapter:next?{id:next.id,number:next.number}:null});}
   return out;};
  // --- helper payload kaya (badge samping username di semua permukaan) ---
  const listParam=(v:any):string[]=>Array.isArray(v)?v.map((x:any)=>String(x).trim()).filter(Boolean)
   :typeof v==="string"&&v.trim()?v.split(",").map(x=>x.trim()).filter(Boolean):[];
  const pageParam=()=>({limit:Math.max(1,Math.min(100,Number(p.limit)||50)),
   offset:Math.max(0,Number(p.offset)||0)});
  // Cursor paging fase2 (search/searchEntities): offset opaque
  // base64url {o}, pola sama cursor communityFeed. -1 = cursor rusak
  // (400), null = tidak ada cursor (pakai offset lama bila ada).
  const encCursor=(o:number)=>btoa(JSON.stringify({o}))
   .replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
  const decCursor=():number|null=>{
   if(p.cursor===undefined||p.cursor===null||p.cursor==="")return null;
   try{const v=JSON.parse(atob(String(p.cursor)
     .replace(/-/g,"+").replace(/_/g,"/")));
    if(!v||!Number.isInteger(v.o)||v.o<0)throw new Error("bad cursor");
    return v.o;}
   catch{return-1;}};
  let premiumIdsCache:Set<number>|null=null;
  const badgeCache=new Map<number,any>();
  const badgeFor=async(users:(typeof s.users.$inferSelect)[])=>{
   const missing=users.filter(u=>!badgeCache.has(u.id));
   if(missing.length){
    if(!premiumIdsCache)premiumIdsCache=await premiumUserIds(ctx);
    const data=await loadBadgeData(ctx,missing,premiumIdsCache,site.premiumEnabled);
    for(const u of missing)badgeCache.set(u.id,data.get(u.id));}
   return badgeCache;};
  const userOut=async(u:typeof s.users.$inferSelect)=>{
   await badgeFor([u]);const bd=badgeCache.get(u.id);
   if(!premiumIdsCache)premiumIdsCache=await premiumUserIds(ctx);
   return{id:u.id,publicId:u.publicId,username:u.username,
    profileName:displayName(u),role:u.role,bio:u.bio,hue:u.hue,
    avatarUrl:(u.avatarBlobKey?await ctx.blobs.getUrl(u.avatarBlobKey).catch(()=>null):null),
    bannerUrl:(u.bannerBlobKey?await ctx.blobs.getUrl(u.bannerBlobKey).catch(()=>null):null),
    premium:site.premiumEnabled&&(premiumIdsCache.has(u.id)||u.role==="admin"),
    emailVerified:await isVerified(u.id),
    reputation:bd?.stats.reputation||0,
    equippedBadges:bd?.equippedBadges||[],
    badges:badgeDetail(bd?.stats,bd?.equippedBadges||[],bd?.showNameBadges!==false),
    showNameBadges:bd?.showNameBadges!==false,
    createdAt:u.createdAt.toISOString()};};
  const usersById=async(ids:number[])=>{
   const uniq=[...new Set(ids.filter(Boolean))];
   if(!uniq.length)return new Map<number,typeof s.users.$inferSelect>();
   const rows=await db.select().from(s.users).where(inArray(s.users.id,uniq));
   await badgeFor(rows);
   return new Map(rows.map(u=>[u.id,u]));};
  // Poll menempel ke owner; bentuk sama bootstrap web.
  const pollMap=async(ownerType:string,ownerIds:number[])=>{
   const out=new Map<number,any>();const ids=[...new Set(ownerIds.filter(Boolean))];
   if(!ids.length)return out;
   const polls=await db.select().from(s.polls)
    .where(and(eq(s.polls.ownerType,ownerType),inArray(s.polls.ownerId,ids)));
   if(!polls.length)return out;
   const votes=await db.select().from(s.pollVotes)
    .where(inArray(s.pollVotes.pollId,polls.map(x=>x.id)));
   for(const poll of polls){
    let texts:string[]=[];try{const v=JSON.parse(poll.options);
     if(Array.isArray(v))texts=v.map((o:any)=>String(o));}catch{/* poll rusak */}
    const mine=votes.filter(v=>v.pollId===poll.id);
    out.set(poll.ownerId,{id:poll.id,ownerType:poll.ownerType,ownerId:poll.ownerId,
     question:poll.question,multiple:!!poll.multiple,endsAt:poll.endsAt,
     options:texts.map((text,idx)=>({text,
      votes:mine.filter(v=>v.optionIdx===idx).length})),
     myVotes:user?mine.filter(v=>v.userId===user.id).map(v=>v.optionIdx).sort((a,b)=>a-b):[],
     totalVotes:mine.length});}
   return out;};
  // Komentar/review kaya: author+badge, gambar, poll, rating penulis
  // (review), jumlah balasan, vote saya (likes lama = skor net).
  const commentOut=async(rows:(typeof s.comments.$inferSelect)[])=>{
   const authors=await usersById(rows.map(c=>c.userId));
   const polls=await pollMap("comment",rows.map(c=>c.id));
   const liked=new Set(user?(await getPref(ctx,user.id,"likedComments")).split(",").filter(Boolean):[]);
   const disliked=new Set(user?(await getPref(ctx,user.id,"dislikedComments")).split(",").filter(Boolean):[]);
   const replyCounts=new Map<number,number>();
   if(rows.length){
    const replies=await db.select({parentId:s.comments.parentId}).from(s.comments)
     .where(inArray(s.comments.parentId,rows.map(c=>c.id)));
    for(const r of replies)if(r.parentId)
     replyCounts.set(r.parentId,(replyCounts.get(r.parentId)||0)+1);}
   const ratingOf=new Map<string,number>();
   const reviewSeries=[...new Set(rows.filter(c=>c.kind==="review"&&c.seriesId).map(c=>c.seriesId!))];
   if(reviewSeries.length){
    const rr=await db.select().from(s.ratings)
     .where(inArray(s.ratings.seriesId,reviewSeries));
    for(const r of rr)ratingOf.set(r.userId+":"+r.seriesId,r.score);}
   const out:any[]=[];
   for(const c of rows){const a=authors.get(c.userId);if(!a||a.banned)continue;
    out.push({id:c.id,parentId:c.parentId,kind:c.kind,body:c.body,
     seriesId:c.seriesId,chapterId:c.chapterId,momentId:c.momentId,
     listId:c.listId,groupId:c.groupId,groupPostId:c.groupPostId,
     communityPostId:c.communityPostId,
     imageUrl:c.imageBlobKey?await ctx.blobs.getUrl(c.imageBlobKey).catch(()=>null):null,
     poll:polls.get(c.id)||null,likes:c.likes,score:c.likes,
     myVote:liked.has(String(c.id))?1:disliked.has(String(c.id))?-1:0,
     likedByMe:liked.has(String(c.id)),dislikedByMe:disliked.has(String(c.id)),
     replyCount:replyCounts.get(c.id)||0,
     authorRating:c.kind==="review"&&c.seriesId
      ?ratingOf.get(c.userId+":"+c.seriesId)??null:null,
     hidden:!!c.hidden,createdAt:c.createdAt.toISOString(),
     author:await userOut(a),mine:c.userId===user?.id});}
   return out;};
  const momentOut=async(rows:(typeof s.moments.$inferSelect)[])=>{
   const authors=await usersById(rows.map(m=>m.userId));
   const serRows=rows.length?await db.select().from(s.series)
    .where(inArray(s.series.id,[...new Set(rows.map(m=>m.seriesId))])):[];
   const serById=new Map(serRows.map(x=>[x.id,x]));
   const chRows=rows.some(m=>m.chapterId)?await db.select().from(s.chapters)
    .where(inArray(s.chapters.id,[...new Set(rows.map(m=>m.chapterId).filter(Boolean) as number[])])):[];
   const chById=new Map(chRows.map(x=>[x.id,x]));
   const liked=new Set(user?(await getPref(ctx,user.id,"likedMoments")).split(",").filter(Boolean):[]);
   const disliked=new Set(user?(await getPref(ctx,user.id,"dislikedMoments")).split(",").filter(Boolean):[]);
   const commentCounts=new Map<number,number>();
   if(rows.length){
    const cs=await db.select({momentId:s.comments.momentId}).from(s.comments)
     .where(inArray(s.comments.momentId,rows.map(m=>m.id)));
    for(const c of cs)if(c.momentId)
     commentCounts.set(c.momentId,(commentCounts.get(c.momentId)||0)+1);}
   const out:any[]=[];
   for(const m of rows){const a=authors.get(m.userId);const ser=serById.get(m.seriesId);
    if(!a||a.banned||!ser||!serVisible(ser))continue;
    // Moment chapter early tidak bocor lewat profil/detail ke free.
    if(m.chapterId){const mch=chById.get(m.chapterId);
     if(!mch||!await chapterReadable(mch))continue;}
    let imageUrl=m.imageBlobKey?await ctx.blobs.getUrl(m.imageBlobKey).catch(()=>null):null;
    if(!imageUrl&&m.chapterId&&m.pageIndex!==null&&m.pageIndex!==undefined){
     const pages=await db.select().from(s.chapterPages)
      .where(eq(s.chapterPages.chapterId,m.chapterId)).orderBy(asc(s.chapterPages.idx));
     const page=pages[m.pageIndex];
     if(page)imageUrl=await ctx.blobs.getUrl(page.blobKey).catch(()=>null);}
    out.push({id:m.id,seriesId:m.seriesId,seriesTitle:ser.title,
     seriesType:normalizeSeriesType(ser.type),
     coverUrl:ser.coverBlobKey?await ctx.blobs.getUrl(ser.coverBlobKey).catch(()=>null):null,
     chapterId:m.chapterId,chapterNumber:m.chapterId?chById.get(m.chapterId)?.number??null:null,
     note:m.note,quote:m.quote,pageIndex:m.pageIndex,spoiler:!!m.spoiler,
     imageUrl,likes:m.likes,score:m.likes,
     myVote:liked.has(String(m.id))?1:disliked.has(String(m.id))?-1:0,
     likedByMe:liked.has(String(m.id)),dislikedByMe:disliked.has(String(m.id)),
     commentCount:commentCounts.get(m.id)||0,
     createdAt:m.createdAt.toISOString(),author:await userOut(a),
     mine:m.userId===user?.id});}
   return out;};
  const groupOut=async(g:typeof s.groups.$inferSelect)=>{
   let myRole="";let following=false;
   if(user){
    if(g.ownerId===user.id||user.role==="admin")myRole="Leader";
    else{const [mem]=await db.select().from(s.groupMembers)
      .where(and(eq(s.groupMembers.groupId,g.id),eq(s.groupMembers.userId,user.id)));
     if(mem)myRole=normRole(mem.role);}
    const [fol]=await db.select().from(s.groupFollows)
     .where(and(eq(s.groupFollows.groupId,g.id),eq(s.groupFollows.userId,user.id)));
    following=!!fol;}
   return{id:g.id,publicId:g.publicId,name:g.name,description:g.description,
    type:g.type,tag:g.tag,verified:!!g.verified,link:g.link,
    translates:g.translates,members:g.members,followers:g.followers,
    hue:g.hue,ownerId:g.ownerId,
    iconUrl:g.iconBlobKey?await ctx.blobs.getUrl(g.iconBlobKey).catch(()=>null):null,
    bannerUrl:g.bannerBlobKey?await ctx.blobs.getUrl(g.bannerBlobKey).catch(()=>null):null,
    myRole,member:!!myRole,following,
    createdAt:g.createdAt.toISOString()};};
  // Delegasi ke logika act web yang sama (sesi sementara), dipakai op
  // commentPost/reviewSet/act supaya business logic tidak diduplikasi.
  const actAs=async(kind:string,payload:any)=>{
   const sess="mob-"+crypto.randomUUID();
   await db.insert(s.sessions).values({token:sess,userId:user!.id});
   try{
    const r:any=await selfActions().act!.handler(ctx,{token:sess,kind,
     payload:JSON.stringify(payload||{})});
    let data:any=null;try{data=r.data?JSON.parse(r.data):null;}catch{data=r.data;}
    return{ok:!!r.ok,message:String(r.message||""),data};
   }finally{await db.delete(s.sessions).where(eq(s.sessions.token,sess)).catch(()=>undefined);}};
  const SORTS=["Most Popular","Trending Now","Highest Rated","Most Followed",
   "Most Viewed","Recently Updated","Recently Added","Oldest Added","Title A–Z",
   "Title Z–A","Most Chapters","Fewest Chapters","Newest Year","Oldest Year",
   "Rating: Low to High","Views: Low to High","Follows: Low to High","Random"];
  const filtersOut=(all:(typeof s.series.$inferSelect)[])=>{
   const count=(vals:string[])=>{const m=new Map<string,number>();
    for(const v of vals)m.set(v,(m.get(v)||0)+1);
    return[...m.entries()].map(([name,n])=>({name,count:n}))
     .sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));};
   const genres=count(all.flatMap(x=>splitList(x.genres)));
   for(const g of site.customGenres)
    if(!genres.some(x=>x.name.toLowerCase()===g.toLowerCase()))
     genres.push({name:g,count:0});
   const tags=count(all.flatMap(x=>splitList(x.tags)));
   for(const t of site.customTags)
    if(!tags.some(x=>x.name.toLowerCase()===t.toLowerCase()))
     tags.push({name:t,count:0});
   const years=all.map(x=>x.year).filter(Boolean);
   return{types:SERIES_TYPES,statuses:["Ongoing","Completed","Hiatus"],
    genres,tags,demographics:DEMOGRAPHICS,contentRatings:CONTENT_RATINGS,
    sorts:SORTS,yearMin:years.length?Math.min(...years):null,
    yearMax:years.length?Math.max(...years):null};};
  // Sumber translasi per chapter + agregat per seri, satu aturan
  // key/label buat payload series maupun chapter (reader ganti
  // sumber): official / credit:<nama> / group:<id> / user:<id>
  // legacy. `of(c)` = sumber satu chapter; `sources` = bentuk yang
  // sama seperti sources detail seri (coverage/range/votes).
  const sourceInfo=async(seriesId:number,
   rows:(typeof s.chapters.$inferSelect)[])=>{
   const gIds=[...new Set(rows.map(c=>c.groupId).filter(Boolean) as number[])];
   const uIds=[...new Set(rows.map(c=>c.uploaderId).filter(Boolean) as number[])];
   const [gRows,uRows,votes]=await Promise.all([
    gIds.length?db.select().from(s.groups).where(inArray(s.groups.id,gIds)):[],
    uIds.length?db.select().from(s.users).where(inArray(s.users.id,uIds)):[],
    db.select().from(s.sourceVotes).where(eq(s.sourceVotes.seriesId,seriesId))]);
   const groupById=new Map(gRows.map(g=>[g.id,g]));
   const userById=new Map(uRows.map(u=>[u.id,u]));
   const of=(c:typeof s.chapters.$inferSelect)=>{
    if(c.sourceType==="official")
     return{key:"official",type:"official",label:"Official",groupId:null,userId:null};
    if(c.sourceType==="credit"&&c.sourceName)
     return{key:"credit:"+c.sourceName.toLowerCase(),type:"credit",
      label:c.sourceName,groupId:null,userId:null};
    if(c.groupId&&groupById.has(c.groupId)&&(c.sourceType==="group"||!c.sourceType))
     return{key:"group:"+c.groupId,type:"group",
      label:groupById.get(c.groupId)!.name,groupId:c.groupId,userId:null};
    if(c.uploaderId){const uu=userById.get(c.uploaderId);
     return{key:"user:"+c.uploaderId,type:"user",
      label:uu?displayName(uu):"Suica team",groupId:null,userId:c.uploaderId};}
    if(c.sourceName)
     return{key:"credit:"+c.sourceName.toLowerCase(),type:"credit",
      label:c.sourceName,groupId:null,userId:null};
    return{key:"user:0",type:"user",label:"Suica team",groupId:null,userId:null};};
   const totalNumbers=new Set(rows.map(c=>c.number)).size;
   const map=new Map<string,any>();
   for(const c of rows){const src=of(c);
    const cur=map.get(src.key)||{...src,numbers:new Set<number>(),chapterCount:0};
    cur.numbers.add(c.number);cur.chapterCount++;map.set(src.key,cur);}
   const myVote=user?votes.find(v=>v.userId===user.id):undefined;
   const sources=[...map.values()].map(src=>{
    const nums=[...src.numbers].sort((a:number,b:number)=>a-b);
    return{key:src.key,type:src.type,label:src.label,groupId:src.groupId,
     userId:src.userId,chapterCount:src.chapterCount,
     coverage:totalNumbers?Math.round(nums.length/totalNumbers*100):0,
     range:nums.length?(nums.length===1?"Ch. "+nums[0]
      :"Ch. "+nums[0]+"–"+nums[nums.length-1]):"",
     votes:votes.filter(v=>v.sourceKey===src.key).length,
     totalVotes:votes.length,voted:!!myVote&&myVote.sourceKey===src.key};})
    .sort((a,b)=>b.votes-a.votes||b.chapterCount-a.chapterCount);
   return{sources,of,groupById};};
  // --- fase4 API-3: aktivitas/statistik profil, my comments/posts,
  // saved, liked chapters. Visibilitas cermin bootstrap web
  // (commentVisible/postVisible/chapterVisible): scope hidden/18+/
  // grup invite/DM orang lain tidak bocor lewat op baru; guest hanya
  // activity publik di payload profile. Angka statistik cermin
  // halaman Statistics web (dihitung client dari bootstrap): sumber
  // sama, tapi query baris sendiri langsung (tanpa jendela bootstrap
  // 600 komentar/400 post global) dan tersaring visibilitas yang sama.
  const previewText=(body:string)=>{
   const text=(isNovelHtml(body)?novelContentToText(body):body)
    .replace(/!\[[^\]]*\]\([^)]*\)/g," ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g,"$1")
    .replace(/[*_~`#>]/g,"").replace(/\s+/g," ").trim();
   return text.length>200?text.slice(0,200).trimEnd()+"…":text;};
  const fase4Rate=()=>{
   const key="mobile-fase4:"+(user?"u:"+user.id:"ip:"+ipOf(ctx));
   if(rateExceeded(key,120,60000))return true;
   rateRecord(key,60000);return false;};
  let visCache:any=null;
  const visCtx=async()=>{
   if(visCache)return visCache;
   const [allSeries,allGroups,allUsers,memberRows]=await Promise.all([
    db.select().from(s.series),db.select().from(s.groups),
    db.select({id:s.users.id,banned:s.users.banned}).from(s.users),
    user?db.select().from(s.groupMembers)
     .where(eq(s.groupMembers.userId,user.id)):[]]);
   const groupById=new Map(allGroups.map(g=>[g.id,g]));
   const uploadGroupIds=new Set<number>();
   if(user)for(const g of allGroups)
    if(UPLOAD_GROUP_TYPES.includes(g.type)&&(g.ownerId===user.id
     ||memberRows.some(m=>m.groupId===g.id
      &&roleRank(normRole(m.role))>=2)))uploadGroupIds.add(g.id);
   visCache={serById:new Map(allSeries.filter(serVisible)
     .map(x=>[x.id,x])),
    groupById,memberGroupIds:new Set(memberRows.map(m=>m.groupId)),
    uploadGroupIds,forumAdult:await forumAdultOk(ctx,user),
    bannedIds:new Set(allUsers.filter(u=>u.banned).map(u=>u.id)),
    premium:user?await hasPremium(ctx,user):false};
   return visCache;};
  // Aturan chapterReadable yang sama, versi batch (tanpa query per bab).
  const readableChapter=(vc:any,ch:typeof s.chapters.$inferSelect)=>
   vc.serById.has(ch.seriesId)&&(ch.status==="published"
    ||!!(user&&(user.role==="admin"||ch.uploaderId===user.id
     ||(ch.groupId!=null&&vc.uploadGroupIds.has(ch.groupId))))
    ||(ch.status==="scheduled"
     &&((!!ch.scheduledAt&&ch.scheduledAt.getTime()<=now)
      ||!site.premiumEnabled||vc.premium)));
  const groupVisibleOf=(vc:any,gid:number)=>{
   const g=vc.groupById.get(gid);
   return !!g&&groupContentVisible(user,g,vc.memberGroupIds);};
  const filterComments=async(rows:(typeof s.comments.$inferSelect)[])=>{
   if(!rows.length)return rows;
   const vc=await visCtx();
   const ids=(k:"momentId"|"chapterId"|"listId"|"groupPostId"|"communityPostId")=>
    [...new Set(rows.map(c=>c[k]).filter(Boolean) as number[])];
   const [moments,chapters,lists,groupPosts,community]=await Promise.all([
    ids("momentId").length?db.select().from(s.moments)
     .where(inArray(s.moments.id,ids("momentId"))):[],
    ids("chapterId").length?db.select().from(s.chapters)
     .where(inArray(s.chapters.id,ids("chapterId"))):[],
    ids("listId").length?db.select().from(s.lists)
     .where(inArray(s.lists.id,ids("listId"))):[],
    ids("groupPostId").length?db.select().from(s.groupPosts)
     .where(inArray(s.groupPosts.id,ids("groupPostId"))):[],
    ids("communityPostId").length?db.select().from(s.communityPosts)
     .where(inArray(s.communityPosts.id,ids("communityPostId"))):[]]);
   const momentById=new Map(moments.map(m=>[m.id,m]));
   const chapterById=new Map(chapters.map(c=>[c.id,c]));
   const listById=new Map(lists.map(l=>[l.id,l]));
   const groupPostById=new Map(groupPosts.map(x=>[x.id,x]));
   const communityById=new Map(community.map(x=>[x.id,x]));
   // Chapter moment ikut dicek terbaca (cermin bootstrap).
   const momentChIds=[...new Set(moments.map(m=>m.chapterId)
    .filter(Boolean) as number[])];
   const momentChapters=momentChIds.length?await db.select()
    .from(s.chapters).where(inArray(s.chapters.id,momentChIds)):[];
   for(const c of momentChapters)chapterById.set(c.id,c);
   return rows.filter(c=>{
    if(vc.bannedIds.has(c.userId))return false;
    if(c.hidden&&!(user&&(user.role==="admin"||c.userId===user.id)))
     return false;
    if(c.momentId){const m=momentById.get(c.momentId);
     if(!m||vc.bannedIds.has(m.userId)||!vc.serById.has(m.seriesId))
      return false;
     if(m.chapterId){const mch=chapterById.get(m.chapterId);
      if(!mch||!readableChapter(vc,mch))return false;}}
    if(c.seriesId&&!vc.serById.has(c.seriesId))return false;
    if(c.chapterId){const ch=chapterById.get(c.chapterId);
     if(!ch||!readableChapter(vc,ch))return false;}
    if(c.listId){const l=listById.get(c.listId);
     if(!l||(!l.isPublic&&l.userId!==user?.id))return false;}
    if(c.groupId&&!groupVisibleOf(vc,c.groupId))return false;
    if(c.groupPostId){const post=groupPostById.get(c.groupPostId);
     if(!post||!groupVisibleOf(vc,post.groupId))return false;}
    if(c.communityPostId){const cp=communityById.get(c.communityPostId);
     if(!cp||!communityPostVisible(user,vc.forumAdult,cp,vc.bannedIds))
      return false;}
    return true;});};
  const filterPosts=async(rows:(typeof s.posts.$inferSelect)[])=>{
   const vc=await visCtx();
   return rows.filter(x=>{
    if(vc.bannedIds.has(x.userId))return false;
    if(x.hidden&&!(user&&(user.role==="admin"||x.userId===user.id)))
     return false;
    if(x.channel.startsWith("dm:")){
     const pair=parseDmChannel(x.channel);
     return pair?!!user&&pair.includes(user.id)
      :!!user&&x.userId===user.id;}
    if(x.channel.startsWith("group:"))
     return groupVisibleOf(vc,Number(x.channel.slice(6)));
    if(x.channel.startsWith("wall:"))return true;
    return COMMUNITY_CHANNELS.includes(x.channel)
     ||!!(user&&x.userId===user.id);});};
  const filterMoments=async(rows:(typeof s.moments.$inferSelect)[])=>{
   if(!rows.length)return rows;
   const vc=await visCtx();
   const chIds=[...new Set(rows.map(m=>m.chapterId)
    .filter(Boolean) as number[])];
   const chapters=chIds.length?await db.select().from(s.chapters)
    .where(inArray(s.chapters.id,chIds)):[];
   const chapterById=new Map(chapters.map(c=>[c.id,c]));
   return rows.filter(m=>{
    if(vc.bannedIds.has(m.userId)||!vc.serById.has(m.seriesId))
     return false;
    if(m.chapterId){const ch=chapterById.get(m.chapterId);
     if(!ch||!readableChapter(vc,ch))return false;}
    return true;});};
  const filterCommunity=async(
   rows:(typeof s.communityPosts.$inferSelect)[])=>{
   const vc=await visCtx();
   return rows.filter(cp=>
    communityPostVisible(user,vc.forumAdult,cp,vc.bannedIds));};
  const filterGroupPosts=async(
   rows:(typeof s.groupPosts.$inferSelect)[])=>{
   const vc=await visCtx();
   return rows.filter(x=>!vc.bannedIds.has(x.userId)
    &&groupVisibleOf(vc,x.groupId));};
  const filterLists=async(rows:(typeof s.lists.$inferSelect)[])=>{
   const vc=await visCtx();
   return rows.filter(l=>!vc.bannedIds.has(l.userId)
    &&(!!l.isPublic||l.userId===user?.id));};
  const prefSet=async(key:string)=>new Set(user
   ?(await getPref(ctx,user.id,key)).split(",").filter(Boolean):[]);
  const commentCountsOf=async(col:"communityPostId"|"groupPostId",
   ids:number[])=>{
   const out=new Map<number,number>();
   if(!ids.length)return out;
   const rows=await db.select().from(s.comments)
    .where(inArray(s.comments[col],ids));
   for(const c of await filterComments(rows)){
    const k=c[col];if(k)out.set(k,(out.get(k)||0)+1);}
   return out;};
  // Komentar + konteks tujuan tap (judul seri/nomor bab/nama list/grup)
  // + savedByMe; bentuk dasar commentOut yang sudah ada.
  const commentEnrich=async(rows:(typeof s.comments.$inferSelect)[])=>{
   const vc=await visCtx();
   const base=await commentOut(rows);
   const byId=new Map(base.map((c:any)=>[c.id,c]));
   const saved=await prefSet("savedComments");
   const chIds=[...new Set(rows.map(c=>c.chapterId)
    .filter(Boolean) as number[])];
   const chapters=chIds.length?await db.select().from(s.chapters)
    .where(inArray(s.chapters.id,chIds)):[];
   const chapterById=new Map(chapters.map(c=>[c.id,c]));
   const listIds=[...new Set(rows.map(c=>c.listId)
    .filter(Boolean) as number[])];
   const lists=listIds.length?await db.select().from(s.lists)
    .where(inArray(s.lists.id,listIds)):[];
   const listById=new Map(lists.map(l=>[l.id,l]));
   const out:any[]=[];
   for(const c of rows){const b=byId.get(c.id);if(!b)continue;
    const ser=c.seriesId?vc.serById.get(c.seriesId):undefined;
    const type=c.momentId?"moment":c.chapterId?"chapter"
     :c.seriesId?"series":c.listId?"list"
     :c.groupPostId?"groupPost":c.communityPostId?"communityPost"
     :c.groupId?"group":"community";
    out.push({...b,savedByMe:saved.has(String(c.id)),
     context:{type,seriesId:c.seriesId||null,
      seriesTitle:ser?.title||null,
      coverUrl:ser?.coverBlobKey
       ?await ctx.blobs.getUrl(ser.coverBlobKey).catch(()=>null):null,
      chapterId:c.chapterId||null,
      chapterNumber:c.chapterId
       ?chapterById.get(c.chapterId)?.number??null:null,
      listId:c.listId||null,listName:c.listId
       ?listById.get(c.listId)?.name||null:null,
      groupId:c.groupId||null,groupName:c.groupId
       ?vc.groupById.get(c.groupId)?.name||null:null,
      groupPostId:c.groupPostId||null,
      communityPostId:c.communityPostId||null,
      momentId:c.momentId||null}});}
   return out;};
  const chatPostOut=async(rows:(typeof s.posts.$inferSelect)[])=>{
   const authors=await usersById(rows.map(x=>x.userId));
   const polls=await pollMap("post",rows.map(x=>x.id));
   const [up,down,saved]=await Promise.all([prefSet("likedPosts"),
    prefSet("dislikedPosts"),prefSet("savedPosts")]);
   const out:any[]=[];
   for(const x of rows){const a=authors.get(x.userId);
    if(!a||a.banned)continue;
    out.push({id:x.id,channel:x.channel,body:x.body,
     parentId:x.parentId,hidden:!!x.hidden,
     imageUrl:x.imageBlobKey
      ?await ctx.blobs.getUrl(x.imageBlobKey).catch(()=>null):null,
     likes:x.likes,score:x.likes,
     myVote:up.has(String(x.id))?1:down.has(String(x.id))?-1:0,
     savedByMe:saved.has(String(x.id)),pinned:!!x.pinned,
     reactions:parseReactions(x.reactions),
     poll:polls.get(x.id)||null,
     createdAt:x.createdAt.toISOString(),
     author:await userOut(a),mine:x.userId===user?.id});}
   return out;};
  const threadOut=async(rows:(typeof s.communityPosts.$inferSelect)[])=>{
   const authors=await usersById(rows.map(x=>x.userId));
   const polls=await pollMap("communityPost",rows.map(x=>x.id));
   const counts=await commentCountsOf("communityPostId",
    rows.map(x=>x.id));
   const [up,down,saved]=await Promise.all([
    prefSet("likedCommunityPosts"),prefSet("dislikedCommunityPosts"),
    prefSet("savedCommunityPosts")]);
   const out:any[]=[];
   for(const cp of rows){const a=authors.get(cp.userId);
    if(!a||a.banned)continue;
    out.push({id:cp.id,publicId:cp.publicId,category:cp.category,
     title:cp.title,
     body:isNovelHtml(cp.body)
      ?sanitizeNovelHtml(cp.body,communityHtmlOpts(site)):cp.body,
     preview:previewText(cp.body),tags:cleanForumTags(cp.tags),
     adult:!!cp.adult,hidden:!!cp.hidden,pinned:!!cp.pinned,
     closed:!!cp.closed,
     imageUrl:cp.imageBlobKey
      ?await ctx.blobs.getUrl(cp.imageBlobKey).catch(()=>null):null,
     likes:cp.likes,dislikes:cp.dislikes,upvotes:cp.likes,
     downvotes:cp.dislikes,score:cp.likes-cp.dislikes,
     myVote:up.has(String(cp.id))?1:down.has(String(cp.id))?-1:0,
     savedByMe:saved.has(String(cp.id)),views:cp.views||0,
     commentCount:counts.get(cp.id)||0,poll:polls.get(cp.id)||null,
     createdAt:cp.createdAt.toISOString(),
     updatedAt:cp.updatedAt.toISOString(),
     author:await userOut(a),mine:cp.userId===user?.id});}
   return out;};
  const groupPostOut=async(rows:(typeof s.groupPosts.$inferSelect)[])=>{
   const vc=await visCtx();
   const authors=await usersById(rows.map(x=>x.userId));
   const polls=await pollMap("groupPost",rows.map(x=>x.id));
   const counts=await commentCountsOf("groupPostId",rows.map(x=>x.id));
   const [up,down,saved]=await Promise.all([prefSet("likedGroupPosts"),
    prefSet("dislikedGroupPosts"),prefSet("savedGroupPosts")]);
   const out:any[]=[];
   for(const x of rows){const a=authors.get(x.userId);
    if(!a||a.banned)continue;
    out.push({id:x.id,publicId:x.publicId,groupId:x.groupId,
     groupName:vc.groupById.get(x.groupId)?.name||null,
     category:x.category,title:x.title,body:x.body,tag:x.tag,
     pinned:!!x.pinned,closed:!!x.closed,likes:x.likes,score:x.likes,
     myVote:up.has(String(x.id))?1:down.has(String(x.id))?-1:0,
     savedByMe:saved.has(String(x.id)),views:x.views,
     commentCount:counts.get(x.id)||0,poll:polls.get(x.id)||null,
     createdAt:x.createdAt.toISOString(),
     author:await userOut(a),mine:x.userId===user?.id});}
   return out;};
  const listOut=async(rows:(typeof s.lists.$inferSelect)[])=>{
   const vc=await visCtx();
   const authors=await usersById(rows.map(l=>l.userId));
   const items=rows.length?await db.select().from(s.listItems)
    .where(inArray(s.listItems.listId,rows.map(l=>l.id))):[];
   const [up,down,saved]=await Promise.all([prefSet("likedLists"),
    prefSet("dislikedLists"),prefSet("savedLists")]);
   const out:any[]=[];
   for(const l of rows){const a=authors.get(l.userId);
    if(!a||a.banned)continue;
    const seriesIds=items.filter(i=>i.listId===l.id
     &&vc.serById.has(i.seriesId)).map(i=>i.seriesId);
    out.push({id:l.id,publicId:l.publicId,name:l.name,
     description:l.description,isPublic:!!l.isPublic,userId:l.userId,
     likes:l.likes,score:l.likes,
     myVote:up.has(String(l.id))?1:down.has(String(l.id))?-1:0,
     savedByMe:saved.has(String(l.id)),saves:l.saves,views:l.views,
     seriesIds,itemCount:seriesIds.length,
     createdAt:l.createdAt.toISOString(),
     author:await userOut(a),mine:l.userId===user?.id});}
   return out;};
  // Aktivitas profil publik dari server (pengganti susunan app dari
  // extras): moment/list publik/komentar/review/thread/post grup/chat
  // wall+grup+publik milik target yang terlihat viewer ini. DM dan
  // riwayat baca/bookmark orang lain tidak pernah ikut.
  const profileActivityOut=async(
   target:typeof s.users.$inferSelect,limit:number)=>{
   const vc=await visCtx();
   const [momentRows,listRows,commentRows,threadRows,groupPostRows,
    postRows]=await Promise.all([
    db.select().from(s.moments).where(eq(s.moments.userId,target.id))
     .orderBy(desc(s.moments.createdAt),desc(s.moments.id)).limit(100),
    db.select().from(s.lists).where(eq(s.lists.userId,target.id))
     .orderBy(desc(s.lists.createdAt),desc(s.lists.id)).limit(100),
    db.select().from(s.comments).where(eq(s.comments.userId,target.id))
     .orderBy(desc(s.comments.createdAt),desc(s.comments.id)).limit(100),
    db.select().from(s.communityPosts)
     .where(eq(s.communityPosts.userId,target.id))
     .orderBy(desc(s.communityPosts.createdAt),
      desc(s.communityPosts.id)).limit(100),
    db.select().from(s.groupPosts)
     .where(eq(s.groupPosts.userId,target.id))
     .orderBy(desc(s.groupPosts.createdAt),
      desc(s.groupPosts.id)).limit(100),
    db.select().from(s.posts).where(eq(s.posts.userId,target.id))
     .orderBy(desc(s.posts.createdAt),desc(s.posts.id)).limit(200)]);
   const items:any[]=[];
   const push=(kind:string,label:string,title:string,sub:string,
    at:Date,ids:any={})=>items.push({kind,label,title,sub,
     createdAt:at.toISOString(),seriesId:ids.seriesId||null,
     chapterId:ids.chapterId||null,listId:ids.listId||null,
     groupId:ids.groupId||null,groupPostId:ids.groupPostId||null,
     communityPostId:ids.communityPostId||null,
     threadId:ids.communityPostId||null,
     momentId:ids.momentId||null});
   for(const m of await filterMoments(momentRows))
    push("moment","Moment in",
     vc.serById.get(m.seriesId)?.title||"Series",
     previewText(m.note||m.quote||""),m.createdAt,
     {seriesId:m.seriesId,chapterId:m.chapterId,momentId:m.id});
   const lists=await filterLists(listRows);
   if(lists.length){
    const listItems=await db.select().from(s.listItems)
     .where(inArray(s.listItems.listId,lists.map(l=>l.id)));
    for(const l of lists){
     const n=listItems.filter(i=>i.listId===l.id
      &&vc.serById.has(i.seriesId)).length;
     push("list","Created list",l.name,n+" series",l.createdAt,
      {listId:l.id});}}
   for(const c of await filterComments(commentRows)){
    const review=c.kind==="review";
    push(review?"review":"comment",
     review?"Reviewed":"Commented on",
     (c.seriesId&&vc.serById.get(c.seriesId)?.title)||"Community",
     previewText(c.body||""),c.createdAt,
     {seriesId:c.seriesId,chapterId:c.chapterId,listId:c.listId,
      groupId:c.groupId,groupPostId:c.groupPostId,
      communityPostId:c.communityPostId,momentId:c.momentId});}
   for(const cp of await filterCommunity(threadRows))
    push("thread","Started a thread",cp.title,cp.category,
     cp.createdAt,{communityPostId:cp.id});
   for(const x of await filterGroupPosts(groupPostRows))
    push("groupPost","Posted in a group",x.title,
     vc.groupById.get(x.groupId)?.name||"",x.createdAt,
     {groupId:x.groupId,groupPostId:x.id});
   for(const x of await filterPosts(postRows)){
    if(x.channel.startsWith("dm:"))continue;
    push("post",x.channel.startsWith("wall:")?"Posted on a wall"
     :x.channel.startsWith("group:")?"Posted in a group":"Posted",
     previewText(x.body||"")||"(image)","",x.createdAt,
     {groupId:x.channel.startsWith("group:")
       ?Number(x.channel.slice(6))||null:null});}
   return items.sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
    .slice(0,limit);};
  switch(args.op){
   case "logout":{
    if(devId&&user)await saveDevs(user.id,(await loadDevs(user.id)).filter(d=>d.id!==devId));
    const pt=String(p.pushToken||"");
    if(user&&pt)await savePushDevs(ctx,user.id,
     (await loadPushDevs(ctx,user.id)).filter(d=>d.token!==pt));
    return done({},"Signed out.");}
   case "devices":{
    if(!user)return fail(401,"Sign in first.");
    return done({devices:(await loadDevs(user.id)).map(d=>({...pubDev(d),current:d.id===devId}))});}
   case "revokeDevice":{
    if(!user)return fail(401,"Sign in first.");
    const devs=await loadDevs(user.id);
    const next=devs.filter(d=>d.id!==String(p.deviceId||""));
    if(next.length===devs.length)return fail(404,"Device not found.");
    await saveDevs(user.id,next);ctx.invalidateQueries();
    return done({devices:next.map(d=>({...pubDev(d),current:d.id===devId}))},"Device signed out.");}
   case "pushRegister":{
    if(!user)return fail(401,"Sign in first.");
    const token=String(p.pushToken||p.token||"").trim();
    if(!/^[A-Za-z0-9_:.-]{20,512}$/.test(token))
     return fail(400,"Invalid push token.");
    const platform=["android","ios","web"].includes(String(p.platform))?String(p.platform):"android";
    // Satu device = satu akun: token yang sama dicabut dari akun lain
    // (ganti akun di HP yang sama tidak mengirim push akun lama).
    const rows=await db.select().from(s.prefs).where(eq(s.prefs.key,"pushTokens"));
    for(const row of rows)if(row.userId!==user.id){
     let devs:PushDev[]=[];try{devs=JSON.parse(row.value||"[]");}catch{continue;}
     if(Array.isArray(devs)&&devs.some(d=>d?.token===token))
      await savePushDevs(ctx,row.userId,devs.filter(d=>d?.token!==token));}
    const mine=(await loadPushDevs(ctx,user.id)).filter(d=>d.token!==token);
    mine.push({token,platform,updatedAt:now});
    await savePushDevs(ctx,user.id,mine);
    return done({registered:true,devices:Math.min(mine.length,10),
     pushEnabled:fcmConfigured(site)},
     fcmConfigured(site)?"Push notifications registered."
      :"Device registered. Push sends once an admin connects Firebase in Admin settings.");}
   case "pushUnregister":{
    if(!user)return fail(401,"Sign in first.");
    const token=String(p.pushToken||p.token||"").trim();
    const mine=await loadPushDevs(ctx,user.id);
    const next=token?mine.filter(d=>d.token!==token):[];
    await savePushDevs(ctx,user.id,next);
    return done({registered:false,devices:next.length},"Push notifications unregistered.");}
   case "pushStatus":{
    if(!user)return fail(401,"Sign in first.");
    const devs=await loadPushDevs(ctx,user.id);
    // Tanpa token mentah: hanya hitungan per platform + registrasi
    // terakhir, cukup buat app menampilkan keadaan push jujur.
    const platforms:Record<string,number>={};
    for(const d of devs)platforms[d.platform]=(platforms[d.platform]||0)+1;
    return done({pushEnabled:fcmConfigured(site),devices:devs.length,
     platforms,lastRegisteredAt:devs.length
      ?new Date(Math.max(...devs.map(d=>d.updatedAt||0))).toISOString():null});}
   case "revokeOtherDevices":{
    if(!user)return fail(401,"Sign in first.");
    // Device sekarang (smt_) dipertahankan; dari sesi web devId kosong
    // jadi semua device mobile dicabut. Token push tidak terikat
    // deviceId, jadi tidak disentuh (pushUnregister/logout urusannya).
    const devs=await loadDevs(user.id);
    const next=devId?devs.filter(d=>d.id===devId):[];
    await saveDevs(user.id,next);ctx.invalidateQueries();
    return done({revoked:devs.length-next.length,
     devices:next.map(d=>({...pubDev(d),current:d.id===devId}))},
     devs.length-next.length?"Other devices signed out.":"No other devices to sign out.");}
   case "verifyResend":{
    if(!user)return fail(401,"Sign in first.");
    // Sudah terverifikasi: jangan kirim/bakar token baru (tombol web
    // pun hanya tampil saat belum terverifikasi).
    if(await isVerified(user.id))
     return done({sent:false,emailVerified:true,email:user.email,
      emailConfigured:emailConfigured(site)},"Your email is already verified.");
    // Delegasi act verifySend web: rate limit 5/jam, emailConfigured
    // jujur, link sekali pakai 60 menit persis sama.
    const r=await actAs("verifySend",{});
    if(!r.ok)return fail(400,r.message,{sent:false,emailVerified:false,
     email:user.email,emailConfigured:emailConfigured(site)});
    return done({sent:true,emailVerified:false,email:user.email,
     emailConfigured:true},r.message);}
   case "accountStanding":{
    if(!user)return fail(401,"Sign in first.");
    // Web tidak punya sistem warning/strike: standing diturunkan dari
    // field nyata saja. Akun banned tidak sampai sini (auth 403 +
    // kredensial dicabut saat ban), jadi banned selalu false di sini.
    const verified=await isVerified(user.id);
    const restrictions:{code:string;message:string}[]=[];
    if(site.emailVerificationRequired&&emailConfigured(site)
     &&user.role!=="admin"&&!verified)
     restrictions.push({code:"email-unverified",
      message:"Verify your email first. Posting, groups, series requests, and uploads need a verified email on this site."});
    const pushDevs=await loadPushDevs(ctx,user.id);
    return done({status:restrictions.length?"restricted":"good",
     banned:false,warnings:[],restrictions,
     role:user.role,premium:await hasPremium(ctx,user),
     trustedUploader:!!user.trustedUploader,
     email:user.email,emailVerified:verified,
     emailVerificationRequired:site.emailVerificationRequired,
     emailConfigured:emailConfigured(site),
     hasPassword:hasPassword(user),googleLinked:!!user.googleSub,
     totpEnabled:!!user.totpEnabled,
     devices:(await loadDevs(user.id)).length,
     webSessions:(await db.select().from(s.sessions)
      .where(eq(s.sessions.userId,user.id))).length,
     push:{pushEnabled:fcmConfigured(site),devices:pushDevs.length}});}
   case "pushTest":{
    if(!user)return fail(401,"Sign in first.");
    // Test push ke device sendiri (admin pushTest web tetap ada).
    // Jujur soal konfigurasi; rate limit anti-spam per akun.
    const key="pushTest:"+user.id;
    if(rateExceeded(key,5,60*60000))
     return fail(429,"Too many test pushes. Wait a while and try again.");
    const devs=await loadPushDevs(ctx,user.id);
    if(!fcmConfigured(site))
     return fail(400,"Push is not connected yet. An admin can connect Firebase in Admin → Email & payment → Push FCM.",
      {pushEnabled:false,devices:devs.length,sent:0,failed:0});
    if(!devs.length)
     return fail(400,"No push device registered for this account yet. Allow notifications in the app, then try again.",
      {pushEnabled:true,devices:0,sent:0,failed:0});
    rateRecord(key,60*60000);
    const r=await sendPush(ctx,site,user.id,
     "Test push dari Suica. Tap untuk membuka notifikasi.","Account","suica://notifications");
    const data={pushEnabled:true,devices:devs.length,sent:r.sent,failed:r.failed};
    return r.sent>0
     ?done(data,"Test push sent to "+r.sent+" device(s)."+(r.failed?" "+r.failed+" failed.":""))
     :fail(502,"Test push could not be delivered. Check the Firebase setup, then try again.",data);}
   case "bookmarkImport":{
    // Impor bookmark JSON (format export app v1): hanya seri yang
    // terlihat akun ini, status dikenal, maks 500 entri. Merge:
    // entri baru ditambah, yang sudah ada diperbarui status/catatan
    // hanya bila file membawa nilai; tidak pernah menghapus.
    if(!user)return fail(401,"Sign in first.");
    const items=Array.isArray(p.bookmarks)?p.bookmarks.slice(0,500):null;
    if(!items)return fail(400,"Invalid bookmark file: expected {bookmarks:[...]}.");
    const READ=["Reading","Plan to Read","Completed","On Hold","Dropped","Favorite"];
    const vis=new Map((await visibleSeries()).map(x=>[x.id,x]));
    const byTitle=new Map<string,number>();
    for(const x of vis.values()){
     byTitle.set(x.title.trim().toLowerCase(),x.id);
     for(const a of splitList(x.altTitles))byTitle.set(a.trim().toLowerCase(),x.id);}
    let added=0,updated=0,skipped=0;
    for(const it of items){
     const sid=Number(it?.seriesId)||byTitle.get(String(it?.title||"").trim().toLowerCase())||0;
     const status=READ.includes(String(it?.status))?String(it.status):"Reading";
     if(!sid||!vis.has(sid)){skipped++;continue;}
     const note=String(it?.note||"").slice(0,500);
     const [prev]=await db.select().from(s.bookmarks)
      .where(and(eq(s.bookmarks.userId,user.id),eq(s.bookmarks.seriesId,sid)));
     if(prev&&prev.status===status&&(!note||prev.note===note)){skipped++;continue;}
     await db.delete(s.bookmarks)
      .where(and(eq(s.bookmarks.userId,user.id),eq(s.bookmarks.seriesId,sid)));
     await db.insert(s.bookmarks).values({userId:user.id,seriesId:sid,status,
      note:note||prev?.note||""});
     if(prev)updated++;else added++;}
    ctx.invalidateQueries();
    return done({added,updated,skipped},
     "Import selesai: "+added+" ditambah, "+updated+" diperbarui, "+skipped+" dilewati.");}
   case "me":{
    if(!user)return fail(401,"Sign in first.");
    return done({user:await meOut(user)});}
   case "home":{
    const bm=await bookmarkMap();
    const all=await visibleSeries();
    const byUpdated=[...all].sort((a,b)=>b.updatedAt.getTime()-a.updatedAt.getTime()).slice(0,30);
    const byViews=[...all].sort((a,b)=>b.views-a.views).slice(0,20);
    let cont:any[]=[];
    if(user){
     const hist=await db.select().from(s.history).where(eq(s.history.userId,user.id))
      .orderBy(desc(s.history.updatedAt)).limit(20);
     const byId=new Map(all.map(x=>[x.id,x]));
     const chRows=hist.length?await db.select().from(s.chapters)
      .where(inArray(s.chapters.id,hist.map(h=>h.chapterId))):[];
     const chNum=new Map(chRows.map(c=>[c.id,c.number]));
     cont=await Promise.all(hist.filter(h=>byId.has(h.seriesId)&&(h.progress||0)<100).map(async h=>({
      series:await card(byId.get(h.seriesId)!,bm.get(h.seriesId)??null),
      chapterId:h.chapterId,chapterNumber:chNum.get(h.chapterId)??null,
      progress:h.progress,updatedAt:h.updatedAt.toISOString()})));}
    // Katalog + layout + list untuk rail homepage app yang sama persis
    // dengan web mobile (urutan HOME_SECTIONS / pref homeLayout akun).
    const listRows=(await db.select().from(s.lists))
     .filter(l=>l.isPublic||l.userId===user?.id);
    const itemRows=listRows.length?await db.select().from(s.listItems)
     .where(inArray(s.listItems.listId,listRows.map(l=>l.id))):[];
    let homeLayout=null;
    if(user){try{homeLayout=JSON.parse(await getPref(ctx,user.id,"homeLayout")||"null");}
     catch{homeLayout=null;}}
    const vUp=new Set(user?(await getPref(ctx,user.id,"likedLists")).split(",").filter(Boolean):[]);
    const vDown=new Set(user?(await getPref(ctx,user.id,"dislikedLists")).split(",").filter(Boolean):[]);
    // Fase7 announcement/docs: guest pun dapat (extras wajib login,
    // site di sana sudah lengkap). `site` tetap nama string lama.
    return done({site:site.siteName,
     announcement:site.announcement,announcementOn:site.announcementOn,
     rulesText:site.rulesText,guideText:site.guideText,
     footerText:site.footerText,
     latest:await Promise.all(byUpdated.map(x=>card(x,bm.get(x.id)??null))),
     popular:await Promise.all(byViews.map(x=>card(x,bm.get(x.id)??null))),
     continueReading:cont,
     catalog:await Promise.all(all.slice(0,500).map(x=>card(x,bm.get(x.id)??null))),
     homeLayout,
     lists:listRows.map(l=>({id:l.id,name:l.name,description:l.description,
      isPublic:!!l.isPublic,userId:l.userId,likes:l.likes,score:l.likes,
      myVote:vUp.has(String(l.id))?1:vDown.has(String(l.id))?-1:0,views:l.views,
      createdAt:l.createdAt.toISOString(),
      seriesIds:itemRows.filter(i=>i.listId===l.id).map(i=>i.seriesId)}))});}
   case "filters":{
    return done({filters:filtersOut(await visibleSeries())});}
   case "search":{
    const q=String(p.query||p.q||"").trim().toLowerCase();
    const types=listParam(p.types??p.type);
    const genres=listParam(p.genres??p.genre);
    const excludeGenres=listParam(p.excludeGenres??p.excludedGenres);
    const tags=listParam(p.tags??p.tag);
    const excludeTags=listParam(p.excludeTags??p.excludedTags);
    const statuses=listParam(p.statuses??p.status);
    const demographics=listParam(p.demographics??p.demographic);
    const ratings=listParam(p.contentRatings??p.contentRating);
    const yearMin=Number(p.yearMin)||0,yearMax=Number(p.yearMax)||0;
    // year/years: tahun persis, koma = OR (sama type/status; genre/tag
    // AND persis web exploreResults). Angka tunggal JSON juga diterima.
    const years=listParam(Array.isArray(p.years??p.year)?p.years??p.year
     :String(p.years??p.year??"")).map(Number).filter(y=>y>0);
    const chapterMin=Number(p.chapterMin)||0,chapterMax=Number(p.chapterMax)||0;
    const bm=await bookmarkMap();const agg=await aggData();
    const all=await visibleSeries();
    const has=(vals:string[],want:string[])=>want.every(w=>
     vals.some(v=>v.toLowerCase()===w.toLowerCase()));
    const hasNone=(vals:string[],want:string[])=>!want.some(w=>
     vals.some(v=>v.toLowerCase()===w.toLowerCase()));
    const ratingOf=(x:any)=>{const r=agg.rating.get(x.id);
     return r?r.sum/r.n:0;};
    const filtered=all.filter(x=>{
     const g=splitList(x.genres),tg=splitList(x.tags);
     return(!q||(x.title+" "+x.altTitles+" "+x.author+" "+x.artist+" "
       +x.genres+" "+x.tags+" "+(x.demographic||"")).toLowerCase().includes(q))
      &&(!types.length||types.includes(normalizeSeriesType(x.type)))
      // Genre include sama web: demographic ikut cocok sebagai genre.
      &&(!genres.length||genres.every(w=>g.some(v=>v.toLowerCase()===w.toLowerCase())
        ||(x.demographic||"").toLowerCase()===w.toLowerCase()))
      &&hasNone(g,excludeGenres)
      &&(!excludeGenres.length||!(x.demographic
        &&excludeGenres.some(w=>w.toLowerCase()===x.demographic.toLowerCase())))
      &&has(tg,tags)&&hasNone(tg,excludeTags)
      &&(!statuses.length||statuses.includes(x.status))
      &&(!demographics.length||demographics.some(d=>
        d.toLowerCase()===(x.demographic||"").toLowerCase()))
      &&(!ratings.length||ratings.some(r=>
        r.toLowerCase()===(x.contentRating||"").toLowerCase()))
      &&(!years.length||years.includes(x.year))
      &&(!yearMin||x.year>=yearMin)&&(!yearMax||x.year<=yearMax)
      &&(!chapterMin||(agg.chapters.get(x.id)||0)>=chapterMin)
      &&(!chapterMax||(agg.chapters.get(x.id)||0)<=chapterMax);});
    const sortName=String(p.sort||"");
    const by:Record<string,(a:any,b:any)=>number>={
     "Most Popular":(a,b)=>b.views-a.views,
     "Trending Now":(a,b)=>(agg.bookmarks.get(b.id)||0)-(agg.bookmarks.get(a.id)||0),
     "Highest Rated":(a,b)=>ratingOf(b)-ratingOf(a)
      ||(agg.rating.get(b.id)?.n||0)-(agg.rating.get(a.id)?.n||0)||b.views-a.views,
     "Most Followed":(a,b)=>(agg.bookmarks.get(b.id)||0)-(agg.bookmarks.get(a.id)||0),
     "Most Viewed":(a,b)=>b.views-a.views,
     "Recently Updated":(a,b)=>b.updatedAt.getTime()-a.updatedAt.getTime(),
     "Recently Added":(a,b)=>b.createdAt.getTime()-a.createdAt.getTime(),
     "Oldest Added":(a,b)=>a.createdAt.getTime()-b.createdAt.getTime(),
     "Title A–Z":(a,b)=>a.title.localeCompare(b.title),
     "Title Z–A":(a,b)=>b.title.localeCompare(a.title),
     "Most Chapters":(a,b)=>(agg.chapters.get(b.id)||0)-(agg.chapters.get(a.id)||0),
     "Fewest Chapters":(a,b)=>(agg.chapters.get(a.id)||0)-(agg.chapters.get(b.id)||0),
     "Newest Year":(a,b)=>b.year-a.year,"Oldest Year":(a,b)=>a.year-b.year,
     "Rating: Low to High":(a,b)=>ratingOf(a)-ratingOf(b),
     "Views: Low to High":(a,b)=>a.views-b.views,
     "Follows: Low to High":(a,b)=>(agg.bookmarks.get(a.id)||0)-(agg.bookmarks.get(b.id)||0),
     "Random":(a,b)=>((a.id*2654435761)%997)-((b.id*2654435761)%997),
     popular:(a,b)=>b.views-a.views,rating:(a,b)=>ratingOf(b)-ratingOf(a),
     "Top Rated":(a,b)=>ratingOf(b)-ratingOf(a)
      ||(agg.rating.get(b.id)?.n||0)-(agg.rating.get(a.id)?.n||0)||b.views-a.views,
     updated:(a,b)=>b.updatedAt.getTime()-a.updatedAt.getTime(),
     newest:(a,b)=>b.createdAt.getTime()-a.createdAt.getTime(),
     title:(a,b)=>a.title.localeCompare(b.title)};
    filtered.sort(by[sortName]||by["Recently Updated"]);
    // Timeframe (API-1): day|week|month|all (alias hari|minggu|bulan|
    // semua), jendela kalender UTC inklusif hari ini (1/7/30 hari).
    // Hanya mengubah urutan sort keluarga views/rating/update; total
    // dan filter tidak berubah (seri tanpa aktivitas periode tetap
    // tampil di urutan bawah). Views periode dari series_view_days
    // (mulai tercatat migrasi 0034, tanpa backfill), rating periode
    // dari ratings.created_at (rating lama NULL tidak ikut), update
    // periode dari chapter terbit + series.updatedAt. sufficientData
    // false = pencatatan belum menutupi seluruh jendela; angka yang
    // dikirim tetap apa adanya, bukan perkiraan.
    const TF:Record<string,string>={day:"day",today:"day",hari:"day",
     week:"week",weekly:"week",minggu:"week",month:"month",
     monthly:"month",bulan:"month",all:"all",semua:"all"};
    const tfRaw=String(p.timeframe||"all").trim().toLowerCase();
    const tf=TF[tfRaw];
    if(!tf)return fail(400,"Unknown timeframe. Use day, week, month, or all.");
    const family=["Most Viewed","Most Popular","Views: Low to High","popular"].includes(sortName)?"views"
     :["Highest Rated","Top Rated","Rating: Low to High","rating"].includes(sortName)?"rating"
     :["Recently Updated","updated"].includes(sortName)?"updated":null;
    const tfDays=tf==="day"?1:tf==="week"?7:tf==="month"?30:0;
    const startDayMs=tfDays?Math.floor(now/DAY_MS)*DAY_MS-(tfDays-1)*DAY_MS:0;
    const startDay=tfDays?new Date(startDayMs).toISOString().slice(0,10):"";
    const periodViews=new Map<number,number>();
    const periodRating=new Map<number,{sum:number;n:number}>();
    const periodUpdated=new Map<number,number>();
    let recordedSince:string|null=null,sufficientData=true;
    if(tf!=="all"){
     {
      const rows=await db.select().from(s.seriesViewDays);
      for(const r of rows){
       if(family==="views"&&(!recordedSince||r.day<recordedSince))recordedSince=r.day;
       if(r.day>=startDay)periodViews.set(r.seriesId,(periodViews.get(r.seriesId)||0)+r.views);}
      if(family==="views")sufficientData=!!recordedSince&&recordedSince<=startDay;}
     {
      let first:number|null=null;
      for(const r of agg.ratingRows as any[]){
       const at=r.createdAt?new Date(r.createdAt).getTime():0;
       if(!at)continue;
       if(first===null||at<first)first=at;
       if(at>=startDayMs){const c=periodRating.get(r.seriesId)||{sum:0,n:0};
        c.sum+=r.score;c.n++;periodRating.set(r.seriesId,c);}}
      if(family==="rating"){recordedSince=first?new Date(first).toISOString():null;
       sufficientData=first!==null&&first<=startDayMs;}}
     {
      const chRows=await db.select({seriesId:s.chapters.seriesId,
       status:s.chapters.status,createdAt:s.chapters.createdAt,
       scheduledAt:s.chapters.scheduledAt}).from(s.chapters);
      for(const c of chRows){
       const due=c.status==="published"
        ||(c.status==="scheduled"&&c.scheduledAt&&c.scheduledAt.getTime()<=now);
       const at=c.createdAt.getTime();
       if(due&&at>=startDayMs)
        periodUpdated.set(c.seriesId,Math.max(periodUpdated.get(c.seriesId)||0,at));}
      for(const x of all){const at=x.updatedAt.getTime();
       if(at>=startDayMs)
        periodUpdated.set(x.id,Math.max(periodUpdated.get(x.id)||0,at));}}
     // Urutan periode; seri tanpa data periode di bawah (bukan hilang).
     if(family==="views"){
      const low=sortName==="Views: Low to High";
      filtered.sort((a,b)=>(low
        ?(periodViews.get(a.id)||0)-(periodViews.get(b.id)||0)
        :(periodViews.get(b.id)||0)-(periodViews.get(a.id)||0))
       ||b.views-a.views||a.id-b.id);}
     else if(family==="rating"){
      const low=sortName==="Rating: Low to High";
      const avg=(x:any)=>{const c=periodRating.get(x.id);
       return c?c.sum/c.n:null;};
      filtered.sort((a,b)=>{const ra=avg(a),rb=avg(b);
       if(ra===null&&rb===null)return ratingOf(b)-ratingOf(a)||a.id-b.id;
       if(ra===null)return 1;if(rb===null)return-1;
       return(low?ra-rb:rb-ra)
        ||(periodRating.get(b.id)?.n||0)-(periodRating.get(a.id)?.n||0)
        ||a.id-b.id;});}
     else if(family==="updated"){
      filtered.sort((a,b)=>(periodUpdated.get(b.id)||0)-(periodUpdated.get(a.id)||0)
       ||b.updatedAt.getTime()-a.updatedAt.getTime()||a.id-b.id);}}
    const periodOf=(x:any)=>{
     if(tf==="all"){const r=agg.rating.get(x.id);
      return{periodViews:x.views,
       periodRating:r?Math.round(r.sum/r.n*10)/10:null,
       periodRatingCount:r?.n||0,
       periodUpdatedAt:x.updatedAt.toISOString()};}
     const pr=periodRating.get(x.id);
     return{periodViews:periodViews.get(x.id)||0,
      periodRating:pr?Math.round(pr.sum/pr.n*10)/10:null,
      periodRatingCount:pr?.n||0,
      periodUpdatedAt:periodUpdated.get(x.id)
       ?new Date(periodUpdated.get(x.id)!).toISOString():null};};
    const {limit}=pageParam();
    // Cursor menang atas offset; offset lama tetap jalan tanpa cursor.
    const cursorOff=decCursor();
    if(cursorOff===-1)
     return fail(400,"Invalid cursor. Start again without a cursor.");
    const offset=cursorOff??Math.max(0,Number(p.offset)||0);
    const effLimit=p.limit?limit:60;
    const out=filtered.slice(offset,offset+effLimit);
    const filters=filtersOut(all);
    // Facets: hitungan atas hasil terfilter saat ini (sebelum paging),
    // bukan katalog penuh — filters di bawah tetap katalog penuh.
    const facet=(vals:string[])=>{const m=new Map<string,number>();
     for(const v of vals)if(v)m.set(v,(m.get(v)||0)+1);
     return[...m.entries()].map(([name,count])=>({name,count}))
      .sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));};
    // Trending: istilah genre/tag dari seri yang terlihat akun ini,
    // urut total views seri pembawanya (tie: jumlah seri, nama).
    // Tidak ada log pencarian, jadi tidak dikarang dari query user.
    const termScore=new Map<string,{name:string;views:number;n:number}>();
    for(const x of all)
     for(const t of[...splitList(x.genres),...splitList(x.tags)]){
      const k=t.toLowerCase();
      const c=termScore.get(k)||{name:t,views:0,n:0};
      c.views+=x.views||0;c.n++;termScore.set(k,c);}
    const trending=[...termScore.values()]
     .sort((a,b)=>b.views-a.views||b.n-a.n||a.name.localeCompare(b.name))
     .slice(0,10).map(t=>t.name);
    return done({series:await Promise.all(out.map(async x=>({
      ...(await card(x,bm.get(x.id)??null)),...periodOf(x)}))),
     total:filtered.length,limit:effLimit,offset,
     nextCursor:offset+out.length<filtered.length
      ?encCursor(offset+out.length):null,
     trending,
     facets:{genres:facet(filtered.flatMap(x=>splitList(x.genres))),
      tags:facet(filtered.flatMap(x=>splitList(x.tags))),
      statuses:facet(filtered.map(x=>x.status)),
      years:facet(filtered.map(x=>x.year?String(x.year):""))
       .sort((a,b)=>Number(b.name)-Number(a.name))},
     genres:filters.genres,
     timeframe:{value:tf,family,
      windowStart:tfDays?new Date(startDayMs).toISOString():null,
      recordedSince,sufficientData:tf==="all"?true:family?sufficientData:false},
     filters});}
   case "searchEntities":{
    // Pencarian entitas buat tab Seri/List/Pengguna/Grup/Karakter app.
    // Guest boleh, hanya publik: list isPublic (list privat sendiri
    // pun tidak ikut), user tidak banned tanpa email, grup (semua grup
    // publik, tidak ada kolom privat), karakter hanya dari seri yang
    // terlihat akun ini (hidden/18+ tersaring sama search).
    const kindRaw=String(p.kind||"").trim().toLowerCase();
    const kind={list:"list",lists:"list",user:"user",users:"user",
     group:"group",groups:"group",character:"character",
     characters:"character"}[kindRaw];
    if(!kind)return fail(400,"Unknown kind. Use list, user, group, or character.");
    const q=String(p.q??p.query??"").trim().toLowerCase().slice(0,100);
    const limit=Math.max(1,Math.min(50,Number(p.limit)||20));
    const cursorOff=decCursor();
    if(cursorOff===-1)
     return fail(400,"Invalid cursor. Start again without a cursor.");
    const offset=cursorOff??Math.max(0,Number(p.offset)||0);
    // Urutan: nama persis > awalan nama > mengandung, lalu populer,
    // lalu nama+id (deterministik buat paging offset).
    const rank=(name:string)=>{const n=name.toLowerCase();
     return!q?0:n===q?0:n.startsWith(q)?1:2;};
    const sortRows=<T extends{id:number}>(rows:T[],name:(r:T)=>string,
     pop:(r:T)=>number)=>rows.sort((a,b)=>rank(name(a))-rank(name(b))
      ||pop(b)-pop(a)||name(a).localeCompare(name(b))||a.id-b.id);
    const blobUrl=async(key:string|null)=>key
     ?await ctx.blobs.getUrl(key).catch(()=>null):null;
    let items:any[]=[];
    if(kind==="list"){
     const rows=(await db.select().from(s.lists)).filter(l=>!!l.isPublic
      &&(!q||(l.name+" "+l.description).toLowerCase().includes(q)));
     sortRows(rows,l=>l.name,l=>(l.likes||0)*10+(l.views||0));
     const total=rows.length;
     const page=rows.slice(offset,offset+limit);
     const itemRows=page.length?await db.select().from(s.listItems)
      .where(inArray(s.listItems.listId,page.map(l=>l.id))):[];
     const visById=new Map((await visibleSeries()).map(x=>[x.id,x]));
     const owners=new Map((await db.select().from(s.users)).map(u=>[u.id,u]));
     for(const l of page){
      const ids=itemRows.filter(i=>i.listId===l.id).map(i=>i.seriesId);
      const first=ids.map(id=>visById.get(id)).find(Boolean);
      const coverUrl=first?await blobUrl(first.coverBlobKey):null;
      const owner=owners.get(l.userId);
      items.push({kind,id:l.id,publicId:l.publicId,name:l.name,title:l.name,
       subtitle:ids.length+" series"+(owner?" • @"+owner.username:""),
       description:l.description,avatarUrl:null,coverUrl,iconUrl:coverUrl,
       seriesCount:ids.length,likes:l.likes,views:l.views,
       userId:l.userId,ownerUsername:owner?.username??null});}
     return done({kind,items,total,limit,offset,
      nextCursor:offset+page.length<total?encCursor(offset+page.length):null});}
    if(kind==="user"){
     const rows=(await db.select().from(s.users)).filter(u=>!u.banned
      &&(!q||u.username.toLowerCase().includes(q)
        ||displayName(u).toLowerCase().includes(q)));
     sortRows(rows,u=>displayName(u),u=>u.exp||0);
     const total=rows.length;
     const page=rows.slice(offset,offset+limit);
     for(const u of page)
      items.push({kind,id:u.id,publicId:u.publicId,
       name:displayName(u),title:displayName(u),username:u.username,
       subtitle:"@"+u.username,bio:u.bio,hue:u.hue,role:u.role,
       avatarUrl:await blobUrl(u.avatarBlobKey),coverUrl:null,iconUrl:null});
     return done({kind,items,total,limit,offset,
      nextCursor:offset+page.length<total?encCursor(offset+page.length):null});}
    if(kind==="group"){
     const rows=(await db.select().from(s.groups)).filter(g=>!q
      ||(g.name+" "+g.tag+" "+g.type+" "+g.description)
        .toLowerCase().includes(q));
     sortRows(rows,g=>g.name,g=>(g.members||0)+(g.followers||0));
     const total=rows.length;
     const page=rows.slice(offset,offset+limit);
     for(const g of page){
      const iconUrl=await blobUrl(g.iconBlobKey);
      items.push({kind,id:g.id,publicId:g.publicId,name:g.name,title:g.name,
       subtitle:g.type+" • "+(g.members||0)+" members",
       description:g.description,type:g.type,tag:g.tag,
       verified:!!g.verified,members:g.members,followers:g.followers,
       hue:g.hue,avatarUrl:iconUrl,coverUrl:null,iconUrl});}
     return done({kind,items,total,limit,offset,
      nextCursor:offset+page.length<total?encCursor(offset+page.length):null});}
    // character
    const visById=new Map((await visibleSeries()).map(x=>[x.id,x]));
    const rows=(await db.select().from(s.characters))
     .filter(c=>visById.has(c.seriesId)
      &&(!q||(c.name+" "+c.role+" "+c.description+" "
        +visById.get(c.seriesId)!.title).toLowerCase().includes(q)));
    const favCount=new Map<number,number>();
    for(const f of await db.select().from(s.favChars))
     favCount.set(f.characterId,(favCount.get(f.characterId)||0)+1);
    sortRows(rows,c=>c.name,c=>favCount.get(c.id)||0);
    const total=rows.length;
    const page=rows.slice(offset,offset+limit);
    for(const c of page){
     const ser=visById.get(c.seriesId)!;
     const imageUrl=await blobUrl(c.imageBlobKey);
     items.push({kind,id:c.id,name:c.name,title:c.name,
      subtitle:c.role+" • "+ser.title,role:c.role,
      description:c.description,hue:c.hue,
      seriesId:c.seriesId,seriesTitle:ser.title,
      favCount:favCount.get(c.id)||0,
      avatarUrl:imageUrl,coverUrl:imageUrl,iconUrl:imageUrl,imageUrl});}
    return done({kind,items,total,limit,offset,
     nextCursor:offset+page.length<total?encCursor(offset+page.length):null});}
   case "series":{
    const [ser]=await db.select().from(s.series).where(eq(s.series.id,Number(p.seriesId)||0));
    if(!ser||!serVisible(ser))return fail(404,"That series is not available.");
    const bm=await bookmarkMap();
    const chs=await db.select().from(s.chapters).where(eq(s.chapters.seriesId,ser.id))
     .orderBy(asc(s.chapters.number),asc(s.chapters.id));
    const visibleChs=chs.filter(c=>c.status==="published"||c.status==="scheduled"
     ||user?.role==="admin"||c.uploaderId===user?.id);
    const likeRows=visibleChs.length?await db.select().from(s.likedChapters)
     .where(inArray(s.likedChapters.chapterId,visibleChs.map(c=>c.id))):[];
    const likeCount=new Map<number,number>();
    for(const r of likeRows)likeCount.set(r.chapterId,(likeCount.get(r.chapterId)||0)+1);
    const likedMine=new Set(user?likeRows.filter(r=>r.userId===user.id).map(r=>r.chapterId):[]);
    const commentRows=await db.select({chapterId:s.comments.chapterId}).from(s.comments)
     .where(eq(s.comments.seriesId,ser.id));
    const chCommentCount=new Map<number,number>();
    for(const r of commentRows)if(r.chapterId)
     chCommentCount.set(r.chapterId,(chCommentCount.get(r.chapterId)||0)+1);
    const readMine=new Set(user?(await db.select().from(s.chapterReads)
     .where(eq(s.chapterReads.userId,user.id))).map(r=>r.chapterId):[]);
    const {sources,of:sourceOf,groupById}=await sourceInfo(ser.id,visibleChs);
    const chapters:any[]=[];
    for(const c of visibleChs){
     const readable=await chapterReadable(c);
     chapters.push({id:c.id,publicId:c.publicId,number:c.number,title:c.title,
      pages:c.pages,edition:c.edition,volume:c.volume,status:c.status,views:c.views,
      early:c.status==="scheduled"&&!!c.scheduledAt&&c.scheduledAt.getTime()>now,
      scheduledAt:c.scheduledAt?c.scheduledAt.toISOString():null,
      locked:!readable,likeCount:likeCount.get(c.id)||0,
      likedByMe:likedMine.has(c.id),commentCount:chCommentCount.get(c.id)||0,
      readByMe:readMine.has(c.id),
      sourceType:c.sourceType||(c.groupId?"group":"user"),
      sourceName:c.sourceName||"",groupId:c.groupId,
      groupName:c.groupId?groupById.get(c.groupId)?.name||null:null,
      sourceKey:sourceOf(c).key,sourceLabel:sourceOf(c).label,
      uploaderId:c.uploaderId,createdAt:c.createdAt.toISOString()});}
    let progress=null;let bookmark=null;let myRating=null;let myLists:any[]=[];
    if(user){
     const [h]=await db.select().from(s.history)
      .where(and(eq(s.history.userId,user.id),eq(s.history.seriesId,ser.id)));
     if(h)progress={chapterId:h.chapterId,progress:h.progress,updatedAt:h.updatedAt.toISOString()};
     const [b]=await db.select().from(s.bookmarks)
      .where(and(eq(s.bookmarks.userId,user.id),eq(s.bookmarks.seriesId,ser.id)));
     if(b){const st=(await bookmarkStats([ser.id])).get(ser.id);
      bookmark={status:b.status,note:b.note,updatedAt:b.updatedAt.toISOString(),
       chaptersTotal:st?.chaptersTotal||0,chaptersRead:st?.chaptersRead||0,
       unreadCount:st?.unreadCount||0,unread:st?.unreadCount||0,
       nextChapter:st?.nextChapter||null};}
     const [r]=await db.select().from(s.ratings)
      .where(and(eq(s.ratings.userId,user.id),eq(s.ratings.seriesId,ser.id)));
     if(r)myRating=r.score;
     const lists=await db.select().from(s.lists).where(eq(s.lists.userId,user.id));
     const items=lists.length?await db.select().from(s.listItems)
      .where(inArray(s.listItems.listId,lists.map(l=>l.id))):[];
     myLists=lists.map(l=>({id:l.id,name:l.name,description:l.description,
      isPublic:!!l.isPublic,
      contains:items.some(i=>i.listId===l.id&&i.seriesId===ser.id)}));}
    // Karakter + fav saya/jumlah fav.
    const charRows=await db.select().from(s.characters)
     .where(eq(s.characters.seriesId,ser.id)).orderBy(asc(s.characters.id));
    const favRows=charRows.length?await db.select().from(s.favChars)
     .where(inArray(s.favChars.characterId,charRows.map(c=>c.id))):[];
    const characters=await Promise.all(charRows.map(async c=>{const img=c.imageBlobKey
      ?await ctx.blobs.getUrl(c.imageBlobKey).catch(()=>null):null;return{
     id:c.id,seriesId:c.seriesId,name:c.name,role:normalizeCharacterRole(c.role),
     description:c.description||"",hue:c.hue,image:img,imageUrl:img,
     favCount:favRows.filter(f=>f.characterId===c.id).length,
     favByMe:!!user&&favRows.some(f=>f.characterId===c.id&&f.userId===user.id)};}));
    // Kredit: uploader seri, grup seri, sumber terjemahan per chapter.
    const [uploaderRow]=ser.uploaderId?await db.select().from(s.users)
     .where(eq(s.users.id,ser.uploaderId)):[undefined];
    const [seriesGroup]=ser.groupId?await db.select().from(s.groups)
     .where(eq(s.groups.id,ser.groupId)):[undefined];
    // Review teratas + review saya (daftar penuh op reviews).
    const reviewRows=(await db.select().from(s.comments)
     .where(and(eq(s.comments.seriesId,ser.id),eq(s.comments.kind,"review"))))
     .filter(c=>!c.chapterId&&!c.parentId&&!c.momentId
      &&(!c.hidden||c.userId===user?.id||user?.role==="admin"))
     .sort((a,b)=>b.likes-a.likes||b.createdAt.getTime()-a.createdAt.getTime());
    const reviews=await commentOut(reviewRows.slice(0,50));
    const myReview=user?reviews.find(r=>r.mine)||null:null;
    // Terkait sama web: relations (author/artist sama) + similar (genre).
    const all=await visibleSeries();
    const relations=all.filter(x=>x.id!==ser.id
     &&((ser.author&&x.author===ser.author)||(ser.artist&&x.artist===ser.artist))).slice(0,4);
    const myGenres=splitList(ser.genres);
    const similar=all.filter(x=>x.id!==ser.id)
     .map(x=>({x,score:splitList(x.genres).filter(g=>myGenres.includes(g)).length}))
     .filter(o=>o.score>0).sort((a,b)=>b.score-a.score||b.x.views-a.x.views)
     .slice(0,12).map(o=>o.x);
    const featuredLists=(await db.select().from(s.lists))
     .filter(l=>l.isPublic||l.userId===user?.id);
    const featuredItems=featuredLists.length?await db.select().from(s.listItems)
     .where(and(eq(s.listItems.seriesId,ser.id),
      inArray(s.listItems.listId,featuredLists.map(l=>l.id)))):[];
    const featuredIn=featuredLists
     .filter(l=>featuredItems.some(i=>i.listId===l.id)).slice(0,4)
     .map(l=>({id:l.id,name:l.name,description:l.description,
      isPublic:!!l.isPublic,userId:l.userId,likes:l.likes,score:l.likes,views:l.views}));
    const momentRows=(await db.select().from(s.moments)
     .where(eq(s.moments.seriesId,ser.id))
     .orderBy(desc(s.moments.likes),desc(s.moments.createdAt)).limit(60))
     .filter(m=>!m.chapterId||chapters.some(c=>c.id===m.chapterId&&!c.locked));
    let followingUploader=false;
    if(user&&uploaderRow){
     const [f]=await db.select().from(s.userFollows).where(and(
      eq(s.userFollows.userId,user.id),
      eq(s.userFollows.targetUserId,uploaderRow.id)));
     followingUploader=!!f;}
    const base=await card(ser,bm.get(ser.id)??null);
    return done({series:{...base,
      aiAssistance:ser.aiAssistance||"",externalSource:ser.externalSource||"",
      // Sinopsis asli; terjemahan otomatis client-side sama web
      // (MyMemory/Google, pref expSynopsisTranslate), bukan server.
      synopsisAutoTranslate:true,
      uploader:uploaderRow&&!uploaderRow.banned?await userOut(uploaderRow):null,
      followingUploader,
      group:seriesGroup?await groupOut(seriesGroup):null,
      commentCount:commentRows.length,reviewCount:reviewRows.length},
     chapters,characters,sources,progress,bookmark,myRating,myLists,
     reviews,myReview,
     relations:await Promise.all(relations.map(x=>card(x,bm.get(x.id)??null))),
     similar:await Promise.all(similar.map(x=>card(x,bm.get(x.id)??null))),
     featuredIn,moments:await momentOut(momentRows.slice(0,20)),
     commentsOpen:site.commentsOpen,commentMaxLength:site.commentMaxLength});}
   case "seriesExtras":{
    // Ekstra halaman seri buat app native (guest boleh): karakter,
    // moment seri, review rating tertinggi, similar genre/type, list
    // publik yang memuat seri. Semua dari data existing + visibilitas
    // yang sama dengan detail seri; tidak ada data karangan.
    const [ser]=await db.select().from(s.series)
     .where(eq(s.series.id,Number(p.seriesId)||Number(p.id)||0));
    if(!ser||!serVisible(ser))return fail(404,"That series is not available.");
    const bm=await bookmarkMap();
    const charRows=await db.select().from(s.characters)
     .where(eq(s.characters.seriesId,ser.id)).orderBy(asc(s.characters.id));
    const favRows=charRows.length?await db.select().from(s.favChars)
     .where(inArray(s.favChars.characterId,charRows.map(c=>c.id))):[];
    const characters=await Promise.all(charRows.map(async c=>{const img=c.imageBlobKey
      ?await ctx.blobs.getUrl(c.imageBlobKey).catch(()=>null):null;return{
     id:c.id,name:c.name,role:normalizeCharacterRole(c.role),image:img,
     imageUrl:img,description:c.description||"",seriesId:c.seriesId,hue:c.hue,
     favCount:favRows.filter(f=>f.characterId===c.id).length,
     favByMe:!!user&&favRows.some(f=>f.characterId===c.id&&f.userId===user.id)};}));
    const momentRows=(await db.select().from(s.moments)
     .where(eq(s.moments.seriesId,ser.id))
     .orderBy(desc(s.moments.likes),desc(s.moments.createdAt)).limit(60));
    const readableMoments:any[]=[];
    for(const m of momentRows){
     if(m.chapterId){const [mch]=await db.select().from(s.chapters)
       .where(eq(s.chapters.id,m.chapterId));
      if(!mch||!await chapterReadable(mch))continue;}
     readableMoments.push(m);if(readableMoments.length>=20)break;}
    const reviewRows=(await db.select().from(s.comments)
     .where(and(eq(s.comments.seriesId,ser.id),eq(s.comments.kind,"review"))))
     .filter(c=>!c.chapterId&&!c.parentId&&!c.momentId
      &&(!c.hidden||c.userId===user?.id||user?.role==="admin"));
    const reviewOut=await commentOut(reviewRows);
    const topReviews=reviewOut.sort((a:any,b:any)=>
     (b.authorRating??-1)-(a.authorRating??-1)||b.likes-a.likes
     ||String(b.createdAt).localeCompare(String(a.createdAt))).slice(0,10);
    const all=await visibleSeries();
    const myGenres=splitList(ser.genres).map(g=>g.toLowerCase());
    const similarRows=all.filter(x=>x.id!==ser.id)
     .map(x=>({x,score:splitList(x.genres).filter(g=>myGenres.includes(g.toLowerCase())).length*2
       +(normalizeSeriesType(x.type)===normalizeSeriesType(ser.type)?1:0)}))
     .filter(o=>o.score>0)
     .sort((a,b)=>b.score-a.score||b.x.views-a.x.views).slice(0,12).map(o=>o.x);
    const publicLists=(await db.select().from(s.lists)).filter(l=>!!l.isPublic);
    const contains=publicLists.length?await db.select().from(s.listItems)
     .where(and(eq(s.listItems.seriesId,ser.id),
      inArray(s.listItems.listId,publicLists.map(l=>l.id)))):[];
    const featuredLists=publicLists.filter(l=>contains.some(i=>i.listId===l.id))
     .sort((a,b)=>b.likes-a.likes||b.views-a.views).slice(0,12);
    const allItems=featuredLists.length?await db.select().from(s.listItems)
     .where(inArray(s.listItems.listId,featuredLists.map(l=>l.id))):[];
    const ownerRows=featuredLists.length?await db.select().from(s.users)
     .where(inArray(s.users.id,[...new Set(featuredLists.map(l=>l.userId))])):[];
    const ownerById=new Map(ownerRows.map(u=>[u.id,u]));
    const visById=new Map(all.map(x=>[x.id,x]));
    const featuredIn:any[]=[];
    for(const l of featuredLists){
     const items=allItems.filter(i=>i.listId===l.id);
     const firstCover=items.map(i=>visById.get(i.seriesId)).find(x=>x?.coverBlobKey);
     const owner=ownerById.get(l.userId);
     featuredIn.push({id:l.id,name:l.name,description:l.description,
      ownerName:owner?displayName(owner):"reader",ownerId:l.userId,
      owner:owner&&!owner.banned?await userOut(owner):null,
      itemCount:items.length,isPublic:true,likes:l.likes,score:l.likes,views:l.views,
      cover:firstCover?.coverBlobKey
       ?await ctx.blobs.getUrl(firstCover.coverBlobKey).catch(()=>null):null});}
    return done({characters,moments:await momentOut(readableMoments),
     topReviews,
     similar:await Promise.all(similarRows.map(x=>card(x,bm.get(x.id)??null))),
     featuredIn});}
   case "chapter":{
    const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,Number(p.chapterId)||0));
    if(!ch||!await chapterReadable(ch))return fail(404,"That chapter is not available.");
    const [ser]=await db.select().from(s.series).where(eq(s.series.id,ch.seriesId));
    const pageRows=await db.select().from(s.chapterPages)
     .where(eq(s.chapterPages.chapterId,ch.id)).orderBy(asc(s.chapterPages.idx));
    const pageUrls=[];
    for(const r of pageRows){const u=await ctx.blobs.getUrl(r.blobKey).catch(()=>null);if(u)pageUrls.push(u);}
    const siblings=(await db.select().from(s.chapters).where(eq(s.chapters.seriesId,ch.seriesId))
     .orderBy(asc(s.chapters.number),asc(s.chapters.id)))
     .filter(c=>c.status==="published"||c.status==="scheduled");
    const idx=siblings.findIndex(c=>c.id===ch.id);
    // Ganti sumber translasi di reader: sources sama bentuk detail
    // seri + target switch (chapter nomor sama di sumber itu, atau
    // terdekat — cermin switchSource web), current/hasCurrentNumber
    // buat label UI. chapters[] membawa sourceKey/sourceLabel/
    // groupName supaya app tidak menebak label dari groupId saja.
    const {sources:rawSources,of:sourceOf,groupById}=await sourceInfo(ch.seriesId,siblings);
    const curSource=sourceOf(ch);
    const sources=rawSources.map(src=>{
     const rows=siblings.filter(c=>sourceOf(c).key===src.key);
     const target=rows.find(c=>c.number===ch.number)
      ||[...rows].sort((a,b)=>Math.abs(a.number-ch.number)-Math.abs(b.number-ch.number)
       ||a.number-b.number||a.id-b.id)[0];
     return{...src,current:src.key===curSource.key,
      hasCurrentNumber:rows.some(c=>c.number===ch.number),
      chapterId:target?target.id:null};});
    const chapterList=[];
    for(const c of siblings)chapterList.push({id:c.id,number:c.number,
     title:c.title,edition:c.edition,volume:c.volume,
     early:c.status==="scheduled"&&!!c.scheduledAt&&c.scheduledAt.getTime()>now,
     locked:!await chapterReadable(c),
     sourceType:c.sourceType||(c.groupId?"group":"user"),
     sourceName:c.sourceName||"",groupId:c.groupId,
     groupName:c.groupId?groupById.get(c.groupId)?.name||null:null,
     sourceKey:sourceOf(c).key,sourceLabel:sourceOf(c).label,
     uploaderId:c.uploaderId});
    const likeRows=await db.select().from(s.likedChapters)
     .where(eq(s.likedChapters.chapterId,ch.id));
    const commentCount=(await db.select({id:s.comments.id}).from(s.comments)
     .where(eq(s.comments.chapterId,ch.id))).length;
    const isNovel=!!ser&&normalizeSeriesType(ser.type)==="Novel";
    const content=isNovel&&isNovelHtml(ch.content)
     ?sanitizeNovelHtml(ch.content,novelHtmlOpts(site)):ch.content||"";
    // Teks bersih buat TTS client-side (speechSynthesis web / TTS app)
    // dan paragraf novel; offline memakai data chapter yang sama lewat
    // act offlineDownload (gate Premium), bukan server offline khusus.
    const text=isNovel?novelContentToText(content):"";
    const paragraphs=text?text.split(/\n+/).map(x=>x.trim()).filter(Boolean):[];
    const premium=user?await hasPremium(ctx,user):false;
    const [chGroup]=ch.groupId?await db.select().from(s.groups)
     .where(eq(s.groups.id,ch.groupId)):[undefined];
    const [chUploader]=ch.uploaderId?await db.select().from(s.users)
     .where(eq(s.users.id,ch.uploaderId)):[undefined];
    const readByMe=!!user&&(await db.select({id:s.chapterReads.id})
     .from(s.chapterReads)
     .where(and(eq(s.chapterReads.userId,user.id),
      eq(s.chapterReads.chapterId,ch.id)))).length>0;
    return done({chapter:{id:ch.id,publicId:ch.publicId,seriesId:ch.seriesId,
      seriesTitle:ser?.title||"",seriesType:ser?normalizeSeriesType(ser.type):"Manga",
      seriesCoverUrl:ser?.coverBlobKey
       ?await ctx.blobs.getUrl(ser.coverBlobKey).catch(()=>null):null,
      number:ch.number,title:ch.title,edition:ch.edition,volume:ch.volume,
      pages:ch.pages,views:ch.views,content,pageUrls,text,paragraphs,
      likeCount:likeRows.length,
      likedByMe:!!user&&likeRows.some(r=>r.userId===user.id),
      commentCount,
      sourceType:ch.sourceType||(ch.groupId?"group":"user"),
      sourceName:ch.sourceName||"",groupId:ch.groupId,
      groupName:chGroup?.name||null,uploaderId:ch.uploaderId,
      sourceKey:curSource.key,sourceLabel:curSource.label,sources,readByMe,
      uploader:chUploader&&!chUploader.banned?await userOut(chUploader):null,
      prevChapterId:idx>0?siblings[idx-1]!.id:null,
      nextChapterId:idx>=0&&idx<siblings.length-1?siblings[idx+1]!.id:null,
      chapters:chapterList,
      offlineAvailable:site.premiumEnabled&&premium,
      listenAvailable:site.premiumEnabled&&premium,
      premiumEnabled:site.premiumEnabled,
      // Iklan reader guest/free saja; Premium/admin null (isi iklan
      // tidak pernah dikirim ke mereka). Server lama: field absen.
      ads:readerAds(site,premium),
      createdAt:ch.createdAt.toISOString()}});}
   case "bookmarks":{
    if(!user)return fail(401,"Sign in first.");
    const rows=await db.select().from(s.bookmarks).where(eq(s.bookmarks.userId,user.id))
     .orderBy(desc(s.bookmarks.updatedAt));
    const all=new Map((await visibleSeries()).map(x=>[x.id,x]));
    const visible=rows.filter(b=>all.has(b.seriesId));
    // API-2 aditif: unread + rating pribadi per item; totalUnread/
    // unreadSeries agregat semua bookmark terlihat (abaikan filter
    // status + pagination, buat badge app).
    const stats=await bookmarkStats(visible.map(b=>b.seriesId));
    const myRatings=new Map((await db.select().from(s.ratings)
     .where(eq(s.ratings.userId,user.id))).map(r=>[r.seriesId,r.score]));
    const wantStatus=String(p.status||"");
    const out=[];
    for(const b of visible){if(wantStatus&&b.status!==wantStatus)continue;
     const ser=all.get(b.seriesId)!;const st=stats.get(b.seriesId);
     out.push({status:b.status,note:b.note,updatedAt:b.updatedAt.toISOString(),
      chaptersTotal:st?.chaptersTotal||0,chaptersRead:st?.chaptersRead||0,
      unreadCount:st?.unreadCount||0,unread:st?.unreadCount||0,
      nextChapter:st?.nextChapter||null,
      myRating:myRatings.get(b.seriesId)??null,
      series:await card(ser,b.status)});}
    // Tanpa limit = semua (kontrak lama); dengan limit = halaman.
    const total=out.length;
    const offset=Math.max(0,Number(p.offset)||0);
    const lim=Number(p.limit)>0?Math.min(500,Number(p.limit)):total;
    const totalUnread=[...stats.values()].reduce((n,x)=>n+x.unreadCount,0);
    const unreadSeries=[...stats.values()].filter(x=>x.unreadCount>0).length;
    return done({bookmarks:out.slice(offset,offset+lim),total,
     limit:lim,offset,totalUnread,unreadSeries});}
   case "bookmarkUnread":{
    // API-2: hitungan unread saja tanpa card seri (polling badge).
    // items hanya seri unread>0, urutan bookmark terbaru dulu.
    if(!user)return fail(401,"Sign in first.");
    const rows=await db.select().from(s.bookmarks).where(eq(s.bookmarks.userId,user.id))
     .orderBy(desc(s.bookmarks.updatedAt));
    const all=new Map((await visibleSeries()).map(x=>[x.id,x]));
    const visible=rows.filter(b=>all.has(b.seriesId));
    const stats=await bookmarkStats(visible.map(b=>b.seriesId));
    const items=visible.map(b=>{const st=stats.get(b.seriesId);
     return{seriesId:b.seriesId,status:b.status,
      chaptersTotal:st?.chaptersTotal||0,chaptersRead:st?.chaptersRead||0,
      unreadCount:st?.unreadCount||0,unread:st?.unreadCount||0,
      nextChapter:st?.nextChapter||null};})
     .filter(x=>x.unreadCount>0);
    return done({totalUnread:items.reduce((n,x)=>n+x.unreadCount,0),
     unreadSeries:items.length,totalBookmarks:visible.length,items});}
   case "bookmarkNote":{
    // API-2: delegasi act bookmarkNote web persis (maks 2000 char,
    // wajib bookmark sendiri, seri harus terlihat). Field note wajib
    // ada supaya payload kosong tidak menghapus catatan diam-diam;
    // note "" = hapus, sama web.
    const seriesId=Number(p.seriesId)||0;
    if(!("note" in p)||(p.note!==null&&typeof p.note!=="string"))
     return fail(400,"Send a note string (empty string clears it).");
    const r=await actAs("bookmarkNote",{seriesId,note:String(p.note??"")});
    if(!r.ok)return fail(400,r.message);
    const [b]=await db.select().from(s.bookmarks)
     .where(and(eq(s.bookmarks.userId,user!.id),eq(s.bookmarks.seriesId,seriesId)));
    return done({seriesId,note:b?.note??""},r.message);}
   case "ratingSet":{
    // API-2: rating pribadi delegasi act rate web persis (bulat
    // 1-10, tidak wajib bookmark, tidak ada hapus rating — score 0
    // ditolak sama web). Return rata-rata terbaru buat UI tanpa refetch.
    const seriesId=Number(p.seriesId)||0;
    const r=await actAs("rate",{seriesId,score:Number(p.score)});
    if(!r.ok)return fail(400,r.message);
    const rows=await db.select().from(s.ratings)
     .where(eq(s.ratings.seriesId,seriesId));
    const mine=rows.find(x=>x.userId===user!.id);
    return done({seriesId,myRating:mine?.score??null,
     rating:rows.length?Math.round(rows.reduce((n,x)=>n+x.score,0)/rows.length*10)/10:0,
     ratingCount:rows.length},r.message);}
   case "bookmarkSet":{
    const seriesId=Number(p.seriesId)||0;
    const status=String(p.status||"");
    const READ=["Reading","Plan to Read","Completed","On Hold","Dropped","Favorite"];
    if(status&&!READ.includes(status))return fail(400,"Unknown bookmark status.");
    const [ser]=await db.select().from(s.series).where(eq(s.series.id,seriesId));
    if(status&&(!ser||!serVisible(ser)))return fail(404,"That series is not available.");
    const [prev]=await db.select().from(s.bookmarks)
     .where(and(eq(s.bookmarks.userId,user!.id),eq(s.bookmarks.seriesId,seriesId)));
    await db.delete(s.bookmarks)
     .where(and(eq(s.bookmarks.userId,user!.id),eq(s.bookmarks.seriesId,seriesId)));
    if(status)await db.insert(s.bookmarks)
     .values({userId:user!.id,seriesId,status,note:prev?.note||""});
    const [myR]=await db.select().from(s.ratings)
     .where(and(eq(s.ratings.userId,user!.id),eq(s.ratings.seriesId,seriesId)));
    ctx.invalidateQueries();
    return done({seriesId,bookmarkStatus:status||null,
     note:status?prev?.note||"":"",myRating:myR?.score??null},
     status?"Saved as "+status+".":"Bookmark removed.");}
   case "progressList":{
    if(!user)return fail(401,"Sign in first.");
    const hist=await db.select().from(s.history).where(eq(s.history.userId,user.id))
     .orderBy(desc(s.history.updatedAt)).limit(50);
    const all=new Map((await visibleSeries()).map(x=>[x.id,x]));
    const bm=await bookmarkMap();const out=[];
    for(const h of hist){const ser=all.get(h.seriesId);if(!ser)continue;
     const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,h.chapterId));
     out.push({series:await card(ser,bm.get(ser.id)??null),chapterId:h.chapterId,
      chapterNumber:ch?.number??null,progress:h.progress,
      updatedAt:h.updatedAt.toISOString()});}
    return done({history:out});}
   case "progressSet":{
    const seriesId=Number(p.seriesId)||0,chapterId=Number(p.chapterId)||0;
    const progress=Math.max(0,Math.min(100,Number(p.progress)||0));
    const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,chapterId));
    if(!ch||ch.seriesId!==seriesId||!await chapterReadable(ch))
     return fail(404,"That chapter is not available.");
    await db.delete(s.history)
     .where(and(eq(s.history.userId,user!.id),eq(s.history.seriesId,seriesId)));
    await db.insert(s.history).values({userId:user!.id,seriesId,chapterId,progress});
    if(progress>=90){
     const [doneRow]=await db.select().from(s.chapterReads)
      .where(and(eq(s.chapterReads.userId,user!.id),eq(s.chapterReads.chapterId,chapterId)));
     if(!doneRow)await db.insert(s.chapterReads).values({userId:user!.id,chapterId});}
    ctx.invalidateQueries();
    return done({seriesId,chapterId,progress},"Progress saved.");}
   case "chapterUnmark":{
    // Fase3 reader-plus: delegasi act unmarkChapter web persis
    // (hapus chapter_reads + history chapter itu milik sendiri,
    // idempoten). chapterId tidak valid = 400; tak dikenal tetap ok
    // supaya retry app tidak error.
    const chapterId=Number(p.chapterId)||Number(p.id)||0;
    if(!Number.isInteger(chapterId)||chapterId<=0)
     return fail(400,"Send a chapterId.");
    const r=await actAs("unmarkChapter",{chapterId});
    if(!r.ok)return fail(400,r.message);
    return done({chapterId,readByMe:false},r.message);}
   case "comments":{
    const seriesId=Number(p.seriesId)||0,chapterId=Number(p.chapterId)||0;
    const momentId=Number(p.momentId)||0,listId=Number(p.listId)||0;
    const groupId=Number(p.groupId)||0,groupPostId=Number(p.groupPostId)||0;
    const communityPostId=Number(p.communityPostId)||0;
    // Visibilitas scope sama web; scope tak dikenal = 400.
    if(momentId){const [m]=await db.select().from(s.moments).where(eq(s.moments.id,momentId));
     if(!m)return fail(404,"That moment no longer exists.");
     const [mser]=await db.select().from(s.series).where(eq(s.series.id,m.seriesId));
     if(!mser||!serVisible(mser))return fail(404,"That moment no longer exists.");
     if(m.chapterId){const [mch]=await db.select().from(s.chapters)
       .where(eq(s.chapters.id,m.chapterId));
      if(!mch||!await chapterReadable(mch))return fail(404,"That moment no longer exists.");}}
    else if(chapterId){const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,chapterId));
     if(!ch||!await chapterReadable(ch))return fail(404,"That chapter is not available.");}
    else if(communityPostId){
     const [cp]=await db.select().from(s.communityPosts)
      .where(eq(s.communityPosts.id,communityPostId));
     const okCp=cp&&(user?await canViewCommunityPost(ctx,user,cp)
      :communityPostVisible(null,false,cp,new Set<number>()));
     if(!okCp)return fail(404,"That forum post no longer exists.");}
    else if(groupPostId){
     const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,groupPostId));
     const [g]=post?await db.select().from(s.groups)
      .where(eq(s.groups.id,post.groupId)):[undefined];
     const okGp=!!post&&!!g&&(user?await canViewGroupContent(ctx,user,g)
      :groupContentVisible(null,g,new Set<number>()));
     if(!okGp)return fail(404,"That forum post no longer exists.");}
    else if(groupId){
     const [g]=await db.select().from(s.groups).where(eq(s.groups.id,groupId));
     const okG=!!g&&(user?await canViewGroupContent(ctx,user,g)
      :groupContentVisible(null,g,new Set<number>()));
     if(!okG)return fail(404,"That group no longer exists.");}
    else if(listId){
     const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,listId));
     if(!lst||(!lst.isPublic&&lst.userId!==user?.id&&user?.role!=="admin"))
      return fail(404,"That list no longer exists.");}
    else if(seriesId){const [ser]=await db.select().from(s.series).where(eq(s.series.id,seriesId));
     if(!ser||!serVisible(ser))return fail(404,"That series is not available.");}
    else return fail(400,"Choose a comment scope: seriesId, chapterId, momentId, communityPostId, groupPostId, groupId, or listId.");
    const kind=String(p.kind||"all");
    let rows=(await db.select().from(s.comments)
     .orderBy(desc(s.comments.createdAt),desc(s.comments.id)).limit(1000))
     .filter(c=>momentId?c.momentId===momentId
      :chapterId?c.chapterId===chapterId&&!c.momentId
      :communityPostId?c.communityPostId===communityPostId
      :groupPostId?c.groupPostId===groupPostId
      :groupId?c.groupId===groupId&&!c.groupPostId
      :listId?c.listId===listId
      :(c.seriesId===seriesId&&!c.chapterId&&!c.momentId
        &&(c.kind==="comment"||c.kind==="review")))
     .filter(c=>!c.hidden||c.userId===user?.id||user?.role==="admin")
     .filter(c=>kind==="all"||c.kind===kind
      ||(kind==="comment"&&c.kind!=="review"&&seriesId&&!chapterId&&!momentId));
    const sort=String(p.sort||"newest");
    if(sort==="oldest")rows=[...rows].reverse();
    else if(sort==="top")rows.sort((a,b)=>b.likes-a.likes
     ||b.createdAt.getTime()-a.createdAt.getTime());
    const {limit,offset}=pageParam();
    const total=rows.length;
    rows=rows.slice(offset,offset+(p.limit?limit:100));
    return done({comments:await commentOut(rows),total,
     limit:p.limit?limit:100,offset,
     commentsOpen:site.commentsOpen,commentMaxLength:site.commentMaxLength});}
   case "reviews":{
    const seriesId=Number(p.seriesId)||0;
    const [ser]=await db.select().from(s.series).where(eq(s.series.id,seriesId));
    if(!ser||!serVisible(ser))return fail(404,"That series is not available.");
    let rows=(await db.select().from(s.comments)
     .where(and(eq(s.comments.seriesId,seriesId),eq(s.comments.kind,"review"))))
     .filter(c=>!c.chapterId&&!c.parentId&&!c.momentId
      &&(!c.hidden||c.userId===user?.id||user?.role==="admin"));
    const sort=String(p.sort||"top");
    rows.sort(sort==="newest"
     ?(a,b)=>b.createdAt.getTime()-a.createdAt.getTime()
     :sort==="oldest"?(a,b)=>a.createdAt.getTime()-b.createdAt.getTime()
     :(a,b)=>b.likes-a.likes||b.createdAt.getTime()-a.createdAt.getTime());
    const {limit,offset}=pageParam();const total=rows.length;
    const reviews=await commentOut(rows.slice(offset,offset+limit));
    let myRating=null;
    if(user){const [r]=await db.select().from(s.ratings)
      .where(and(eq(s.ratings.userId,user.id),eq(s.ratings.seriesId,seriesId)));
     if(r)myRating=r.score;}
    const base=await card(ser);
    return done({reviews,total,limit,offset,myRating,
     myReview:user?(await commentOut(rows.filter(r=>r.userId===user.id).slice(0,1)))[0]||null:null,
     rating:base.rating,ratingCount:base.ratingCount});}
   case "reviewSet":{
    // Tulis/edit review + rating dalam satu panggilan; logika tetap
    // act web (rate + comment kind=review / commentEdit).
    const seriesId=Number(p.seriesId)||0;
    const hasScore=p.score!==undefined&&p.score!==null&&p.score!=="";
    const hasBody=p.body!==undefined&&p.body!==null;
    if(!hasScore&&!hasBody)return fail(400,"Send a score, a review body, or both.");
    if(hasScore){
     const r=await actAs("rate",{seriesId,score:Number(p.score)});
     if(!r.ok)return fail(400,r.message);}
    let review=null;
    if(hasBody){
     const [existing]=await db.select().from(s.comments).where(and(
      eq(s.comments.seriesId,seriesId),eq(s.comments.userId,user!.id),
      eq(s.comments.kind,"review")));
     const mine=existing&&!existing.chapterId&&!existing.parentId
      &&!existing.momentId?existing:null;
     if(mine&&(p.imageBase64||p.poll))
      return fail(400,"Editing a review changes the text only. Delete it first to attach a new image or poll.");
     const r=mine?await actAs("commentEdit",{id:mine.id,body:String(p.body)})
      :await actAs("comment",{seriesId,kind:"review",body:String(p.body),
        imageBase64:p.imageBase64,imageMimeType:p.imageMimeType,poll:p.poll});
     if(!r.ok)return fail(400,r.message);
     const rows=await db.select().from(s.comments).where(and(
      eq(s.comments.seriesId,seriesId),eq(s.comments.userId,user!.id),
      eq(s.comments.kind,"review")));
     const row=rows.filter(c=>!c.chapterId&&!c.parentId&&!c.momentId)
      .sort((a,b)=>b.id-a.id)[0];
     review=row?(await commentOut([row]))[0]||null:null;}
    let myRating=null;
    const [rr]=await db.select().from(s.ratings)
     .where(and(eq(s.ratings.userId,user!.id),eq(s.ratings.seriesId,seriesId)));
    if(rr)myRating=rr.score;
    return done({review,myRating},"Review saved.");}
   case "reviewDelete":{
    const commentId=Number(p.commentId)||0,seriesId=Number(p.seriesId)||0;
    let row:typeof s.comments.$inferSelect|undefined;
    if(commentId)[row]=await db.select().from(s.comments)
     .where(eq(s.comments.id,commentId));
    else if(seriesId){
     const rows=await db.select().from(s.comments).where(and(
      eq(s.comments.seriesId,seriesId),eq(s.comments.userId,user!.id),
      eq(s.comments.kind,"review")));
     row=rows.filter(c=>!c.chapterId&&!c.parentId&&!c.momentId)
      .sort((a,b)=>b.id-a.id)[0];}
    if(!row||row.kind!=="review")return fail(404,"That review no longer exists.");
    if(row.userId!==user!.id&&user!.role!=="admin")
     return fail(403,"You can only delete your own review.");
    const replies=await db.select().from(s.comments)
     .where(eq(s.comments.parentId,row.id));
    await deletePolls(ctx,"comment",[row.id,...replies.map(r=>r.id)]);
    await db.delete(s.comments).where(eq(s.comments.parentId,row.id));
    await db.delete(s.comments).where(eq(s.comments.id,row.id));
    for(const r of[row,...replies])if(r.imageBlobKey)
     await ctx.blobs.delete(r.imageBlobKey).catch(()=>undefined);
    ctx.invalidateQueries();
    // Rating bintang tetap (sama web: hapus review != hapus rating).
    return done({commentId:row.id,seriesId:row.seriesId},"Review deleted.");}
   case "commentPost":{
    // Delegasi penuh ke act comment web: mention+notifikasi, poll,
    // gambar base64, GIF markdown GIPHY, balas berulir, review, scope
    // seri/chapter/moment/forum/grup/list — validasi persis web.
    const ck="mobile-comment:"+user!.id;
    const chits=(mobileLoginHits.get(ck)||[]).filter(t=>now-t<60000);
    if(chits.length>=10)return fail(429,"Slow down a bit before posting again.");
    const payload:any={body:String(p.body??"")};
    for(const k of["seriesId","chapterId","momentId","listId","groupId",
     "groupPostId","communityPostId","parentId","kind","poll",
     "imageBase64","imageMimeType"])
     if(p[k]!==undefined)payload[k]=p[k];
    const r=await actAs("comment",payload);
    if(!r.ok)return fail(400,r.message);
    chits.push(now);mobileLoginHits.set(ck,chits);
    const rows=await db.select().from(s.comments)
     .where(eq(s.comments.userId,user!.id))
     .orderBy(desc(s.comments.id)).limit(1);
    const comment=rows[0]?(await commentOut(rows))[0]||null:null;
    return done({comment},r.message||"Comment posted.");}
   case "commentDelete":{
    const [c]=await db.select().from(s.comments).where(eq(s.comments.id,Number(p.commentId)||0));
    if(!c)return fail(404,"That comment no longer exists.");
    if(c.userId!==user!.id&&user!.role!=="admin")
     return fail(403,"You can only delete your own comments.");
    const replies=await db.select().from(s.comments).where(eq(s.comments.parentId,c.id));
    await deletePolls(ctx,"comment",[c.id,...replies.map(r=>r.id)]);
    await db.delete(s.comments).where(eq(s.comments.parentId,c.id));
    await db.delete(s.comments).where(eq(s.comments.id,c.id));
    for(const r of[c,...replies])if(r.imageBlobKey)
     await ctx.blobs.delete(r.imageBlobKey).catch(()=>undefined);
    ctx.invalidateQueries();
    return done({commentId:c.id},"Comment deleted.");}
   case "commentLike":case "commentDislike":
   case "commentUpvote":case "commentDownvote":{
    const kind=args.op==="commentLike"||args.op==="commentUpvote"
     ?"likeComment":"dislikeComment";
    const commentId=Number(p.commentId)||0;
    const r=await actAs(kind,{id:commentId});
    if(!r.ok)return fail(404,r.message);
    const [c]=await db.select().from(s.comments).where(eq(s.comments.id,commentId));
    const liked=new Set((await getPref(ctx,user!.id,"likedComments")).split(",").filter(Boolean));
    const disliked=new Set((await getPref(ctx,user!.id,"dislikedComments")).split(",").filter(Boolean));
    return done({commentId,liked:liked.has(String(commentId)),
     disliked:disliked.has(String(commentId)),likes:c?.likes??0,
     score:c?.likes??0,
     myVote:liked.has(String(commentId))?1:disliked.has(String(commentId))?-1:0},
     r.message);}
   case "moments":{
    const seriesId=Number(p.seriesId)||0,chapterId=Number(p.chapterId)||0;
    const scope=String(p.scope||"all");
    if(scope==="mine"&&!user)return fail(401,"Sign in first.");
    let rows=await db.select().from(s.moments)
     .orderBy(desc(s.moments.createdAt),desc(s.moments.id)).limit(500);
    rows=rows.filter(m=>(!seriesId||m.seriesId===seriesId)
     &&(!chapterId||m.chapterId===chapterId)
     &&(scope!=="mine"||m.userId===user?.id));
    // Moment chapter early/18+ tidak bocor: seri+chapter harus terbaca.
    const checked:any[]=[];
    for(const m of rows){
     const [mser]=await db.select().from(s.series).where(eq(s.series.id,m.seriesId));
     if(!mser||!serVisible(mser))continue;
     if(m.chapterId){const [mch]=await db.select().from(s.chapters)
       .where(eq(s.chapters.id,m.chapterId));
      if(!mch||!await chapterReadable(mch))continue;}
     checked.push(m);}
    if(String(p.sort||"newest")==="top")
     checked.sort((a,b)=>b.likes-a.likes
      ||b.createdAt.getTime()-a.createdAt.getTime());
    const {limit,offset}=pageParam();const total=checked.length;
    return done({moments:await momentOut(checked.slice(offset,offset+limit)),
     total,limit,offset});}
   case "composer":{
    // Data composer kaya: emoji situs + grup yang terlihat user ini,
    // flag GIF (kunci GIPHY tidak pernah keluar), batas komentar/poll.
    const siteEmojis=await Promise.all(
     (await db.select().from(s.siteEmojis).orderBy(asc(s.siteEmojis.name)))
     .map(async e=>({id:e.id,name:e.name,shortcode:":"+e.name+":",
      url:await ctx.blobs.getUrl(e.blobKey).catch(()=>null),
      animated:!!e.animated})));
    let groupEmojis:any[]=[];
    const wantGroup=Number(p.groupId)||0;
    const allGroups=await db.select().from(s.groups);
    const memberIds=new Set(user?(await db.select().from(s.groupMembers)
     .where(eq(s.groupMembers.userId,user.id))).map(m=>m.groupId):[]);
    const visibleGroups=allGroups.filter(g=>
     (!wantGroup||g.id===wantGroup)
     &&groupContentVisible(user,g,memberIds));
    if(visibleGroups.length){
     const rows=await db.select().from(s.groupEmojis)
      .where(inArray(s.groupEmojis.groupId,visibleGroups.map(g=>g.id)))
      .orderBy(asc(s.groupEmojis.name));
     groupEmojis=await Promise.all(rows.map(async e=>({id:e.id,
      groupId:e.groupId,name:e.name,shortcode:":"+e.name+":",
      url:await ctx.blobs.getUrl(e.blobKey).catch(()=>null),
      mime:e.mime,width:e.width,height:e.height,animated:!!e.animated})));}
    return done({siteEmojis,groupEmojis,
     gifEnabled:!!site.giphyApiKey.trim(),
     commentsOpen:site.commentsOpen,commentMaxLength:site.commentMaxLength,
     commentImageAttachmentsEnabled:site.commentImageAttachmentsEnabled,
     pollDurationsHours:[1,6,24,72,168]});}
   case "mentionSearch":{
    if(!user)return fail(401,"Sign in first.");
    const mentionKey="mentionSearch:"+user.id;
    if(rateExceeded(mentionKey,120,10*60000))
     return fail(429,"Too many searches. Wait a few minutes and try again.");
    rateRecord(mentionKey,10*60000);
    const q=String(p.query||"").trim().toLowerCase().replace(/^@/,"");
    if(q.length<1)return done({users:[]});
    const like=q.replace(/[%_\\]/g,"\\$&");
    const rows=(await db.select().from(s.users)
     .where(sql`lower(${s.users.username}) LIKE ${like+"%"} ESCAPE '\\'
       OR lower(coalesce(${s.users.profileName},'')) LIKE ${"%"+like+"%"} ESCAPE '\\'`)
     .limit(50))
     .filter(u=>!u.banned&&u.id!==user.id
      &&(u.username.toLowerCase().startsWith(q)
        ||displayName(u).toLowerCase().includes(q)))
     .sort((a,b)=>a.username.localeCompare(b.username)).slice(0,10);
    return done({users:await Promise.all(rows.map(u=>userOut(u)))});}
   case "themes":{
    const current=user?await getPref(ctx,user.id,"theme"):"";
    return done({themes:SITE_THEMES,
     current:SITE_THEME_NAMES.includes(current)?current:site.defaultTheme,
     defaultTheme:site.defaultTheme});}
   case "badges":{
    if(!user)return fail(401,"Sign in first.");
    const bd=(await loadBadgeData(ctx,[user],await premiumUserIds(ctx),
     site.premiumEnabled)).get(user.id);
    const premium=await hasPremium(ctx,user);
    return done({catalog:badgeCatalog(bd?.stats).map(d=>({
      id:d.id,cat:d.cat,name:d.name,desc:d.desc,icon:d.icon,color:d.color,
      stat:d.stat,unit:d.unit,criteria:d.criteria||"",value:d.value,
      tierIdx:d.tierIdx,earned:d.earned,
      tierName:d.tierIdx>=0?d.steps[d.tierIdx]![1]:null,
      steps:d.steps.map(([need,name])=>({need,name}))})),
     equippedBadges:bd?.equippedBadges||[],
     badges:badgeDetail(bd?.stats,bd?.equippedBadges||[],
      bd?.showNameBadges!==false),
     showNameBadges:bd?.showNameBadges!==false,
     slotLimit:badgeSlotLimit(premium&&site.premiumEnabled),
     reputation:bd?.stats.reputation||0,premium});}
   case "profile":{
    const byId=Number(p.userId)||0;
    const byName=String(p.username||"").trim().toLowerCase();
    const all=await db.select().from(s.users);
    const target=all.find(u=>byId?u.id===byId
     :byName&&u.username.toLowerCase()===byName);
    if(!target||target.banned)return fail(404,"That reader is not available.");
    const follows=await db.select().from(s.userFollows);
    const memberRows=await db.select().from(s.groupMembers)
     .where(eq(s.groupMembers.userId,target.id));
    const groupRows=memberRows.length?await db.select().from(s.groups)
     .where(inArray(s.groups.id,memberRows.map(m=>m.groupId))):[];
    const lists=(await db.select().from(s.lists)
     .where(eq(s.lists.userId,target.id)))
     .filter(l=>l.isPublic||l.userId===user?.id);
    const momentRows=await db.select().from(s.moments)
     .where(eq(s.moments.userId,target.id))
     .orderBy(desc(s.moments.createdAt)).limit(20);
    const blockedNames=user?(await db.select().from(s.blocked)
     .where(eq(s.blocked.userId,user.id))).map(b=>b.name.toLowerCase()):[];
    const vUp=new Set(user?(await getPref(ctx,user.id,"likedLists")).split(",").filter(Boolean):[]);
    const vDown=new Set(user?(await getPref(ctx,user.id,"dislikedLists")).split(",").filter(Boolean):[]);
    return done({user:await userOut(target),
     followerCount:follows.filter(f=>f.targetUserId===target.id).length,
     followingCount:follows.filter(f=>f.userId===target.id).length,
     followingByMe:!!user&&follows.some(f=>f.userId===user.id
      &&f.targetUserId===target.id),
     blockedByMe:blockedNames.includes(target.username.toLowerCase()),
     groups:await Promise.all(groupRows.map(async g=>({
      ...(await groupOut(g)),
      role:normRole(memberRows.find(m=>m.groupId===g.id)?.role||"Member")}))),
     lists:lists.map(l=>({id:l.id,name:l.name,description:l.description,
      isPublic:!!l.isPublic,likes:l.likes,score:l.likes,
      myVote:vUp.has(String(l.id))?1:vDown.has(String(l.id))?-1:0,
      saves:l.saves,views:l.views,
      createdAt:l.createdAt.toISOString()})),
     moments:await momentOut(momentRows),
     // Fase4: aktivitas profil dari server (publik, tersaring
     // visibilitas viewer; guest boleh). activityLimit default 8.
     activity:await profileActivityOut(target,
      Math.max(1,Math.min(50,Number(p.activityLimit)||8)))});}
   case "profileStats":{
    // Fase4 API-3: statistik baca + kalender aktivitas + streak akun
    // sendiri, cermin halaman Statistics web. Wajib login (data
    // privat; tidak ada parameter userId — akun lain tidak bisa
    // diminta). utcOffsetMinutes = offset zona perangkat app
    // (default 420 WIB, zona pembaca default Suica) buat bucket
    // tanggal kalender/streak/pola; badgeStreak = streak badge web
    // (hari UTC chapter_reads) buat paritas persis.
    if(!user)return fail(401,"Sign in first.");
    if(fase4Rate())return fail(429,"Too many requests. Wait a minute and try again.");
    const offset=p.utcOffsetMinutes===undefined?420:Number(p.utcOffsetMinutes);
    if(!Number.isInteger(offset)||offset<-720||offset>840)
     return fail(400,"utcOffsetMinutes must be an integer between -720 and 840.");
    const days=Math.max(7,Math.min(364,Number(p.days)||364));
    const activityLimit=Math.max(1,Math.min(50,Number(p.activityLimit)||8));
    const vc=await visCtx();
    const [bmRows,histRows,ratingRows,commentRows,postRows,listRows,
     readRows]=await Promise.all([
     db.select().from(s.bookmarks).where(eq(s.bookmarks.userId,user.id)),
     db.select().from(s.history).where(eq(s.history.userId,user.id)),
     db.select().from(s.ratings).where(eq(s.ratings.userId,user.id)),
     db.select().from(s.comments).where(eq(s.comments.userId,user.id)),
     db.select().from(s.posts).where(eq(s.posts.userId,user.id)),
     db.select().from(s.lists).where(eq(s.lists.userId,user.id)),
     db.select().from(s.chapterReads)
      .where(eq(s.chapterReads.userId,user.id))]);
    const bookmarks=bmRows.filter(b=>vc.serById.has(b.seriesId));
    const history=histRows.filter(h=>vc.serById.has(h.seriesId));
    const ratings=ratingRows.filter(r=>vc.serById.has(r.seriesId));
    const comments=await filterComments(commentRows);
    const posts=(await filterPosts(postRows)).filter(x=>
     !x.channel.startsWith("dm:")&&!x.channel.startsWith("wall:"));
    const lists=await filterLists(listRows);
    const chIds=[...new Set([...history.map(h=>h.chapterId),
     ...readRows.map(r=>r.chapterId)])];
    const chapters=chIds.length?await db.select().from(s.chapters)
     .where(inArray(s.chapters.id,chIds)):[];
    const chapterById=new Map(chapters.map(c=>[c.id,c]));
    const finishedVisible=readRows.filter(r=>{
     const ch=chapterById.get(r.chapterId);
     return !!ch&&readableChapter(vc,ch);}).length;
    // KPI Chapters web = max(localStorage readChapters, history);
    // server tidak punya localStorage, padanannya chapter selesai
    // yang masih terbaca akun ini.
    const chaptersRead=Math.max(history.length,finishedVisible);
    const dateKey=(t:number)=>new Date(t+offset*60000)
     .toISOString().slice(0,10);
    const todayKey=dateKey(now);
    const dayMs=86400000;
    const keyToMs=(k:string)=>Date.parse(k+"T00:00:00Z");
    // Streak dari chapter selesai (chapter_reads), sama sumber badge
    // Daily Streak web; current = rentetan berakhir hari ini/kemarin
    // di zona offset, longest = rentetan terpanjang di zona offset.
    const readDaySet=new Set(readRows.map(r=>dateKey(r.finishedAt.getTime())));
    const readDays=[...readDaySet].sort();
    let run=0,longest=0,prev=0;
    for(const d of readDays){const ts=keyToMs(d);
     run=ts-prev===dayMs?run+1:1;prev=ts;longest=Math.max(longest,run);}
    let current=0;
    {let cursor=readDaySet.has(todayKey)?keyToMs(todayKey)
      :keyToMs(todayKey)-dayMs;
     while(readDaySet.has(new Date(cursor).toISOString().slice(0,10))){
      current++;cursor-=dayMs;}}
    const utcDays=[...new Set(readRows.map(r=>
     r.finishedAt.toISOString().slice(0,10)))].sort();
    let utcRun=0,badgeStreak=0,utcPrev=0;
    for(const d of utcDays){const ts=keyToMs(d);
     utcRun=ts-utcPrev===dayMs?utcRun+1:1;utcPrev=ts;
     badgeStreak=Math.max(badgeStreak,utcRun);}
    // Kalender aktivitas cermin heatmap web: reading=history,
    // comments, posts (tanpa DM/wall), bookmarks; total = keempatnya
    // (lists tidak ikut total, sama tab All web), lists terpisah.
    const calMap=new Map<string,any>();
    const bumpDay=(t:number,k:string)=>{
     const key=dateKey(t);
     const row=calMap.get(key)||{date:key,total:0,reading:0,comments:0,
      posts:0,bookmarks:0,lists:0};
     row[k]++;if(k!=="lists")row.total++;calMap.set(key,row);};
    for(const h of history)bumpDay(h.updatedAt.getTime(),"reading");
    for(const c of comments)bumpDay(c.createdAt.getTime(),"comments");
    for(const x of posts)bumpDay(x.createdAt.getTime(),"posts");
    for(const b of bookmarks)bumpDay(b.updatedAt.getTime(),"bookmarks");
    for(const l of lists)bumpDay(l.createdAt.getTime(),"lists");
    const calendar:any[]=[];
    for(let i=days-1;i>=0;i--){
     const key=new Date(keyToMs(todayKey)-i*dayMs)
      .toISOString().slice(0,10);
     calendar.push(calMap.get(key)||{date:key,total:0,reading:0,
      comments:0,posts:0,bookmarks:0,lists:0});}
    const activityTimes=[...history.map(h=>h.updatedAt.getTime()),
     ...comments.map(c=>c.createdAt.getTime()),
     ...posts.map(x=>x.createdAt.getTime()),
     ...bookmarks.map(b=>b.updatedAt.getTime())];
    const daysActive=new Set(activityTimes.map(dateKey)).size;
    const pastYearStart=keyToMs(todayKey)-363*dayMs;
    const activeDaysPastYear=new Set(activityTimes
     .filter(t=>keyToMs(dateKey(t))>=pastYearStart).map(dateKey)).size;
    const hourCounts=new Array(24).fill(0);
    const dowCounts=new Array(7).fill(0);
    for(const t of activityTimes){
     const shifted=new Date(t+offset*60000);
     hourCounts[shifted.getUTCHours()]++;
     dowCounts[shifted.getUTCDay()]++;}
    const averageRating=ratings.length
     ?Math.round(ratings.reduce((n,r)=>n+r.score,0)/ratings.length*10)/10
     :null;
    const pct=(n:number,total:number)=>total
     ?Math.round(n/total*100):0;
    const typeCounts=SERIES_TYPES.map(type=>({type,
     count:bookmarks.filter(b=>
      normalizeSeriesType(vc.serById.get(b.seriesId)!.type)===type).length}))
     .filter(x=>x.count>0)
     .map(x=>({...x,percent:pct(x.count,bookmarks.length)}));
    const READ_STATUSES=["Reading","Plan to Read","Completed","On Hold",
     "Dropped","Favorite"];
    const statuses=READ_STATUSES.map(status=>({status,
     count:bookmarks.filter(b=>b.status===status).length}))
     .filter(x=>x.count>0)
     .map(x=>({...x,percent:pct(x.count,bookmarks.length)}));
    const genreMap=new Map<string,number>();
    const tagMap=new Map<string,number>();
    for(const b of bookmarks){const ser=vc.serById.get(b.seriesId)!;
     for(const g of splitList(ser.genres))
      genreMap.set(g,(genreMap.get(g)||0)+1);
     for(const g of splitList(ser.tags))
      tagMap.set(g,(tagMap.get(g)||0)+1);}
    const genreTotal=[...genreMap.values()].reduce((n,x)=>n+x,0);
    const genres=[...genreMap.entries()]
     .sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))
     .map(([name,count])=>({name,count,percent:pct(count,genreTotal)}));
    const catalogTags=new Map<string,number>();
    for(const ser of vc.serById.values())
     for(const g of splitList(ser.tags))
      catalogTags.set(g,(catalogTags.get(g)||0)+1);
    const standoutTags=[...tagMap.entries()]
     .sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,6)
     .map(([tag,count])=>{
      const you=bookmarks.length?count/bookmarks.length*100:0;
      const everyone=vc.serById.size
       ?(catalogTags.get(tag)||0)/vc.serById.size*100:0;
      return{tag,count,youPercent:Math.round(you*10)/10,
       everyonePercent:Math.round(everyone*10)/10,
       multiplier:everyone>0?Math.round(you/everyone*10)/10:null};});
    // Chart Chapters web: history per 7 hari / 30 hari / 12 bulan.
    const histDayCounts=new Map<string,number>();
    for(const h of history){const k=dateKey(h.updatedAt.getTime());
     histDayCounts.set(k,(histDayCounts.get(k)||0)+1);}
    const chartDays=(n:number)=>Array.from({length:n},(_,i)=>{
     const key=new Date(keyToMs(todayKey)-(n-1-i)*dayMs)
      .toISOString().slice(0,10);
     return{date:key,count:histDayCounts.get(key)||0};});
    const monthCounts=new Map<string,number>();
    for(const h of history){const k=dateKey(h.updatedAt.getTime()).slice(0,7);
     monthCounts.set(k,(monthCounts.get(k)||0)+1);}
    const months12:any[]=[];
    {const [y,m]=todayKey.split("-").map(Number);
     for(let i=11;i>=0;i--){
      const d=new Date(Date.UTC(y!,m!-1-i,1));
      const key=d.toISOString().slice(0,7);
      months12.push({month:key,count:monthCounts.get(key)||0});}}
    const recentActivity=[
     ...history.map(h=>{const ser=vc.serById.get(h.seriesId)!;
      const ch=chapterById.get(h.chapterId);
      return{kind:"read",label:"Read",title:ser.title,
       sub:ch&&readableChapter(vc,ch)?"Chapter "+ch.number:"",
       createdAt:h.updatedAt.toISOString(),seriesId:h.seriesId,
       chapterId:h.chapterId,listId:null,groupId:null,
       groupPostId:null,communityPostId:null,threadId:null,
       momentId:null};}),
     ...comments.map(c=>({kind:c.kind==="review"?"review":"comment",
       label:c.kind==="review"?"Reviewed":"Commented",
       title:(c.seriesId&&vc.serById.get(c.seriesId)?.title)
        ||"Community",sub:previewText(c.body||""),
       createdAt:c.createdAt.toISOString(),
       seriesId:c.seriesId||null,chapterId:c.chapterId||null,
       listId:c.listId||null,groupId:c.groupId||null,
       groupPostId:c.groupPostId||null,
       communityPostId:c.communityPostId||null,
       threadId:c.communityPostId||null,
       momentId:c.momentId||null})),
     ...bookmarks.map(b=>({kind:"bookmark",label:"Bookmarked",
       title:vc.serById.get(b.seriesId)!.title,sub:b.status,
       createdAt:b.updatedAt.toISOString(),seriesId:b.seriesId,
       chapterId:null,listId:null,groupId:null,groupPostId:null,
       communityPostId:null,threadId:null,momentId:null})),
    ].sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
     .slice(0,activityLimit);
    return done({userId:user.id,utcOffsetMinutes:offset,days,
     summary:{seriesRead:new Set(history.map(h=>h.seriesId)).size,
      chaptersRead,chaptersFinished:readRows.length,
      bookmarks:bookmarks.length,comments:comments.length,
      posts:posts.length,daysActive,
      reviews:comments.filter(c=>c.kind==="review").length,
      ratingsGiven:ratings.length,averageRating,lists:lists.length},
     streak:{current,longest,badgeStreak,
      todayRead:readDaySet.has(todayKey),
      lastReadDate:readDays.length?readDays[readDays.length-1]:null,
      activeReadDays:readDays.length},
     calendar,
     readingChart:{days7:chartDays(7),days30:chartDays(30),months12},
     types:typeCounts,statuses,genres,standoutTags,
     reading:{comics:bookmarks.filter(b=>
       normalizeSeriesType(vc.serById.get(b.seriesId)!.type)!=="Novel").length,
      novels:bookmarks.filter(b=>
       normalizeSeriesType(vc.serById.get(b.seriesId)!.type)==="Novel").length,
      novelChapters:history.filter(h=>
       normalizeSeriesType(vc.serById.get(h.seriesId)!.type)==="Novel").length,
      seriesFinished:bookmarks.filter(b=>b.status==="Completed").length,
      readMinutes:chaptersRead*4},
     patterns:{mostActiveDay:activityTimes.length
       ?dowCounts.indexOf(Math.max(...dowCounts)):null,
      peakHour:activityTimes.length
       ?hourCounts.indexOf(Math.max(...hourCounts)):null,
      activeDaysPastYear,
      calendarActiveDays:calendar.filter(d=>d.total>0).length,
      chaptersPerActiveDay:daysActive
       ?Math.round(chaptersRead/daysActive*10)/10:0,
      averageRating},
     recentActivity});}
   case "myComments":{
    // Fase4: komentar/review saya (cermin Profile -> My comments
    // web), tersaring visibilitas scope yang sama. Wajib login.
    if(!user)return fail(401,"Sign in first.");
    if(fase4Rate())return fail(429,"Too many requests. Wait a minute and try again.");
    const kind=String(p.kind||"all").trim().toLowerCase();
    if(!["all","comment","review","reply"].includes(kind))
     return fail(400,"Unknown kind. Use all, comment, review, or reply.");
    const source=String(p.source||"all").trim().toLowerCase();
    if(!["all","series","chapters","lists","groups","community",
     "moments"].includes(source))
     return fail(400,"Unknown source. Use all, series, chapters, lists, groups, community, or moments.");
    const sort=String(p.sort||"newest").trim().toLowerCase();
    if(!["newest","oldest","top"].includes(sort))
     return fail(400,"Unknown sort. Use newest, oldest, or top.");
    const {limit,offset}=pageParam();
    const mine=await filterComments(await db.select().from(s.comments)
     .where(eq(s.comments.userId,user.id)));
    const myIds=mine.map(c=>c.id);
    const replies=myIds.length?await filterComments(
     await db.select().from(s.comments)
      .where(inArray(s.comments.parentId,myIds))):[];
    const stats={total:mine.length,
     score:mine.reduce((n,c)=>n+(c.likes||0),0),
     reviews:mine.filter(c=>c.kind==="review").length,
     repliesReceived:replies.length};
    let rows=mine.filter(c=>
     (kind==="all"||(kind==="review"?c.kind==="review"
       :kind==="reply"?!!c.parentId:c.kind!=="review"))
     &&(source==="all"
       ||(source==="series"&&!!c.seriesId&&!c.chapterId)
       ||(source==="chapters"&&!!c.chapterId)
       ||(source==="lists"&&!!c.listId)
       ||(source==="groups"&&!!(c.groupId||c.groupPostId))
       ||(source==="community"&&!!c.communityPostId)
       ||(source==="moments"&&!!c.momentId)));
    rows.sort((a,b)=>sort==="oldest"
     ?a.createdAt.getTime()-b.createdAt.getTime()||a.id-b.id
     :sort==="top"?(b.likes||0)-(a.likes||0)
       ||b.createdAt.getTime()-a.createdAt.getTime()
     :b.createdAt.getTime()-a.createdAt.getTime()||b.id-a.id);
    return done({comments:await commentEnrich(
      rows.slice(offset,offset+limit)),
     total:rows.length,limit,offset,kind,source,sort,stats});}
   case "myPosts":{
    // Fase4: post saya per ember. Web My posts = chat post (tanpa
    // DM/wall) + review; thread forum + post grup ditambah sebagai
    // ember sendiri (superset, subset web identik). Wajib login.
    if(!user)return fail(401,"Sign in first.");
    if(fase4Rate())return fail(429,"Too many requests. Wait a minute and try again.");
    const kind=String(p.kind||"all").trim();
    if(!["all","posts","threads","groupPosts","reviews"].includes(kind))
     return fail(400,"Unknown kind. Use all, posts, threads, groupPosts, or reviews.");
    const sort=String(p.sort||"newest").trim().toLowerCase();
    if(!["newest","oldest","best","worst"].includes(sort))
     return fail(400,"Unknown sort. Use newest, oldest, best, or worst.");
    const {limit,offset}=pageParam();
    const sorter=(a:any,b:any)=>sort==="oldest"
     ?a.createdAt.getTime()-b.createdAt.getTime()||a.id-b.id
     :sort==="best"?(b.likes||0)-(a.likes||0)
       ||b.createdAt.getTime()-a.createdAt.getTime()
     :sort==="worst"?(a.likes||0)-(b.likes||0)
       ||b.createdAt.getTime()-a.createdAt.getTime()
     :b.createdAt.getTime()-a.createdAt.getTime()||b.id-a.id;
    const want=(k:string)=>kind==="all"||kind===k;
    const postRows=want("posts")?(await filterPosts(
     await db.select().from(s.posts).where(eq(s.posts.userId,user.id))))
     .filter(x=>!x.channel.startsWith("dm:")
      &&!x.channel.startsWith("wall:")).sort(sorter):[];
    const threadRows=want("threads")?(await filterCommunity(
     await db.select().from(s.communityPosts)
      .where(eq(s.communityPosts.userId,user.id)))).sort(sorter):[];
    const groupPostRows=want("groupPosts")?(await filterGroupPosts(
     await db.select().from(s.groupPosts)
      .where(eq(s.groupPosts.userId,user.id)))).sort(sorter):[];
    const reviewRows=want("reviews")?(await filterComments(
     await db.select().from(s.comments)
      .where(eq(s.comments.userId,user.id))))
     .filter(c=>c.kind==="review").sort(sorter):[];
    const page=<T,>(rows:T[])=>rows.slice(offset,offset+limit);
    return done({posts:await chatPostOut(page(postRows)),
     threads:await threadOut(page(threadRows)),
     groupPosts:await groupPostOut(page(groupPostRows)),
     reviews:await commentEnrich(page(reviewRows)),
     totals:{posts:postRows.length,threads:threadRows.length,
      groupPosts:groupPostRows.length,reviews:reviewRows.length,
      total:postRows.length+threadRows.length+groupPostRows.length
       +reviewRows.length},
     limit,offset,kind,sort});}
   case "saved":{
    // Fase4: tersimpan saya (cermin Profile -> Saved + Saved lists
    // web): thread forum, post grup, komentar/review, chat post
    // (pref savedPosts lama), list, passages (moment sendiri
    // quote/note panjang). Pref sumber sama persis web; tiap item
    // dicek ulang visibilitasnya buat akun ini. Wajib login.
    if(!user)return fail(401,"Sign in first.");
    if(fase4Rate())return fail(429,"Too many requests. Wait a minute and try again.");
    const sortRaw=String(p.sort||"recent").trim().toLowerCase();
    const sort=sortRaw==="newest"?"recent":sortRaw;
    if(!["recent","oldest","top"].includes(sort))
     return fail(400,"Unknown sort. Use recent, oldest, or top.");
    const {limit,offset}=pageParam();
    const sorter=(a:any,b:any)=>sort==="oldest"
     ?a.createdAt.getTime()-b.createdAt.getTime()||a.id-b.id
     :sort==="top"?(b.likes||0)-(a.likes||0)
       ||b.createdAt.getTime()-a.createdAt.getTime()
     :b.createdAt.getTime()-a.createdAt.getTime()||b.id-a.id;
    const idsOf=async(key:string)=>
     [...await prefSet(key)].map(Number).filter(n=>Number.isInteger(n)&&n>0);
    const [threadIds,groupPostIds,commentIds,postIds,listIds]=
     await Promise.all([idsOf("savedCommunityPosts"),
      idsOf("savedGroupPosts"),idsOf("savedComments"),
      idsOf("savedPosts"),idsOf("savedLists")]);
    const threadRows=(threadIds.length?await filterCommunity(
     await db.select().from(s.communityPosts)
      .where(inArray(s.communityPosts.id,threadIds))):[]).sort(sorter);
    const groupPostRows=(groupPostIds.length?await filterGroupPosts(
     await db.select().from(s.groupPosts)
      .where(inArray(s.groupPosts.id,groupPostIds))):[]).sort(sorter);
    const commentRows=(commentIds.length?await filterComments(
     await db.select().from(s.comments)
      .where(inArray(s.comments.id,commentIds))):[]).sort(sorter);
    const postRows=(postIds.length?await filterPosts(
     await db.select().from(s.posts)
      .where(inArray(s.posts.id,postIds))):[]).sort(sorter);
    const listRows=(listIds.length?await filterLists(
     await db.select().from(s.lists)
      .where(inArray(s.lists.id,listIds))):[]).sort(sorter);
    const passageRows=(await filterMoments(await db.select()
     .from(s.moments).where(eq(s.moments.userId,user.id))))
     .filter(m=>!!m.quote||String(m.note).length>24).sort(sorter);
    const page=<T,>(rows:T[])=>rows.slice(offset,offset+limit);
    return done({threads:await threadOut(page(threadRows)),
     groupPosts:await groupPostOut(page(groupPostRows)),
     comments:await commentEnrich(page(commentRows)),
     posts:await chatPostOut(page(postRows)),
     lists:await listOut(page(listRows)),
     passages:await momentOut(page(passageRows)),
     totals:{threads:threadRows.length,
      groupPosts:groupPostRows.length,comments:commentRows.length,
      posts:postRows.length,lists:listRows.length,
      passages:passageRows.length,
      total:threadRows.length+groupPostRows.length+commentRows.length
       +postRows.length+listRows.length+passageRows.length},
     limit,offset,sort});}
   case "likedChapters":{
    // Fase4: chapter disukai saya (cermin Profile -> Liked chapters
    // web). liked_chapters tanpa timestamp: urutan id baris like
    // (recent = terakhir disukai dulu). Hanya chapter terbaca akun
    // ini; unlike lewat act likeChapter yang sudah ada. Wajib login.
    if(!user)return fail(401,"Sign in first.");
    if(fase4Rate())return fail(429,"Too many requests. Wait a minute and try again.");
    const sort=String(p.sort||"recent").trim().toLowerCase();
    if(!["recent","oldest"].includes(sort))
     return fail(400,"Unknown sort. Use recent or oldest.");
    const {limit,offset}=pageParam();
    const vc=await visCtx();
    const likeRows=await db.select().from(s.likedChapters)
     .where(eq(s.likedChapters.userId,user.id));
    const chapters=likeRows.length?await db.select().from(s.chapters)
     .where(inArray(s.chapters.id,likeRows.map(r=>r.chapterId))):[];
    const chapterById=new Map(chapters.map(c=>[c.id,c]));
    const rows=likeRows.filter(r=>{const ch=chapterById.get(r.chapterId);
      return !!ch&&readableChapter(vc,ch);})
     .sort((a,b)=>sort==="oldest"?a.id-b.id:b.id-a.id);
    const pageRows=rows.slice(offset,offset+limit);
    const likeCounts=new Map<number,number>();
    if(pageRows.length){
     const all=await db.select({chapterId:s.likedChapters.chapterId})
      .from(s.likedChapters)
      .where(inArray(s.likedChapters.chapterId,
       pageRows.map(r=>r.chapterId)));
     for(const r of all)
      likeCounts.set(r.chapterId,(likeCounts.get(r.chapterId)||0)+1);}
    const bm=await bookmarkMap();
    const items:any[]=[];
    for(const r of pageRows){const ch=chapterById.get(r.chapterId)!;
     const ser=vc.serById.get(ch.seriesId)!;
     items.push({chapterId:ch.id,likedByMe:true,
      likeCount:likeCounts.get(ch.id)||0,
      chapter:{id:ch.id,seriesId:ch.seriesId,number:ch.number,
       title:ch.title,edition:ch.edition,volume:ch.volume,
       pages:ch.pages,views:ch.views,
       createdAt:ch.createdAt.toISOString()},
      series:await card(ser,bm.get(ser.id)??null)});}
    return done({items,total:rows.length,limit,offset,sort});}
   case "group":{
    const [g]=await db.select().from(s.groups)
     .where(eq(s.groups.id,Number(p.groupId)||0));
    if(!g)return fail(404,"That group no longer exists.");
    const memberRows=await db.select().from(s.groupMembers)
     .where(eq(s.groupMembers.groupId,g.id));
    const canSee=user?await canViewGroupContent(ctx,user,g)
     :groupContentVisible(null,g,new Set<number>());
    const members=await usersById(memberRows.map(m=>m.userId));
    const posts=canSee?await db.select().from(s.groupPosts)
     .where(eq(s.groupPosts.groupId,g.id))
     .orderBy(desc(s.groupPosts.pinned),desc(s.groupPosts.createdAt))
     .limit(50):[];
    const postAuthors=await usersById(posts.map(x=>x.userId));
    const vUp=new Set(user?(await getPref(ctx,user.id,"likedGroupPosts")).split(",").filter(Boolean):[]);
    const vDown=new Set(user?(await getPref(ctx,user.id,"dislikedGroupPosts")).split(",").filter(Boolean):[]);
    const postPolls=await pollMap("groupPost",posts.map(x=>x.id));
    const postCommentCounts=new Map<number,number>();
    if(posts.length){
     const cs=await db.select({groupPostId:s.comments.groupPostId})
      .from(s.comments)
      .where(inArray(s.comments.groupPostId,posts.map(x=>x.id)));
     for(const c of cs)if(c.groupPostId)
      postCommentCounts.set(c.groupPostId,
       (postCommentCounts.get(c.groupPostId)||0)+1);}
    const releases=canSee?(await db.select().from(s.chapters)
     .where(eq(s.chapters.groupId,g.id))
     .orderBy(desc(s.chapters.createdAt)).limit(50))
     .filter(c=>c.status==="published"||c.status==="scheduled"):[];
    const releaseSeries=releases.length?await db.select().from(s.series)
     .where(inArray(s.series.id,[...new Set(releases.map(c=>c.seriesId))])):[];
    const serById=new Map(releaseSeries.map(x=>[x.id,x]));
    const emojiRows=canSee?await db.select().from(s.groupEmojis)
     .where(eq(s.groupEmojis.groupId,g.id)).orderBy(asc(s.groupEmojis.name)):[];
    const base=await groupOut(g);
    const isManager=roleRank(base.myRole)>=3;
    const invites=user
     ?(await db.select().from(s.groupInvites)
       .where(and(eq(s.groupInvites.groupId,g.id),
        eq(s.groupInvites.status,"pending"))))
       .filter(i=>isManager||i.toUserId===user.id||i.fromUserId===user.id)
     :[];
    return done({group:base,canSeeContent:canSee,
     members:await Promise.all(memberRows
      .filter(m=>members.has(m.userId)&&!members.get(m.userId)!.banned)
      .map(async m=>({user:await userOut(members.get(m.userId)!),
       role:normRole(m.role),
       joinedAt:m.joinedAt?m.joinedAt.toISOString():null}))),
     posts:await Promise.all(posts
      .filter(x=>postAuthors.has(x.userId)&&!postAuthors.get(x.userId)!.banned)
      .map(async x=>({id:x.id,publicId:x.publicId,groupId:x.groupId,
       category:x.category,title:x.title,body:x.body,tag:x.tag,
       pinned:!!x.pinned,closed:!!x.closed,likes:x.likes,score:x.likes,
       myVote:vUp.has(String(x.id))?1:vDown.has(String(x.id))?-1:0,views:x.views,
       commentCount:postCommentCounts.get(x.id)||0,
       poll:postPolls.get(x.id)||null,
       createdAt:x.createdAt.toISOString(),
       author:await userOut(postAuthors.get(x.userId)!),
       mine:x.userId===user?.id}))),
     releases:releases.filter(c=>serById.has(c.seriesId)
       &&serVisible(serById.get(c.seriesId)!)).map(c=>({
       id:c.id,seriesId:c.seriesId,
       seriesTitle:serById.get(c.seriesId)!.title,number:c.number,
       title:c.title,early:c.status==="scheduled"&&!!c.scheduledAt
        &&c.scheduledAt.getTime()>now,
       createdAt:c.createdAt.toISOString()})),
     emojis:await Promise.all(emojiRows.map(async e=>({id:e.id,
      groupId:e.groupId,name:e.name,shortcode:":"+e.name+":",
      url:await ctx.blobs.getUrl(e.blobKey).catch(()=>null),
      animated:!!e.animated}))),
     invites:invites.map(i=>({id:i.id,groupId:i.groupId,
      fromUserId:i.fromUserId,toUserId:i.toUserId,role:normRole(i.role),
      status:i.status,createdAt:i.createdAt.toISOString()}))});}
   case "notifications":{
    // Granular pengganti extras untuk permukaan utama: hanya notifikasi
    // akun ini, bentuk sama bootstrap (kode akun disensor persis web).
    if(!user)return fail(401,"Sign in first.");
    const {limit,offset}=pageParam();
    const rows=await db.select().from(s.notifications)
     .where(eq(s.notifications.userId,user.id))
     .orderBy(desc(s.notifications.createdAt));
    const clean=(x:typeof s.notifications.$inferSelect)=>
     /\b(?:verification|reset) code is \d{6}\b/i.test(x.text)
      ?{...x,text:"An account code was sent to your email. Codes are never shown in notifications.",
        createdAt:x.createdAt.toISOString()}
      :{...x,createdAt:x.createdAt.toISOString()};
    return done({notifications:rows.slice(offset,offset+limit).map(clean),
     unread:rows.filter(x=>!x.isRead).length,total:rows.length,limit,offset});}
   case "notificationRead":{
    const id=Number(p.id)||0;
    if(id)await db.update(s.notifications).set({isRead:1})
     .where(and(eq(s.notifications.id,id),eq(s.notifications.userId,user!.id)));
    else await db.update(s.notifications).set({isRead:1})
     .where(eq(s.notifications.userId,user!.id));
    ctx.invalidateQueries();
    return done({},"Notifications updated.");}
   case "notificationDelete":{
    await db.delete(s.notifications).where(and(
     eq(s.notifications.id,Number(p.id)||0),eq(s.notifications.userId,user!.id)));
    ctx.invalidateQueries();
    return done({},"Notification dismissed.");}
   case "recentComments":{
    // Komentar seri/chapter publik terbaru untuk rail home app, tanpa
    // extras blob. Guest boleh: hanya seri terlihat (18+ opt-in/hidden/
    // belum approved tersaring serVisible), chapter harus readable
    // (draft/early Premium tidak bocor), komentar hidden hanya pemilik/
    // admin, penulis banned dibuang commentOut.
    const {limit,offset}=pageParam();
    const visIds=new Set((await visibleSeries()).map(x=>x.id));
    const rows=(await db.select().from(s.comments)
     .orderBy(desc(s.comments.createdAt)).limit(400))
     .filter(c=>c.seriesId&&visIds.has(c.seriesId)&&!c.momentId
      &&(!c.hidden||c.userId===user?.id||user?.role==="admin"));
    const checked:any[]=[];
    for(const c of rows){
     if(checked.length>=offset+limit)break;
     if(c.chapterId){
      const [ch]=await db.select().from(s.chapters)
       .where(eq(s.chapters.id,c.chapterId));
      if(!ch||!await chapterReadable(ch))continue;}
     checked.push(c);}
    return done({comments:await commentOut(checked.slice(offset,offset+limit)),
     limit,offset});}
   case "communityFeed":{
    // Feed Komunitas terpadu (API-1): thread forum komunitas berpaging
    // cursor, sort newest (Terbaru) / hot (Ramai, rumus hot web).
    // Guest boleh (pola op baca); visibilitas persis web: hidden,
    // penulis banned, post 18+ hanya forumAdultOk, penulis diblokir
    // disaring. Pin selalu di atas (sama sortPosts web).
    const rlKey="mobile-feed:"+(user?"u:"+user.id:"ip:"+ipOf(ctx));
    if(rateExceeded(rlKey,120,60000))
     return fail(429,"Too many requests. Wait a minute and try again.");
    rateRecord(rlKey,60000);
    const sortRaw=String(p.sort||"newest").trim().toLowerCase();
    const sort=["newest","latest","terbaru","new"].includes(sortRaw)?"newest"
     :["hot","ramai","trending"].includes(sortRaw)?"hot":null;
    if(!sort)return fail(400,"Unknown sort. Use newest or hot.");
    const category=String(p.category||"").trim();
    if(category&&!FORUM_CATEGORIES.includes(category))
     return fail(400,"Unknown forum category.");
    const limit=Math.max(1,Math.min(50,Number(p.limit)||20));
    let cursorKey:number[]|null=null;
    if(p.cursor){
     try{const v=JSON.parse(atob(String(p.cursor).replace(/-/g,"+").replace(/_/g,"/")));
      if(!v||v.s!==sort||!Array.isArray(v.k)||!v.k.every((n:any)=>Number.isFinite(n)))
       throw new Error("bad cursor");
      cursorKey=v.k;}
     catch{return fail(400,"Invalid cursor. Start again without a cursor.");}}
    const allUsers=await db.select().from(s.users);
    const bannedIds=new Set(allUsers.filter(u=>u.banned).map(u=>u.id));
    const blockedNames=new Set(user?(await db.select().from(s.blocked)
     .where(eq(s.blocked.userId,user.id))).map(b=>b.name.toLowerCase()):[]);
    const nameOf=new Map(allUsers.map(u=>[u.id,u.username.toLowerCase()]));
    const forumAdult=await forumAdultOk(ctx,user);
    let rows=(await db.select().from(s.communityPosts))
     .filter(cp=>(!category||cp.category===category)
      &&communityPostVisible(user,forumAdult,cp,bannedIds)
      &&!blockedNames.has(nameOf.get(cp.userId)||""));
    const commentCounts=new Map<number,number>();
    if(rows.length){
     const cs=await db.select({communityPostId:s.comments.communityPostId,
      hidden:s.comments.hidden,userId:s.comments.userId}).from(s.comments)
      .where(inArray(s.comments.communityPostId,rows.map(x=>x.id)));
     for(const c of cs)if(c.communityPostId&&!bannedIds.has(c.userId)
       &&(!c.hidden||c.userId===user?.id||user?.role==="admin"))
      commentCounts.set(c.communityPostId,
       (commentCounts.get(c.communityPostId)||0)+1);}
    const followingIds=new Set(user?(await db.select().from(s.userFollows)
     .where(eq(s.userFollows.userId,user.id))).map(f=>f.targetUserId):[]);
    // Rumus hot persis web (score*3 + komentar*2 + views*0.1 + bonus
    // following 6, dibagi umur jam^1.2). Skor berubah seiring waktu,
    // jadi cursor hot best-effort: item bisa bergeser antar halaman.
    const hotOf=(cp:typeof s.communityPosts.$inferSelect)=>
     ((cp.likes-cp.dislikes)*3+(commentCounts.get(cp.id)||0)*2
      +(cp.views||0)*0.1+(followingIds.has(cp.userId)?6:0))
     /Math.pow(Math.max(1,(now-cp.createdAt.getTime())/3600000)+2,1.2);
    const keyOf=(cp:typeof s.communityPosts.$inferSelect):number[]=>sort==="hot"
     ?[cp.pinned?1:0,hotOf(cp),cp.createdAt.getTime(),cp.id]
     :[cp.pinned?1:0,cp.createdAt.getTime(),cp.id];
    const cmpKey=(a:number[],b:number[])=>{
     for(let i=0;i<Math.max(a.length,b.length);i++){
      const d=(b[i]||0)-(a[i]||0);if(d)return d;}return 0;};
    rows.sort((a,b)=>cmpKey(keyOf(a),keyOf(b)));
    const total=rows.length;
    if(cursorKey)rows=rows.filter(cp=>cmpKey(keyOf(cp),cursorKey!)>0);
    const page=rows.slice(0,limit);
    const hasMore=rows.length>limit;
    const nextCursor=hasMore&&page.length
     ?btoa(JSON.stringify({s:sort,k:keyOf(page[page.length-1]!)}))
       .replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,""):null;
    const authors=await usersById(page.map(x=>x.userId));
    const polls=await pollMap("communityPost",page.map(x=>x.id));
    const liked=new Set(user?(await getPref(ctx,user.id,"likedCommunityPosts")).split(",").filter(Boolean):[]);
    const disliked=new Set(user?(await getPref(ctx,user.id,"dislikedCommunityPosts")).split(",").filter(Boolean):[]);
    const saved=new Set(user?(await getPref(ctx,user.id,"savedCommunityPosts")).split(",").filter(Boolean):[]);
    // Series terkait: hanya bila tag post sama persis (case-insensitive)
    // dengan judul/alt-title seri yang terlihat user ini. Tanpa kolom
    // seriesId di post forum, tebakan lain tidak dibuat.
    const serByTitle=new Map<string,typeof s.series.$inferSelect>();
    for(const x of await visibleSeries()){
     serByTitle.set(x.title.trim().toLowerCase(),x);
     for(const a of splitList(x.altTitles))
      if(!serByTitle.has(a.trim().toLowerCase()))
       serByTitle.set(a.trim().toLowerCase(),x);}
    const previewOf=(body:string)=>{
     const text=(isNovelHtml(body)?novelContentToText(body):body)
      .replace(/!\[[^\]]*\]\([^)]*\)/g," ")
      .replace(/\[([^\]]+)\]\([^)]*\)/g,"$1")
      .replace(/[*_~`#>]/g,"").replace(/\s+/g," ").trim();
     return text.length>200?text.slice(0,200).trimEnd()+"…":text;};
    const items:any[]=[];
    for(const cp of page){const a=authors.get(cp.userId);if(!a)continue;
     const tags=cleanForumTags(cp.tags);
     const ser=tags.map(tg=>serByTitle.get(tg.trim().toLowerCase()))
      .find(Boolean)||null;
     items.push({id:cp.id,publicId:cp.publicId,category:cp.category,
      title:cp.title,preview:previewOf(cp.body),tags,
      adult:!!cp.adult,pinned:!!cp.pinned,closed:!!cp.closed,
      imageUrl:cp.imageBlobKey?await ctx.blobs.getUrl(cp.imageBlobKey).catch(()=>null):null,
      likes:cp.likes,dislikes:cp.dislikes,upvotes:cp.likes,downvotes:cp.dislikes,
      score:cp.likes-cp.dislikes,
      myVote:liked.has(String(cp.id))?1:disliked.has(String(cp.id))?-1:0,
      savedByMe:saved.has(String(cp.id)),views:cp.views||0,
      commentCount:commentCounts.get(cp.id)||0,
      poll:polls.get(cp.id)||null,
      series:ser?{id:ser.id,publicId:ser.publicId,title:ser.title,
       type:normalizeSeriesType(ser.type),
       coverUrl:ser.coverBlobKey?await ctx.blobs.getUrl(ser.coverBlobKey).catch(()=>null):null}:null,
      createdAt:cp.createdAt.toISOString(),
      updatedAt:cp.updatedAt.toISOString(),
      author:await userOut(a),mine:cp.userId===user?.id});}
    return done({items,sort,category:category||null,limit,total,
     nextCursor,hasMore,categories:FORUM_CATEGORIES});}
   case "unreadCounts":case "unreadMark":{
    // Unread per saluran (API-1), wajib login. Semantik jujur: jumlah
    // item orang lain yang terlihat akun ini dan dibuat SETELAH penanda
    // terakhir saluran itu dibuka (pref akun commSeenAt, diisi op
    // unreadMark saat app membuka saluran). Belum pernah dibuka =
    // penanda 0, jadi semua riwayat terhitung (sama badge web lokal).
    // Bukan jumlah notifikasi: notificationsUnread dikirim terpisah.
    // forum = thread forum komunitas; dm = pesan DM masuk (channel
    // dm:<id>:<id> saja); group = chat grup + thread forum grup dari
    // grup yang diikuti/dimiliki; moments = moment orang lain yang
    // seri+chapternya terbaca akun ini.
    if(!user)return fail(401,"Sign in first.");
    const rlKey="mobile-unread:u:"+user.id;
    if(rateExceeded(rlKey,120,60000))
     return fail(429,"Too many requests. Wait a minute and try again.");
    rateRecord(rlKey,60000);
    const CHANNELS=["forum","dm","group","moments"];
    let seen:Record<string,number>={};
    try{const v=JSON.parse(await getPref(ctx,user.id,"commSeenAt")||"{}");
     if(v&&typeof v==="object")for(const c of CHANNELS)
      if(Number.isFinite(v[c]))seen[c]=Number(v[c]);}catch{seen={};}
    if(args.op==="unreadMark"){
     const ch=String(p.channel||"").trim().toLowerCase();
     if(ch!=="all"&&!CHANNELS.includes(ch))
      return fail(400,"Unknown channel. Use forum, dm, group, moments, or all.");
     for(const c of ch==="all"?CHANNELS:[ch])seen[c]=now;
     await setPref(ctx,user.id,"commSeenAt",JSON.stringify(seen));
     ctx.invalidateQueries();}
    const allUsers=await db.select().from(s.users);
    const bannedIds=new Set(allUsers.filter(u=>u.banned).map(u=>u.id));
    const forumAdult=await forumAdultOk(ctx,user);
    const forum=(await db.select().from(s.communityPosts))
     .filter(cp=>cp.userId!==user.id
      &&cp.createdAt.getTime()>(seen.forum||0)
      &&communityPostVisible(user,forumAdult,cp,bannedIds)).length;
    const memberGroupIds=new Set<number>([
     ...(await db.select().from(s.groupMembers)
      .where(eq(s.groupMembers.userId,user.id))).map(m=>m.groupId),
     ...(await db.select().from(s.groups)
      .where(eq(s.groups.ownerId,user.id))).map(g=>g.id)]);
    let dm=0,group=0;
    // shortcut: scan channel posts di JS (pola bootstrap yang sama);
    // upgrade ke query per channel bila tabel posts sangat besar.
    for(const x of await db.select({userId:s.posts.userId,
      channel:s.posts.channel,hidden:s.posts.hidden,
      createdAt:s.posts.createdAt}).from(s.posts)){
     if(x.userId===user.id||x.hidden||bannedIds.has(x.userId))continue;
     const at=x.createdAt.getTime();
     if(x.channel.startsWith("dm:")){
      const pair=parseDmChannel(x.channel);
      if(pair&&pair.includes(user.id)&&at>(seen.dm||0))dm++;}
     else if(x.channel.startsWith("group:")
       &&memberGroupIds.has(Number(x.channel.slice(6)))
       &&at>(seen.group||0))group++;}
    if(memberGroupIds.size)
     group+=(await db.select().from(s.groupPosts)
      .where(inArray(s.groupPosts.groupId,[...memberGroupIds])))
      .filter(x=>x.userId!==user.id&&!bannedIds.has(x.userId)
       &&x.createdAt.getTime()>(seen.group||0)).length;
    let moments=0;
    const momentRows=(await db.select().from(s.moments))
     .filter(m=>m.userId!==user.id&&!bannedIds.has(m.userId)
      &&m.createdAt.getTime()>(seen.moments||0));
    if(momentRows.length){
     const visIds=new Set((await visibleSeries()).map(x=>x.id));
     for(const m of momentRows){
      if(!visIds.has(m.seriesId))continue;
      if(m.chapterId){const [mch]=await db.select().from(s.chapters)
        .where(eq(s.chapters.id,m.chapterId));
       if(!mch||!await chapterReadable(mch))continue;}
      moments++;}}
    const notificationsUnread=(await db.select({isRead:s.notifications.isRead})
     .from(s.notifications).where(eq(s.notifications.userId,user.id)))
     .filter(n=>!n.isRead).length;
    return done({forum,dm,group,moments,
     total:forum+dm+group+moments,notificationsUnread,
     seenAt:Object.fromEntries(CHANNELS.map(c=>[c,
      seen[c]?new Date(seen[c]!).toISOString():null]))});}
   case "leaderboard":{
    // Peringkat user by reputasi total (API-1). Reputasi diturunkan
    // live dari aktivitas (loadBadgeData, sama bootstrap/extras);
    // delta periode TIDAK dikirim karena like/aktivitas lama tidak
    // punya timestamp yang cukup buat delta jujur (deltaAvailable
    // false, bukan angka karangan). Guest boleh (reputasi publik di
    // bootstrap); admin mematikan leaderboard = enabled false.
    const rlKey="mobile-leaderboard:"+(user?"u:"+user.id:"ip:"+ipOf(ctx));
    if(rateExceeded(rlKey,120,60000))
     return fail(429,"Too many requests. Wait a minute and try again.");
    rateRecord(rlKey,60000);
    if(!site.leaderboardEnabled)
     return done({enabled:false,users:[],total:0,limit:0,offset:0,
      myRank:null,deltaAvailable:false});
    const {limit,offset}=pageParam();
    const allUsers=(await db.select().from(s.users)).filter(u=>!u.banned);
    await badgeFor(allUsers);
    const ranked=allUsers.map(u=>({u,
      reputation:badgeCache.get(u.id)?.stats.reputation||0,
      comments:badgeCache.get(u.id)?.stats.comments||0,
      chaptersRead:badgeCache.get(u.id)?.stats.chaptersRead||0}))
     .sort((a,b)=>b.reputation-a.reputation
      ||a.u.username.localeCompare(b.u.username));
    const myIdx=user?ranked.findIndex(r=>r.u.id===user.id):-1;
    const page=ranked.slice(offset,offset+limit);
    return done({enabled:true,total:ranked.length,limit,offset,
     deltaAvailable:false,
     myRank:myIdx>=0?{rank:myIdx+1,
      reputation:ranked[myIdx]!.reputation}:null,
     users:await Promise.all(page.map(async(r,i)=>({
      rank:offset+i+1,reputation:r.reputation,periodDelta:null,
      comments:r.comments,chaptersRead:r.chaptersRead,
      user:await userOut(r.u)})))});}
   case "chatSearch":{
    // Search pesan satu channel (fase5): otorisasi persis baca chat
    // bootstrap — DM hanya peserta, grup invite-only hanya member
    // (Friends publik), room komunitas + wall publik, guest boleh
    // untuk channel publik. Cocok body + nama penulis (web
    // commChatQ), q kosong = riwayat channel terbaru (paging).
    // Hidden hanya penulis/admin, penulis banned/diblokir (dua arah)
    // tersaring. Item = payload chat yang sama (chatPostOut:
    // pinned, reactions penuh, poll, myVote, author+badge).
    if(fase4Rate())return fail(429,"Too many requests. Wait a minute and try again.");
    const rawChannel=String(p.channel||"").trim().slice(0,80);
    const q=String(p.q??p.query??"").trim().toLowerCase().slice(0,100);
    const limit=Math.max(1,Math.min(100,Number(p.limit)||50));
    const cursorOff=decCursor();
    if(cursorOff===-1)
     return fail(400,"Invalid cursor. Start again without a cursor.");
    const offset=cursorOff??Math.max(0,Number(p.offset)||0);
    let channel=rawChannel;
    if(channel.startsWith("dm:")){
     if(!user)return fail(401,"Sign in first.");
     const pair=parseDmChannel(channel);
     if(!pair||!pair.includes(user.id))
      return fail(403,"That conversation is not yours.");
     channel=dmChannel(pair[0],pair[1]);}
    else if(channel.startsWith("group:")){
     const [g]=await db.select().from(s.groups)
      .where(eq(s.groups.id,Number(channel.slice(6))||0));
     if(!g)return fail(404,"That channel does not exist.");
     const canSee=user?await canViewGroupContent(ctx,user,g)
      :groupContentVisible(null,g,new Set<number>());
     if(!canSee)return fail(403,"That channel does not exist.");
     channel="group:"+g.id;}
    else if(channel.startsWith("wall:")){
     const name=channel.slice(5).trim().toLowerCase();
     const [owner]=await db.select().from(s.users)
      .where(eq(s.users.username,name));
     const target=owner||(await db.select().from(s.users))
      .find(u=>u.username.toLowerCase()===name);
     if(!target||target.banned)
      return fail(404,"That reader is not available.");
     channel="wall:"+target.username;}
    else if(!COMMUNITY_CHANNELS.includes(channel))
     return fail(400,"That channel does not exist.");
    // shortcut: scan channel di JS (pola unread/bootstrap); upgrade
    // ke query LIKE+index bila satu channel sangat besar.
    const rows=await db.select().from(s.posts)
     .where(eq(s.posts.channel,channel))
     .orderBy(desc(s.posts.createdAt),desc(s.posts.id));
    const authors=await usersById(rows.map(x=>x.userId));
    const blockedRows=user?await db.select().from(s.blocked)
     .where(or(eq(s.blocked.userId,user.id),
      sql`lower(${s.blocked.name})=${user.username.toLowerCase()}`)):[];
    const iBlocked=new Set(blockedRows.filter(b=>b.userId===user?.id)
     .map(b=>b.name.toLowerCase()));
    const blockedMe=new Set(blockedRows
     .filter(b=>b.name.toLowerCase()===user?.username.toLowerCase())
     .map(b=>b.userId));
    const matched=rows.filter(x=>{
     const a=authors.get(x.userId);
     if(!a||a.banned)return false;
     if(x.hidden&&!(user&&(user.role==="admin"||x.userId===user.id)))
      return false;
     if(user&&x.userId!==user.id&&user.role!=="admin"
      &&(iBlocked.has(a.username.toLowerCase())
       ||blockedMe.has(x.userId)))return false;
     if(!q)return true;
     return (x.body+" "+displayName(a)+" "+a.username)
      .toLowerCase().includes(q);});
    const total=matched.length;
    const page=matched.slice(offset,offset+limit);
    const mutedChannels=user?(await getPref(ctx,user.id,"commMutedRooms"))
     .split(",").map(x=>x.trim()).filter(Boolean):[];
    return done({channel,q,items:await chatPostOut(page),total,limit,
     offset,muted:mutedChannels.includes(channel),
     nextCursor:offset+page.length<total
      ?encCursor(offset+page.length):null});}
   case "profileFollows":{
    // Daftar follower/following publik (fase5): guest boleh, tanpa
    // email. Penulis banned + relasi block dua arah dengan viewer
    // tersaring dari item dan total; viewer yang diblokir target
    // (atau memblokir target) menerima daftar kosong. Tidak ada
    // konten 18+ di daftar ini, jadi tanpa gate adult. Urut follow
    // terbaru dulu.
    if(fase4Rate())return fail(429,"Too many requests. Wait a minute and try again.");
    const kind=String(p.kind||"followers").trim().toLowerCase();
    if(kind!=="followers"&&kind!=="following")
     return fail(400,"Unknown kind. Use followers or following.");
    const byId=Number(p.userId)||0;
    const byName=String(p.username||"").trim().toLowerCase();
    const all=await db.select().from(s.users);
    const target=all.find(u=>byId?u.id===byId
     :byName&&u.username.toLowerCase()===byName);
    if(!target||target.banned)
     return fail(404,"That reader is not available.");
    const limit=Math.max(1,Math.min(100,Number(p.limit)||50));
    const cursorOff=decCursor();
    if(cursorOff===-1)
     return fail(400,"Invalid cursor. Start again without a cursor.");
    const offset=cursorOff??Math.max(0,Number(p.offset)||0);
    const blockedRows=user?await db.select().from(s.blocked)
     .where(or(eq(s.blocked.userId,user.id),
      sql`lower(${s.blocked.name})=${user.username.toLowerCase()}`)):[];
    const iBlocked=new Set(blockedRows.filter(b=>b.userId===user?.id)
     .map(b=>b.name.toLowerCase()));
    const blockedMe=new Set(blockedRows
     .filter(b=>b.name.toLowerCase()===user?.username.toLowerCase())
     .map(b=>b.userId));
    const targetBlocked=!!user&&user.id!==target.id
     &&user.role!=="admin"
     &&(iBlocked.has(target.username.toLowerCase())
      ||blockedMe.has(target.id));
    if(targetBlocked)
     return done({userId:target.id,kind,items:[],total:0,limit,
      offset,nextCursor:null});
    const followRows=(await db.select().from(s.userFollows)
     .where(kind==="followers"
      ?eq(s.userFollows.targetUserId,target.id)
      :eq(s.userFollows.userId,target.id)))
     .sort((a,b)=>b.id-a.id);
    const otherId=(f:typeof s.userFollows.$inferSelect)=>
     kind==="followers"?f.userId:f.targetUserId;
    const users=await usersById(followRows.map(otherId));
    const myFollowing=new Set(user?(await db.select().from(s.userFollows)
     .where(eq(s.userFollows.userId,user.id)))
     .map(f=>f.targetUserId):[]);
    const visible=followRows.filter(f=>{
     const u=users.get(otherId(f));
     if(!u||u.banned)return false;
     if(user&&u.id!==user.id&&user.role!=="admin"
      &&(iBlocked.has(u.username.toLowerCase())
       ||blockedMe.has(u.id)))return false;
     return true;});
    const total=visible.length;
    const page=visible.slice(offset,offset+limit);
    const items=await Promise.all(page.map(async f=>{
     const u=users.get(otherId(f))!;
     const out=await userOut(u);
     return{id:u.id,publicId:u.publicId,username:u.username,
      profileName:displayName(u),avatarUrl:out.avatarUrl,hue:u.hue,
      verified:out.emailVerified,emailVerified:out.emailVerified,
      badges:out.badges,reputation:out.reputation,
      followingByMe:myFollowing.has(u.id),
      followedAt:f.createdAt?f.createdAt.toISOString():null};}));
    return done({userId:target.id,kind,items,total,limit,offset,
     nextCursor:offset+page.length<total
      ?encCursor(offset+page.length):null});}
   case "extras":{
    // Extras = bootstrap penuh (audit #40): batasi per user.
    const extrasKey="mobile-extras:"+(user?user.id:ipOf(ctx));
    if(rateExceeded(extrasKey,60,60000))
     return fail(429,"Too many requests. Wait a minute and try again.");
    rateRecord(extrasKey,60000);
    // Data fitur app di luar baca/bookmark: diambil dari bootstrap web
    // yang sama (sudah terfilter visibilitas 18+/premium/grup/DM per
    // user ini) lalu dibuang bagian beratnya (katalog seri, isi
    // chapter) yang app ambil lewat op khusus. Komentar/poll/emoji/
    // post grup/karakter ikut supaya komunitas+composer lengkap.
    if(!user)return fail(401,"Sign in first.");
    const sess="mob-"+crypto.randomUUID();
    await db.insert(s.sessions).values({token:sess,userId:user.id});
    try{
     const boot:any=await selfActions().bootstrap!.handler(ctx,{token:sess});
     const d=JSON.parse(boot.data);
     const genres=[...new Set((d.series||[]).flatMap((x:any)=>String(x.genres||"").split(",").map((g:string)=>g.trim()).filter(Boolean)))].sort();
     const themePref=await getPref(ctx,user.id,"theme");
     // Fase5: mute + DM requests eksplisit (turunan pref web yang
     // sama: commMutedRooms + dmAccepted; posts bootstrap sudah
     // terfilter DM hanya peserta/hidden/banned).
     const mutedChannels=String(d.prefs?.commMutedRooms||"").split(",")
      .map((x:string)=>x.trim()).filter(Boolean);
     const acceptedDms=new Set(String(d.prefs?.dmAccepted||"")
      .split(",").map((x:string)=>x.trim()).filter(Boolean));
     const blockedNames=new Set((d.blocked||[])
      .map((x:string)=>String(x).toLowerCase()));
     const dmReqByUser=new Map<number,any>();
     for(const x of d.posts||[]){
      if(!/^dm:\d+:\d+$/.test(x.channel)||x.userId===user.id)continue;
      const author=(d.users||[]).find((u:any)=>u.id===x.userId);
      if(!author||acceptedDms.has(author.username)
       ||blockedNames.has(String(author.username).toLowerCase()))
       continue;
      const cur=dmReqByUser.get(x.userId);
      if(cur){cur.messageCount++;continue;}
      dmReqByUser.set(x.userId,{userId:x.userId,
       username:author.username,profileName:author.profileName,
       avatarUrl:author.avatarUrl||null,hue:author.hue,
       verified:!!author.emailVerified,
       emailVerified:!!author.emailVerified,
       badges:author.badges||[],channel:x.channel,messageCount:1,
       lastMessage:{id:x.id,body:x.body,
        imageUrl:x.imageUrl||null,
        createdAt:new Date(x.createdAt).toISOString()},
       preview:String(x.body||"").slice(0,200),
       lastAt:new Date(x.createdAt).toISOString()});}
     const dmRequests=[...dmReqByUser.values()]
      .sort((a,b)=>b.lastAt.localeCompare(a.lastAt));
     return done({me:d.me,site:d.site,users:d.users,userFollows:d.userFollows,
      notifications:d.notifications,groups:d.groups,groupMembers:d.groupMembers,
      groupIds:d.groupIds,groupFollowIds:d.groupFollowIds,
      followingUserIds:d.followingUserIds,lists:d.lists,listItems:d.listItems,
      communityPosts:d.communityPosts,allMoments:d.allMoments,moments:d.moments,
      posts:d.posts,comments:d.comments,polls:d.polls,
      groupPosts:d.groupPosts,groupEmojis:d.groupEmojis,
      siteEmojis:d.siteEmojis,characters:d.characters,
      sourceVotes:d.sourceVotes,groupInvites:d.groupInvites,
      uploaderApplications:d.uploaderApplications,
      favCharIds:d.favCharIds,likedChapterIds:d.likedChapterIds,
      uploadGroupIds:d.uploadGroupIds,
      prefs:d.prefs,ratings:d.ratings,blocked:d.blocked,genres,
      mutedChannels,dmRequests,
      themes:SITE_THEMES,
      currentTheme:SITE_THEME_NAMES.includes(themePref)?themePref:site.defaultTheme,
      seriesRequests:d.seriesRequests,canUpload:d.canUpload,
      leaderboard:[...(d.users||[])].sort((a:any,b:any)=>(b.reputation||0)-(a.reputation||0)).slice(0,50)});
    }finally{await db.delete(s.sessions).where(eq(s.sessions.token,sess)).catch(()=>undefined);}}
   case "act":{
    // Delegasi whitelist ke logika act web yang sama persis.
    // Publish/upload seri+chapter TIDAK lewat act generik ini: app
    // memakai op upload* khusus di bawah (payload whitelist + 403).
    // Edit seri lewat op upload* khusus (fase7), emoji situs
    // (admin), deleteAccount, premium checkout TIDAK dibuka dari
    // app. integrationsSave dibuka fase7: handler web hanya menulis
    // pref akun sendiri, kunci allowlist, username regex ketat,
    // website https saja, tanpa fetch eksternal. Pin/close
    // forum+chat dibuka; gate admin/leader tetap ditegakkan handler
    // web yang sama.
    const kind=String(p.kind||"");
    const ALLOW=["followUser","joinGroup","followGroup","notifRead","notifDelete",
     "rate","likeChapter","createList","editList","deleteList","toggleListItem","saveList",
     "likeList","dislikeList","forkList","listView","requestSeries","communityPost",
     "communityPostSave","communityPostVote","communityPostLike","communityPostView",
     "communityPostDelete","communityPostPin","communityPostClose","communityImageUpload","moment","momentDelete","likeMoment","dislikeMoment",
     "profile","pref","adultOptIn","changePassword","changeEmail","changeUsername","googleUnlink",
     "apiKeyCreate","apiKeyRevoke","feedback","clearHistory","deleteHistory","unmarkChapter",
     "bookmark","bookmarkNote","block","totpSetup","totpEnable","totpDisable",
     "avatarUpload","avatarRemove","profileBannerUpload","profileBannerRemove","integrationsSave",
     "post","postDeleteOwn","postReact","likePost","dislikePost","postPin","report","verifySend",
     "favChar","sourceVote","dmAttest",
     // composer kaya
     "comment","commentEdit","deleteComment","likeComment","dislikeComment",
     "pollVote","gifSearch",
     // grup: buat/request/invite/role/kick/ping/posting/emoji/art
     "createGroup","requestUploaderGroup","groupInvite","groupAddMember",
     "groupInviteRespond","groupRemoveMember","groupPing","groupRole",
     "groupPost","groupPostLike","groupPostDislike","groupPostView",
     "groupPostSave","groupPostPin","groupPostClose","groupPostTag",
     "groupPostDelete","groupEmojiUpload","groupEmojiDelete",
     "groupArtUpload","groupArtRemove",
     // fase5: edit grup/post forum, mute chat, DM request
     "groupUpdate","communityPostEdit","groupPostEdit",
     "chatMute","dmRequestRespond",
     // premium reader
     "offlineDownload","listen"];
    if(!ALLOW.includes(kind))return fail(400,"That action is not available in the app.");
    // Ganti password / aktifkan TOTP / lepas Google mencabut semua
    // kredensial lain; device yang sedang dipakai dari app ini adalah
    // "sesi sekarang", jadi entri device-nya dipertahankan sendiri.
    const keepDev=devId&&["changePassword","totpEnable","googleUnlink"]
     .includes(kind)?(await loadDevs(user!.id)).find(d=>d.id===devId):null;
    const r=await actAs(kind,p.payload||{});
    if(r.ok&&keepDev)await saveDevs(user!.id,[keepDev]);
    return r.ok?done(r.data,r.message):fail(400,r.message,r.data);}
   case "commentEdit":{
    const commentId=Number(p.commentId)||Number(p.id)||0;
    const [c]=await db.select().from(s.comments).where(eq(s.comments.id,commentId));
    if(!c)return fail(404,"That comment no longer exists.");
    if(c.userId!==user!.id)return fail(403,"You can only edit your own comments.");
    const r=await actAs("commentEdit",{id:commentId,body:String(p.body??"")});
    if(!r.ok)return fail(400,r.message);
    const [row]=await db.select().from(s.comments).where(eq(s.comments.id,commentId));
    return done({comment:row?(await commentOut([row]))[0]||null:null},r.message);}
   case "report":{
    const r=await actAs("report",{targetType:String(p.targetType||"comment"),
     targetId:Number(p.targetId)||0,reason:String(p.reason||"").slice(0,300)});
    return r.ok?done({reported:true,targetType:String(p.targetType||"comment"),
     targetId:Number(p.targetId)||0},r.message):fail(400,r.message);}
   case "pollVote":{
    const r=await actAs("pollVote",{pollId:Number(p.pollId)||0,
     optionIdx:Number(p.optionIdx??p.optionIndex)||0});
    return r.ok?done({pollId:Number(p.pollId)||0,
     optionIdx:Number(p.optionIdx??p.optionIndex)||0},r.message):fail(400,r.message);}
   case "gifSearch":{
    const r=await actAs("gifSearch",{query:String(p.query||"")});
    return r.ok?done(r.data||{results:[]},r.message):fail(400,r.message);}
   case "postCreate":case "postDelete":case "postReact":case "postLike":
   case "postDislike":case "postUpvote":case "postDownvote":
   case "postPin":case "communityPin":case "communityClose":
   case "groupPostPin":case "groupPostClose":
   case "momentCreate":case "momentDelete":case "momentLike":
   case "momentDislike":case "momentUpvote":case "momentDownvote":{
    // Op khusus permukaan post/wall/chat/DM/forum/moment: delegasi ke
    // handler act web yang sama (validasi, visibilitas, poll, gambar,
    // GIF, mention, reply, gate admin/leader persis web).
    const MAP:Record<string,string>={postCreate:"post",postDelete:"postDeleteOwn",
     postReact:"postReact",postLike:"likePost",postUpvote:"likePost",
     postDislike:"dislikePost",postDownvote:"dislikePost",postPin:"postPin",
     communityPin:"communityPostPin",communityClose:"communityPostClose",
     groupPostPin:"groupPostPin",groupPostClose:"groupPostClose",
     momentCreate:"moment",momentDelete:"momentDelete",momentLike:"likeMoment",
     momentUpvote:"likeMoment",momentDislike:"dislikeMoment",
     momentDownvote:"dislikeMoment"};
    const payload:any={...p};
    if(payload.id===undefined)
     payload.id=Number(p.postId)||Number(p.momentId)||Number(p.communityPostId)
      ||Number(p.groupPostId)||undefined;
    const r=await actAs(MAP[args.op]!,payload);
    if(!r.ok)return fail(400,r.message);
    if(args.op==="momentCreate"){
     const rows=await db.select().from(s.moments)
      .where(eq(s.moments.userId,user!.id)).orderBy(desc(s.moments.id)).limit(1);
     return done({moment:rows[0]?(await momentOut(rows))[0]||null:null},r.message);}
    if(args.op==="postCreate"){
     const rows=await db.select().from(s.posts)
      .where(eq(s.posts.userId,user!.id)).orderBy(desc(s.posts.id)).limit(1);
     const x=rows[0];
     return done({post:x?{id:x.id,userId:x.userId,channel:x.channel,body:x.body,
      parentId:x.parentId,likes:x.likes,score:x.likes,myVote:0,pinned:!!x.pinned,
      reactions:parseReactions(x.reactions),
      imageUrl:x.imageBlobKey?await ctx.blobs.getUrl(x.imageBlobKey).catch(()=>null):null,
      poll:(await pollMap("post",[x.id])).get(x.id)||null,
      author:await userOut(user!),mine:true,
      createdAt:x.createdAt.toISOString()}:null},r.message);}
    // Vote post/moment: kembalikan skor + vote saya (field lama likes
    // tetap ada) supaya app baru tidak perlu refetch.
    if(["postLike","postDislike","postUpvote","postDownvote"].includes(args.op)){
     const [x]=await db.select().from(s.posts).where(eq(s.posts.id,Number(payload.id)||0));
     const up=new Set((await getPref(ctx,user!.id,"likedPosts")).split(",").filter(Boolean));
     const down=new Set((await getPref(ctx,user!.id,"dislikedPosts")).split(",").filter(Boolean));
     return done({postId:Number(payload.id)||0,likes:x?.likes??0,score:x?.likes??0,
      liked:up.has(String(payload.id)),disliked:down.has(String(payload.id)),
      myVote:up.has(String(payload.id))?1:down.has(String(payload.id))?-1:0},r.message);}
    if(["momentLike","momentDislike","momentUpvote","momentDownvote"].includes(args.op)){
     const [m]=await db.select().from(s.moments).where(eq(s.moments.id,Number(payload.id)||0));
     const up=new Set((await getPref(ctx,user!.id,"likedMoments")).split(",").filter(Boolean));
     const down=new Set((await getPref(ctx,user!.id,"dislikedMoments")).split(",").filter(Boolean));
     return done({momentId:Number(payload.id)||0,likes:m?.likes??0,score:m?.likes??0,
      liked:up.has(String(payload.id)),disliked:down.has(String(payload.id)),
      myVote:up.has(String(payload.id))?1:down.has(String(payload.id))?-1:0},r.message);}
    return done(r.data||{},r.message);}
   case "adminSummary":case "adminReports":case "adminReportAction":case "adminSettings":case "adminSaveSettings":{
    // Dashboard ringkas + moderasi cepat app: admin-only di server
    // (role dari token device, bukan klaim client), gate 2FA admin
    // sama adminData/admin web. Ringkasan hanya hitungan + flag
    // non-secret; antrean report tanpa email/secret; aksi delegasi
    // handler admin web yang sama (audit log + logika reportAction,
    // termasuk konfirmasi kuat hapus seri) lewat sesi sementara.
    if(!user||user.role!=="admin")return fail(403,"Admin access only.");
    if(site.adminTwoFactorRequired&&!user.totpEnabled)
     return fail(403,"Two-factor authentication is required for admins. Turn it on in Profile → Settings, then reopen the dashboard.");
    // Pengaturan situs app: whitelist non-secret persis Site settings/
    // Ads web. Secret (email/storage/payment/Turnstile/GIPHY/Google/
    // FCM) tidak pernah keluar/masuk lewat mobile; tetap Admin web.
    const ADMIN_SETTING_KEYS=["siteName", "tagline", "announcement", "announcementOn", "maintenance", "maintenanceMessage", "registrationOpen", "uploadApproval", "commentsOpen", "defaultContent", "logoUrl", "faviconUrl", "seoDescription", "seoKeywords", "footerText", "footerLinks", "rulesText", "guideText", "defaultTheme", "homeRailsDefault", "chapterMaxPages", "chapterPageMaxMb", "chapterMaxTotalMb", "newUploaderDailyCap", "trustedAutoApprovedChapters", "scheduledReleasesEnabled", "seriesRequestsEnabled", "groupCreationEnabled", "groupCapPerUser", "groupChatReputationGate", "dmEnabled", "communityPostingEnabled", "leaderboardEnabled", "commentMaxLength", "autoHideReportThreshold", "notificationsEnabled", "notifNewChaptersEnabled", "notifUploadReviewsEnabled", "notifGroupsEnabled", "notifSocialEnabled", "notifAccountEnabled", "publicApiKeysEnabled", "premiumEnabled", "premiumPageEnabled", "premiumPriceText", "premiumPerksText", "savedMediaQuota", "commentImageAttachmentsEnabled", "adminTwoFactorRequired", "emailVerificationRequired", "sessionLifetimeDays", "siteUrl", "emailProvider", "emailSenderName", "emailSenderEmail", "turnstileSiteKey", "googleAuthEnabled", "googleClientId", "adsEnabled", "adsReaderEnabled", "adsBelowEnabled", "adMode", "adText", "adLink", "adImageUrl", "adCode", "adJsEnabled", "adJsCode", "adReaderEveryPages", "adReaderEveryParagraphs", "adReaderCloseSeconds"];
    if(args.op==="adminSettings"){
     const out:any={};for(const k of ADMIN_SETTING_KEYS)out[k]=(site as any)[k];
     return done({settings:out});}
    if(args.op==="adminSaveSettings"){
     const src=(p.patch&&typeof p.patch==="object")?p.patch:{};
     const patch:any={};for(const k of ADMIN_SETTING_KEYS)
      if(src[k]!==undefined)patch[k]=src[k];
     if(!Object.keys(patch).length)return fail(400,"Nothing to save.");
     const rlKey="mob-admin-settings:"+user.id;
     if(rateExceeded(rlKey,60,10*60000))
      return fail(429,"Too many settings saves. Wait a few minutes and try again.");
     rateRecord(rlKey,10*60000);
     const sess="mob-admin-"+crypto.randomUUID();
     await db.insert(s.sessions).values({token:sess,userId:user.id});
     try{const r:any=await selfActions().admin!.handler(ctx,{token:sess,
       kind:"saveSettings",payload:JSON.stringify({patch})});
      if(!r.ok)return fail(400,r.message);
      const fresh=await getSite(ctx);const out:any={};
      for(const k of ADMIN_SETTING_KEYS)out[k]=(fresh as any)[k];
      return done({settings:out},r.message);
     }finally{await db.delete(s.sessions)
      .where(eq(s.sessions.token,sess)).catch(()=>undefined);}}
    if(args.op==="adminSummary"){
     const [allUsers,allSeries,allChapters,allReports,premiumPrefs,
      allGroupApps,allSeriesReqs,allFeedback,allGroups]=await Promise.all([
      db.select().from(s.users),db.select().from(s.series),
      db.select().from(s.chapters),db.select().from(s.reports),
      db.select().from(s.prefs).where(eq(s.prefs.key,"premium")),
      db.select().from(s.uploaderGroupApplications),
      db.select().from(s.seriesRequests),db.select().from(s.feedback),
      db.select().from(s.groups)]);
     const weekAgo=Date.now()-7*DAY;
     return done({stats:{
      users:allUsers.length,
      realUsers:allUsers.filter(u=>u.passHash!=="seeded-no-login").length,
      admins:allUsers.filter(u=>u.role==="admin").length,
      banned:allUsers.filter(u=>u.banned).length,
      premium:premiumPrefs.filter(x=>x.value.trim()).length,
      series:allSeries.length,
      pendingSeries:allSeries.filter(x=>!x.approved).length,
      chapters:allChapters.length,groups:allGroups.length,
      openReports:allReports.filter(r=>r.status==="open").length,
      pendingUploaderGroups:allGroupApps.filter(a=>a.status==="pending").length,
      pendingSeriesRequests:allSeriesReqs.filter(r=>["Open","Looking into it"].includes(r.status)).length,
      pendingChapterReviews:allChapters.filter(c=>c.status==="review").length,
      newFeedback:allFeedback.filter(f=>f.status==="new").length,
      totalViews:allSeries.reduce((n,x)=>n+(x.views||0),0),
      newUsers7d:allUsers.filter(u=>u.createdAt.getTime()>weekAgo).length,
      newChapters7d:allChapters.filter(c=>c.createdAt.getTime()>weekAgo).length,
      topSeries:[...allSeries].sort((a,b)=>b.views-a.views).slice(0,5)
       .map(x=>({id:x.id,title:x.title,views:x.views})),
      byType:SERIES_TYPES.map(t=>({type:t,
       count:allSeries.filter(x=>normalizeSeriesType(x.type)===t).length}))},
      flags:{maintenance:site.maintenance,
       registrationOpen:site.registrationOpen,
       adsEnabled:site.adsEnabled,premiumEnabled:site.premiumEnabled,
       emailConfigured:emailConfigured(site),
       emailProvider:site.emailProvider,siteUrlSet:!!site.siteUrl,
       googleEnabled:googleConfigured(site),
       adminTwoFactorRequired:site.adminTwoFactorRequired}});}
    if(args.op==="adminReports"){
     const status=["open","closed","all"].includes(String(p.status))
      ?String(p.status):"open";
     const limit=Math.min(50,Math.max(1,Number(p.limit)||50));
     const rows=(await db.select().from(s.reports)
      .orderBy(desc(s.reports.createdAt)).limit(200))
      .filter(r=>status==="all"||(status==="open"
       ?r.status==="open":r.status!=="open")).slice(0,limit);
     const idsOf=(t:string)=>[...new Set(rows.filter(r=>r.targetType===t)
      .map(r=>r.targetId))];
     const [reporters,cmts,psts,cps,gps,mms,sers,tusers]=await Promise.all([
      rows.length?db.select().from(s.users)
       .where(inArray(s.users.id,[...new Set(rows.map(r=>r.userId))])):[],
      idsOf("comment").length?db.select().from(s.comments)
       .where(inArray(s.comments.id,idsOf("comment"))):[],
      idsOf("post").length?db.select().from(s.posts)
       .where(inArray(s.posts.id,idsOf("post"))):[],
      idsOf("communityPost").length?db.select().from(s.communityPosts)
       .where(inArray(s.communityPosts.id,idsOf("communityPost"))):[],
      idsOf("groupPost").length?db.select().from(s.groupPosts)
       .where(inArray(s.groupPosts.id,idsOf("groupPost"))):[],
      idsOf("moment").length?db.select().from(s.moments)
       .where(inArray(s.moments.id,idsOf("moment"))):[],
      idsOf("series").length?db.select().from(s.series)
       .where(inArray(s.series.id,idsOf("series"))):[],
      idsOf("user").length?db.select().from(s.users)
       .where(inArray(s.users.id,idsOf("user"))):[]]);
     const nameOf=(id:number)=>reporters.find(u=>u.id===id)?.username||"—";
     const displayOf=(id:number)=>{const u=reporters.find(x=>x.id===id);
      return u?displayName(u):"—";};
     const preview=(r:typeof s.reports.$inferSelect)=>{
      if(r.targetType==="comment")return cmts.find(c=>c.id===r.targetId)?.body.slice(0,200)||"(deleted)";
      if(r.targetType==="post")return psts.find(x=>x.id===r.targetId)?.body.slice(0,200)||"(deleted)";
      if(r.targetType==="communityPost"){const cp=cps.find(x=>x.id===r.targetId);
       return cp?cp.title+" — "+cp.body.slice(0,160):"(deleted)";}
      if(r.targetType==="groupPost")return gps.find(x=>x.id===r.targetId)?.title||"(deleted)";
      if(r.targetType==="moment")return mms.find(x=>x.id===r.targetId)?.note.slice(0,200)||"(deleted)";
      if(r.targetType==="series")return sers.find(x=>x.id===r.targetId)?.title||"(deleted)";
      if(r.targetType==="user")return tusers.find(x=>x.id===r.targetId)?.username||"(deleted)";
      return "";};
     const hiddenOf=(r:typeof s.reports.$inferSelect)=>
      r.targetType==="comment"?!!cmts.find(c=>c.id===r.targetId)?.hidden
      :r.targetType==="post"?!!psts.find(x=>x.id===r.targetId)?.hidden
      :r.targetType==="communityPost"?!!cps.find(x=>x.id===r.targetId)?.hidden
      :r.targetType==="series"?!!sers.find(x=>x.id===r.targetId)?.hidden:false;
     return done({reports:rows.map(r=>({id:r.id,
      reporter:nameOf(r.userId),reporterProfileName:displayOf(r.userId),
      targetType:r.targetType,targetId:r.targetId,reason:r.reason,
      status:r.status,preview:preview(r),targetHidden:hiddenOf(r),
      createdAt:r.createdAt.toISOString()}))});}
    // adminReportAction
    const action=String(p.action||"");
    if(!["resolve","dismiss","unhide","deleteContent"].includes(action))
     return fail(400,"Unknown report action.");
    const rlKey="mob-admin-report:"+user.id;
    if(rateExceeded(rlKey,60,10*60000))
     return fail(429,"Too many moderation actions. Wait a few minutes and try again.");
    rateRecord(rlKey,10*60000);
    const sess="mob-admin-"+crypto.randomUUID();
    await db.insert(s.sessions).values({token:sess,userId:user.id});
    try{
     const r:any=await selfActions().admin!.handler(ctx,{token:sess,
      kind:"reportAction",payload:JSON.stringify({id:Number(p.id)||0,
       action,confirmTitle:String(p.confirmTitle||""),
       password:String(p.password||""),totpCode:String(p.totpCode||"")})});
     return r.ok?done({reportId:Number(p.id)||0,action},r.message)
      :fail(400,r.message);
    }finally{await db.delete(s.sessions)
     .where(eq(s.sessions.token,sess)).catch(()=>undefined);}}
   case "uploadInfo":case "uploadCreateSeries":case "uploadPage":
   case "uploadCreateChapter":case "uploadUpdateChapter":
   case "uploadPublishReady":case "uploadDeleteChapter":
   case "uploadUpdateSeries":case "uploadSeriesArt":
   case "uploadCharacterSave":case "uploadCharacterDelete":
   case "uploadSearchCandidates":case "uploadDeleteSeries":{
    // Upload dari app: op khusus, BUKAN act generik. Semua otorisasi +
    // validasi file/ukuran/status tetap handler act web yang sama
    // (createSeries/chapterPageUpload/createChapter/updateUploadChapter/
    // publishReady/deleteUploadChapter): group-only Uploader+ ditegakkan
    // resolveSource/requireUploadAccess di server, cover JPG/PNG/WebP
    // maks 4 MB magic-bytes, halaman JPG/PNG/WebP/GIF maks
    // chapterPageMaxMb + total chapterMaxTotalMb + maks chapterMaxPages,
    // novel HTML allowlist maks NOVEL_CONTENT_MAX, review/daily-cap/
    // scheduled persis web, gate email terverifikasi ikut handler act.
    // Lapisan ini hanya: payload whitelist (candidateCoverUrl hanya
    // host katalog allowlist + rate limit di handler createSeries,
    // externalSource/externalId label kandidat; cover URL bebas
    // ditolak eksplisit di bawah), pre-check
    // sumber/manajer supaya non-uploader/non-manajer dapat 403
    // (handler tetap cek ulang canManageSeries), rate limit per
    // akun, dan balasan terstruktur buat app. Fase7 edit seri/
    // cover/banner/karakter delegasi updateSeries/coverUpload/
    // bannerUpload/coverRemove/bannerRemove/seriesCharacterSave/
    // Delete yang sama; field admin (approved/hidden/featured/
    // trendingPin) tidak pernah diteruskan. Kandidat eksternal +
    // hapus seri kini dibuka dengan pagar handler yang sama:
    // searchCandidates group-only + 30/10mnt, deleteSeries
    // konfirmasi kuat ketik judul + password/TOTP.
    const pick=(keys:string[])=>{const o:any={};
     for(const k of keys)if(p[k]!==undefined)o[k]=p[k];return o;};
    const chapterOut=(ch:typeof s.chapters.$inferSelect)=>({id:ch.id,
     publicId:ch.publicId,seriesId:ch.seriesId,number:ch.number,
     title:ch.title,edition:ch.edition,volume:ch.volume,pages:ch.pages,
     status:ch.status,sourceType:ch.sourceType,sourceName:ch.sourceName,
     groupId:ch.groupId,uploaderId:ch.uploaderId,
     scheduledAt:ch.scheduledAt?ch.scheduledAt.toISOString():null,
     reviewNote:ch.reviewNote||"",createdAt:ch.createdAt.toISOString()});
    // Bentuk edit seri fase7: field form Edit Series web + karakter.
    // altTitles/genres/tags array (sama kartu seri); update menerima
    // array atau string koma. characters cap 60 = cap handler web.
    const charOut=async(c:typeof s.characters.$inferSelect)=>({id:c.id,
     name:c.name,role:c.role,description:c.description||"",
     imageUrl:c.imageBlobKey
      ?await ctx.blobs.getUrl(c.imageBlobKey).catch(()=>null):null});
    const editSeriesOut=async(x:typeof s.series.$inferSelect,
     chars?:(typeof s.characters.$inferSelect)[])=>({id:x.id,
     publicId:x.publicId,title:x.title,altTitles:splitList(x.altTitles),
     type:normalizeSeriesType(x.type),status:x.status,
     genres:splitList(x.genres),tags:splitList(x.tags),
     synopsis:x.synopsis,author:x.author,artist:x.artist,year:x.year,
     demographic:x.demographic||"",contentRating:x.contentRating||"",
     aiAssistance:x.aiAssistance||"",externalSource:x.externalSource||"",
     approved:!!x.approved,adult:!!x.adult,groupId:x.groupId,
     uploaderId:x.uploaderId,
     coverUrl:x.coverBlobKey
      ?await ctx.blobs.getUrl(x.coverBlobKey).catch(()=>null):null,
     bannerUrl:x.bannerBlobKey
      ?await ctx.blobs.getUrl(x.bannerBlobKey).catch(()=>null):null,
     characters:await Promise.all((chars??await db.select()
       .from(s.characters).where(eq(s.characters.seriesId,x.id))
       .orderBy(asc(s.characters.id))).slice(0,60).map(charOut)),
     updatedAt:x.updatedAt.toISOString()});
    if(args.op==="uploadInfo"){
     const groups=await uploadGroupsForUser(ctx,user!);
     const groupIds=groups.map(g=>g.id);
     const [allSeries,allChapters,apps,reqs]=await Promise.all([
      db.select().from(s.series),db.select().from(s.chapters),
      db.select().from(s.uploaderGroupApplications)
       .where(eq(s.uploaderGroupApplications.userId,user!.id))
       .orderBy(desc(s.uploaderGroupApplications.createdAt)),
      db.select().from(s.seriesRequests)
       .where(eq(s.seriesRequests.userId,user!.id))
       .orderBy(desc(s.seriesRequests.createdAt))]);
     const mine=(x:{uploaderId:number|null;groupId:number|null})=>
      user!.role==="admin"||x.uploaderId===user!.id
      ||(x.groupId!=null&&groupIds.includes(x.groupId));
     const f=filtersOut(allSeries.filter(serVisible));
     const myRows=allSeries.filter(mine)
      .sort((a,b)=>b.updatedAt.getTime()-a.updatedAt.getTime()).slice(0,200);
     // Karakter semua mySeries sekali query (cap 60/seri di helper).
     const charRows=myRows.length?await db.select().from(s.characters)
      .where(inArray(s.characters.seriesId,myRows.map(x=>x.id)))
      .orderBy(asc(s.characters.id)):[];
     const charsOf=new Map<number,(typeof s.characters.$inferSelect)[]>();
     for(const c of charRows){const a=charsOf.get(c.seriesId)||[];
      a.push(c);charsOf.set(c.seriesId,a);}
     return done({
      canUpload:user!.role==="admin"||groups.length>0,
      isAdmin:user!.role==="admin",trusted:isTrustedUploader(user!),
      hasPassword:hasPassword(user!),totpEnabled:!!user!.totpEnabled,
      emailVerified:await isVerified(user!.id),
      emailVerificationRequired:site.emailVerificationRequired
       &&emailConfigured(site),
      uploadApproval:site.uploadApproval,
      scheduledReleasesEnabled:site.scheduledReleasesEnabled,
      seriesRequestsEnabled:site.seriesRequestsEnabled,
      groupCreationEnabled:site.groupCreationEnabled,
      submittedToday:await submittedToday(ctx,user!.id),
      dailyCap:site.newUploaderDailyCap,
      limits:{chapterMaxPages:site.chapterMaxPages,
       chapterPageMaxMb:site.chapterPageMaxMb,
       chapterMaxTotalMb:site.chapterMaxTotalMb,
       coverMaxBytes:4000000,novelContentMax:NOVEL_CONTENT_MAX,
       payloadMaxChars:6000000,
       pageMimeTypes:Object.keys(AVATAR_TYPES),
       coverMimeTypes:["image/jpeg","image/png","image/webp"]},
      types:SERIES_TYPES,statuses:["Ongoing","Completed","Hiatus"],
      editions:EDITIONS,demographics:DEMOGRAPHICS,
      contentRatings:CONTENT_RATINGS,
      genres:f.genres.map(g=>g.name),tags:f.tags.map(t=>t.name),
      groups:await Promise.all(groups.map(async g=>({id:g.id,
       publicId:g.publicId,name:g.name,type:g.type,
       role:await groupRoleOf(ctx,g,user!),
       iconUrl:g.iconBlobKey
        ?await ctx.blobs.getUrl(g.iconBlobKey).catch(()=>null):null}))),
      pendingApplication:apps.find(a=>a.status==="pending")
       ?{id:apps.find(a=>a.status==="pending")!.id,
         name:apps.find(a=>a.status==="pending")!.name,
         status:"pending",
         createdAt:apps.find(a=>a.status==="pending")!.createdAt.toISOString()}
       :null,
      applications:apps.slice(0,5).map(a=>({id:a.id,name:a.name,
       status:a.status,createdAt:a.createdAt.toISOString()})),
      seriesRequests:reqs.map(r=>({id:r.id,title:r.title,
       type:normalizeSeriesType(r.type),status:r.status,
       adminNote:r.adminNote||"",createdAt:r.createdAt.toISOString()})),
      mySeries:await Promise.all(myRows.map(async x=>({
        ...(await editSeriesOut(x,charsOf.get(x.id)||[])),
        chapterCount:allChapters.filter(c=>c.seriesId===x.id
         &&(c.status==="published"||c.status==="scheduled")).length}))),
      queue:allChapters.filter(c=>c.status!=="published"&&mine(c))
       .sort((a,b)=>b.createdAt.getTime()-a.createdAt.getTime())
       .slice(0,100).map(ch=>({...chapterOut(ch),
        seriesTitle:allSeries.find(x=>x.id===ch.seriesId)?.title||"",
        seriesType:normalizeSeriesType(
         allSeries.find(x=>x.id===ch.seriesId)?.type||"Manga")}))});}
    // Rate limit per akun: halaman chapter bisa 200 file, jadi kuota
    // page jauh lebih longgar daripada buat seri/chapter.
    const rlKey="mob-upload:"+user!.id+":"+args.op;
    const rlLimit=args.op==="uploadPage"?1200
     :args.op==="uploadSearchCandidates"?30
     :args.op==="uploadDeleteSeries"?10:60;
    if(rateExceeded(rlKey,rlLimit,60*60000))
     return fail(429,"Too many upload requests. Wait a bit and try again.");
    // Pre-check sumber (403 yang jujur); handler act mengecek ulang,
    // jadi ini bukan satu-satunya pagar.
    if(args.op==="uploadCreateSeries"||args.op==="uploadCreateChapter"){
     const access=await resolveSource(ctx,user!,p);
     if(!access.ok)return fail(403,access.message);}
    // uploadPage chapter existing: izin edit chapter itu sendiri
    // (leader/uploader/admin, handler chapterPageUpload) — bukan
    // akses grup, jadi pre-check grup hanya untuk chapter baru.
    if((args.op==="uploadPage"&&!p.chapterId)
     ||args.op==="uploadPublishReady"){
     const access=await requireUploadAccess(ctx,user!,p.groupId);
     if(!access.ok)return fail(403,access.message);}
    // Fase7 edit seri/art/karakter: pre-check manajer (403 jujur);
    // handler act mengecek ulang canManageSeries.
    if(["uploadUpdateSeries","uploadSeriesArt","uploadCharacterSave",
     "uploadCharacterDelete","uploadDeleteSeries"].includes(args.op)){
     const sid=Number(args.op==="uploadUpdateSeries"||args.op==="uploadDeleteSeries"?p.id:p.seriesId)||0;
     const [ser]=await db.select().from(s.series).where(eq(s.series.id,sid));
     if(!ser)return fail(404,"Series not found.");
     if(!await canManageSeries(ctx,user!,ser))
      return fail(403,args.op==="uploadDeleteSeries"
       ?"Only an uploader-group member who manages this series, or an admin, can delete it."
       :"Only an uploader-group member who manages this series, or an admin, can edit it.");}
    if(args.op==="uploadCreateChapter"||args.op==="uploadUpdateChapter"){
     if(p.number!==undefined&&!(Number.isFinite(Number(p.number))
      &&Number(p.number)>0&&Number(p.number)<=100000))
      return fail(400,"Chapter number must be a positive number.");
     if(p.volume!==undefined&&p.volume!==""&&p.volume!==null
      &&!(Number.isFinite(Number(p.volume))&&Number(p.volume)>=0))
      return fail(400,"Volume must be a number (0 or higher), or empty.");}
    rateRecord(rlKey,60*60000);
    if(args.op==="uploadSearchCandidates"){
     // Delegasi handler web: group-only Uploader+, 30/10mnt/user,
     // body eksternal capped 2MB, cover kandidat allowlist host.
     const r=await actAs("searchCandidates",
      pick(["query","groupId"]));
     if(!r.ok)return fail(/^Only uploaders/.test(r.message)?403:400,
      r.message);
     return done({candidates:Array.isArray(r.data)?r.data:[]},r.message);}
    if(args.op==="uploadDeleteSeries"){
     const r=await actAs("deleteSeries",pick(["id","confirmTitle",
      "password","totpCode"]));
     return r.ok?done({seriesId:Number(p.id)||0},r.message)
      :fail(400,r.message);}
    if(args.op==="uploadCreateSeries"){
     // Cover URL hanya host katalog kandidat (SSRF guard handler);
     // URL bebas ditolak eksplisit, bukan diam-diam tanpa cover.
     if(p.candidateCoverUrl&&!p.coverDataBase64
      &&!allowedCandidateCoverUrl(p.candidateCoverUrl))
      return fail(400,"That cover URL host is not allowed. Pick a cover from an external candidate or upload an image file.");
     const r=await actAs("createSeries",pick(["title","altTitles","type",
      "status","genres","tags","synopsis","author","artist","year","adult",
      "contentRating","demographic","aiAssistance","sourceType",
      "sourceName","groupId","coverDataBase64","coverMimeType",
      "candidateCoverUrl","externalSource","externalId"]));
     if(!r.ok)return fail(400,r.message);
     const [row]=await db.select().from(s.series)
      .where(eq(s.series.id,Number(r.data)));
     return done({seriesId:Number(r.data),series:row?{id:row.id,
      publicId:row.publicId,title:row.title,
      type:normalizeSeriesType(row.type),status:row.status,
      approved:!!row.approved,adult:!!row.adult,groupId:row.groupId,
      coverUrl:row.coverBlobKey
       ?await ctx.blobs.getUrl(row.coverBlobKey).catch(()=>null):null}:null},
      r.message);}
    if(args.op==="uploadPage"){
     // Halaman chapter baru, gambar inline novel, ATAU halaman
     // pengganti/tambahan chapter existing (chapterId): handler
     // chapterPageUpload mengotorisasi edit chapter itu (published:
     // leader/uploader/admin; antrean: admin/uploader/grup upload),
     // lalu uploadUpdateChapter pageItems [{existingIdx}|{key}]
     // menerapkan urutan final. Key terikat uid (pageKeyOk).
     const r=await actAs("chapterPageUpload",pick(["groupId","chapterId",
      "uploadId","index","mimeType","dataBase64"]));
     if(!r.ok)return fail(400,r.message);
     const pageKey=String(r.data||"");
     return done({pageKey,index:Math.floor(Number(p.index)),
      uploadId:String(p.uploadId||""),
      chapterId:Number(p.chapterId)||null,
      url:pageKey?await ctx.blobs.getUrl(pageKey).catch(()=>null):null},
      r.message);}
    if(args.op==="uploadCreateChapter"){
     const pageKeys=Array.isArray(p.pageKeys)?p.pageKeys.map(String):[];
     if(new Set(pageKeys).size!==pageKeys.length)
      return fail(400,"The same page image was added twice. Remove the duplicate and publish again.");
     const r=await actAs("createChapter",{...pick(["seriesId","number",
      "title","edition","volume","intent","scheduledAt","sourceType",
      "sourceName","groupId","content"]),pageKeys});
     if(!r.ok)return fail(400,r.message);
     const [ch]=await db.select().from(s.chapters)
      .where(eq(s.chapters.id,Number(r.data)));
     return done({chapterId:Number(r.data),
      chapter:ch?chapterOut(ch):null},r.message);}
    if(args.op==="uploadUpdateChapter"){
     const r=await actAs("updateUploadChapter",pick(["id","intent",
      "groupId","number","title","edition","volume","scheduledAt",
      "content","pageItems"]));
     if(!r.ok)return fail(400,r.message);
     const [ch]=await db.select().from(s.chapters)
      .where(eq(s.chapters.id,Number(p.id)||0));
     return done({chapterId:Number(p.id)||0,
      chapter:ch?chapterOut(ch):null},r.message);}
    if(args.op==="uploadPublishReady"){
     const r=await actAs("publishReady",pick(["groupId"]));
     return r.ok?done({},r.message):fail(400,r.message);}
    if(args.op==="uploadUpdateSeries"){
     // Whitelist field form Edit Series saja; approved/hidden/
     // featured/trendingPin/groupId/uploaderId tidak diteruskan
     // walau dikirim. Array altTitles/genres/tags digabung koma
     // (bentuk simpan web); string koma juga diterima.
     const payload=pick(["id","title","altTitles","type","status",
      "author","artist","genres","tags","year","aiAssistance",
      "externalSource","contentRating","demographic","adult","synopsis"]);
     for(const k of ["altTitles","genres","tags"])
      if(Array.isArray(payload[k]))
       payload[k]=payload[k].map((v:any)=>String(v).trim())
        .filter(Boolean).join(",");
     const r=await actAs("updateSeries",payload);
     if(!r.ok)return fail(400,r.message);
     const [row]=await db.select().from(s.series)
      .where(eq(s.series.id,Number(p.id)||0));
     return done({seriesId:Number(p.id)||0,
      series:row?await editSeriesOut(row):null},r.message);}
    if(args.op==="uploadSeriesArt"){
     const kind=String(p.kind||"");
     if(kind!=="cover"&&kind!=="banner")
      return fail(400,"Choose cover or banner art.");
     const actKind=p.remove===true
      ?(kind==="cover"?"coverRemove":"bannerRemove")
      :(kind==="cover"?"coverUpload":"bannerUpload");
     const r=await actAs(actKind,p.remove===true
      ?pick(["seriesId"]):pick(["seriesId","mimeType","dataBase64"]));
     if(!r.ok)return fail(400,r.message);
     const [row]=await db.select().from(s.series)
      .where(eq(s.series.id,Number(p.seriesId)||0));
     return done({seriesId:Number(p.seriesId)||0,kind,
      removed:p.remove===true,
      coverUrl:row?.coverBlobKey
       ?await ctx.blobs.getUrl(row.coverBlobKey).catch(()=>null):null,
      bannerUrl:row?.bannerBlobKey
       ?await ctx.blobs.getUrl(row.bannerBlobKey).catch(()=>null):null},
      r.message);}
    if(args.op==="uploadCharacterSave"){
     const r=await actAs("seriesCharacterSave",pick(["seriesId",
      "characterId","name","role","description","imageMimeType",
      "imageDataBase64","removeImage"]));
     if(!r.ok)return fail(400,r.message);
     const cid=Number(r.data)||0;
     const [row]=await db.select().from(s.characters)
      .where(eq(s.characters.id,cid));
     return done({seriesId:Number(p.seriesId)||0,characterId:cid,
      character:row?await charOut(row):null},r.message);}
    if(args.op==="uploadCharacterDelete"){
     const r=await actAs("seriesCharacterDelete",
      pick(["seriesId","characterId"]));
     if(!r.ok)return fail(400,r.message);
     return done({seriesId:Number(p.seriesId)||0,
      characterId:Number(p.characterId)||0},r.message);}
    // uploadDeleteChapter
    const r=await actAs("deleteUploadChapter",pick(["id"]));
    return r.ok?done({chapterId:Number(p.id)||0},r.message)
     :fail(400,r.message);}
   default:return fail(400,"Unknown mobile op.");
  }
 }}),
 publicApi:defineAction({description:"Read-only public API authenticated by a per-user API key from Developers: series, search, chapters, genres, and stats.",request:z.object({apiKey:z.string().max(200),resource:z.string().max(40),query:z.string().max(200).default(""),id:z.number().int().default(0)}),response:z.object({ok:z.boolean(),message:z.string(),data:z.string()}),async handler(ctx,args){
  const db=ctx.db<typeof s>();
  const site=await getSite(ctx);
  if(!site.publicApiKeysEnabled)return{ok:false,message:"Public API keys are off for now.",data:""};
  const apiIpKey="publicApi:"+ipOf(ctx);
  if(rateExceeded(apiIpKey,300,60000))
   return{ok:false,message:"Too many API requests. Wait a minute and try again.",data:""};
  rateRecord(apiIpKey,60000);
  if(!args.apiKey.startsWith("sk-suica-"))return{ok:false,message:"Invalid API key.",data:""};
  const hash=await sha256Hex(args.apiKey);
  // Lookup terindeks per hash (audit #43), bukan scan semua API key.
  const [owner]=await db.select().from(s.prefs)
   .where(and(eq(s.prefs.key,"apiKeyHash"),eq(s.prefs.value,hash)));
  if(!owner)return{ok:false,message:"Invalid or revoked API key.",data:""};
  const [ownerUser]=await db.select().from(s.users).where(eq(s.users.id,owner.userId));
  if(!ownerUser||ownerUser.banned)return{ok:false,message:"API key owner is unavailable.",data:""};
  // lastUsed ditulis maks 1x/jam, bukan tiap request.
  const lastUsed=Date.parse(await getPref(ctx,owner.userId,"apiKeyLastUsed"))||0;
  if(Date.now()-lastUsed>3600000)
   await setPref(ctx,owner.userId,"apiKeyLastUsed",new Date().toISOString());
  // Adult = flag ATAU genre/tag/rating adult (audit #60), sama web.
  const allSeries=(await db.select().from(s.series))
   .filter(x=>x.approved&&!isAdultSeries(x)&&!x.hidden);
  // Agregat rating/bookmark hanya untuk seri yang benar-benar
  // dikembalikan resource ini (audit #43).
  const apiBookmarkCount=new Map<number,number>();
  const apiRatingAgg=new Map<number,{sum:number;n:number}>();
  const loadAgg=async(rows:typeof allSeries)=>{
   const ids=rows.map(x=>x.id);if(!ids.length)return;
   const [apiBookmarks,apiRatings]=await Promise.all([
    db.select({seriesId:s.bookmarks.seriesId}).from(s.bookmarks)
     .where(inArray(s.bookmarks.seriesId,ids)),
    db.select({seriesId:s.ratings.seriesId,score:s.ratings.score})
     .from(s.ratings).where(inArray(s.ratings.seriesId,ids))]);
   for(const r of apiBookmarks)apiBookmarkCount.set(r.seriesId,(apiBookmarkCount.get(r.seriesId)||0)+1);
   for(const r of apiRatings){const cur=apiRatingAgg.get(r.seriesId)||{sum:0,n:0};
    cur.sum+=r.score;cur.n++;apiRatingAgg.set(r.seriesId,cur);}};
  const pubSeries=(x:typeof s.series.$inferSelect)=>{const agg=apiRatingAgg.get(x.id);
   const bookmarkCount=apiBookmarkCount.get(x.id)||0;
   return{id:x.id,title:x.title,type:normalizeSeriesType(x.type),status:x.status,
   genres:x.genres.split(",").map(v=>v.trim()).filter(Boolean),tags:x.tags.split(",").map(v=>v.trim()).filter(Boolean),
   demographic:x.demographic||"",contentRating:x.contentRating||"",
   synopsis:x.synopsis,author:x.author,artist:x.artist,year:x.year,
   rating:agg?Math.round(agg.sum/agg.n*10)/10:0,ratingCount:agg?.n||0,
   views:x.views,follows:bookmarkCount,bookmarkCount,
   featured:!!x.featured,updatedAt:x.updatedAt.toISOString()};};
  switch(args.resource){
   case "series":{const rows=allSeries.slice(0,100);await loadAgg(rows);
    return{ok:true,message:"",data:JSON.stringify({site:site.siteName,series:rows.map(pubSeries)})};}
   case "search":{const t=args.query.trim().toLowerCase();
    const rows=allSeries.filter(x=>(x.title+" "+x.author+" "+x.genres+" "+x.tags).toLowerCase().includes(t)).slice(0,50);
    await loadAgg(rows);
    return{ok:true,message:"",data:JSON.stringify({query:args.query,
     series:rows.map(pubSeries)})};}
   case "seriesDetail":{const x=allSeries.find(v=>v.id===args.id);
    if(!x)return{ok:false,message:"Series not found.",data:""};
    await loadAgg([x]);
    const chs=(await db.select().from(s.chapters).where(eq(s.chapters.seriesId,x.id)).orderBy(asc(s.chapters.number))).filter(c=>c.status==="published");
    return{ok:true,message:"",data:JSON.stringify({series:pubSeries(x),
     chapters:chs.map(c=>({id:c.id,number:c.number,title:c.title,pages:c.pages,
      sourceType:c.sourceType||(c.groupId?"group":"user"),sourceName:c.sourceName||"",
      groupId:c.groupId,uploaderId:c.uploaderId,createdAt:c.createdAt.toISOString()}))})};}
   case "genres":{const counts=new Map<string,number>();
    for(const x of allSeries)for(const g of x.genres.split(",").map(v=>v.trim()).filter(Boolean))counts.set(g,(counts.get(g)||0)+1);
    return{ok:true,message:"",data:JSON.stringify({genres:[...counts.entries()].map(([name,count])=>({name,count}))})};}
   case "stats":{const visibleIds=new Set(allSeries.map(x=>x.id));
    const chs=(await db.select({id:s.chapters.id}).from(s.chapters)
     .where(and(eq(s.chapters.status,"published"),
      inArray(s.chapters.seriesId,[...visibleIds]))));
    return{ok:true,message:"",data:JSON.stringify({site:site.siteName,series:allSeries.length,chapters:chs.length,
     totalViews:allSeries.reduce((n,x)=>n+x.views,0)})};}
   default:return{ok:false,message:"Unknown resource. Use series, search, seriesDetail, genres, or stats.",data:""};
  }
 }}),
} satisfies ActionsModule;
