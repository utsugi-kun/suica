import { Children, Suspense, isValidElement, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { PAGE_MIME_BY_EXT, PAGE_MAX_FILE, extOf, naturalCmp } from "./page-files";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
const SafeAreaTopScrim = (_p:{backgroundColor?:string}) => null;
import { api } from "./api";
import { hashRoutePath, isSameView, parsePath, pathForView, viewFromLocation } from "./router";
import { NovelRichTextEditor } from "./novel-editor";
import { LANG_KEY, applyLanguage, initialLang, isLang, type Lang } from "./i18n";
import { SynopsisText } from "./synopsis";
import { isHttpsImageSrc, normalizeNovelContent, novelBlocks, novelContentToText, sanitizeNovelHtml } from "../../server/src/novel-html";
import { AdBody, ReaderAdSlot } from "./ad-slot";
import { BufferedPageImage } from "./reader-preload";
/* Dummy catalog covers: original anime-style illustrations generated for
   Suica's seeded series (no copyrighted manga art). Stored as owned build
   assets; a real uploaded cover (coverUrl) always takes precedence. */
import coverLastCartographer from "./assets/covers/last-cartographer.jpg";
import coverCrimsonHarbor from "./assets/covers/crimson-harbor-nights.jpg";
import coverVillainsButler from "./assets/covers/villains-butler.jpg";
import coverStarfallDelivery from "./assets/covers/starfall-delivery.jpg";
import coverSilentAlchemist from "./assets/covers/silent-alchemist.jpg";
import coverDragonChef from "./assets/covers/dragon-chef.jpg";
import coverLevelZeroHero from "./assets/covers/level-zero-hero.jpg";
import coverPaperCranes from "./assets/covers/paper-cranes-kyoto.jpg";
import coverIronBloom from "./assets/covers/iron-bloom-rebellion.jpg";
import coverRoommateGhost from "./assets/covers/roommate-ghost.jpg";
import coverNinthSea from "./assets/covers/ninth-sea.jpg";
import coverDukesGarden from "./assets/covers/dukes-secret-garden.jpg";
import coverNeonRonin from "./assets/covers/neon-ronin-2099.jpg";
import coverLittleWitch from "./assets/covers/little-witch-bakery.jpg";
import coverThroneAsh from "./assets/covers/throne-ash-thorns.jpg";
import coverGatekeeper from "./assets/covers/gatekeeper-hollow.jpg";
import coverPianist from "./assets/covers/pianist-who-forgot.jpg";
import coverCultivation from "./assets/covers/cultivation-is-hard.jpg";
import coverSwordSaint from "./assets/covers/sword-saint-second-life.jpg";
import coverAuroraLibrary from "./assets/covers/aurora-library.jpg";
import coverMechaHeart from "./assets/covers/mecha-heart-academy.jpg";
import coverFoxBride from "./assets/covers/fox-brides-promise.jpg";
import coverDungeonRealEstate from "./assets/covers/dungeon-real-estate.jpg";
const DUMMY_COVERS:Record<string,string>={
 "The Last Cartographer":coverLastCartographer,
 "Crimson Harbor Nights":coverCrimsonHarbor,
 "Reborn as the Villain's Butler":coverVillainsButler,
 "Starfall Delivery Service":coverStarfallDelivery,
 "The Silent Alchemist":coverSilentAlchemist,
 "Dragon Chef of Ember Street":coverDragonChef,
 "Level Zero Hero":coverLevelZeroHero,
 "Paper Cranes Over Kyoto":coverPaperCranes,
 "Iron Bloom Rebellion":coverIronBloom,
 "My Roommate Is a Ghost":coverRoommateGhost,
 "Chronicles of the Ninth Sea":coverNinthSea,
 "The Duke's Secret Garden":coverDukesGarden,
 "Neon Ronin 2099":coverNeonRonin,
 "Little Witch's Bakery":coverLittleWitch,
 "Throne of Ash and Thorns":coverThroneAsh,
 "Gatekeeper of the Hollow":coverGatekeeper,
 "The Pianist Who Forgot":coverPianist,
 "Cultivation Is Hard, Okay?":coverCultivation,
 "Sword Saint's Second Life":coverSwordSaint,
 "Aurora Library":coverAuroraLibrary,
 "Mecha Heart Academy":coverMechaHeart,
 "The Fox Bride's Promise":coverFoxBride,
 "Dungeon Real Estate Agent":coverDungeonRealEstate};
const coverSrc=(s:any):string|undefined=>{const src=s?.coverUrl||(s?.title?DUMMY_COVERS[s.title]:undefined);
 return src?.startsWith("./")?src.slice(1):src;};
/* Di dalam app Android (Capacitor) tombol download/install tidak perlu
   tampil lagi. Bridge Capacitor diinjeksi ke origin suica.web.id; UA
   SuicaApp jadi cadangan untuk build app berikutnya. */
const IS_SUICA_APP=(()=>{try{const cap=(window as any).Capacitor;
 return (!!cap&&(typeof cap.isNativePlatform==="function"?cap.isNativePlatform():cap.getPlatform?.()!=="web"))
  ||/\bSuicaApp\//.test(navigator.userAgent);}catch{return false;}})();
/* srcset hanya untuk pola URL yang varian ukurannya memang dikenal
   (MangaDex .256/.512, OpenLibrary -S/-M/-L). Cover upload/Bunny tidak
   punya varian yang bisa ditebak, jadi dibiarkan satu URL; sizes tetap
   dikirim supaya browser memilih varian yang pas bila srcset ada. */
const coverSrcSet=(src:string|undefined):string|undefined=>{
 if(!src)return undefined;
 if(/uploads\.mangadex\.org\/covers\/.+\.512\.jpg$/.test(src))
  return src.replace(/\.512\.jpg$/,".256.jpg")+" 256w, "+src+" 512w";
 if(/covers\.openlibrary\.org\/b\/id\/\d+-L\.jpg$/.test(src))
  return src.replace(/-L\.jpg$/,"-S.jpg")+" 90w, "+src.replace(/-L\.jpg$/,"-M.jpg")+" 180w, "+src+" 360w";
 return undefined;};
/* Dummy avatars, group icons/banners, and character portraits: original
   anime-style illustrations generated for Suica's seeded users, groups,
   and characters (no copyrighted art, no text). Owned build assets; an
   uploaded avatar/banner always takes precedence over the dummy art. */
import avSakura from "./assets/avatars/sakura_reads.jpg";
import avMoonpage from "./assets/avatars/moonpage.jpg";
import avKaito from "./assets/avatars/kaito_ink.jpg";
import avNomad from "./assets/avatars/novel_nomad.jpg";
import avPirate from "./assets/avatars/panelpirate.jpg";
import avYuna from "./assets/avatars/yuna.moe.jpg";
import avFox from "./assets/avatars/chapterfox.jpg";
import avInkStars from "./assets/avatars/inkandstars.jpg";
const DUMMY_AVATARS:Record<string,string>={"sakura_reads":avSakura,"moonpage":avMoonpage,"kaito_ink":avKaito,"novel_nomad":avNomad,"panelpirate":avPirate,"yuna.moe":avYuna,"chapterfox":avFox,"inkandstars":avInkStars};
import gMidnightIcon from "./assets/groups/midnight-readers-icon.jpg";
import gMidnightBanner from "./assets/groups/midnight-readers-banner.jpg";
import gCafeIcon from "./assets/groups/manhwa-cafe-icon.jpg";
import gCafeBanner from "./assets/groups/manhwa-cafe-banner.jpg";
import gNovelIcon from "./assets/groups/novel-corner-icon.jpg";
import gNovelBanner from "./assets/groups/novel-corner-banner.jpg";
import gScanIcon from "./assets/groups/scanlation-watch-icon.jpg";
import gScanBanner from "./assets/groups/scanlation-watch-banner.jpg";
import gGalleryIcon from "./assets/groups/cover-art-gallery-icon.jpg";
import gGalleryBanner from "./assets/groups/cover-art-gallery-banner.jpg";
import gWelcomeIcon from "./assets/groups/new-readers-welcome-icon.jpg";
import gWelcomeBanner from "./assets/groups/new-readers-welcome-banner.jpg";
import gMoonlightIcon from "./assets/groups/moonlight-scans-icon.jpg";
import gOfficialIcon from "./assets/groups/official-icon.jpg";
const DUMMY_GROUP_ART:Record<string,{icon:string;banner?:string}>={"Midnight Readers":{icon:gMidnightIcon,banner:gMidnightBanner},"Manhwa Café":{icon:gCafeIcon,banner:gCafeBanner},"Novel Corner":{icon:gNovelIcon,banner:gNovelBanner},"Scanlation Watch":{icon:gScanIcon,banner:gScanBanner},"Cover Art Gallery":{icon:gGalleryIcon,banner:gGalleryBanner},"New Readers Welcome":{icon:gWelcomeIcon,banner:gWelcomeBanner},"Moonlight Scans":{icon:gMoonlightIcon},"Official":{icon:gOfficialIcon}};
const groupArt=(g:any)=>{const dummy=g?.name?DUMMY_GROUP_ART[g.name]:undefined;
 if(g?.iconUrl||g?.bannerUrl)return{icon:g.iconUrl||dummy?.icon,banner:g.bannerUrl||dummy?.banner};
 return dummy;};
import chMoonlit1 from "./assets/characters/moonlit-blade-academy-1.jpg";
import chMoonlit2 from "./assets/characters/moonlit-blade-academy-2.jpg";
import chMoonlit3 from "./assets/characters/moonlit-blade-academy-3.jpg";
import chCartographer1 from "./assets/characters/last-cartographer-1.jpg";
import chCartographer2 from "./assets/characters/last-cartographer-2.jpg";
import chCartographer3 from "./assets/characters/last-cartographer-3.jpg";
import chCrimson1 from "./assets/characters/crimson-harbor-nights-1.jpg";
import chCrimson2 from "./assets/characters/crimson-harbor-nights-2.jpg";
import chCrimson3 from "./assets/characters/crimson-harbor-nights-3.jpg";
import chButler1 from "./assets/characters/villains-butler-1.jpg";
import chButler2 from "./assets/characters/villains-butler-2.jpg";
import chButler3 from "./assets/characters/villains-butler-3.jpg";
import chStarfall1 from "./assets/characters/starfall-delivery-1.jpg";
import chStarfall2 from "./assets/characters/starfall-delivery-2.jpg";
import chStarfall3 from "./assets/characters/starfall-delivery-3.jpg";
import chAlchemist1 from "./assets/characters/silent-alchemist-1.jpg";
import chAlchemist2 from "./assets/characters/silent-alchemist-2.jpg";
import chAlchemist3 from "./assets/characters/silent-alchemist-3.jpg";
import chDragonChef1 from "./assets/characters/dragon-chef-1.jpg";
import chDragonChef2 from "./assets/characters/dragon-chef-2.jpg";
import chDragonChef3 from "./assets/characters/dragon-chef-3.jpg";
import chLevelZero1 from "./assets/characters/level-zero-hero-1.jpg";
import chLevelZero2 from "./assets/characters/level-zero-hero-2.jpg";
import chLevelZero3 from "./assets/characters/level-zero-hero-3.jpg";
import chCranes1 from "./assets/characters/paper-cranes-kyoto-1.jpg";
import chCranes2 from "./assets/characters/paper-cranes-kyoto-2.jpg";
import chCranes3 from "./assets/characters/paper-cranes-kyoto-3.jpg";
import chIronBloom1 from "./assets/characters/iron-bloom-rebellion-1.jpg";
import chIronBloom2 from "./assets/characters/iron-bloom-rebellion-2.jpg";
import chIronBloom3 from "./assets/characters/iron-bloom-rebellion-3.jpg";
import chGhost1 from "./assets/characters/roommate-ghost-1.jpg";
import chGhost2 from "./assets/characters/roommate-ghost-2.jpg";
import chGhost3 from "./assets/characters/roommate-ghost-3.jpg";
import chNinthSea1 from "./assets/characters/ninth-sea-1.jpg";
import chNinthSea2 from "./assets/characters/ninth-sea-2.jpg";
import chNinthSea3 from "./assets/characters/ninth-sea-3.jpg";
import chDuke1 from "./assets/characters/dukes-secret-garden-1.jpg";
import chDuke2 from "./assets/characters/dukes-secret-garden-2.jpg";
import chDuke3 from "./assets/characters/dukes-secret-garden-3.jpg";
import chRonin1 from "./assets/characters/neon-ronin-2099-1.jpg";
import chRonin2 from "./assets/characters/neon-ronin-2099-2.jpg";
import chRonin3 from "./assets/characters/neon-ronin-2099-3.jpg";
import chWitch1 from "./assets/characters/little-witch-bakery-1.jpg";
import chWitch2 from "./assets/characters/little-witch-bakery-2.jpg";
import chWitch3 from "./assets/characters/little-witch-bakery-3.jpg";
import chThrone1 from "./assets/characters/throne-ash-thorns-1.jpg";
import chThrone2 from "./assets/characters/throne-ash-thorns-2.jpg";
import chThrone3 from "./assets/characters/throne-ash-thorns-3.jpg";
import chGatekeeper1 from "./assets/characters/gatekeeper-hollow-1.jpg";
import chGatekeeper2 from "./assets/characters/gatekeeper-hollow-2.jpg";
import chGatekeeper3 from "./assets/characters/gatekeeper-hollow-3.jpg";
import chPianist1 from "./assets/characters/pianist-who-forgot-1.jpg";
import chPianist2 from "./assets/characters/pianist-who-forgot-2.jpg";
import chPianist3 from "./assets/characters/pianist-who-forgot-3.jpg";
import chCultivation1 from "./assets/characters/cultivation-is-hard-1.jpg";
import chCultivation2 from "./assets/characters/cultivation-is-hard-2.jpg";
import chCultivation3 from "./assets/characters/cultivation-is-hard-3.jpg";
import chSwordSaint1 from "./assets/characters/sword-saint-second-life-1.jpg";
import chSwordSaint2 from "./assets/characters/sword-saint-second-life-2.jpg";
import chSwordSaint3 from "./assets/characters/sword-saint-second-life-3.jpg";
import chAurora1 from "./assets/characters/aurora-library-1.jpg";
import chAurora2 from "./assets/characters/aurora-library-2.jpg";
import chAurora3 from "./assets/characters/aurora-library-3.jpg";
import chMecha1 from "./assets/characters/mecha-heart-academy-1.jpg";
import chMecha2 from "./assets/characters/mecha-heart-academy-2.jpg";
import chMecha3 from "./assets/characters/mecha-heart-academy-3.jpg";
import chFoxBride1 from "./assets/characters/fox-brides-promise-1.jpg";
import chFoxBride2 from "./assets/characters/fox-brides-promise-2.jpg";
import chFoxBride3 from "./assets/characters/fox-brides-promise-3.jpg";
import chDungeon1 from "./assets/characters/dungeon-real-estate-1.jpg";
import chDungeon2 from "./assets/characters/dungeon-real-estate-2.jpg";
import chDungeon3 from "./assets/characters/dungeon-real-estate-3.jpg";
const DUMMY_CHARACTERS:Record<string,string>={"Moonlit Blade Academy|Protagonist":chMoonlit1,"Moonlit Blade Academy|Deuteragonist":chMoonlit2,"Moonlit Blade Academy|Supporting":chMoonlit3,"The Last Cartographer|Protagonist":chCartographer1,"The Last Cartographer|Deuteragonist":chCartographer2,"The Last Cartographer|Supporting":chCartographer3,"Crimson Harbor Nights|Protagonist":chCrimson1,"Crimson Harbor Nights|Deuteragonist":chCrimson2,"Crimson Harbor Nights|Supporting":chCrimson3,"Reborn as the Villain's Butler|Protagonist":chButler1,"Reborn as the Villain's Butler|Deuteragonist":chButler2,"Reborn as the Villain's Butler|Supporting":chButler3,"Starfall Delivery Service|Protagonist":chStarfall1,"Starfall Delivery Service|Deuteragonist":chStarfall2,"Starfall Delivery Service|Supporting":chStarfall3,"The Silent Alchemist|Protagonist":chAlchemist1,"The Silent Alchemist|Deuteragonist":chAlchemist2,"The Silent Alchemist|Supporting":chAlchemist3,"Dragon Chef of Ember Street|Protagonist":chDragonChef1,"Dragon Chef of Ember Street|Deuteragonist":chDragonChef2,"Dragon Chef of Ember Street|Supporting":chDragonChef3,"Level Zero Hero|Protagonist":chLevelZero1,"Level Zero Hero|Deuteragonist":chLevelZero2,"Level Zero Hero|Supporting":chLevelZero3,"Paper Cranes Over Kyoto|Protagonist":chCranes1,"Paper Cranes Over Kyoto|Deuteragonist":chCranes2,"Paper Cranes Over Kyoto|Supporting":chCranes3,"Iron Bloom Rebellion|Protagonist":chIronBloom1,"Iron Bloom Rebellion|Deuteragonist":chIronBloom2,"Iron Bloom Rebellion|Supporting":chIronBloom3,"My Roommate Is a Ghost|Protagonist":chGhost1,"My Roommate Is a Ghost|Deuteragonist":chGhost2,"My Roommate Is a Ghost|Supporting":chGhost3,"Chronicles of the Ninth Sea|Protagonist":chNinthSea1,"Chronicles of the Ninth Sea|Deuteragonist":chNinthSea2,"Chronicles of the Ninth Sea|Supporting":chNinthSea3,"The Duke's Secret Garden|Protagonist":chDuke1,"The Duke's Secret Garden|Deuteragonist":chDuke2,"The Duke's Secret Garden|Supporting":chDuke3,"Neon Ronin 2099|Protagonist":chRonin1,"Neon Ronin 2099|Deuteragonist":chRonin2,"Neon Ronin 2099|Supporting":chRonin3,"Little Witch's Bakery|Protagonist":chWitch1,"Little Witch's Bakery|Deuteragonist":chWitch2,"Little Witch's Bakery|Supporting":chWitch3,"Throne of Ash and Thorns|Protagonist":chThrone1,"Throne of Ash and Thorns|Deuteragonist":chThrone2,"Throne of Ash and Thorns|Supporting":chThrone3,"Gatekeeper of the Hollow|Protagonist":chGatekeeper1,"Gatekeeper of the Hollow|Deuteragonist":chGatekeeper2,"Gatekeeper of the Hollow|Supporting":chGatekeeper3,"The Pianist Who Forgot|Protagonist":chPianist1,"The Pianist Who Forgot|Deuteragonist":chPianist2,"The Pianist Who Forgot|Supporting":chPianist3,"Cultivation Is Hard, Okay?|Protagonist":chCultivation1,"Cultivation Is Hard, Okay?|Deuteragonist":chCultivation2,"Cultivation Is Hard, Okay?|Supporting":chCultivation3,"Sword Saint's Second Life|Protagonist":chSwordSaint1,"Sword Saint's Second Life|Deuteragonist":chSwordSaint2,"Sword Saint's Second Life|Supporting":chSwordSaint3,"Aurora Library|Protagonist":chAurora1,"Aurora Library|Deuteragonist":chAurora2,"Aurora Library|Supporting":chAurora3,"Mecha Heart Academy|Protagonist":chMecha1,"Mecha Heart Academy|Deuteragonist":chMecha2,"Mecha Heart Academy|Supporting":chMecha3,"The Fox Bride's Promise|Protagonist":chFoxBride1,"The Fox Bride's Promise|Deuteragonist":chFoxBride2,"The Fox Bride's Promise|Supporting":chFoxBride3,"Dungeon Real Estate Agent|Protagonist":chDungeon1,"Dungeon Real Estate Agent|Deuteragonist":chDungeon2,"Dungeon Real Estate Agent|Supporting":chDungeon3};
const charPortrait=(c:any,seriesTitle?:string)=>c?.imageUrl||(seriesTitle?DUMMY_CHARACTERS[seriesTitle+"|"+c?.role]:undefined);
const FIELDS: any = new Proxy({}, { get: () => new Proxy({}, { get: () => ({}) }) });

/* eslint-disable @typescript-eslint/no-explicit-any */
type D = any;
const GENRES = ["Action","Adventure","Comedy","Drama","Fantasy","Historical","Horror","Martial Arts","Music","Mystery","Romance","School","Sci-Fi","Slice of Life","Supernatural","Cyberpunk"];
const TYPES = ["Manga","Manhwa","Manhua","Novel"];
// Content preferences (bottom sheet): type toggles carry a flag chip, format
// splits comics from novels, and the rating toggles only bite inside their
// own mode — Erotica/Pornographic in 18+ mode, Safe/Suggestive in Safe mode.
// The server adult gate stays the authority; these prefs never grant 18+.
const CONTENT_TYPES:[string,string][]=[["Manga","🇯🇵"],["Manhwa","🇰🇷"],["Manhua","🇨🇳"],["OEL","🇺🇸"],["Other","🌍"]];
const CONTENT_RATINGS=["Safe","Suggestive","Erotica","Pornographic"];
const DEMOGRAPHICS=["Shounen","Shoujo","Seinen","Josei","Kodomomuke"];
const CONTENT_PREFS_DEFAULT={types:{Manga:true,Manhwa:true,Manhua:true,OEL:true,Other:true},
 format:{Comics:true,Novels:true},
 rating:{Safe:true,Suggestive:true,Erotica:true,Pornographic:true},excluded:[] as string[]};
const normalizeContentPrefs=(raw:D)=>{
 const boolMap=(keys:string[],src:D,def:D)=>Object.fromEntries(keys.map(k=>[k,typeof src?.[k]==="boolean"?src[k]:def[k]]));
 return{types:boolMap(CONTENT_TYPES.map(([t])=>t),raw?.types,CONTENT_PREFS_DEFAULT.types),
  format:boolMap(["Comics","Novels"],raw?.format,CONTENT_PREFS_DEFAULT.format),
  rating:boolMap(CONTENT_RATINGS,raw?.rating,CONTENT_PREFS_DEFAULT.rating),
  excluded:Array.isArray(raw?.excluded)
   ?[...new Set(raw.excluded.filter((x:D)=>typeof x==="string"&&x.trim()).map((x:string)=>x.trim().slice(0,60)))].slice(0,200)
   :[]};};
// Homepage sections (rails) in built-in order; the reader's saved layout and
// the admin default both normalize against this list.
const HOME_SECTIONS:[string,string][]=[["continue","Continue Reading"],["updatesForYou","Updates For You"],["bookmarks","Your Bookmarks"],["hotUpdates","Hot Updates"],["updated","Recently Updated"],["popular","Popular"],["rising","Rising"],["hotArrivals","Hot Arrivals"],["mostBookmarked","Most Bookmarked"],["recommended","Recommended For You"],["because","Because You Read"],["community","From the Community"],["spotlight","Genre Spotlight"],["listsForYou","Lists For You"],["topLists","Top Lists"],["talked","Most Talked About"],["added","Recently Added"],["rated","Top Rated"],["hotLists","Hot Lists"],["hiddenGems","Hidden Gems"],["newLists","New Lists"],["binge","Binge-Worthy"],["oneSitting","Read in One Sitting"],["polarizing","Most Polarizing"]];
const normalizeHomeLayout=(saved:D,adminDefault:D):{id:string;on:boolean}[]=>{
 const base=HOME_SECTIONS.map(([id])=>({id,on:true}));
 const known=new Set(base.map(x=>x.id));
 const rename:Record<string,string>={trending:"popular",lists:"listsForYou"};
 const src=Array.isArray(saved)?saved.map((x:D)=>({...x,id:rename[x?.id]||x?.id}))
  :Array.isArray(adminDefault)?adminDefault:[];
 const ordered=src.filter((x:D)=>known.has(x?.id)).map((x:D)=>({id:x.id,on:x.on!==false}))
  .filter((x:D,i:number,a:D[])=>a.findIndex(y=>y.id===x.id)===i);
 for(const b of base)if(!ordered.some(x=>x.id===b.id))ordered.push(b);
 return ordered;};
const STATUSES = ["Ongoing","Completed","Hiatus"];
const READ_STATUSES = ["Reading","Plan to Read","Completed","On Hold","Dropped","Favorite"];
// Continue Reading options: display modes + status filter labels. The sheet
// labels map onto library statuses (Planned = Plan to Read, Paused = On
// Hold, Rereading = Completed series being read again); a series in history
// with no library status counts as Reading.
const CONT_DISPLAYS=["Grid","Detail","Poster"];
const CONT_STATUSES=["Reading","Rereading","Planned","Completed","Paused","Dropped"];
const CONT_DEFAULT={display:"Detail",statuses:["Reading","Rereading"]};
// Menu Browse di panel kanan navbar: label + ikon + keterangan singkat yang
// tampil sebagai subjudul halaman hasil. Urutan sesuai pola referensi layout.
const BROWSE_MENU:[string,string,string][]=[
 ["Advanced search","compass","Narrow it down by genre, type, status, tag, year, or chapter count."],
 ["For You","sparkle","Picks tuned to your bookmarks and favorite genres."],
 ["Popular","flame","The most-read series on Suica right now."],
 ["Trending","chart","What readers are flocking to at the moment."],
 ["Rising","trending","Gaining followers faster than anything else."],
 ["Hot updates","flame","Fresh chapters from series people actually read."],
 ["Recently updated","reload","Latest chapter activity, newest first."],
 ["Recently added","clock","Newest series to join the catalog."],
 ["Hot arrivals","rocket","New series that landed with a splash."],
 ["Top rated","star","Highest rated by readers."],
 ["Most bookmarked","bookmark","Saved to the most libraries."],
 ["Most talked about","msg","Series with the busiest comment sections."],
 ["Binge-worthy","timer","Completed series with plenty to marathon."],
 ["Read in one sitting","sofa","Short series you can finish today."],
 ["Hidden gems","gem","Loved by the few who found them."],
 ["Most polarizing","zap","Loved and argued over in equal measure."],
 ["Novels","book","Light novels and web novels only."],
 ["Random","shuffle","A shuffled shelf — roll again for a new mix."]];
const SORTS = ["Most Popular","Trending Now","Highest Rated","Most Followed","Most Viewed","Recently Updated","Recently Added","Oldest Added","Title A–Z","Title Z–A","Most Chapters","Fewest Chapters","Newest Year","Oldest Year","Rating: Low to High","Views: Low to High","Follows: Low to High","Random"];
const typeColor = (t:string)=> t==="Manga"?"var(--accent)":t==="Manhwa"?"#2f7de1":t==="Manhua"?"#e07b2a":"#14919b";
const fmt=(n:number)=> n>=1e6?(n/1e6).toFixed(1)+"M":n>=1e3?(n/1e3).toFixed(1)+"K":String(n??0);
const ago=(d:string|number)=>{const s=(Date.now()-new Date(d).getTime())/1000;if(s<3600)return Math.max(1,Math.floor(s/60))+"m ago";if(s<86400)return Math.floor(s/3600)+"h ago";if(s<86400*30)return Math.floor(s/86400)+"d ago";if(s<86400*365)return Math.floor(s/(86400*30))+"mo ago";return Math.floor(s/(86400*365))+"y ago";};
const level=(exp:number)=>Math.floor(Math.sqrt((exp||0)/100))+1;
const initials=(t:string)=>t.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join("").toUpperCase();
// Nama tampil: profile name bila ada, selain itu username (handle unik).
const dname=(u:D)=>u?.profileName?.trim()||u?.username||"reader";
// Aturan password baru, cerminan server (register/reset/change).
const passwordChecks=(pw:string)=>[
 {label:"At least 8 characters",ok:pw.length>=8},
 {label:"An uppercase letter",ok:/[A-Z]/.test(pw)},
 {label:"A lowercase letter",ok:/[a-z]/.test(pw)},
 {label:"A number",ok:/[0-9]/.test(pw)},
 {label:"A symbol (e.g. ! ? - _)",ok:/[^A-Za-z0-9]/.test(pw)}];
const passwordStrong=(pw:string)=>passwordChecks(pw).every(c=>c.ok);
function PasswordMeter({password}:{password:string}){
 const checks=passwordChecks(password);
 const score=checks.filter(c=>c.ok).length+(password.length>=12?1:0);
 const label=!password?"":score<=2?"Weak":score<=4?"Fair":score===5?"Good":"Strong";
 const color=score<=2?"#f87171":score<=4?"#fbbf24":"#34d399";
 return <div className="mb-4" aria-live="polite">
  <div className="flex items-center gap-2">
   <div className="h-1.5 flex-1 overflow-hidden rounded-full" style={{background:"var(--border)"}} role="progressbar"
    aria-label="Password strength" aria-valuemin={0} aria-valuemax={6} aria-valuenow={password?score:0}>
    <div className="progress-fill h-full rounded-full" style={{transform:`scaleX(${(password?Math.max(8,score/6*100):0)/100})`,background:color}}/></div>
   {label&&<span className="text-xs font-bold" style={{color}}>{label}</span>}
  </div>
  <ul className="mt-2 grid grid-cols-1 gap-0.5 text-xs min-[420px]:grid-cols-2">
   {checks.map(c=><li key={c.label} className="flex items-center gap-1.5" style={{color:c.ok?"#34d399":"var(--dim)"}}>
    <span aria-hidden="true">{c.ok?"✓":"○"}</span>{c.label}</li>)}
  </ul>
 </div>;}
// Site themes: palettes live in theme.css as html[data-theme="..."] variable
// sets; these preview colors mirror them for the picker cards. Classic is
// the default Suica blue on dark gray.
const THEMES:{name:string;bg:string;panel:string;accent:string;line:string}[]=[
 {name:"Classic",bg:"#171717",panel:"#202020",accent:"#2b7de9",line:"#3d3d3d"},
 {name:"Midnight",bg:"#0a0f1e",panel:"#111830",accent:"#6366f1",line:"#26335c"},
 {name:"Void",bg:"#050505",panel:"#0d0d10",accent:"#a78bfa",line:"#26262f"},
 {name:"Graphite",bg:"#141415",panel:"#1d1d1f",accent:"#d1d5db",line:"#3a3a3d"},
 {name:"Plum",bg:"#180f22",panel:"#221631",accent:"#c084fc",line:"#42305e"},
 {name:"Ash",bg:"#1c1917",panel:"#292524",accent:"#d6d3d1",line:"#4a423c"},
 {name:"Jade",bg:"#0a1512",panel:"#10201b",accent:"#34d399",line:"#234239"},
 {name:"Snowfall",bg:"#f2f6fb",panel:"#ffffff",accent:"#0284c7",line:"#dbe7f3"},
 {name:"Gingerbread",bg:"#201511",panel:"#2c1e17",accent:"#f2a65a",line:"#543c2c"}];
const isTheme=(n:D)=>THEMES.some(t=>t.name===n);
let themeAnimTimer:number|undefined;
function applyThemeDom(name:string,animate=false){
 const root=document.documentElement;
 if(animate){root.classList.add("theme-anim");window.clearTimeout(themeAnimTimer);
  themeAnimTimer=window.setTimeout(()=>root.classList.remove("theme-anim"),450);}
 root.dataset.theme=name;
 const meta=document.querySelector('meta[name="theme-color"]');
 const bg=THEMES.find(t=>t.name===name)?.bg;
 if(meta&&bg)meta.setAttribute("content",bg);
}


/* ---- chapter page upload: multi-image + ZIP extraction in the browser ---- */
const fmtBytes=(n:number)=>n>=1048576?(n/1048576).toFixed(1)+" MB":Math.max(1,Math.round(n/1024))+" KB";
/* Group custom emojis: same limits the server enforces. Animated GIF/WebP
   bytes are uploaded untouched (never canvas-compressed to a still). */
const EMOJI_MAX_PER_GROUP=100, EMOJI_MAX_BYTES=2*1024*1024, EMOJI_MAX_DIM=512;
const sanitizeEmojiName=(raw:string)=>String(raw||"").toLowerCase().replace(/\.[a-z0-9]+$/,"")
 .replace(/[^a-z0-9_-]+/g,"_").replace(/^[_-]+|[_-]+$/g,"").slice(0,32).replace(/^[_-]+|[_-]+$/g,"");
/* Upload workflow helpers: chapter/volume numbers from archive or folder
   names like "Series - Chapter 12.5.cbz", "Vol 3 Ch 042.zip", "ep-7". */
const parseChapterMeta=(name:string)=>{
 const base=name.replace(/\.(cbz|zip)$/i,"");
 const vol=base.match(/\b(?:vol(?:ume)?\.?|v)\s*(\d+(?:\.\d+)?)/i);
 const ch=base.match(/\b(?:chapter|chap|ch|episode|ep)\.?\s*#?\s*(\d+(?:\.\d+)?)/i)
  ||base.match(/#\s*(\d+(?:\.\d+)?)/)
  ||base.match(/[-_ ]\s*(\d+(?:\.\d+)?)\s*$/);
 const title=base.replace(/^.*?\b(?:chapter|chap|ch|episode|ep)\.?\s*#?\s*\d+(?:\.\d+)?\s*[-–—:]?\s*/i,"").trim();
 return{number:ch?Number(ch[1]):null,volume:vol?Number(vol[1]):null,
  title:title&&title.toLowerCase()!==base.toLowerCase()&&!/^\d+$/.test(title)?title.slice(0,120):""};};
/* Draft autosave store: queued chapter batches incl. page blobs in
   IndexedDB, keyed by series, so a reload restores the full queue. */
const draftDb=()=>new Promise<IDBDatabase>((resolve,reject)=>{
 const req=indexedDB.open("suica-upload-drafts",1);
 req.onupgradeneeded=()=>{req.result.createObjectStore("batches");};
 req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
async function saveDraftBatches(seriesId:number,batches:D[]){
 try{const db=await draftDb();
  await new Promise<void>((resolve,reject)=>{
   const tx=db.transaction("batches","readwrite");
   tx.objectStore("batches").put(batches.map(b=>({id:b.id,name:b.name,number:b.number,title:b.title,
    volume:b.volume,edition:b.edition,pages:b.pages.map((x:D)=>({id:x.id,name:x.name,blob:x.blob,size:x.size}))})),seriesId);
   tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
  db.close();}catch{/* IndexedDB unavailable: metadata autosave still applies */}}
async function loadDraftBatches(seriesId:number):Promise<D[]>{
 try{const db=await draftDb();
  const rows=await new Promise<D[]>((resolve,reject)=>{
   const req=db.transaction("batches").objectStore("batches").get(seriesId);
   req.onsuccess=()=>resolve(req.result||[]);req.onerror=()=>reject(req.error);});
  db.close();
  return rows.map((b:D)=>({...b,expanded:false,
   pages:(b.pages||[]).map((x:D)=>({...x,url:URL.createObjectURL(x.blob),status:"ready"}))}));
 }catch{return[];}}
async function clearDraftBatches(seriesId:number){
 try{const db=await draftDb();
  await new Promise<void>((resolve,reject)=>{
   const tx=db.transaction("batches","readwrite");
   tx.objectStore("batches").delete(seriesId);
   tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
  db.close();}catch{/* noop */}}
/* Offline library (Premium): metadata + novel text in IndexedDB, page
   images in Cache Storage. Download itself is authorized by the server
   (act offlineDownload) before anything is stored here. */
const offlineDb=()=>new Promise<IDBDatabase>((resolve,reject)=>{
 const req=indexedDB.open("suica-offline",1);
 req.onupgradeneeded=()=>{req.result.createObjectStore("chapters",{keyPath:"chapterId"});};
 req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
async function saveOfflineChapter(entry:D){
 const db=await offlineDb();
 await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction("chapters","readwrite");
  tx.objectStore("chapters").put(entry);
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
 db.close();
 if("caches" in window&&(entry.pageUrls||[]).length){
  try{const cache=await caches.open("suica-offline-pages");
   await Promise.all(entry.pageUrls.map(async(url:string)=>{
    try{const res=await fetch(url);if(res.ok)await cache.put(url,res);}catch{/* page stays remote-only */}}));
  }catch{/* Cache Storage unavailable: metadata/text still saved */}}}
async function loadOfflineChapters():Promise<D[]>{
 try{const db=await offlineDb();
  const rows=await new Promise<D[]>((resolve,reject)=>{
   const req=db.transaction("chapters").objectStore("chapters").getAll();
   req.onsuccess=()=>resolve(req.result||[]);req.onerror=()=>reject(req.error);});
  db.close();
  return rows.sort((a,b)=>String(b.downloadedAt).localeCompare(String(a.downloadedAt)));
 }catch{return[];}}
async function deleteOfflineChapter(chapterId:number,pageUrls:string[]=[]){
 try{const db=await offlineDb();
  await new Promise<void>((resolve,reject)=>{
   const tx=db.transaction("chapters","readwrite");
   tx.objectStore("chapters").delete(chapterId);
   tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
  db.close();}catch{/* noop */}
 if("caches" in window){try{const cache=await caches.open("suica-offline-pages");
  await Promise.all(pageUrls.map(url=>cache.delete(url).catch(()=>false)));}catch{/* noop */}}}
const PREMIUM_NOVEL_THEMES=["Velvet","Ocean","Forest","Rose"];
const PREMIUM_NOVEL_FONTS=["Elegant","Book","Humanist"];
const EDITIONS=["Standard","Color","Volume","Uncensored"];
const REQUEST_STATUSES=["Open","Looking into it","Queued","Added","Can't add","Duplicate"];
const UPLOAD_STATUS_LABEL:Record<string,string>={draft:"Draft",ready:"Ready to publish",review:"In admin review",
 scheduled:"Scheduled",published:"Published",rejected:"Not approved"};
const PATHS:Record<string,string>={menu:"M4 6h16M4 12h16M4 18h16",search:"M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm10 17-4.3-4.3",bell:"M18 9a6 6 0 1 0-12 0c0 6-2 7-2 7h16s-2-1-2-7ZM10 20a2 2 0 0 0 4 0",bookmark:"M6 3h12v18l-6-4-6 4z",compass:"M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm3.5-12.5-2 5-5 2 2-5z",x:"M6 6l12 12M18 6L6 18",chev:"m9 6 6 6-6 6",star:"m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6L12 16.7 6.6 19.6l1.1-6L3.2 9.4l6.1-.8z",heart:"M12 20.5S4 15.5 4 9.8A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8 2.8c0 5.7-8 10.7-8 10.7Z",eye:"M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",list:"M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",users:"M16 19a4 4 0 0 0-8 0M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z",trophy:"M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4",upload:"M12 16V4m0 0 4 4m-4-4L8 8M4 20h16",settings:"M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7-3a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14.2 3h-4l-.4 2.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 0 0 5.4 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2l.4 2.7h4l.4-2.7a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2Z",msg:"M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5Z",home:"m3 11 9-8 9 8M5 10v10h14V10",clock:"M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3 2",flame:"M12 22c4 0 7-2.7 7-6.5 0-3-2-5.5-3.5-7C14 6.7 13 5 13 2c-3 2-5 4.5-5 7-1-.5-1.7-1.3-2.2-2.5C5.3 8 5 10 5 12.5 5 18 8 22 12 22Z",crown:"m3 8 4 4 5-6 5 6 4-4v9H3z",book:"M4 19V5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2Zm0 0a2 2 0 0 0 2 2h14",play:"M6 4l14 8-14 8z",check:"m4 12 5 5L20 6",plus:"M12 5v14M5 12h14",filter:"M4 5h16l-6 7v5l-4 2v-7z",shield:"M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z",gift:"M4 11h16v9H4zM12 11v9M4 7h16v4H4zM12 7a3 3 0 1 1 3-3c0 2-3 3-3 3Zm0 0a3 3 0 1 0-3-3c0 2 3 3 3 3Z",code:"m8 8-4 4 4 4M16 8l4 4-4 4M13 4l-2 16",link:"M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.5-1.5",mail:"M3 6h18v12H3zM3 7l9 6 9-6",download:"M12 4v11m0 0 4-4m-4 4-4-4M4 20h16",headphones:"M4 15v-2a8 8 0 0 1 16 0v2M4 15h3v5H5a1 1 0 0 1-1-1zM20 15h-3v5h2a1 1 0 0 0 1-1z",pause:"M8 5v14M16 5v14",ban:"M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-6.5-6.5 13-13",image:"M4 5h16v14H4zM4 16l5-5 3 3 3-3 5 5M9 9h.01",quote:"M7 7h4v4c0 3-2 5-4 6M15 7h4v4c0 3-2 5-4 6",sparkle:"M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.9 2.6L22.5 18.5l-2.6.9L19 22l-.9-2.6-2.6-.9 2.6-.9z",zap:"M13 2 4 14h6l-1 8 9-12h-6z",moon:"M20 14A8 8 0 1 1 10 4a6.5 6.5 0 0 0 10 10Z",lock:"M6 11h12v10H6zM9 11V8a3 3 0 0 1 6 0v3",check2:"m4 12 5 5L20 6",thumb:"M7 11v9H4v-9h3Zm0 0 4.2-7.2c1.6 0 2.8 1.2 2.8 2.8L13.4 11H20a2 2 0 0 1 2 2.4l-1.2 5A2 2 0 0 1 18.8 20H7",thumbDown:"M7 13V4H4v9h3Zm0 0 4.2 7.2c1.6 0 2.8-1.2 2.8-2.8L13.4 13H20a2 2 0 0 0 2-2.4l-1.2-5A2 2 0 0 0 18.8 4H7",share:"M13 5.5 20 12l-7 6.5V15c-5 0-8 1.5-10 4.5C3.5 13 6.5 9 13 8.5z",fork:"M6 3v6a3 3 0 0 0 3 3h6a3 3 0 0 1 3 3v6M6 3a2 2 0 1 0 0 .01M18 3v6M18 3a2 2 0 1 0 0 .01M18 21a2 2 0 1 0 0 .01",sliders:"M5 7h9M18 7h1M5 17h3M12 17h7M16 4v6M10 14v6",crop:"M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14",reload:"M20 12a8 8 0 1 1-2.3-5.6M20 3v4h-4",maximize:"M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5",battery:"M2 8h16v8H2zM20 11v2M5 11v2M9 11v2",gauge:"M5 19a9 9 0 1 1 14 0M12 14l4-4",contrast:"M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-18v18a9 9 0 0 0 0-18Z",hash:"M9 3 7 21M17 3l-2 18M4 8h17M3 16h17",tap:"M9 11V5a2 2 0 1 1 4 0v6l4 1c1 .3 1.6 1.2 1.4 2.3l-.7 4A3 3 0 0 1 14.7 21H11a5 5 0 0 1-4-2.2L4.6 15c-.5-.8-.2-1.8.6-2.2.7-.4 1.6-.1 2 .6L9 15",vibrate:"M8 4h8v16H8zM4 8v8M20 8v8",scrollbar:"M17 3v18M17 7h.01M17 17h.01M7 5h6M7 10h6M7 15h6",copy:"M9 9h11v11H9zM5 15H4V4h11v1",squareCheck:"M5 4h14v16H5zM9 12l2 2 4-4",palette:"M12 21a9 9 0 1 1 9-9c0 2-1.6 3-3.5 3H15a2.5 2.5 0 0 0-1.8 4c.4.5.3 2-1.2 2ZM7.5 10h.01M12 7h.01M16.5 10h.01",idcard:"M3 5h18v14H3zM8 10a2 2 0 1 0 0 .01M5.5 16c.7-1.4 4.3-1.4 5 0M14 9h4M14 13h4",history:"M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 8v4l3 2",user:"M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 10a7 7 0 0 1 14 0",android:"M7 10h10v7a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2zM7 10l-1.5-3M17 10l1.5-3M9.5 13h.01M14.5 13h.01M5 12v4M19 12v4",pencil:"M17 3a2.8 2.8 0 1 1 4 4L8 20l-5 1 1-5z",note:"M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6",trash:"M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",calendar:"M5 5h14v16H5zM5 10h14M8 3v4M16 3v4",chart:"M4 20V10M10 20V4M16 20v-8M22 20H2",globe:"M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3Z",phone:"M7 2h10v20H7zM11 18h2",key:"M14 10a4 4 0 1 0 4 4c.7 0 1.3-.2 1.9-.5L22 15v-3h-3v-3h-3l-1.4 1.4c-.3-.1-.6-.1-1-.1A4 4 0 0 0 14 10Zm-4 0h.01",grip:"M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01",pin:"M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10Zm0-8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",logout:"M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",dots:"M12 5h.01M12 12h.01M12 19h.01",grid:"M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",rows:"M4 6h16M4 12h16M4 18h16",arrowUp:"M12 19V5m0 0-6 6m6-6 6 6",info:"M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v6M12 7h.01",camera:"M4 8h3l2-3h6l2 3h3v11H4zM12 16a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z",cloud:"M7 18.5a4.5 4.5 0 1 1 .6-8.96A6 6 0 0 1 19.3 11 3.6 3.6 0 0 1 18 18.5H7Zm5-7.5v6m0-6-2.2 2.2M12 11l2.2 2.2",tag:"M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9zM7.5 7.5h.01",send:"M22 2 11 13M22 2l-7 20-4-9-9-4z",thumbtack:"M9 4h6l-1 7 3 3H7l3-3zM12 14v7",arrowDown:"M12 5v14m0 0 6-6m-6 6-6-6",smile:"M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8.5 14.5c1 1.2 2.2 1.8 3.5 1.8s2.5-.6 3.5-1.8M9 9.5h.01M15 9.5h.01",paperclip:"m21 12.5-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8L13 5a3.7 3.7 0 0 1 5.2 5.2l-8.2 8.2a1.85 1.85 0 0 1-2.6-2.6L14 9.2",megaphone:"m3 11 14-5v12L3 13zM7 13v5a2 2 0 0 0 4 0v-3.5",discord:"M5 6c4-1.5 10-1.5 14 0l1.5 10c-2 1.5-4 2.3-6 2.7l-1-2c1.5-.4 2.6-1 3.5-1.7-3 1.4-7 1.4-10 0 .9.7 2 1.3 3.5 1.7l-1 2c-2-.4-4-1.2-6-2.7zM8.5 14h.01M15.5 14h.01",trending:"M3 17l6-6 4 4 8-8M15 7h6v6",rocket:"M12 15c5-3 7-8 7-12-4 0-9 2-12 7l-3 7 7-3zM9 12l-4-1 2.5-2.5M12 15l1 4 2.5-2.5M14.5 9.5h.01",coffee:"M4 10h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 11h1.5a3 3 0 0 1 0 6H16M7.5 3v3M11.5 3v3",gem:"M7 3h10l4 6-9 12L3 9zM3 9h18M12 21 8.5 9 12 3l3.5 6z",timer:"M10 2h4M12 6v3l2.5 2.5M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z",sofa:"M5 11V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3M3 13a2 2 0 0 1 4 0v1h10v-1a2 2 0 0 1 4 0v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM5 18v2M19 18v2",shuffle:"M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5",help:"M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-1.5-12.5a1.8 1.8 0 1 1 2.6 1.6c-.7.3-1.1.8-1.1 1.9M12 17h.01"};
function Icon({n,size=20}:{n:string;size?:number}){return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[n]||PATHS.book}/></svg>;}
/* Official provider logos, redrawn as inline SVG in each service's own
   shape and brand colors (Discord Clyde on blurple, AniList blue A on
   navy, Comick unicorn, MyAnimeList MAL, MangaBaka mascot, Toraka
   four-square gradient mark, X, GitHub, Kitsu, website globe). */
function ProviderLogo({provider,size=20}:{provider:string;size?:number}){
 const common={width:size,height:size,viewBox:"0 0 24 24","aria-hidden":true,className:"shrink-0"} as const;
 switch(provider){
  case "discord":return <svg {...common}><rect width="24" height="24" rx="5.5" fill="#5865F2"/>
   <path fill="#fff" d="M5.6 6.8c2-.9 4.2-1.3 6.4-1.3s4.4.4 6.4 1.3c1.2 2.2 1.9 4.8 2 7.4-1.6 1.2-3.2 2-4.8 2.5l-.9-1.5c.8-.3 1.5-.7 2.2-1.2-2.9 1.3-6.9 1.3-9.8 0 .7.5 1.4.9 2.2 1.2l-.9 1.5c-1.6-.5-3.2-1.3-4.8-2.5.1-2.6.8-5.2 2-7.4Z"/>
   <ellipse cx="9.3" cy="11.9" rx="1.05" ry="1.3" fill="#5865F2"/><ellipse cx="14.7" cy="11.9" rx="1.05" ry="1.3" fill="#5865F2"/></svg>;
  case "anilist":return <svg {...common}><rect width="24" height="24" rx="5.5" fill="#0b1622"/>
   <path fill="#02a9ff" fillRule="evenodd" d="M12 4.2 19.8 19.5h-4.3l-1.25-2.7H9.75L8.5 19.5H4.2Zm0 5.9 1.7 3.9H10.3Z"/></svg>;
  case "myanimelist":return <svg {...common}><rect width="24" height="24" rx="5.5" fill="#2e51a2"/>
   <text x="12" y="15.6" textAnchor="middle" fontFamily="Arial,Helvetica,sans-serif" fontSize="7.6" fontWeight="800" letterSpacing=".4" fill="#fff">MAL</text></svg>;
  case "comick":return <svg {...common}><rect width="24" height="24" rx="5.5" fill="#16233f"/>
   <polygon points="8.6,6 5.9,1.7 11,4.1" fill="#f472b6"/><polygon points="8.9,6.1 7.4,3.4 10.6,4.6" fill="#facc15"/>
   <path fill="#dc2626" d="M13.8 7.6c3 .8 5.2 3.6 5.8 7.4l.6 5.9h-6.4l-1.2-9.4Z"/>
   <path fill="#fff7e8" d="M9.2 20.4c-2.6 0-4.2-1.7-4.4-4L4 12.2c-.1-1.6.8-2.7 2.3-3.3l3.2-3.2C11 4.1 13.6 3.9 15.7 5.1c2.4 1.4 3.6 4.1 3.5 7.2l-.2 8.1h-4.4l.1-5.3c-1.3.9-2.8 1.3-4.3 1.3Z"/>
   <path fill="#38bdf8" d="M15.7 5.1c2.4 1.4 3.6 4.1 3.5 7.2l-.2 8.1h-2.7c.8-4.6.5-9.3-1.8-13.4.3-.7.7-1.3 1.2-1.9Z"/>
   <circle cx="18.6" cy="17.6" r="1.9" fill="#facc15"/><path fill="#dc2626" d="m18.6 16.3.42 1.25 1.32.02-1.06.8.39 1.26-1.07-.77-1.07.77.39-1.26-1.06-.8 1.32-.02Z"/>
   <circle cx="9.6" cy="11.2" r=".85" fill="#16233f"/><circle cx="7.4" cy="13.9" r="1.15" fill="#f9a8d4" opacity=".85"/>
   <circle cx="5.9" cy="14.6" r=".5" fill="#16233f"/></svg>;
  case "mangabaka":return <svg {...common}><rect width="24" height="24" rx="5.5" fill="#dff3e6"/>
   <polygon points="4.2,9.5 4.8,3.2 9.2,6.2" fill="#17473e"/><polygon points="19.8,9.5 19.2,3.2 14.8,6.2" fill="#17473e"/>
   <rect x="3.6" y="5" width="16.8" height="16" rx="6" fill="#17473e"/>
   <ellipse cx="12" cy="13.8" rx="5.3" ry="5.1" fill="#f7dbc6"/>
   <path fill="#17473e" d="M6.7 12.6c-.2-3.4 2.2-5.6 5.3-5.6s5.5 2.2 5.3 5.6c-1.2-1.5-2.3-2.2-3.4-2.5.4.8.5 1.5.4 2.2-.7-1-1.5-1.6-2.3-1.8-.8.2-1.6.8-2.3 1.8-.1-.7 0-1.4.4-2.2-1.1.3-2.2 1-3.4 2.5Z"/>
   <ellipse cx="9.8" cy="14.2" rx=".95" ry="1.25" fill="#86a832"/><ellipse cx="14.2" cy="14.2" rx=".95" ry="1.25" fill="#86a832"/>
   <circle cx="9.8" cy="14.4" r=".42" fill="#1c2b12"/><circle cx="14.2" cy="14.4" r=".42" fill="#1c2b12"/>
   <circle cx="8.3" cy="16.3" r="1" fill="#f9a8d4" opacity=".7"/><circle cx="15.7" cy="16.3" r="1" fill="#f9a8d4" opacity=".7"/>
   <path d="M11.3 16.9c.4.35 1 .35 1.4 0" stroke="#b0715a" strokeWidth=".7" fill="none" strokeLinecap="round"/></svg>;
  case "toraka":return <svg {...common}><defs>
    <linearGradient id="toraka-tr" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#5ec8a8"/><stop offset=".55" stopColor="#a3d635"/><stop offset="1" stopColor="#fde047"/></linearGradient>
    <linearGradient id="toraka-bl" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#22d3ee"/><stop offset="1" stopColor="#1d6fe0"/></linearGradient></defs>
   <rect x="2.4" y="2.4" width="8.7" height="8.7" rx="3" fill="#1e88e5"/>
   <rect x="12.9" y="2.4" width="8.7" height="8.7" rx="3" fill="url(#toraka-tr)"/>
   <rect x="2.4" y="12.9" width="8.7" height="8.7" rx="3" fill="url(#toraka-bl)"/>
   <rect x="12.9" y="12.9" width="8.7" height="8.7" rx="3" fill="#2563eb"/>
   <path d="M10.7 13.3 13.3 10.7" stroke="#6fd3a7" strokeWidth="1.7" strokeLinecap="round"/></svg>;
  case "twitter":return <svg {...common}><rect width="24" height="24" rx="5.5" fill="#000"/>
   <path fill="#fff" d="M4.2 4h3.4l4 5.6L16.4 4h2.5l-6.1 7.1L19.3 20h-3.4l-4.3-6.1L6.4 20H3.9l6.6-7.6Z"/></svg>;
  case "github":return <svg {...common}><rect width="24" height="24" rx="5.5" fill="#181717"/>
   <path fill="#fff" d="M12 3.4c-4.8 0-8.6 3.9-8.6 8.6 0 3.8 2.4 7 5.8 8.1.4.1.6-.2.6-.4v-1.5c-2.4.5-2.9-1.1-2.9-1.1-.4-1-1-1.3-1-1.3-.8-.5.1-.5.1-.5.8.1 1.3.9 1.3.9.7 1.3 2 1 2.5.7.1-.6.3-1 .5-1.2-1.9-.2-3.9-.9-3.9-4.2 0-.9.3-1.7.9-2.3-.1-.2-.4-1.1.1-2.3 0 0 .7-.2 2.4.9a8.3 8.3 0 0 1 4.4 0c1.7-1.1 2.4-.9 2.4-.9.5 1.2.2 2.1.1 2.3.5.6.8 1.4.8 2.3 0 3.3-2 4-3.9 4.2.3.3.6.8.6 1.7v2.5c0 .2.1.5.6.4a8.6 8.6 0 0 0 5.7-8.1c0-4.7-3.8-8.6-8.5-8.6Z"/></svg>;
  case "kitsu":return <svg {...common}><rect width="24" height="24" rx="5.5" fill="#fd755c"/>
   <path fill="#fff" d="M5 3.8 8.8 6h6.4L19 3.8l-.9 8.4c-.6 4.1-3.1 7.2-6.1 8.3-3-1.1-5.5-4.2-6.1-8.3Z"/>
   <circle cx="9.2" cy="11.4" r="1" fill="#fd755c"/><circle cx="14.8" cy="11.4" r="1" fill="#fd755c"/>
   <path fill="#fd755c" d="M10.6 15.2h2.8l-1.4 1.8Z"/></svg>;
  default:return <svg {...common}><rect width="24" height="24" rx="5.5" fill="#14919b"/>
   <g fill="none" stroke="#fff" strokeWidth="1.5"><circle cx="12" cy="12" r="6.5"/><path d="M5.5 12h13M12 5.5c1.9 2 2.9 4.2 2.9 6.5s-1 4.5-2.9 6.5c-1.9-2-2.9-4.2-2.9-6.5s1-4.5 2.9-6.5Z"/></g></svg>;
 }
}

/* ---- custom form controls (CSS/JS, no native select/checkbox/range) ----
   Select/Checkbox/Slider accept the same props the native elements used
   (value, onChange with e.target.value / e.target.checked, <option>
   children) so every call site keeps working, but render fully custom
   themed UI: a listbox dropdown, an animated checkbox, and a draggable
   slider with keyboard support. */
const nodeText=(n:ReactNode):string=>{
 if(n===null||n===undefined||typeof n==="boolean")return "";
 if(typeof n==="string"||typeof n==="number")return String(n);
 if(Array.isArray(n))return n.map(nodeText).join("");
 if(isValidElement(n))return nodeText((n.props as D).children);
 return "";};
type SelectProps={id?:string;className?:string;style?:CSSProperties;value?:string|number;defaultValue?:string|number;
 disabled?:boolean;required?:boolean;onChange?:(e:{target:{value:string}})=>void;children?:ReactNode;"aria-label"?:string};
function Select({id,className="",style,value,defaultValue,disabled,required,onChange,children,"aria-label":ariaLabel}:SelectProps){
 const options:{value:string;label:string}[]=[];
 Children.forEach(children,(child:D)=>{
  if(!isValidElement(child))return;
  const props=child.props as D;
  const label=nodeText(props.children).trim();
  options.push({value:String(props.value??label),label});});
 const [inner,setInner]=useState(String(defaultValue??options[0]?.value??""));
 const current=String(value??inner);
 const selected=options.find(o=>o.value===current);
 const [open,setOpen]=useState(false);
 const [hi,setHi]=useState(0);
 // Geseran panel supaya tidak keluar tepi layar (tombol di kanan,
 // mis. pemilih rating, panelnya bisa melewati tepi kanan HP).
 const [panelShift,setPanelShift]=useState(0);
 const wrapRef=useRef<HTMLSpanElement|null>(null);
 const btnRef=useRef<HTMLButtonElement|null>(null);
 const listRef=useRef<HTMLSpanElement|null>(null);
 const selIdx=Math.max(0,options.findIndex(o=>o.value===current));
 useEffect(()=>{
  if(!open)return;
  setHi(selIdx);
  const onDoc=(e:PointerEvent)=>{if(wrapRef.current&&!wrapRef.current.contains(e.target as Node))setOpen(false);};
  const onKey=(e:KeyboardEvent)=>{if(e.key==="Escape"){setOpen(false);btnRef.current?.focus();}};
  document.addEventListener("pointerdown",onDoc);
  document.addEventListener("keydown",onKey);
  return()=>{document.removeEventListener("pointerdown",onDoc);document.removeEventListener("keydown",onKey);};
 },[open]); // eslint-disable-line
 useEffect(()=>{
  if(!open)return;
  const el=listRef.current?.children[hi] as HTMLElement|undefined;
  el?.scrollIntoView({block:"nearest"});
 },[hi,open]);
 // Setelah panel tampil, ukur posisinya dan geser masuk bila melewati
 // tepi kiri/kanan viewport (margin aman 8px).
 useEffect(()=>{
  if(!open){setPanelShift(0);return;}
  const panel=listRef.current;if(!panel)return;
  const r=panel.getBoundingClientRect();
  const shift=r.right>window.innerWidth-8?window.innerWidth-8-r.right
   :r.left<8?8-r.left:0;
  if(shift)setPanelShift(shift);
 },[open]);
 const choose=(o:{value:string;label:string})=>{
  setInner(o.value);setOpen(false);
  onChange?.({target:{value:o.value}});
  btnRef.current?.focus();};
 const onKeyDown=(e:D)=>{
  if(disabled)return;
  if(e.key==="ArrowDown"||e.key==="ArrowUp"){
   e.preventDefault();
   if(!open){setOpen(true);setHi(selIdx);}
   else setHi(h=>(h+(e.key==="ArrowDown"?1:-1)+options.length)%Math.max(1,options.length));
  }else if(e.key==="Home"&&open){e.preventDefault();setHi(0);}
  else if(e.key==="End"&&open){e.preventDefault();setHi(options.length-1);}
  else if((e.key==="Enter"||e.key===" ")&&open){
   e.preventDefault();
   const o=options[hi];if(o)choose(o);
  }else if(e.key==="Tab")setOpen(false);};
 const wrapCls=/!w-auto|!w-\[/.test(className)?"relative inline-block max-w-full align-middle"
  :/sm:w-/.test(className)?"relative block w-full shrink-0 sm:w-auto"
  :className.includes("inp")?"relative block w-full"
  :"relative inline-block max-w-full align-middle";
 return <span ref={wrapRef} className={wrapCls}>
  <button ref={btnRef} type="button" id={id} disabled={disabled} aria-label={ariaLabel}
   aria-haspopup="listbox" aria-expanded={open} aria-required={required||undefined}
   className={`custom-select-btn ${className}`} style={style}
   onClick={()=>{if(!disabled)setOpen(o=>!o);}} onKeyDown={onKeyDown}>
   <span className="min-w-0 flex-1 truncate text-left">{selected?selected.label:current}</span>
   <span className={`custom-select-chev ${open?"open":""}`} aria-hidden="true">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>
   </span>
  </button>
  {open&&<span ref={listRef} role="listbox" aria-label={ariaLabel} className="custom-select-panel"
   style={panelShift?{transform:`translateX(${panelShift}px)`}:undefined}>
   {options.map((o,i)=><button key={o.value+"|"+i} type="button" role="option" aria-selected={o.value===current}
     tabIndex={-1}
     className={`custom-select-opt ${o.value===current?"on":""} ${i===hi?"hi":""}`}
     onMouseEnter={()=>setHi(i)} onClick={()=>choose(o)}>
     <span className="min-w-0 flex-1 truncate text-left">{o.label}</span>
     {o.value===current&&<span className="shrink-0" aria-hidden="true"><Icon n="check" size={15}/></span>}
    </button>)}
  </span>}
 </span>;
}
type CheckboxProps={className?:string;checked?:boolean;disabled?:boolean;
 onChange?:(e:{target:{checked:boolean}})=>void;"aria-label"?:string};
function Checkbox({className="",checked,disabled,onChange,"aria-label":ariaLabel}:CheckboxProps){
 const on=!!checked;
 return <button type="button" role="checkbox" aria-checked={on} aria-label={ariaLabel} disabled={disabled}
  className={`custom-check ${on?"on":""} ${className}`}
  onClick={()=>{if(!disabled)onChange?.({target:{checked:!on}});}}>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4.5 12.5 5 5L19.5 7"/></svg>
 </button>;
}
type SliderProps={className?:string;min?:number;max?:number;step?:number;value?:number;
 onChange?:(e:{target:{value:string}})=>void;"aria-label"?:string};
function Slider({className="",min=0,max=100,step=1,value,onChange,"aria-label":ariaLabel}:SliderProps){
 const lo=Number(min),hiV=Number(max),st=Number(step)||1;
 const val=Math.min(hiV,Math.max(lo,Number(value)??lo));
 const pct=hiV>lo?((val-lo)/(hiV-lo))*100:0;
 const trackRef=useRef<HTMLDivElement|null>(null);
 const decimals=(String(st).split(".")[1]||"").length;
 const emit=(raw:number)=>{
  const snapped=Math.min(hiV,Math.max(lo,Math.round((raw-lo)/st)*st+lo));
  const fixed=Number(snapped.toFixed(decimals));
  if(fixed!==val)onChange?.({target:{value:String(fixed)}});};
 const fromPointer=(clientX:number)=>{
  const el=trackRef.current;if(!el)return;
  const r=el.getBoundingClientRect();
  const ratio=r.width?Math.min(1,Math.max(0,(clientX-r.left)/r.width)):0;
  emit(lo+ratio*(hiV-lo));};
 return <div ref={trackRef} role="slider" tabIndex={0} aria-label={ariaLabel}
  aria-valuemin={lo} aria-valuemax={hiV} aria-valuenow={val} aria-valuetext={String(val)}
  className={`custom-slider ${className}`}
  onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);fromPointer(e.clientX);}}
  onPointerMove={e=>{if(e.buttons&1)fromPointer(e.clientX);}}
  onKeyDown={e=>{
   const big=st*10;
   if(e.key==="ArrowRight"||e.key==="ArrowUp"){e.preventDefault();emit(val+st);}
   else if(e.key==="ArrowLeft"||e.key==="ArrowDown"){e.preventDefault();emit(val-st);}
   else if(e.key==="PageUp"){e.preventDefault();emit(val+big);}
   else if(e.key==="PageDown"){e.preventDefault();emit(val-big);}
   else if(e.key==="Home"){e.preventDefault();emit(lo);}
   else if(e.key==="End"){e.preventDefault();emit(hiV);}}}>
  <span className="custom-slider-fill" style={{width:pct+"%"}} aria-hidden="true"/>
  <span className="custom-slider-thumb" style={{left:pct+"%"}} aria-hidden="true"/>
 </div>;
}

const reducedMotion=()=>typeof window!=="undefined"
 &&window.matchMedia("(prefers-reduced-motion: reduce)").matches;
function Cover({s,small}:{s:D;small?:boolean}){
 const h=s?.hue??212;
 const src=coverSrc(s);
 if(src)return <div className="cover relative w-full overflow-hidden rounded-lg shrink-0" style={{aspectRatio:"2/3",background:"var(--surface-alt)"}} role="img" aria-label={`Cover of ${s?.title}`}>
  <img src={src} srcSet={coverSrcSet(src)} sizes={small?"(max-width:640px) 128px, 150px":"(max-width:640px) 45vw, 320px"} alt="" width={400} height={600} loading="lazy" decoding="async" fetchPriority={small?"low":undefined} className="cover-art absolute inset-0 h-full w-full object-cover"
   ref={el=>{if(el?.complete&&el.naturalWidth)el.classList.add("img-in");}}
   onLoad={e=>e.currentTarget.classList.add("img-in")}
   onError={e=>e.currentTarget.classList.add("img-in")}/>
  {!small&&<><div className="absolute inset-x-0 bottom-0 p-2.5" style={{background:"linear-gradient(transparent,rgba(0,0,0,.82))"}}>
   <div className="text-[13px] font-bold leading-tight text-white line-clamp-3 break-words">{s?.title}</div>
   <div className="text-[10px] text-white/70 mt-0.5 truncate">{s?.author}</div></div>
  <span className="absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold text-white" style={{background:typeColor(s?.type)}}>{s?.type}</span></>}
  {small&&<span className="absolute inset-x-0 bottom-0 h-1" style={{background:typeColor(s?.type)}}/>}
  {s?.adult===1&&<span className={`absolute top-1.5 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white ${small?"left-1.5":"right-1.5"}`}>18+</span>}
  {s?.approved===0&&<span className="absolute bottom-1.5 left-1.5 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-black">Pending</span>}
 </div>;
 if(small)return <div className="cover relative flex w-full items-center justify-center overflow-hidden rounded-lg shrink-0" style={{aspectRatio:"2/3",background:`linear-gradient(160deg,hsl(${h} 65% 42%),hsl(${(h+70)%360} 70% 18%) 70%)`}} role="img" aria-label={`Cover of ${s?.title}`}>
  <div className="cover-art absolute rounded-full opacity-30" style={{width:"90%",height:"55%",right:"-30%",top:"-12%",background:`radial-gradient(circle,hsl(${(h+40)%360} 90% 75%),transparent 70%)`}}/>
  <span className="relative font-black tracking-wide text-white drop-shadow" style={{fontSize:"clamp(11px,32%,20px)"}}>{initials(s?.title||"?")}</span>
  <span className="absolute inset-x-0 bottom-0 h-1" style={{background:typeColor(s?.type)}}/>
  {s?.adult===1&&<span className="absolute left-0.5 top-0.5 rounded bg-red-600 px-1 text-[8px] font-bold leading-4 text-white">18+</span>}
 </div>;
 return <div className="cover relative w-full overflow-hidden rounded-lg shrink-0" style={{aspectRatio:"2/3",background:`linear-gradient(160deg,hsl(${h} 65% 42%),hsl(${(h+70)%360} 70% 18%) 70%)`}} role="img" aria-label={`Cover of ${s?.title}`}>
  <div className="cover-art absolute rounded-full opacity-30" style={{width:"85%",height:"55%",right:"-30%",top:"-12%",background:`radial-gradient(circle,hsl(${(h+40)%360} 90% 75%),transparent 70%)`}}/>
  <div className="cover-art absolute rounded-full border border-white/25" style={{width:"70%",aspectRatio:"1",left:"-25%",bottom:"18%"}}/>
  <div className="absolute inset-x-0 bottom-0 p-2.5" style={{background:"linear-gradient(transparent,rgba(0,0,0,.82))"}}>
   <div className="text-[13px] font-bold leading-tight text-white line-clamp-3 break-words">{s?.title}</div>
   <div className="text-[10px] text-white/70 mt-0.5 truncate">{s?.author}</div>
  </div>
  <span className="absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold text-white" style={{background:typeColor(s?.type)}}>{s?.type}</span>
  {s?.adult===1&&<span className="absolute right-1.5 top-1.5 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">18+</span>}
  {s?.approved===0&&<span className="absolute bottom-1.5 left-1.5 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-black">Pending approval</span>}
 </div>;
}
function Avatar({u,size=36,img}:{u:D;size?:number;img?:string}){
 // Uploaded avatar wins; then an explicit image (character portrait / source
 // emblem); then the seeded dummy portrait for that username.
 const rawSrc=u?.avatarUrl||img||(u?.username?DUMMY_AVATARS[u.username]:undefined);
 // Aset bundle path-nya relatif ("./x.jpg"); di route dalam (/user/...)
 // itu pecah, jadi normalisasi ke root (dist memang diserve dari root).
 const src=rawSrc?.startsWith("./")?rawSrc.slice(1):rawSrc;
 if(src)return <img src={src} alt={`${dname(u)} avatar`} width={size} height={size} loading="lazy" decoding="async" className="rounded-full object-cover shrink-0" style={{width:size,height:size}}/>;
 return <span className="inline-flex items-center justify-center rounded-full font-bold text-white shrink-0" style={{width:size,height:size,fontSize:size*0.38,background:`linear-gradient(135deg,hsl(${u?.hue??212} 70% 50%),hsl(${((u?.hue??212)+60)%360} 70% 32%))`}}>{initials(dname(u))}</span>;}
function GroupIcon({g,size=56,round=false}:{g:D;size?:number;round?:boolean}){
 const art=groupArt(g);
 if(art?.icon)return <img src={art.icon} alt="" aria-hidden="true" width={size} height={size} loading="lazy" decoding="async"
  className={`shrink-0 object-cover shadow-lg ${round?"rounded-full":"rounded-xl"}`}
  style={{width:size,height:size,border:size>=28?"2px solid var(--surface)":"none"}}/>;
 return <span className={`flex shrink-0 items-center justify-center font-black text-white shadow-lg ${round?"rounded-full":"rounded-xl"}`}
  style={{width:size,height:size,fontSize:size*0.34,background:`linear-gradient(140deg,hsl(${g?.hue??212} 70% 46%),hsl(${((g?.hue??212)+60)%360} 72% 28%))`,border:size>=28?"2px solid var(--surface)":"none"}} aria-hidden="true">{initials(g?.name||"?")}</span>;}


function Segmented({options,value,onChange,ariaLabel,className="",icons}:{options:string[];value:string;onChange:(v:string)=>void;ariaLabel:string;className?:string;icons?:Record<string,string>}){
 const wrapRef=useRef<HTMLDivElement|null>(null); const btnRefs=useRef<(HTMLButtonElement|null)[]>([]);
 const [ind,setInd]=useState({x:0,w:0,ready:false});
 const measure=()=>{const i=options.indexOf(value);const b=btnRefs.current[i];if(b)setInd(prev=>prev.x===b.offsetLeft&&prev.w===b.offsetWidth&&prev.ready?prev:{x:b.offsetLeft,w:b.offsetWidth,ready:true});};
 // Ukur sebelum paint supaya indikator langsung di posisi benar pada
 // frame pertama; ukur ulang sesudah font/layout menetap + saat resize.
 useLayoutEffect(()=>{measure();const t=window.setTimeout(measure,60);window.addEventListener("resize",measure);return()=>{window.clearTimeout(t);window.removeEventListener("resize",measure);};},[value,options.join("|")]); // eslint-disable-line
 return <div ref={wrapRef} className={`seg flex rounded-xl p-1 ${className}`} style={{background:"var(--input)"}} role="tablist" aria-label={ariaLabel}>
  <span className="seg-ind" style={{transform:`translateX(${ind.x}px) scaleX(${ind.w/100})`,opacity:ind.ready?1:0}} aria-hidden="true"/>
  {options.map((o,i)=><button type="button" key={o} ref={el=>{btnRefs.current[i]=el;}} role="tab" aria-selected={value===o}
   className="seg-btn flex flex-1 items-center justify-center whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium"
   style={{color:value===o?"var(--on-accent)":"var(--dim)"}} onClick={()=>onChange(o)}>{icons?.[o]&&<span className="mr-1.5 inline-flex"><Icon n={icons[o]} size={15}/></span>}{o}</button>)}
 </div>;
}
function Rail({children,ariaLabel,mandatory}:{children:ReactNode;ariaLabel:string;mandatory?:boolean}){
 const ref=useRef<HTMLDivElement|null>(null);
 const slide=(dir:number)=>{const el=ref.current;if(el)el.scrollBy({left:dir*Math.max(280,el.clientWidth*0.8),behavior:"smooth"});};
 return <div className="group/rail relative">
  <div ref={ref} className="rail flex gap-3 overflow-x-auto pb-2 no-scrollbar" style={mandatory?{scrollSnapType:"x mandatory"}:undefined} aria-label={ariaLabel}>{children}</div>
  <button className="rail-btn absolute -left-2 top-[38%] z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border text-lg opacity-0 shadow-xl md:flex md:group-hover/rail:opacity-100" style={{background:"color-mix(in srgb,var(--surface) 94%,transparent)",borderColor:"var(--border-strong)"}} aria-label={`Scroll ${ariaLabel} left`} onClick={()=>slide(-1)}>‹</button>
  <button className="rail-btn absolute -right-2 top-[38%] z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border text-lg opacity-0 shadow-xl md:flex md:group-hover/rail:opacity-100" style={{background:"color-mix(in srgb,var(--surface) 94%,transparent)",borderColor:"var(--border-strong)"}} aria-label={`Scroll ${ariaLabel} right`} onClick={()=>slide(1)}>›</button>
 </div>;
}
/* Section home di bawah layar tidak di-mount sama sekali sampai mendekati
   viewport (rootMargin 700px): DOM/gambar awal hanya hero + section
   pertama, bukan 24 rail sekaligus. Placeholder mencadangkan tinggi
   rail (content-visibility + contain-intrinsic-size di theme.css)
   supaya scrollbar stabil dan tidak ada lompatan layout. Sekali tampil,
   section tetap terpasang. Tanpa IntersectionObserver langsung tampil. */
function LazyHomeSection({eager,render}:{eager?:boolean;render:()=>ReactNode}){
 const ref=useRef<HTMLDivElement|null>(null);
 const [shown,setShown]=useState(!!eager);
 useEffect(()=>{
  if(shown)return;
  const el=ref.current;
  if(!el||typeof IntersectionObserver==="undefined"){setShown(true);return;}
  const io=new IntersectionObserver(entries=>{
   if(entries.some(en=>en.isIntersecting)){setShown(true);io.disconnect();}
  },{rootMargin:"700px 0px",threshold:0});
  io.observe(el);
  return()=>io.disconnect();
 },[shown]);
 if(shown)return <div className="home-section">{render()}</div>;
 return <div ref={ref} className="home-section home-section-pending" aria-hidden="true"/>;
}
function HeroSlider({items,onOpen,onExplore}:{items:D[];onOpen:(id:number)=>void;onExplore:()=>void}){
 const [idx,setIdx]=useState(0); const [paused,setPaused]=useState(false);
 const [inView,setInView]=useState(true); const [docHidden,setDocHidden]=useState(false);
 // Hero memang disembunyikan CSS di HP (hidden md:block); jangan mount
 // sama sekali di layar kecil supaya gambar + timer autoplay-nya tidak
 // ikut membebani scroll HP. Resize/rotasi ke >=768px memunculkannya.
 const [isDesktop,setIsDesktop]=useState(()=>typeof window!=="undefined"&&window.matchMedia("(min-width:768px)").matches);
 const touchX=useRef<number|null>(null);
 const sectionRef=useRef<HTMLElement|null>(null);
 useEffect(()=>{
  const mq=window.matchMedia("(min-width:768px)");
  const onChange=()=>setIsDesktop(mq.matches);onChange();
  mq.addEventListener("change",onChange);
  return()=>mq.removeEventListener("change",onChange);},[]);
 // Autoplay berhenti total saat hero di luar layar atau tab disembunyikan,
 // bukan sekadar melewatkan tick interval.
 useEffect(()=>{
  const el=sectionRef.current;
  if(!el||typeof IntersectionObserver==="undefined")return;
  const io=new IntersectionObserver(entries=>{
   setInView(entries.some(en=>en.isIntersecting));},{threshold:0.15});
  io.observe(el);
  return()=>io.disconnect();},[isDesktop]);
 useEffect(()=>{
  const onVis=()=>setDocHidden(document.hidden);onVis();
  document.addEventListener("visibilitychange",onVis);
  return()=>document.removeEventListener("visibilitychange",onVis);},[]);
 useEffect(()=>{if(paused||!inView||docHidden||!isDesktop||items.length<2)return;if(window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  const t=window.setInterval(()=>setIdx(i=>(i+1)%items.length),5200);return()=>window.clearInterval(t);},[paused,inView,docHidden,isDesktop,items.length]);
 useEffect(()=>{if(idx>=items.length)setIdx(0);},[items.length,idx]);
 if(!items.length||!isDesktop)return null;
 const goTo=(i:number)=>setIdx(((i%items.length)+items.length)%items.length);
 return <section ref={sectionRef} className="relative mt-4 overflow-hidden rounded-2xl border" style={{borderColor:"var(--border)"}} aria-roledescription="carousel" aria-label="Trending series"
  onMouseEnter={()=>setPaused(true)} onMouseLeave={()=>setPaused(false)}
  onTouchStart={e=>{touchX.current=e.touches[0]?.clientX??null;setPaused(true);}}
  onTouchEnd={e=>{const x=e.changedTouches[0]?.clientX;if(touchX.current!==null&&x!==undefined&&Math.abs(x-touchX.current)>42)goTo(idx+(x<touchX.current?1:-1));touchX.current=null;window.setTimeout(()=>setPaused(false),4000);}}>
  <div className="hero-track flex" style={{transform:`translateX(-${idx*100}%)`}}>
   {items.map((hero:D,i:number)=>(
    <div key={hero.id} className="relative w-full shrink-0 overflow-hidden" style={{background:`linear-gradient(110deg,hsl(${hero.hue} 55% 22%),#1b1b1b 65%)`}} aria-hidden={i!==idx}>
     {coverSrc(hero)&&Math.abs(i-idx)<=1&&<><img src={coverSrc(hero)} srcSet={coverSrcSet(coverSrc(hero))} sizes="(max-width:1170px) 100vw, 1170px" alt="" aria-hidden="true" loading={i===0?"eager":"lazy"} fetchPriority={i===0?"high":"low"} decoding="async"
       className="absolute inset-0 h-full w-full object-cover" style={{objectPosition:"72% 22%",opacity:0.5}}/>
      <div className="absolute inset-0" aria-hidden="true" style={{background:"linear-gradient(100deg,rgba(12,12,16,.94) 30%,rgba(12,12,16,.55) 62%,rgba(12,12,16,.18))"}}/></>}
     <div className="relative flex items-center gap-5 p-5 pb-9 sm:p-7 sm:pb-10">
      <button className="group w-24 shrink-0 sm:w-32" onClick={()=>onOpen(hero.id)} aria-label={`Open ${hero.title}`} tabIndex={i===idx?0:-1}><Cover s={hero}/></button>
      <div className="min-w-0">
       <span className="chip on !py-1 text-xs font-bold">{hero.featured?"★ Featured":hero.trendingPin?"📌 Pinned trending":"Trending #"+(i+1)}</span>
       <h1 data-no-i18n className="mt-2 line-clamp-2 text-2xl font-black leading-tight sm:text-4xl">{hero.title}</h1>
       <p data-no-i18n className="mt-2 hidden max-w-xl text-sm line-clamp-2 sm:block" style={{color:"#cfcfcf"}}>{hero.synopsis}</p>
       <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn inline-flex items-center gap-2" onClick={()=>onOpen(hero.id)} tabIndex={i===idx?0:-1}><Icon n="play" size={16}/>Start reading</button>
        <button className="ghost" onClick={onExplore} tabIndex={i===idx?0:-1}>Explore all</button></div>
      </div></div></div>))}
  </div>
  <button className="rail-btn absolute left-2 top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border text-lg shadow-xl sm:flex" style={{background:"rgba(20,20,20,.72)",borderColor:"var(--border-strong)"}} aria-label="Previous trending series" onClick={()=>goTo(idx-1)}>‹</button>
  <button className="rail-btn absolute right-2 top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border text-lg shadow-xl sm:flex" style={{background:"rgba(20,20,20,.72)",borderColor:"var(--border-strong)"}} aria-label="Next trending series" onClick={()=>goTo(idx+1)}>›</button>
  <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 gap-1.5">
   {items.map((hero:D,i:number)=><button key={hero.id} aria-label={`Go to trending ${i+1}: ${hero.title}`} aria-current={i===idx}
    className="hero-dot h-2 w-2 rounded-full" style={{transform:i===idx?"scaleX(3.25)":"scaleX(1)",background:i===idx?"linear-gradient(90deg,var(--accent-deep),var(--accent2))":"rgba(255,255,255,.4)"}} onClick={()=>goTo(i)}/>)}
  </div>
 </section>;
}

const LINK_PROVIDERS:[string,string,string][]=[
 ["discord","Discord","#5865F2"],["anilist","AniList","#02a9ff"],["comick","Comick","#16233f"],
 ["myanimelist","MyAnimeList","#2e51a2"],["mangabaka","MangaBaka","#009767"],["toraka","Toraka","#2563eb"],
 ["twitter","Twitter / X","#000"],["github","GitHub","#181717"],["kitsu","Kitsu","#fd755c"],
 ["website","Website","#14919b"]];
const linkUrl=(key:string,value:string)=>{
 if(key==="website")return value;
 if(key==="anilist")return "https://anilist.co/user/"+value;
 if(key==="myanimelist")return "https://myanimelist.net/profile/"+value;
 if(key==="twitter")return "https://x.com/"+value.replace(/^@/,"");
 if(key==="github")return "https://github.com/"+value;
 if(key==="kitsu")return "https://kitsu.app/users/"+value;
 return "";
};

// Muat chunk alat berat (ZIP/kompres/QR) hanya saat fitur itu dipakai,
// bukan saat halaman pertama dibuka di HP.
const loadLazyTools=()=>import("./lazy-tools");
const QrCode=lazy(()=>loadLazyTools().then(m=>({default:m.QrCode})));

/* Editor chapter yang sama untuk semua jalur edit — rilis grup, antrean
   upload, dan Admin Chapters — supaya kemampuannya tidak berbeda:
   metadata (nomor/volume/edisi/judul), novel rich text, dan untuk komik
   halaman gambar yang sudah ter-upload bisa diganti (replace), dihapus,
   diurutkan ulang, dan ditambah (gambar / .cbz / .zip). Komik tidak punya
   field teks dialog: payload simpan komik tidak mengirim content sama
   sekali, jadi content lama di database dipertahankan server.
   Halaman lama dikirim sebagai {existingIdx}, halaman baru di-upload dulu
   lewat onUploadPage lalu dikirim sebagai {key}; urutan array adalah
   urutan final. onSave mengembalikan pesan error, atau null bila sukses
   (pemanggil yang menutup editor). */
function ChapterEditForm({chapter,isNovel,maxPages,pageMaxMb,maxTotalMb,
 onUploadPage,onUploadNovelImage,onSave,onCancel}:{
 chapter:D;isNovel:boolean;maxPages:number;pageMaxMb:number;maxTotalMb:number;
 onUploadPage:(blob:Blob,mime:string,index:number)=>Promise<string>;
 onUploadNovelImage:(file:File)=>Promise<string>;
 onSave:(payload:D)=>Promise<string|null>;onCancel:()=>void}){
 const [number,setNumber]=useState(chapter.number);
 const [title,setTitle]=useState(chapter.title||"");
 const [volume,setVolume]=useState(chapter.volume??"");
 const [edition,setEdition]=useState(chapter.edition||"Standard");
 // Content hanya untuk novel (rich text); komik tidak mengeditnya.
 const [content,setContent]=useState(isNovel?chapter.content||"":"");
 const hadPages=(chapter.pageUrls||[]).length>0;
 const [pages,setPages]=useState<D[]>(()=>(chapter.pageUrls||[]).map((url:string,i:number)=>({
  id:"existing-"+(chapter.pageIdxs?.[i]??i),url,
  name:decodeURIComponent(String(url).split("/").pop()||"Page "+(i+1)),
  existingIdx:chapter.pageIdxs?.[i]??i,blob:null,size:null})));
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [progress,setProgress]=useState("");
 const addRef=useRef<HTMLInputElement|null>(null);
 const replaceRef=useRef<HTMLInputElement|null>(null);
 const replaceTarget=useRef<string>("");
 // Key halaman baru yang sudah ter-upload, supaya retry simpan setelah
 // gagal tidak meng-upload ulang gambar yang sama.
 const uploadedKeys=useRef<Map<string,string>>(new Map());
 const newPageId=()=>Math.random().toString(36).slice(2)+Date.now().toString(36);
 const acceptItems=(items:{name:string;blob:Blob}[],current:D[])=>{
  const problems:string[]=[];const accepted:D[]=[];
  let total=current.reduce((a:number,x:D)=>a+(x.size||0),0);
  for(const item of items){
   if(current.length+accepted.length>=maxPages){
    problems.push("A chapter can have at most "+maxPages+" pages; extra images were not added.");break;}
   if(item.blob.size>PAGE_MAX_FILE){
    problems.push("“"+item.name+"” is over 25 MB and was skipped.");continue;}
   if(total+item.blob.size>maxTotalMb*1024*1024){
    problems.push("Chapter pages total over "+maxTotalMb+" MB; later images were not added.");break;}
   total+=item.blob.size;
   accepted.push({id:newPageId()+accepted.length,name:item.name,blob:item.blob,
    url:URL.createObjectURL(item.blob),existingIdx:null,size:item.blob.size});}
  return{accepted,problems};};
 const addFiles=async(fileList:FileList|File[])=>{
  const files=Array.from(fileList);if(!files.length||busy)return;
  setError("");const problems:string[]=[];let next=pages;
  for(const f of files){
   if(["zip","cbz"].includes(extOf(f.name))||f.type==="application/zip"||f.type==="application/x-zip-compressed"){
    if(f.size>maxTotalMb*1024*1024){problems.push("“"+f.name+"” is over "+maxTotalMb+" MB. Split it into smaller archives.");continue;}
    setProgress("Extracting "+f.name+"…");
    try{const r=acceptItems(await (await loadLazyTools()).extractZipImages(f),next);
     next=[...next,...r.accepted];problems.push(...r.problems);}
    catch(e){problems.push(e instanceof Error?e.message:"That archive could not be extracted.");}
    setProgress("");
   }else if(PAGE_MIME_BY_EXT[extOf(f.name)]||Object.values(PAGE_MIME_BY_EXT).includes(f.type)){
    const r=acceptItems([{name:f.name,blob:f}],next);
    next=[...next,...r.accepted];problems.push(...r.problems);
   }else problems.push("“"+f.name+"” is not an image, .cbz, or .zip and was skipped.");}
  setPages(next);
  if(problems.length)setError(problems.join(" "));};
 const replacePage=(file:File|undefined)=>{
  if(!file||busy)return;
  if(!PAGE_MIME_BY_EXT[extOf(file.name)]&&!Object.values(PAGE_MIME_BY_EXT).includes(file.type)){
   setError("“"+file.name+"” is not an image. Pages must be JPG, PNG, WebP, or GIF.");return;}
  if(file.size>PAGE_MAX_FILE){setError("“"+file.name+"” is over 25 MB. Choose a smaller one.");return;}
  setError("");
  uploadedKeys.current.delete(replaceTarget.current);
  setPages(prev=>prev.map((x:D)=>{
   if(x.id!==replaceTarget.current)return x;
   if(x.blob)URL.revokeObjectURL(x.url);
   return{...x,name:file.name,blob:file,url:URL.createObjectURL(file),
    existingIdx:null,size:file.size};}));};
 const removePage=(id:string)=>setPages(prev=>{
  const gone=prev.find((x:D)=>x.id===id);
  if(gone?.blob)URL.revokeObjectURL(gone.url);
  uploadedKeys.current.delete(id);
  return prev.filter((x:D)=>x.id!==id);});
 const movePage=(id:string,dir:number)=>setPages(prev=>{
  const i=prev.findIndex((x:D)=>x.id===id),j=i+dir;
  if(i<0||j<0||j>=prev.length)return prev;
  const next=[...prev];const [it]=next.splice(i,1);next.splice(j,0,it);return next;});
 const cancel=()=>{
  pages.forEach((x:D)=>{if(x.blob)URL.revokeObjectURL(x.url);});
  onCancel();};
 const save=async()=>{
  if(busy)return;
  if(isNovel&&!novelContentToText(content)&&!/<img[\s>]/i.test(content)){
   setError("Write the chapter text first.");return;}
  if(!isNovel&&(hadPages||pages.length>0)&&pages.length===0){
   setError("A comic chapter needs at least one page image. Add a page, or cancel the edit.");return;}
  setBusy(true);setError("");
  try{
   let pageItems:D[]|undefined;
   if(!isNovel&&(hadPages||pages.length>0)){
    pageItems=[];
    for(let i=0;i<pages.length;i++){
     const pg=pages[i];
     if(pg.existingIdx!==null&&pg.existingIdx!==undefined){
      pageItems.push({existingIdx:pg.existingIdx});continue;}
     let key=uploadedKeys.current.get(pg.id);
     if(!key){
      setProgress("Uploading page "+(i+1)+" of "+pages.length+"…");
      const prepared=await (await loadLazyTools()).compressPageImage(pg.blob,pageMaxMb*1000000);
      if(prepared.blob.size>pageMaxMb*1000000)
       throw new Error("Page "+(i+1)+" (“"+pg.name+"”) is still over "+pageMaxMb+" MB after compression.");
      key=await onUploadPage(prepared.blob,prepared.mime,i);
      uploadedKeys.current.set(pg.id,key);}
     pageItems.push({key});}}
   setProgress("Saving chapter…");
   // Komik: content tidak dikirim (bukan ""), supaya server
   // mempertahankan nilai content yang sudah tersimpan.
   const err=await onSave({number,title,volume,edition,
    ...(isNovel?{content}:{}),
    ...(pageItems?{pageItems}:{})});
   if(err){setError(err);setProgress("");setBusy(false);return;}
   pages.forEach((x:D)=>{if(x.blob)URL.revokeObjectURL(x.url);});
  }catch(e){
   setError(e instanceof Error?e.message:"Saving failed. Your edits are still here — try again.");
   setProgress("");setBusy(false);}};
 return <form className="mt-3 border-t pt-3" style={{borderColor:"var(--border-soft)"}}
  aria-label="Edit chapter"
  onSubmit={e=>{e.preventDefault();void save();}}>
  <div className="grid gap-3 sm:grid-cols-4">
   <label className="text-sm">Chapter number<input type="number" step="0.5" min={0} className="inp mt-1"
    aria-label="Chapter number" value={number} disabled={busy}
    onChange={e=>setNumber(Number(e.target.value))}/></label>
   <label className="text-sm">Volume<input type="number" step="0.5" min={0} className="inp mt-1"
    aria-label="Volume" value={volume} placeholder="—" disabled={busy}
    onChange={e=>setVolume(e.target.value)}/></label>
   <label className="text-sm">Edition<Select className="inp mt-1" aria-label="Chapter edition"
    value={edition} disabled={busy} onChange={e=>setEdition(e.target.value)}>
    {EDITIONS.map(x=><option key={x}>{x}</option>)}</Select></label>
   <label className="text-sm">Chapter title<input className="inp mt-1" aria-label="Chapter title"
    value={title} disabled={busy} onChange={e=>setTitle(e.target.value)}/></label>
  </div>
  {isNovel
   ?<div className="mt-3"><span className="mb-1 block text-sm">Chapter text</span>
     <NovelRichTextEditor value={content} ariaLabel="Chapter content" disabled={busy}
      onChange={html=>setContent(html)} onUploadImage={onUploadNovelImage}/></div>
   :<>
    <div className="mt-3 flex flex-wrap items-center gap-2">
     <span className="text-sm font-medium">Pages ({pages.length})</span>
     <span className="order-3 w-full min-w-0 text-xs sm:order-none sm:w-auto sm:flex-1" style={{color:"var(--dim)"}}>
      Replace, remove, or reorder pages, or add more. Up to {maxPages} pages, {pageMaxMb} MB per page after compression.</span>
     <button type="button" className="ghost ml-auto inline-flex items-center gap-1 whitespace-nowrap !py-1.5 text-sm sm:ml-0"
      disabled={busy||pages.length>=maxPages}
      onClick={()=>addRef.current?.click()}><Icon n="plus" size={14}/>Add pages</button>
    </div>
    <input ref={addRef} type="file" className="hidden" aria-label="Add page images, .cbz, or .zip"
     accept="image/jpeg,image/png,image/webp,image/gif,.zip,.cbz,application/zip" multiple
     onChange={e=>{if(e.target.files)void addFiles(e.target.files);e.target.value="";}}/>
    <input ref={replaceRef} type="file" className="hidden" aria-label="Replace page image"
     accept="image/jpeg,image/png,image/webp,image/gif"
     onChange={e=>{replacePage(e.target.files?.[0]);e.target.value="";}}/>
    {pages.length>0
     ?<ol className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5" aria-label="Chapter pages"
       onDragOver={e=>e.preventDefault()}
       onDrop={e=>{e.preventDefault();if(!busy)void addFiles(e.dataTransfer.files);}}>
       {pages.map((pg:D,i:number)=>(
        <li key={pg.id} className="relative overflow-hidden rounded-xl border"
         style={{borderColor:"var(--border)",background:"var(--surface-deep)"}}>
         <img src={pg.url} alt={"Page "+(i+1)} className="h-24 w-full object-cover" loading="lazy" draggable={false}/>
         <span className="absolute left-1.5 top-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-bold text-white">{i+1}</span>
         <button type="button" aria-label={"Remove page "+(i+1)} disabled={busy}
          className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white disabled:opacity-40"
          onClick={()=>removePage(pg.id)}><Icon n="x" size={14}/></button>
         <div className="p-1.5">
          <p className="truncate text-[11px]" title={pg.name}>{pg.name}</p>
          <p className="text-[11px]" style={{color:"var(--dim)"}}>
           {pg.blob?fmtBytes(pg.size||0)+" · new":"Uploaded"}</p>
          <button type="button" className="ghost mt-1 w-full !px-1 !py-0.5 text-[11px]" disabled={busy}
           aria-label={"Replace page "+(i+1)}
           onClick={()=>{replaceTarget.current=pg.id;replaceRef.current?.click();}}>Replace</button>
          <div className="mt-1 flex gap-1">
           <button type="button" className="ghost flex-1 !px-1 !py-0.5 text-[11px]" disabled={busy||i===0}
            aria-label={"Move page "+(i+1)+" earlier"} onClick={()=>movePage(pg.id,-1)}>◀</button>
           <button type="button" className="ghost flex-1 !px-1 !py-0.5 text-[11px]" disabled={busy||i===pages.length-1}
            aria-label={"Move page "+(i+1)+" later"} onClick={()=>movePage(pg.id,1)}>▶</button>
          </div>
         </div>
        </li>))}
      </ol>
     :<p className="mt-2 rounded-xl border border-dashed p-4 text-center text-sm" style={{borderColor:"var(--border-strong)",color:"var(--dim)"}}
       onDragOver={e=>e.preventDefault()}
       onDrop={e=>{e.preventDefault();if(!busy)void addFiles(e.dataTransfer.files);}}>
       No page images on this chapter yet. Add pages above, or drop images / a .cbz / .zip here.</p>}
   </>}
  {error&&<p role="alert" className="mt-3 rounded-xl border border-red-500/50 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
  {progress&&<p className="mt-3 text-sm" style={{color:"var(--dim)"}} aria-live="polite">{progress}</p>}
  <div className="mt-3 flex flex-wrap gap-2">
   <button className="btn" disabled={busy}>{busy?"Saving…":"Save chapter"}</button>
   <button type="button" className="ghost" disabled={busy} onClick={cancel}>Cancel</button>
  </div>
 </form>;
}

export function App(){
 const qc=useQueryClient();
 const [token,setToken]=useState(()=>localStorage.getItem("suica-token")||"");
 const q=useQuery({queryKey:["suica",token],queryFn:()=>api.bootstrap({token})});
 const data:D=useMemo(()=>{const empty={me:null,site:null,series:[],chapters:[],users:[],comments:[],lists:[],listItems:[],groups:[],groupEmojis:[],groupPosts:[],groupMembers:[],groupFollowIds:[],characters:[],posts:[],communityPosts:[],followingUserIds:[],allMoments:[],bookmarks:[],ratings:[],notifications:[],history:[],groupIds:[],favCharIds:[],likedChapterIds:[],prefs:{},moments:[],blocked:[],uploaderApplications:[],seriesRequests:[],uploadGroupIds:[],canUpload:false,groupInvites:[],sourceVotes:[]};try{return q.data?{...empty,...JSON.parse(q.data.data)}:empty;}catch{return empty;}},[q.data]);
 const chapterMaxPages=Math.min(1000,Math.max(1,Math.floor(Number(data.site?.chapterMaxPages))||200));
 const chapterPageMaxMb=Math.min(25,Math.max(1,Math.floor(Number(data.site?.chapterPageMaxMb))||4));
 const chapterMaxTotalMb=Math.min(2000,Math.max(1,Math.floor(Number(data.site?.chapterMaxTotalMb))||300));
 // View awal dari URL (deep link /series/<publicId>, legacy /series/123,
 // atau hash #/series/<publicId> dari hosted); tak dikenal -> 404.
 const [view,setView]=useState<D>(()=>viewFromLocation());
 const [pendingView,setPendingView]=useState<D>(null);
 const navTimerRef=useRef<number|null>(null); const navApplyRef=useRef<(()=>void)|null>(null);
 const [toast,setToast]=useState("");
 const [avatarMenu,setAvatarMenu]=useState(false); const [bellMenu,setBellMenu]=useState(false);
 const [searchOpen,setSearchOpen]=useState(false); const [searchQ,setSearchQ]=useState(""); const [searchTab,setSearchTab]=useState("Series");
 const [authOpen,setAuthOpen]=useState(false); const [authMode,setAuthMode]=useState<"login"|"register"|"reset">("login");
 // Login dari app Android: app membuka /?appLogin=<state acak>, user
 // masuk di web (Turnstile jalan di sini), lalu web minta kode sekali
 // pakai dan balik ke app lewat deep link suica://auth.
 const [appLoginState]=useState(()=>{try{
   const fromUrl=new URLSearchParams(window.location.search).get("appLogin")||"";
   const state=/^[A-Za-z0-9_-]{16,128}$/.test(fromUrl)?fromUrl:(sessionStorage.getItem("suica-app-login-state")||"");
   if(state)sessionStorage.setItem("suica-app-login-state",state);
   return state;}catch{return "";}});
 const [appReturnUrl,setAppReturnUrl]=useState("");
 const appReturnTriedRef=useRef(false);
 const [authForm,setAuthForm]=useState({username:"",profileName:"",email:"",password:"",confirmPassword:"",code:"",honeypot:""}); const [totpNeeded,setTotpNeeded]=useState(false);
 const [authError,setAuthError]=useState("");
 // Captcha login/register: Turnstile bila admin mengisi keys, selain itu
 // slider/press-and-hold dengan challenge token dari server.
 const [captcha,setCaptcha]=useState<D>({mode:"",id:"",siteKey:"",token:"",done:false,holdMs:0,nonce:0});
 const [sliderValue,setSliderValue]=useState(0); const [holdProgress,setHoldProgress]=useState(0);
 const turnstileBoxRef=useRef<HTMLDivElement|null>(null);
 const turnstileWidgetRef=useRef<D>(null);
 const captchaDragRef=useRef<D>(null); const captchaHoldRef=useRef<D>(null);
 const [safeMode,setSafeMode]=useState(()=>localStorage.getItem("suica-safe")!=="0");
 const [ageConfirmOpen,setAgeConfirmOpen]=useState(false);
 const [period,setPeriod]=useState("1W");
 const [listFor,setListFor]=useState<number|null>(null); const [newListName,setNewListName]=useState("");
 // explore
 const [exQ,setExQ]=useState(""); const [exGenres,setExGenres]=useState<string[]>([]); const [exTypes,setExTypes]=useState<string[]>([]); const [exTags,setExTags]=useState<string[]>([]); const [exStatus,setExStatus]=useState<string[]>([]);
 const [exSort,setExSort]=useState("Most Popular"); const [exRandomSeed,setExRandomSeed]=useState(1); const [exBrowse,setExBrowse]=useState(""); const [exAdv,setExAdv]=useState(false); const [exFiltersOpen,setExFiltersOpen]=useState(false); const [yearMin,setYearMin]=useState(""); const [yearMax,setYearMax]=useState(""); const [chMin,setChMin]=useState(""); const [chMax,setChMax]=useState(""); const [exCount,setExCount]=useState(18);
 // series / reader
 const [seriesTab,setSeriesTab]=useState("Comments"); const [chQ,setChQ]=useState(""); const [chSortAsc,setChSortAsc]=useState(false); const [chFilter,setChFilter]=useState("Overview");
 const [chSearchOpen,setChSearchOpen]=useState(false); const [chUploader,setChUploader]=useState("All");
 const [rateOpen,setRateOpen]=useState(false); const [tagsOpen,setTagsOpen]=useState(false); const [genresOpen,setGenresOpen]=useState(false); const [statsOpen,setStatsOpen]=useState(false); const [altOpen,setAltOpen]=useState(false);
 const [seriesOverflowOpen,setSeriesOverflowOpen]=useState(false); const [seriesSection,setSeriesSection]=useState("Overview");
 const [commentSort,setCommentSort]=useState("Relevant"); const [momentsShown,setMomentsShown]=useState(false);
 const [commentBody,setCommentBody]=useState(""); const [replyTo,setReplyTo]=useState<number|null>(null);
 const [commentImage,setCommentImage]=useState<D>(null); const [commentImageBusy,setCommentImageBusy]=useState(false); const [commentImageError,setCommentImageError]=useState("");
 const commentImageRef=useRef<HTMLInputElement|null>(null);
 const [readerWidth,setReaderWidth]=useState(760); const [readerGap,setReaderGap]=useState(16); const [autoScroll,setAutoScroll]=useState(0); const [readerDrawer,setReaderDrawer]=useState(""); const [pageIdx,setPageIdx]=useState(0);
 const [rp,setRp]=useState<D>(()=>{const base={direction:"LTR",swipeMode:"Snap",pageSpan:"Single",brightness:100,contrast:100,grayscale:false,preload:"Next 3 pages",loading:"Progressive",
  ui:{clock:true,battery:true,scrollbar:true,uiAnimation:true,haptic:true,doubleTap:true,longPress:true,capture:true,fullscreen:true,home:true,notification:true,reload:true,commentsBtn:true,progressBar:true,pageProgress:true,chapterProgress:true}};
  try{const saved=JSON.parse(localStorage.getItem("suica-reader")||"null");if(saved)return{...base,...saved,ui:{...base.ui,...(saved.ui||{})}};}catch{/* fresh defaults */}
  return base;});
 const setReaderPref=(patch:D)=>setRp((p:D)=>{const next={...p,...patch,ui:{...p.ui,...(patch.ui||{})}};localStorage.setItem("suica-reader",JSON.stringify(next));return next;});
 const [dragX,setDragX]=useState(0); const [trackAnim,setTrackAnim]=useState(false);
 const [zoom,setZoom]=useState({scale:1,x:0,y:0}); const [indicatorOn,setIndicatorOn]=useState(false);
 const [clockNow,setClockNow]=useState(""); const [batteryPct,setBatteryPct]=useState<number|null>(null);
 const [readChapters,setReadChapters]=useState<number[]>(()=>{try{return JSON.parse(localStorage.getItem("suica-read-chapters")||"[]");}catch{return[];}});
 const gestureRef=useRef<D>(null); const lastTapRef=useRef(0); const tapTimerRef=useRef<number|undefined>(undefined);
 const indicatorTimerRef=useRef<number|undefined>(undefined); const longPressRef=useRef<number|undefined>(undefined);
 const momentumRef=useRef<number|undefined>(undefined); const readerKeyRef=useRef<((e:KeyboardEvent)=>void)|null>(null); const viewportRef=useRef<HTMLDivElement|null>(null);
 const [viewportW,setViewportW]=useState(()=>typeof window!=="undefined"?window.innerWidth:390);
 // community / lists / groups / leaderboard
 const [channel,setChannel]=useState("general"); const [postBody,setPostBody]=useState(""); const [dmUser,setDmUser]=useState(""); const [dmBody,setDmBody]=useState("");
 // Community: mode Chats/Forums/DM, kategori+sort forum, reply chat, form post.
 const [commMode,setCommMode]=useState<"chats"|"forums"|"dm">("forums");
 const [commCat,setCommCat]=useState("All"); const [commSort,setCommSort]=useState("Hot");
 const [commReplyTo,setCommReplyTo]=useState<D>(null);
 const [commForm,setCommForm]=useState({category:"General",title:"",body:"",adult:false,tags:[] as string[]});
 const [commTagInput,setCommTagInput]=useState("");
 // Mobile Community (<760px): daftar full-screen -> chat / DM / forum
 // home / kategori / search sebagai layar sendiri (overlay), desktop
 // tetap 3 kolom. commSeen = timestamp terakhir dibuka per room/kategori
 // untuk dot unread + badge ungu (localStorage).
 const [commMobileView,setCommMobileView]=useState<"list"|"chat"|"dm"|"forumHome"|"forumCategory"|"forumSearch">("list");
 const [commChatsExpanded,setCommChatsExpanded]=useState(false);
 const [commFeedTab,setCommFeedTab]=useState("For you");
 const [commTagFilter,setCommTagFilter]=useState("All");
 const [commSearchQ,setCommSearchQ]=useState("");
 const [commMenuId,setCommMenuId]=useState<number|null>(null);
 const [commChatSearchOpen,setCommChatSearchOpen]=useState(false);
 const [commChatQ,setCommChatQ]=useState("");
 const [commChatPinOpen,setCommChatPinOpen]=useState(false);
 const [commChatAtBottom,setCommChatAtBottom]=useState(true);
 const commChatScrollRef=useRef<HTMLDivElement|null>(null);
 const commChatAtBottomRef=useRef(true);
 const [commDmPicker,setCommDmPicker]=useState(false);
 const [commDmQ,setCommDmQ]=useState("");
 const [commSeen,setCommSeen]=useState<Record<string,number>>(()=>{try{return JSON.parse(localStorage.getItem("suica-comm-seen")||"{}");}catch{return{};}});
 const [commFormOpen,setCommFormOpen]=useState(false);
 const [commImage,setCommImage]=useState<D>(null); const [commImageBusy,setCommImageBusy]=useState(false);
 const [commImageError,setCommImageError]=useState("");
 const [chatImage,setChatImage]=useState<D>(null); const [chatImageBusy,setChatImageBusy]=useState(false);
 const [chatImageError,setChatImageError]=useState("");
 const [commComment,setCommComment]=useState(""); const [commCommentReplyTo,setCommCommentReplyTo]=useState<number|null>(null);
 const [commCommentReplyBody,setCommCommentReplyBody]=useState("");
 const [reactFor,setReactFor]=useState<number|null>(null);
 const commViewedRef=useRef<Set<number>>(new Set());
 const [listForm,setListForm]=useState({name:"",description:"",isPublic:true});
 const [listTab,setListTab]=useState("Series"); const [listSort,setListSort]=useState("Author's order"); const [hideBookmarked,setHideBookmarked]=useState(false);
 // Picker "Add series" di halaman list (owner): sheet pencarian katalog.
 const [listAddOpen,setListAddOpen]=useState(false); const [listAddQ,setListAddQ]=useState("");
 const [groupForm,setGroupForm]=useState({name:"",description:"",type:"Friends",tag:"",link:""});
 const [groupQ,setGroupQ]=useState(""); const [groupType,setGroupType]=useState("All"); const [groupSort,setGroupSort]=useState("Most rep");
 const [groupTab,setGroupTab]=useState("Forum"); const [groupTabQ,setGroupTabQ]=useState("");
 const [forumSort,setForumSort]=useState("Hot"); const [forumCat,setForumCat]=useState("All");
 const [wallSort,setWallSort]=useState("Relevant"); const [postSort,setPostSort]=useState("Relevant");
 const [showReplies,setShowReplies]=useState(true); const [emojiBarFor,setEmojiBarFor]=useState("");
 const [chatSearchOpen,setChatSearchOpen]=useState(false); const [chatPinOpen,setChatPinOpen]=useState(false);
 const [chatAtBottom,setChatAtBottom]=useState(true); const [postMenuOpen,setPostMenuOpen]=useState(false); const [forumMenuId,setForumMenuId]=useState<number|null>(null);
 const chatScrollRef=useRef<HTMLDivElement|null>(null); const viewedPostsRef=useRef<Set<number>>(new Set());
 const [forumForm,setForumForm]=useState({category:"Discussion",title:"",body:""}); const [forumOpen,setForumOpen]=useState(false);
 const [postReply,setPostReply]=useState("");
 const [wallBody,setWallBody]=useState(""); const [wallReplyTo,setWallReplyTo]=useState<number|null>(null); const [wallReplyBody,setWallReplyBody]=useState("");
 const [chatBody,setChatBody]=useState("");
 const [emojiManageFor,setEmojiManageFor]=useState(0);
 const [emojiStage,setEmojiStage]=useState<D[]>([]); const [emojiStageGroup,setEmojiStageGroup]=useState(0);
 const [emojiBusy,setEmojiBusy]=useState(false); const [emojiError,setEmojiError]=useState("");
 const [emojiProgress,setEmojiProgress]=useState<D>(null);
 const emojiFileRef=useRef<HTMLInputElement|null>(null); const [memberRole,setMemberRole]=useState("All roles"); const [lbTab,setLbTab]=useState("All Time");
 const [blockName,setBlockName]=useState("");
 const [profileForm,setProfileForm]=useState({bio:"",profileName:""});
 const [avatarCrop,setAvatarCrop]=useState<D>(null); const [cropZoom,setCropZoom]=useState(1); const [cropPos,setCropPos]=useState({x:0,y:0});
 const [avatarBusy,setAvatarBusy]=useState(false); const [avatarError,setAvatarError]=useState("");
 const avatarFileRef=useRef<HTMLInputElement|null>(null); const cropDrag=useRef<D>(null);
 const [bannerCrop,setBannerCrop]=useState<D>(null); const [bannerZoom,setBannerZoom]=useState(1); const [bannerPos,setBannerPos]=useState({x:0,y:0});
 const [bannerBusy,setBannerBusy]=useState(false); const [bannerError,setBannerError]=useState("");
 const bannerFileRef=useRef<HTMLInputElement|null>(null); const bannerDrag=useRef<D>(null);
 const [uploadForm,setUploadForm]=useState({title:"",altTitles:"",format:"Comic",type:"Manga",status:"Ongoing",genres:"Fantasy",tags:"",synopsis:"",author:"",artist:"",year:new Date().getFullYear(),adult:false,aiAssistance:"",groupId:0,sourceType:"group",sourceName:"",candidateCoverUrl:"",externalSource:"Manual",externalId:""});
 const [chapterForm,setChapterForm]=useState({seriesId:0,number:1,title:"",pages:10,content:"",groupId:0,sourceType:"group",sourceName:"",edition:"Standard",volume:"",scheduledAt:""});
 const [queueEdit,setQueueEdit]=useState<D>(null);
 // Upload workflow steps: hub -> search (duplicate check) -> manual -> chapter queue
 const [uploadStep,setUploadStep]=useState<"hub"|"search"|"manual"|"chapter">("hub");
 const [dupQ,setDupQ]=useState(""); const [dupBusy,setDupBusy]=useState(false);
 const [dupError,setDupError]=useState(""); const [dupSearchedFor,setDupSearchedFor]=useState("");
 const [candidates,setCandidates]=useState<D[]>([]);
 const [chapterBatches,setChapterBatches]=useState<D[]>([]);
 const [draftSavedAt,setDraftSavedAt]=useState("");
 const chapterFolderRef=useRef<HTMLInputElement|null>(null);
 const [startGroupOpen,setStartGroupOpen]=useState(false);
 const [startGroupForm,setStartGroupForm]=useState({name:"",link:"",description:""});
 const [startGroupBusy,setStartGroupBusy]=useState(false); const [startGroupError,setStartGroupError]=useState("");
 const [seriesRequestQ,setSeriesRequestQ]=useState("");
 const [seriesRequestForm,setSeriesRequestForm]=useState({format:"Comic",type:"Manga",link:"",note:"",altTitles:"",author:"",year:"",genres:""});
 const [seriesRequestBusy,setSeriesRequestBusy]=useState(false); const [seriesRequestError,setSeriesRequestError]=useState("");
 const [groupMemberName,setGroupMemberName]=useState("");
 const [groupInviteRole,setGroupInviteRole]=useState("Uploader");
 const [pingOpen,setPingOpen]=useState(false); const [pingBody,setPingBody]=useState("");
 const [chapterDrag,setChapterDrag]=useState(false);
 const [chapterBusy,setChapterBusy]=useState(false);
 const [chapterExtracting,setChapterExtracting]=useState("");
 const [chapterProgress,setChapterProgress]=useState<D>(null);
 const [chapterError,setChapterError]=useState("");
 const chapterFileRef=useRef<HTMLInputElement|null>(null);
 const [newCover,setNewCover]=useState<D>(null); const [newSeriesBusy,setNewSeriesBusy]=useState(false); const [newSeriesError,setNewSeriesError]=useState("");
 const [interests,setInterests]=useState<string[]>(["Action","Fantasy"]);
 const [customizeOpen,setCustomizeOpen]=useState(false);
 const [announceGone,setAnnounceGone]=useState(()=>localStorage.getItem("suica-announce")==="0");
 const [devTab,setDevTab]=useState("Applications"); const [verifyCode,setVerifyCode]=useState("");
 const [savedTab,setSavedTab]=useState("Posts"); const [momentsTab,setMomentsTab]=useState("All");
 const [dmTab,setDmTab]=useState("Chats"); const [attestFor,setAttestFor]=useState(""); const [attestChecked,setAttestChecked]=useState(false);
 const [faqOpen,setFaqOpen]=useState(0);
 const [installEvt,setInstallEvt]=useState<D>(null); const [installTab,setInstallTab]=useState("Android");
 const [novelTheme,setNovelTheme]=useState("Midnight"); const [novelFont,setNovelFont]=useState("Serif");
 const [novelSize,setNovelSize]=useState(18); const [novelLine,setNovelLine]=useState(1.9);
 const [findQ,setFindQ]=useState(""); const [ttsOn,setTtsOn]=useState(false);
 const [offlineChapters,setOfflineChapters]=useState<D[]>([]);
 const [offlineBusy,setOfflineBusy]=useState(0); const [offlineOpen,setOfflineOpen]=useState<D>(null); const [paraIdx,setParaIdx]=useState(0); const [paraBody,setParaBody]=useState("");
 const [newGroupOpen,setNewGroupOpen]=useState(false);
 const [genreMore,setGenreMore]=useState(false); const [pubMode,setPubMode]=useState("Edit"); const [pubTab,setPubTab]=useState("Overview");
 const [prefTab,setPrefTab]=useState("Notifications"); const [statHeatTab,setStatHeatTab]=useState("All"); const [statRange,setStatRange]=useState("12 months");
 // State halaman Bookmarks: tampilan list/grid/stats, filter multi-pilih,
 // preset + tampilan tersimpan, urutan dan arahnya, menu dropdown yang
 // sedang terbuka (beserta posisi panelnya), editor catatan, dan dialog
 // simpan tampilan.
 const [bmQ,setBmQ]=useState(""); const [bmView,setBmView]=useState("list");
 const [bmPreset,setBmPreset]=useState("Default"); const [bmSort,setBmSort]=useState("Updated"); const [bmDir,setBmDir]=useState("desc");
 const [bmF,setBmF]=useState<D>({status:[],type:[],format:[],pub:[],genres:[],lists:[],options:[]});
 const [bmMenu,setBmMenu]=useState(""); const [bmMenuPos,setBmMenuPos]=useState({top:0,left:8,width:248});
 const [bmNoteFor,setBmNoteFor]=useState<D>(null); const [bmNoteDraft,setBmNoteDraft]=useState("");
 const [bmSaveOpen,setBmSaveOpen]=useState(false); const [bmSaveName,setBmSaveName]=useState("");
 const [myListFilter,setMyListFilter]=useState("All"); const [myListQ,setMyListQ]=useState(""); const [myListSort,setMyListSort]=useState("Newest"); const [newListOpen,setNewListOpen]=useState(false);
 const [savedKind,setSavedKind]=useState("All"); const [savedSort,setSavedSort]=useState("Recent");
 const [histQ,setHistQ]=useState(""); const [histSelect,setHistSelect]=useState(false); const [histPicked,setHistPicked]=useState<number[]>([]);
 const [contOpen,setContOpen]=useState(false); const [contPrefs,setContPrefs]=useState<D>(CONT_DEFAULT); const contLoadedFor=useRef("");
 const [notifTypeF,setNotifTypeF]=useState("All types");
 const [myPostKind,setMyPostKind]=useState("All"); const [myPostSort,setMyPostSort]=useState("Newest");
 // email/username null = belum disentuh (tampil nilai akun); "" = dikosongkan, jangan revert ke nilai lama.
 const [setForm,setSetForm]=useState<D>({email:null,emailPw:"",username:null,userPw:"",oldPw:"",newPw:"",confirmPw:"",deletePw:"",deleteOpen:false});
 const [socialForm,setSocialForm]=useState({discord:"",twitter:"",website:""}); const [socialOpen,setSocialOpen]=useState(false); const [bioOpen,setBioOpen]=useState(false);
 const [speedResult,setSpeedResult]=useState(""); const [speedRunning,setSpeedRunning]=useState(false);
 const profileTabsRef=useRef<HTMLDivElement|null>(null);
 const [burgerOpen,setBurgerOpen]=useState(false);
 // Dropdown navbar desktop (>=md) dari tombol hamburger di kiri logo;
 // drawer kanan (burgerOpen) khusus mobile, tidak berubah.
 const [navMenuOpen,setNavMenuOpen]=useState(false);
 const navMenuRef=useRef<HTMLDivElement|null>(null); const [contentOpen,setContentOpen]=useState(false); const [footerOpen,setFooterOpen]=useState("");
 const [contentView,setContentView]=useState<"main"|"excluded"|"sections">("main");
 const [excludedQ,setExcludedQ]=useState(""); const [dragSection,setDragSection]=useState<string|null>(null);
 const contentLoadedFor=useRef("");
 const [notifOpen,setNotifOpen]=useState(false); const [contentDraft,setContentDraft]=useState<D>(null); const [pushOn,setPushOn]=useState(()=>localStorage.getItem("suica-push")==="1"); const [notifTab,setNotifTab]=useState("All"); const [notifShown,setNotifShown]=useState(8);
 const [appBannerGone,setAppBannerGone]=useState(()=>localStorage.getItem("suica-app-banner")==="1");
 const [recentSearches,setRecentSearches]=useState<string[]>(()=>{try{return JSON.parse(localStorage.getItem("suica-recent-searches")||"[]");}catch{return[];}});
 const [themeName,setThemeName]=useState(()=>{const saved=localStorage.getItem("suica-theme");return isTheme(saved)?saved!:"Classic";});
 const [lang,setLang]=useState<Lang>(()=>initialLang());
 const [themePickerOpen,setThemePickerOpen]=useState(false);
 const [contentPrefs,setContentPrefs]=useState<D>(()=>{
  try{return normalizeContentPrefs(JSON.parse(localStorage.getItem("suica-content-prefs")||"null"));}
  catch{return normalizeContentPrefs(null);}});
 const [adminTab,setAdminTab]=useState("Overview"); const [adminQ,setAdminQ]=useState(""); const [closedReportsOpen,setClosedReportsOpen]=useState(false);
 const [siteForm,setSiteForm]=useState<D>(null); const [seriesEdit,setSeriesEdit]=useState<D>(null);
 // Halaman Edit Series (/series/<publicId>/edit): form metadata + karakter.
 const [editForm,setEditForm]=useState<D>(null); const [editFormForId,setEditFormForId]=useState(0);
 const [editBusy,setEditBusy]=useState(false); const [editError,setEditError]=useState("");
 const [editLoadingId,setEditLoadingId]=useState(0);
 const [charForm,setCharForm]=useState<D>({id:0,name:"",role:"Supporting",image:null,removeImage:false});
 const [charBusy,setCharBusy]=useState(false); const [charError,setCharError]=useState("");
 const charFileRef=useRef<HTMLInputElement|null>(null);
 const [chapterSeriesId,setChapterSeriesId]=useState(0); const [chapterEdit,setChapterEdit]=useState<D>(null);
 const [releaseMenuId,setReleaseMenuId]=useState<D>(null); const [releaseEdit,setReleaseEdit]=useState<D>(null);
 const [adminSeriesMenuId,setAdminSeriesMenuId]=useState<D>(null); const [chapterSeriesQ,setChapterSeriesQ]=useState("");
 const [taxAdd,setTaxAdd]=useState({genres:"",tags:""}); const [taxRename,setTaxRename]=useState<D>(null);
 const [emailTestTo,setEmailTestTo]=useState("");
 const [storageTestResult,setStorageTestResult]=useState<D>(null);
 const [storageMigrate,setStorageMigrate]=useState<D>(null);
 const [momentForm,setMomentForm]=useState({seriesId:0,note:""});
 const [premiumPlan,setPremiumPlan]=useState<Record<number,string>>({});
 const [adminUserOpen,setAdminUserOpen]=useState<Record<number,boolean>>({});
 const [groupEdit,setGroupEdit]=useState<D>(null);
 const [confirmBox,setConfirmBox]=useState<D>(null);
 const [reportFor,setReportFor]=useState<D>(null); const [reportReason,setReportReason]=useState("");
 const [totpSetup,setTotpSetup]=useState<D>(null); const [totpCode,setTotpCode]=useState("");
 const [totpDisableForm,setTotpDisableForm]=useState({password:"",code:""});
 const [passkeyStatus,setPasskeyStatus]=useState("");
 const [apiKeyShown,setApiKeyShown]=useState(""); const [apiTest,setApiTest]=useState({key:"",resource:"series",query:"",id:"",result:"",busy:false});
 const [linksForm,setLinksForm]=useState<D>(null);
 const [artCrop,setArtCrop]=useState<D>(null); const [artZoom,setArtZoom]=useState(1); const [artPos,setArtPos]=useState({x:0,y:0});
 const [artBusy,setArtBusy]=useState(false); const [artError,setArtError]=useState("");
 const artFileRef=useRef<HTMLInputElement|null>(null); const artTargetRef=useRef<D>(null); const artDrag=useRef<D>(null);
 const safeTouchedRef=useRef(false); const notifSeenRef=useRef<number|null>(null);
 const scrollRef=useRef<HTMLDivElement|null>(null);
 const [readerChrome,setReaderChrome]=useState(true); const [readerProgress,setReaderProgress]=useState(0);
 const lastScrollY=useRef(0);
 const loadMoreRef=useRef<HTMLDivElement|null>(null);

 const showToast=(m:string)=>{setToast(m);window.setTimeout(()=>setToast(""),3200);};
 const refreshCaptcha=async()=>{
  setSliderValue(0);setHoldProgress(0);
  setCaptcha((c:D)=>({...c,token:"",done:false,holdMs:0,id:""}));
  try{
   const r=await api.captchaChallenge({});
   const d=r.data?JSON.parse(r.data):{};
   setCaptcha((c:D)=>({mode:d.mode||"slider",id:d.id||"",siteKey:d.siteKey||"",
    token:"",done:false,holdMs:0,nonce:(c.nonce||0)+1}));
  }catch{setCaptcha((c:D)=>({...c,mode:"slider",id:"",done:false,nonce:(c.nonce||0)+1}));}};
 useEffect(()=>{if(authOpen&&authMode!=="reset")void refreshCaptcha();},[authOpen,authMode]); // eslint-disable-line
 // Turnstile widget (script Cloudflare, render eksplisit, reset tiap gagal).
 useEffect(()=>{
  if(!authOpen||captcha.mode!=="turnstile"||!captcha.siteKey)return;
  let cancelled=false;
  const render=()=>{
   const ts=(window as D).turnstile;const box=turnstileBoxRef.current;
   if(cancelled||!ts||!box)return;
   if(turnstileWidgetRef.current!==null){try{ts.remove(turnstileWidgetRef.current);}catch{/* gone */}turnstileWidgetRef.current=null;}
   box.innerHTML="";
   turnstileWidgetRef.current=ts.render(box,{sitekey:captcha.siteKey,theme:"auto",
    callback:(token:string)=>setCaptcha((c:D)=>({...c,token,done:!!token})),
    "expired-callback":()=>setCaptcha((c:D)=>({...c,token:"",done:false})),
    "error-callback":()=>setCaptcha((c:D)=>({...c,token:"",done:false}))});};
  if((window as D).turnstile)render();
  else{
   const existing=document.querySelector('script[src^="https://challenges.cloudflare.com/turnstile/"]');
   if(existing)existing.addEventListener("load",render);
   else{const s=document.createElement("script");
    s.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async=true;s.defer=true;s.onload=render;document.head.appendChild(s);}}
  return()=>{cancelled=true;};
 },[authOpen,captcha.mode,captcha.siteKey,captcha.nonce]);
 const captchaComplete=(holdMs:number)=>{
  setAuthError("");
  setSliderValue(100);setHoldProgress(100);
  setCaptcha((c:D)=>({...c,done:true,holdMs:Math.round(holdMs)}));};
 const sliderPointer=(e:D,phase:string)=>{
  if(captcha.done)return;
  const track=(e.currentTarget as HTMLElement).getBoundingClientRect();
  const pct=Math.min(100,Math.max(0,(e.clientX-track.left)/track.width*100));
  if(phase==="down"){captchaDragRef.current={startT:performance.now()};
   (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);setSliderValue(pct);}
  else if(phase==="move"&&captchaDragRef.current){
   setSliderValue(pct);
   if(pct>=98){const dur=performance.now()-captchaDragRef.current.startT;
    captchaDragRef.current=null;
    if(dur>=350)captchaComplete(dur);
    else{setSliderValue(0);setAuthError("A bit slower — that slide was too fast to verify.");}}}
  else if(phase==="up"){captchaDragRef.current=null;if(!captcha.done)setSliderValue(0);}};
 const startHold=()=>{
  if(captcha.done||captchaHoldRef.current)return;
  const startT=performance.now();
  const timer=window.setInterval(()=>{
   const pct=Math.min(100,(performance.now()-startT)/800*100);
   setHoldProgress(pct);
   if(pct>=100){window.clearInterval(timer);captchaHoldRef.current=null;
    captchaComplete(performance.now()-startT);}},30);
  captchaHoldRef.current={startT,timer};};
 const endHold=()=>{
  if(captchaHoldRef.current){window.clearInterval(captchaHoldRef.current.timer);
   captchaHoldRef.current=null;if(!captcha.done)setHoldProgress(0);}};
 const actMut=useMutation({mutationFn:(a:{kind:string;payload:D})=>api.act({token,kind:a.kind,payload:JSON.stringify(a.payload)}),
  onSuccess:(r)=>{showToast(r.message);qc.invalidateQueries({queryKey:["suica"]});},onError:(e)=>showToast(String(e))});
 const act=(kind:string,payload:D)=>{if(!token){setAuthOpen(true);showToast("Sign in to use this feature.");return;}
  if(kind==="comment"&&data.site&&!data.site.commentsOpen&&data.me?.role!=="admin"){showToast("Comments are off for now.");return;}
  actMut.mutate({kind,payload});};
 const adminMut=useMutation({mutationFn:(a:{kind:string;payload:D})=>api.admin({token,kind:a.kind,payload:JSON.stringify(a.payload)}),
  onSuccess:(r,a)=>{showToast(r.message);
   if(a.kind==="storageTest"&&r.data){try{setStorageTestResult(JSON.parse(r.data));}catch{/* ignore */}}
   qc.invalidateQueries({queryKey:["suica"]});qc.invalidateQueries({queryKey:["suica-admin"]});},
  onError:(e)=>showToast(String(e))});
 const adminAct=(kind:string,payload:D)=>adminMut.mutate({kind,payload});
 const askConfirm=(title:string,body:string,run:()=>void)=>setConfirmBox({title,body,run});
 // Upload gate mirrors the server: admin, or Uploader role and above in a
 // scanlator/uploader group. Plain Members and Friends groups cannot upload.
 const GROUP_ROLE_RANK:Record<string,number>={Leader:4,Administrator:3,Moderator:3,Uploader:2,Member:1};
 const normGroupRole=(r:string)=>r==="Moderator"?"Administrator":["Leader","Administrator","Uploader","Member"].includes(r)?r:"Member";
 const groupRoleOf=(g:D,uid?:number):string=>{
  const id=uid??data.me?.id;if(!g||!id)return "";
  if(g.ownerId===id)return "Leader";
  const m=(data.groupMembers||[]).find((x:D)=>x.groupId===g.id&&x.userId===id);
  return m?normGroupRole(m.role):"";};
 const myGroupRole=(g:D)=>data.me?.role==="admin"?"Leader":groupRoleOf(g);
 const myUploadGroups=():D[]=>{
  const meNow=data.me;if(!meNow)return[];
  return (data.groups||[]).filter((g:D)=>["Uploader","Scanlator"].includes(g.type)
   &&(meNow.role==="admin"||g.ownerId===meNow.id
    ||(GROUP_ROLE_RANK[groupRoleOf(g)]||0)>=2
    ||(data.uploadGroupIds||[]).includes(g.id)))
   .sort((a:D,b:D)=>a.id-b.id);};
 // Chapter source for display: group / Official / translator credit, plus
 // legacy individual-user sources on chapters published before that option
 // was removed (those rows stay as-is; new publishes are group-only).
 const sourceOf=(c:D)=>{
  if(c.sourceType==="official")return{key:"official",type:"official",label:"Official",groupId:0,userId:0};
  if(c.sourceType==="credit"&&c.sourceName)
   return{key:"credit:"+String(c.sourceName).toLowerCase(),type:"credit",label:String(c.sourceName),groupId:0,userId:c.uploaderId||0};
  const g=c.groupId?(data.groups||[]).find((x:D)=>x.id===c.groupId):null;
  // groupName dari bootstrap per chapter; fallback ke daftar groups.
  if((g||c.groupName)&&(c.sourceType==="group"||!c.sourceType))
   return{key:"group:"+(g?.id??c.groupId),type:"group",label:c.groupName||g.name,groupId:g?.id??c.groupId,userId:c.uploaderId||0};
  const u=c.uploaderId?(data.users||[]).find((x:D)=>x.id===c.uploaderId):null;
  if(u)return{key:"user:"+u.id,type:"user",label:dname(u),groupId:0,userId:u.id};
  if(c.sourceName)return{key:"credit:"+String(c.sourceName).toLowerCase(),type:"credit",label:String(c.sourceName),groupId:0,userId:0};
  return{key:"user:0",type:"user",label:"Suica team",groupId:0,userId:0};};
 const SOURCE_TYPE_LABEL:Record<string,string>={group:"Scanlator group",user:"Individual uploader",official:"Official release",credit:"Translator credit"};
 // All translation sources on a series, with coverage + votes.
 const sourcesOf=(seriesId:number)=>{
  const chs=chaptersOf(seriesId);
  const totalNumbers=new Set(chs.map((c:D)=>c.number)).size;
  const votes=(data.sourceVotes||[]).filter((v:D)=>v.seriesId===seriesId);
  const map=new Map<string,D>();
  for(const c of chs){const src=sourceOf(c);
   const cur=map.get(src.key)||{...src,chapters:[],numbers:new Set<number>(),latest:c.createdAt};
   cur.chapters.push(c);cur.numbers.add(c.number);
   if(new Date(c.createdAt)>new Date(cur.latest))cur.latest=c.createdAt;
   map.set(src.key,cur);}
  return[...map.values()].map((src:D)=>{
   const nums=[...src.numbers].sort((a:number,b:number)=>a-b);
   const myVote=votes.find((v:D)=>data.me&&v.userId===data.me.id);
   return{...src,nums,totalNumbers,
    coverage:totalNumbers?Math.round(nums.length/totalNumbers*100):0,
    range:nums.length?(nums.length===1?"Ch. "+nums[0]:"Ch. "+nums[0]+"–"+nums[nums.length-1]):"",
    votes:votes.filter((v:D)=>v.sourceKey===src.key).length,
    totalVotes:votes.length,voted:!!myVote&&myVote.sourceKey===src.key};})
   .sort((a:D,b:D)=>b.votes-a.votes||b.chapters.length-a.chapters.length);};
 // Tiered uploader badge from finished-read points.
 const uploaderTier=(points:number)=>{
  const tiers:[number,string,string][]=[[2500,"Diamond Uploader","#7dd3fc"],[1000,"Platinum Uploader","#e2e8f0"],
   [500,"Gold Uploader","#fbbf24"],[200,"Silver Uploader","#cbd5e1"],[50,"Bronze Uploader","#d97706"],
   [1,"Uploader","var(--accent2)"]];
  for(const [min,label,color] of tiers)if(points>=min)return{label,color,points};
  return null;};
 const isGroupLeader=(uid:number)=>(data.groups||[]).some((g:D)=>["Uploader","Scanlator"].includes(g.type)&&g.ownerId===uid);
 // Group chips labeled with the member's role (profile).
 const userGroupChips=(uid:number)=>{
  const rows=(data.groupMembers||[]).filter((m:D)=>m.userId===uid)
   .map((m:D)=>({m,g:(data.groups||[]).find((g:D)=>g.id===m.groupId)}))
   .filter((x:D)=>x.g)
   .sort((a:D,b:D)=>(GROUP_ROLE_RANK[b.m.role]||0)-(GROUP_ROLE_RANK[a.m.role]||0));
  if(!rows.length)return null;
  return <span className="flex flex-wrap items-center gap-1.5">{rows.map(({m,g}:D)=>(
   <button key={m.id} className="inline-flex items-center gap-1.5 rounded-full py-1 pl-1 pr-2.5 text-[12px] font-medium transition hover:border-sky-400"
    style={{background:"var(--surface-alt)",border:"1px solid var(--border)",color:"var(--text-soft)"}}
    aria-label={`Open group ${g.name}, your role ${normGroupRole(m.role)}`}
    onClick={()=>openGroup(g.id)}>
    <GroupIcon g={g} size={20} round/>
    {g.name}<span className="font-bold" style={{color:"var(--accent-soft)"}}>{normGroupRole(m.role)}</span>
   </button>))}</span>;};
 const canUploadNow=()=>data.me?.role==="admin"||myUploadGroups().length>0;
 const selectedUploadGroupId=(wanted:number)=>{
  const groups=myUploadGroups();
  if(groups.some((g:D)=>g.id===wanted))return wanted;
  return groups[0]?.id||0;};
 // Effective publish source: there is no "publish as myself". The default
 // is the user's first uploader group; a stale/unset group choice (or a
 // legacy "user"/"credit" value) falls back to that first group. Admins
 // may instead pick Official or a translator credit; an admin with no
 // uploader group defaults to Official.
 const effectiveUploadSource=(form:D):{sourceType:string;groupId:number}=>{
  const isAdmin=data.me?.role==="admin";
  if(form.sourceType==="official"&&isAdmin)
   return{sourceType:"official",groupId:0};
  if(form.sourceType==="credit"&&isAdmin)return{sourceType:"credit",groupId:0};
  const groups=myUploadGroups();
  if(groups.some((g:D)=>g.id===form.groupId))
   return{sourceType:"group",groupId:form.groupId};
  if(groups[0])return{sourceType:"group",groupId:groups[0].id};
  return isAdmin?{sourceType:"official",groupId:0}:{sourceType:"group",groupId:0};};
 const submitStartGroup=async()=>{
  if(startGroupBusy)return;
  if(!token){setAuthOpen(true);showToast("Sign in to start an uploader group.");return;}
  const name=startGroupForm.name.trim(),description=startGroupForm.description.trim();
  if(name.length<2){setStartGroupError("Enter your group name.");return;}
  if(description.length<8){setStartGroupError("Tell the admin what your group translates or uploads.");return;}
  setStartGroupBusy(true);setStartGroupError("");
  try{
   const r=await api.act({token,kind:"requestUploaderGroup",payload:JSON.stringify(
    {name,link:startGroupForm.link.trim(),description})});
   if(!r.ok){setStartGroupError(r.message);setStartGroupBusy(false);return;}
   showToast(r.message);qc.invalidateQueries({queryKey:["suica"]});
   setStartGroupOpen(false);setStartGroupForm({name:"",link:"",description:""});
  }catch{setStartGroupError("That didn't send. Check your connection and try again.");}
  setStartGroupBusy(false);};
 const submitSeriesRequest=async()=>{
  if(seriesRequestBusy)return;
  if(!token){setAuthOpen(true);showToast("Sign in to request a series.");return;}
  const title=seriesRequestQ.trim();
  if(title.length<2){setSeriesRequestError("Search for the series title first.");return;}
  setSeriesRequestBusy(true);setSeriesRequestError("");
  try{
   const r=await api.act({token,kind:"requestSeries",payload:JSON.stringify(
    {title,type:seriesRequestForm.format==="Novel"?"Novel":seriesRequestForm.type,
    link:seriesRequestForm.link.trim(),note:seriesRequestForm.note.trim(),
    altTitles:seriesRequestForm.altTitles.trim(),author:seriesRequestForm.author.trim(),
    year:seriesRequestForm.year?Number(seriesRequestForm.year):null,genres:seriesRequestForm.genres.trim()})});
   if(!r.ok){setSeriesRequestError(r.message);setSeriesRequestBusy(false);return;}
   showToast(r.message);qc.invalidateQueries({queryKey:["suica"]});
   setSeriesRequestForm({format:"Comic",type:"Manga",link:"",note:"",altTitles:"",author:"",year:"",genres:""});
  }catch{setSeriesRequestError("That didn't send. Check your connection and try again.");}
  setSeriesRequestBusy(false);};
 const openReport=(targetType:string,targetId:number,label:string)=>{
  if(!token){setAuthOpen(true);showToast("Sign in to report.");return;}
  setReportReason("");setReportFor({targetType,targetId,label});};
 // ----- avatar upload: choose -> crop square in the browser -> compress -> save -----
 const AVATAR_BOX=288;
 const cropScale=(crop:D,zoom:number)=>(AVATAR_BOX/Math.min(crop.w,crop.h))*zoom;
 const clampCrop=(crop:D,zoom:number,pos:{x:number;y:number})=>{const sc=cropScale(crop,zoom);
  return{x:Math.min(0,Math.max(AVATAR_BOX-crop.w*sc,pos.x)),y:Math.min(0,Math.max(AVATAR_BOX-crop.h*sc,pos.y))};};
 const closeAvatarCrop=()=>{if(avatarCrop?.url)URL.revokeObjectURL(avatarCrop.url);setAvatarCrop(null);cropDrag.current=null;};
 const blobToBase64=(blob:Blob)=>new Promise<string>((resolve,reject)=>{const r=new FileReader();
  r.onload=()=>resolve(String(r.result).split(",")[1]||"");r.onerror=()=>reject(new Error("read failed"));r.readAsDataURL(blob);});
 // Gambar di dalam chapter novel di-upload lewat jalur page upload yang
 // sama, lalu disisipkan sebagai /blobs/ lokal atau URL CDN storage situs
 // sendiri. Saat mengedit chapter yang sudah ada, chapterId dikirim supaya
 // server mengecek izin edit chapter itu (leader/uploader/admin).
 const uploadNovelImage=async(file:File,groupId:number,chapterId?:number):Promise<string>=>{
  if(!token)throw new Error("Sign in to upload chapter images.");
  if(file.size>25*1024*1024)throw new Error("That image is over 25 MB. Pick a smaller one.");
  const prepared=await (await loadLazyTools()).compressPageImage(file,chapterPageMaxMb*1000000);
  if(prepared.blob.size>chapterPageMaxMb*1000000)
   throw new Error("That image is still over "+chapterPageMaxMb+" MB after compression. Choose a smaller one.");
  const r=await api.act({token,kind:"chapterPageUpload",payload:JSON.stringify(
   {uploadId:crypto.randomUUID(),index:0,dataBase64:await blobToBase64(prepared.blob),
    mimeType:prepared.mime,groupId,...(chapterId?{chapterId}:{})})});
  if(!r.ok||!r.data)throw new Error(r.message||"Image upload failed. Try again.");
  return /^https?:\/\//.test(r.data)?r.data:"/blobs/"+r.data;};
 // Halaman baru untuk editor chapter bersama (rilis grup / antrean /
 // Admin): di-upload dengan chapterId, server mengecek izin edit chapter
 // itu dan mengembalikan key untuk pageItems.
 const uploadChapterEditPage=(chapterId:number)=>async(blob:Blob,mime:string,index:number):Promise<string>=>{
  if(!token)throw new Error("Sign in to upload chapter pages.");
  const r=await api.act({token,kind:"chapterPageUpload",payload:JSON.stringify(
   {uploadId:crypto.randomUUID(),index,dataBase64:await blobToBase64(blob),
    mimeType:mime,chapterId})});
  if(!r.ok||!r.data)throw new Error(r.message||"Page upload failed. Try again.");
  return r.data;};
 // Simpan editor chapter bersama. Mengembalikan pesan error server, atau
 // null bila sukses (toast + refresh di sini, pemanggil menutup editor).
 const saveChapterEdit=async(kind:"act"|"admin",payload:D):Promise<string|null>=>{
  if(!token)return "Sign in to edit this chapter.";
  try{
   const r=kind==="admin"
    ?await api.admin({token,kind:"chapterUpdate",payload:JSON.stringify(payload)})
    :await api.act({token,kind:"updateUploadChapter",payload:JSON.stringify(payload)});
   if(!r.ok)return r.message||"Saving failed. Try again.";
   showToast(r.message);
   qc.invalidateQueries({queryKey:["suica"]});
   if(kind==="admin")qc.invalidateQueries({queryKey:["suica-admin"]});
   return null;
  }catch{return "That didn't save. Check your connection and try again.";}};
 // ----- comment image: choose -> compress in the browser -> attach to the form -----
 const clearCommentImage=()=>{if(commentImage?.url)URL.revokeObjectURL(commentImage.url);setCommentImage(null);setCommentImageError("");};
 const pickCommentImage=async(file:File|undefined)=>{
  if(!file)return;
  setCommentImageError("");
  if(!Object.values(PAGE_MIME_BY_EXT).includes(file.type)&&!PAGE_MIME_BY_EXT[extOf(file.name)]){
   setCommentImageError("“"+file.name+"” is not an image. Comment images must be JPG, PNG, WebP, or GIF.");return;}
  if(file.size>25*1024*1024){setCommentImageError("That image is over 25 MB. Pick a smaller one.");return;}
  setCommentImageBusy(true);
  try{
   const prepared=await (await loadLazyTools()).compressPageImage(file);
   if(prepared.blob.size>2500000)throw new Error("That image is still too big after compression (max 2.5 MB). Pick a smaller one.");
   if(commentImage?.url)URL.revokeObjectURL(commentImage.url);
   setCommentImage({name:file.name,url:URL.createObjectURL(prepared.blob),
    dataBase64:await blobToBase64(prepared.blob),mimeType:prepared.mime});
  }catch(e){setCommentImageError(e instanceof Error?e.message:"We couldn't read that image. Try a different file.");}
  setCommentImageBusy(false);};

 // ----- group icon/banner upload (raw file, server validates type/size) -----
 const pickGroupArt=async(g:D,artKind:"icon"|"banner",file:File|undefined)=>{
  if(!file)return;
  if(!["image/jpeg","image/png","image/webp","image/gif"].includes(file.type)){
   showToast("Group art must be JPG, PNG, WebP, or GIF.");return;}
  if(file.size>4000000){showToast("That image is too big. Pick one under 4 MB.");return;}
  act("groupArtUpload",{groupId:g.id,artKind,mimeType:file.type,
   dataBase64:await blobToBase64(file)});};
 // ----- saved media / moment image upload -----
 const pickMomentImage=async(file:File|undefined)=>{
  if(!file)return;
  if(!momentForm.seriesId){showToast("Choose a series for this saved media first.");return;}
  if(!["image/jpeg","image/png","image/webp","image/gif"].includes(file.type)){
   showToast("Saved media images must be JPG, PNG, WebP, or GIF.");return;}
  if(file.size>2500000){showToast("That image is too big. Pick one under 2.5 MB.");return;}
  act("moment",{seriesId:momentForm.seriesId,note:momentForm.note.trim()||"Saved media",
   imageMimeType:file.type,imageBase64:await blobToBase64(file)});
  setMomentForm({seriesId:momentForm.seriesId,note:""});};

 // ----- group custom emojis: stage (single / multi / ZIP) -> preview -> upload -----
 const groupEmojisOf=(gid:number):D[]=>((data.groupEmojis||[]) as D[])
  .filter((e:D)=>e.groupId===gid&&e.url).sort((a:D,b:D)=>a.name.localeCompare(b.name));
 const emojiAnimated=async(blob:Blob,mime:string)=>{
  try{const b=new Uint8Array(await blob.arrayBuffer());
   if(mime==="image/gif"){let n=0;for(let i=0;i+1<b.length;i++)
     if(b[i]===0x21&&b[i+1]===0xf9){n++;if(n>1)return true;}return false;}
   if(mime==="image/webp"){for(let i=12;i+3<b.length;i++)
     if(b[i]===0x41&&b[i+1]===0x4e&&b[i+2]===0x49&&b[i+3]===0x4d)return true;}
  }catch{/* preview badge only */}
  return false;};
 // Validates one emoji file. GIFs (and small-enough stills) keep their exact
 // bytes so animation/transparency survive; only oversized stills are
 // downscaled in the browser to fit 512px / 2 MB.
 const prepareEmoji=async(name:string,blob:Blob):Promise<D>=>{
  const mime=PAGE_MIME_BY_EXT[extOf(name)]||blob.type;
  if(!Object.values(PAGE_MIME_BY_EXT).includes(mime))
   throw new Error("“"+name+"” is not a JPG, PNG, WebP, or GIF image.");
  const animated=await emojiAnimated(blob,mime);
  let bmp:ImageBitmap;
  try{bmp=await createImageBitmap(blob);}
  catch{throw new Error("“"+name+"” could not be read as an image.");}
  const w=bmp.width,h=bmp.height;
  if(w<8||h<8){bmp.close();throw new Error("“"+name+"” is only "+w+"×"+h+" px — emojis need at least 8×8 px.");}
  const tooBigDim=w>EMOJI_MAX_DIM||h>EMOJI_MAX_DIM;
  if((mime==="image/gif"||animated)&&(tooBigDim||blob.size>EMOJI_MAX_BYTES)){bmp.close();
   throw new Error("“"+name+"” is "+w+"×"+h+" px / "+fmtBytes(blob.size)
    +" — animated emojis are kept as-is, so they must already fit "+EMOJI_MAX_DIM+"×"+EMOJI_MAX_DIM+" px and 2 MB.");}
  if(!tooBigDim&&blob.size<=EMOJI_MAX_BYTES){bmp.close();
   return{blob,mime,width:w,height:h,animated};}
  const scale=Math.min(1,EMOJI_MAX_DIM/w,EMOJI_MAX_DIM/h);
  const tw=Math.max(1,Math.round(w*scale)),th=Math.max(1,Math.round(h*scale));
  const canvas=document.createElement("canvas");canvas.width=tw;canvas.height=th;
  const cx=canvas.getContext("2d");if(!cx){bmp.close();throw new Error("“"+name+"” could not be resized in this browser.");}
  cx.drawImage(bmp,0,0,tw,th);bmp.close();
  let out=await new Promise<Blob|null>(r=>canvas.toBlob(r,"image/png"));
  if(!out||out.size>EMOJI_MAX_BYTES)
   out=await new Promise<Blob|null>(r=>canvas.toBlob(r,"image/webp",0.9));
  if(!out||out.size>EMOJI_MAX_BYTES)
   out=await new Promise<Blob|null>(r=>canvas.toBlob(r,"image/jpeg",0.85));
  if(!out||out.size>EMOJI_MAX_BYTES)
   throw new Error("“"+name+"” is still over 2 MB after resizing. Choose a smaller image.");
  return{blob:out,mime:out.type,width:tw,height:th,animated:false};};
 const stageEmojiFiles=async(files:File[],g:D)=>{
  if(!files.length||emojiBusy)return;
  setEmojiBusy(true);setEmojiError("");
  const existing=groupEmojisOf(g.id);
  const staged=emojiStageGroup===g.id?emojiStage:[];
  const taken=new Set([...existing.map((e:D)=>e.name),...staged.map((e:D)=>e.name)]);
  let room=EMOJI_MAX_PER_GROUP-existing.length-staged.length;
  const problems:string[]=[];const added:D[]=[];
  const items:{name:string;blob:Blob}[]=[];
  for(const f of files){
   if(/\.(zip|cbz)$/i.test(f.name)){
    try{items.push(...await (await loadLazyTools()).extractZipImages(f,{skipNonImages:true,maxEntries:EMOJI_MAX_PER_GROUP}));}
    catch(e){problems.push(e instanceof Error?e.message:"“"+f.name+"” could not be extracted.");}}
   else items.push({name:f.name,blob:f});}
  for(const item of items){
   if(room<=0){problems.push(g.name+" can have at most "+EMOJI_MAX_PER_GROUP
     +" emojis — extra images were not added.");break;}
   let name=sanitizeEmojiName(item.name);
   if(!name){problems.push("“"+item.name+"” has no usable emoji name — rename the file with letters/numbers.");continue;}
   if(taken.has(name)){let n=2;while(taken.has(name+"_"+n))n++;name=name+"_"+n;}
   try{const prep=await prepareEmoji(item.name,item.blob);
    taken.add(name);room--;
    added.push({id:Math.random().toString(36).slice(2)+Date.now().toString(36)+added.length,
     name,fileName:item.name,url:URL.createObjectURL(prep.blob),...prep});}
   catch(e){problems.push(e instanceof Error?e.message:"“"+item.name+"” could not be added.");}}
  if(emojiStageGroup!==g.id)staged.forEach((e:D)=>{if(e.url)URL.revokeObjectURL(e.url);});
  setEmojiStageGroup(g.id);setEmojiStage([...staged,...added]);
  if(problems.length)setEmojiError(problems.slice(0,4).join(" ")
   +(problems.length>4?" (+"+(problems.length-4)+" more)":""));
  else if(added.length)showToast(added.length+" emoji"+(added.length>1?"s":"")
   +" ready — check the names, then upload.");
  setEmojiBusy(false);};
 const removeStagedEmoji=(id:string)=>{
  setEmojiStage((rows:D[])=>{rows.filter((e:D)=>e.id===id)
   .forEach((e:D)=>{if(e.url)URL.revokeObjectURL(e.url);});
   return rows.filter((e:D)=>e.id!==id);});};
 const clearStagedEmojis=()=>{
  emojiStage.forEach((e:D)=>{if(e.url)URL.revokeObjectURL(e.url);});
  setEmojiStage([]);setEmojiProgress(null);};
 const uploadStagedEmojis=async(g:D)=>{
  if(emojiBusy||!emojiStage.length||emojiStageGroup!==g.id)return;
  if(!token){setAuthOpen(true);showToast("Sign in to upload group emojis.");return;}
  setEmojiBusy(true);setEmojiError("");
  const rows=[...emojiStage];const failed:D[]=[];let done=0;
  setEmojiProgress({done:0,total:rows.length});
  for(const row of rows){
   const name=sanitizeEmojiName(row.name);
   try{
    if(!name)throw new Error("Give “"+row.fileName+"” a name with letters or numbers.");
    const r=await api.act({token,kind:"groupEmojiUpload",payload:JSON.stringify(
     {groupId:g.id,name,mimeType:row.mime,dataBase64:await blobToBase64(row.blob)})});
    if(!r.ok)throw new Error(r.message);
    if(row.url)URL.revokeObjectURL(row.url);
   }catch(e){failed.push({...row,name:name||row.name,
     error:e instanceof Error?e.message:"Upload failed."});}
   done++;setEmojiProgress({done,total:rows.length});}
  setEmojiStage(failed);
  qc.invalidateQueries({queryKey:["suica"]});
  const okCount=rows.length-failed.length;
  if(okCount)showToast(okCount+" emoji"+(okCount>1?"s":"")+" added to "+g.name+".");
  if(failed.length)setEmojiError(failed.map((e:D)=>":"+e.name+": — "+e.error).slice(0,4).join(" "));
  setEmojiBusy(false);
  window.setTimeout(()=>setEmojiProgress(null),1200);};
 // ----- upload workflow: duplicate search -> manual form -> chapter queue -----
 const openChapterUpload=(seriesId:number)=>{
  const last=data.chapters.filter((c:D)=>c.seriesId===seriesId&&(!c.status||c.status==="published"||c.status==="scheduled"))
   .sort((a:D,b:D)=>a.number-b.number).slice(-1)[0];
  let savedContent="";
  try{savedContent=localStorage.getItem("suica-chapter-draft-"+seriesId)||"";}catch{/* private mode */}
  setChapterForm(f=>({...f,seriesId,number:(last?.number||0)+1,title:"",content:savedContent,volume:"",scheduledAt:""}));
  setChapterBatches([]);setChapterError("");setChapterProgress(null);
  setUploadStep("chapter");go({name:"upload"});
  void loadDraftBatches(seriesId).then(rows=>{
   if(rows.length){setChapterBatches(rows);
    showToast("Restored "+rows.length+" autosaved draft chapter"+(rows.length>1?"s":"")+" for this series.");}});};
 const searchDuplicates=async()=>{
  const q=dupQ.trim();
  if(q.length<2){setDupError("Type at least 2 characters to search.");return;}
  if(!token){setAuthOpen(true);showToast("Sign in to upload.");return;}
  setDupBusy(true);setDupError("");setCandidates([]);
  try{
   const r=await api.act({token,kind:"searchCandidates",payload:JSON.stringify(
    {query:q,groupId:effectiveUploadSource(uploadForm).groupId})});
   if(!r.ok){setDupError(r.message);setDupBusy(false);return;}
   setCandidates(r.data?JSON.parse(r.data):[]);
   setDupSearchedFor(q);
  }catch{setDupError("External search failed. Check your connection, or use “Can't find it” to add it manually.");setDupSearchedFor(q);}
  setDupBusy(false);};
 const [candidateBusy,setCandidateBusy]=useState("");
 const useCandidate=async(c:D)=>{
  // Choosing an external candidate creates the series on Suica (pending
  // review for new uploaders) and goes to Edit Series for that series,
  // so its details and characters can be finished first.
  if(candidateBusy)return;
  if(!token){setAuthOpen(true);showToast("Sign in to upload.");return;}
  const source=effectiveUploadSource(uploadForm);
  if(source.sourceType==="credit"&&uploadForm.sourceName.trim().length<2){
   setDupError("Enter the translator credit in “Publish as” above first.");return;}
  setCandidateBusy(c.source+"-"+c.externalId);setDupError("");
  try{
   const r=await api.act({token,kind:"createSeries",payload:JSON.stringify({
    title:c.title,altTitles:c.altTitles||"",type:c.type||"Manga",status:c.status||"Ongoing",
    genres:c.genres||"Fantasy",tags:c.tags||"",synopsis:c.synopsis||"",author:c.author||"",
    artist:c.artist||"",year:c.year||new Date().getFullYear(),adult:!!c.adult,aiAssistance:"",
    groupId:source.groupId,sourceType:source.sourceType,sourceName:uploadForm.sourceName,candidateCoverUrl:c.coverUrl||"",
    externalSource:c.source||"",externalId:c.externalId||"",coverDataBase64:"",coverMimeType:""})});
   if(!r.ok){setDupError(r.message);setCandidateBusy("");return;}
   showToast(r.message);qc.invalidateQueries({queryKey:["suica"]});
   const seriesId=Number(r.data)||0;
   setDupQ("");setDupSearchedFor("");setCandidates([]);
   setUploadStep("hub");
   if(seriesId)openEditSeries(seriesId);
  }catch{setDupError("Creating the series failed. Check your connection and try again.");}
  setCandidateBusy("");};
 const cantFindIt=()=>{
  setUploadForm(f=>({...f,title:dupQ.trim(),altTitles:"",synopsis:"",author:"",artist:"",
   candidateCoverUrl:"",externalSource:"Manual",externalId:""}));
  clearNewCover();setNewSeriesError("");setUploadStep("manual");};
 // Draft autosave: chapter metadata + novel text survive a reload on this device.
 useEffect(()=>{
  if(uploadStep!=="chapter"||!chapterForm.seriesId)return;
  const timer=window.setTimeout(()=>{
   try{
    localStorage.setItem("suica-chapter-draft-"+chapterForm.seriesId,chapterForm.content);
    localStorage.setItem("suica-upload-meta",JSON.stringify({seriesId:chapterForm.seriesId,
     edition:chapterForm.edition,batches:chapterBatches.map((b:D)=>({name:b.name,number:b.number,
      title:b.title,volume:b.volume,edition:b.edition,pages:b.pages.length}))}));
    setDraftSavedAt(new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}));
   }catch{/* storage full/blocked */}
   if(chapterBatches.length)void saveDraftBatches(chapterForm.seriesId,chapterBatches);
  },700);
  return()=>window.clearTimeout(timer);
 },[uploadStep,chapterForm,chapterBatches]);
 // ----- chapter batches: each .cbz/.zip/folder becomes one queued chapter -----
 const addChapterFiles=async(fileList:FileList|File[])=>{
  const files=Array.from(fileList);if(!files.length)return;
  setChapterError("");
  const problems:string[]=[];
  const newBatches:D[]=[];
  const looseByFolder=new Map<string,{name:string;blob:Blob}[]>();
  const mkPages=(items:{name:string;blob:Blob}[])=>{
   const accepted:D[]=[];let total=0;
   for(const item of items){
    if(accepted.length>=chapterMaxPages){problems.push("A chapter can have at most "+chapterMaxPages+" pages; extra images were not added.");break;}
    if(item.blob.size>PAGE_MAX_FILE){problems.push("“"+item.name+"” is over 25 MB and was skipped.");continue;}
    if(total+item.blob.size>chapterMaxTotalMb*1024*1024){problems.push("Chapter pages total over "+chapterMaxTotalMb+" MB; later images were not added.");break;}
    total+=item.blob.size;
    accepted.push({id:Math.random().toString(36).slice(2)+Date.now().toString(36)+accepted.length,
     name:item.name,blob:item.blob,url:URL.createObjectURL(item.blob),size:item.blob.size,status:"ready"});}
   return accepted;};
  const pushBatch=(name:string,items:{name:string;blob:Blob}[])=>{
   const pages=mkPages(items);
   if(!pages.length)return;
   const meta=parseChapterMeta(name);
   const siblings=[...chapterBatches,...newBatches];
   const nextNumber=meta.number??((siblings.length?siblings[siblings.length-1].number:chapterForm.number-1)+1);
   newBatches.push({id:Math.random().toString(36).slice(2)+Date.now().toString(36)+newBatches.length,
    name,number:nextNumber,title:meta.title,volume:meta.volume??chapterForm.volume,
    edition:chapterForm.edition,pages,expanded:newBatches.length===0&&chapterBatches.length===0});};
  for(const f of files){
   const rel=(f as D).webkitRelativePath as string|undefined;
   if(["zip","cbz"].includes(extOf(f.name))||f.type==="application/zip"||f.type==="application/x-zip-compressed"){
    if(f.size>chapterMaxTotalMb*1024*1024){problems.push("“"+f.name+"” is over "+chapterMaxTotalMb+" MB. Split it into smaller archives.");continue;}
    setChapterExtracting("Extracting "+f.name+"…");
    try{pushBatch(f.name,await (await loadLazyTools()).extractZipImages(f));}
    catch(e){problems.push(e instanceof Error?e.message:"That archive could not be extracted.");}
    setChapterExtracting("");
   }else if(PAGE_MIME_BY_EXT[extOf(f.name)]||Object.values(PAGE_MIME_BY_EXT).includes(f.type)){
    const folder=rel&&rel.includes("/")?rel.split("/")[0]!:"";
    const arr=looseByFolder.get(folder)||[];arr.push({name:f.name,blob:f});looseByFolder.set(folder,arr);
   }else problems.push("“"+f.name+"” is not an image, .cbz, or .zip and was skipped.");}
  for(const [folder,items] of looseByFolder){
   items.sort((a,b)=>naturalCmp(a.name,b.name));
   pushBatch(folder||("Chapter "+chapterForm.number+" images"),items);}
  if(newBatches.length){
   setChapterBatches(prev=>[...prev,...newBatches]);
   showToast(newBatches.length+" chapter"+(newBatches.length>1?"s":"")+" added to the queue — check numbers, then publish.");}
  if(problems.length)setChapterError(problems.join(" "));
 };
 const updateBatch=(id:string,patch:D)=>setChapterBatches(prev=>prev.map((b:D)=>b.id===id?{...b,...patch}:b));
 const removeBatch=(id:string)=>setChapterBatches(prev=>{
  const gone=prev.find((b:D)=>b.id===id);
  gone?.pages.forEach((x:D)=>URL.revokeObjectURL(x.url));
  const next=prev.filter((b:D)=>b.id!==id);
  if(!next.length&&chapterForm.seriesId)void clearDraftBatches(chapterForm.seriesId);
  return next;});
 const moveBatchPage=(batchId:string,pageId:string,dir:number)=>setChapterBatches(prev=>prev.map((b:D)=>{
  if(b.id!==batchId)return b;
  const i=b.pages.findIndex((x:D)=>x.id===pageId),j=i+dir;
  if(i<0||j<0||j>=b.pages.length)return b;
  const pages=[...b.pages];const [it]=pages.splice(i,1);pages.splice(j,0,it);
  return{...b,pages};}));
 const removeBatchPage=(batchId:string,pageId:string)=>setChapterBatches(prev=>prev.map((b:D)=>{
  if(b.id!==batchId)return b;
  const gone=b.pages.find((x:D)=>x.id===pageId);if(gone)URL.revokeObjectURL(gone.url);
  return{...b,pages:b.pages.filter((x:D)=>x.id!==pageId)};}));
 const setBatchPageStatus=(batchId:string,pageId:string,status:string)=>
  setChapterBatches(prev=>prev.map((b:D)=>b.id!==batchId?b
   :{...b,pages:b.pages.map((x:D)=>x.id===pageId?{...x,status}:x)}));
 // One publish button for the whole queue: draft / ready / publish intent.
 const submitBatches=async(intent:"draft"|"ready"|"publish")=>{
  const source=effectiveUploadSource(chapterForm);
  if(source.sourceType==="credit"&&chapterForm.sourceName.trim().length<2){
   setChapterError("Enter the translator credit for this source first.");return;}
  const ser=data.series.find((s:D)=>s.id===chapterForm.seriesId);
  if(!ser){setChapterError("Choose a series first.");return;}
  if(!token){setAuthOpen(true);showToast("Sign in to upload a chapter.");return;}
  setChapterError("");
  const scheduledAt=chapterForm.scheduledAt?new Date(chapterForm.scheduledAt).toISOString():"";
  if(ser.type==="Novel"){
   if(!novelContentToText(chapterForm.content)&&!/<img[\s>]/i.test(chapterForm.content)){setChapterError("Write the chapter text first.");return;}
   setChapterBusy(true);setChapterProgress({percent:55,status:"Saving chapter…"});
   try{
    const r=await api.act({token,kind:"createChapter",payload:JSON.stringify(
     {seriesId:chapterForm.seriesId,number:chapterForm.number,title:chapterForm.title,
      content:chapterForm.content,pageKeys:[],groupId:source.groupId,
      sourceType:source.sourceType,sourceName:chapterForm.sourceName,
      edition:chapterForm.edition,volume:chapterForm.volume,intent,scheduledAt})});
    if(!r.ok)throw new Error(r.message);
    setChapterProgress({percent:100,status:r.message});showToast(r.message);
    qc.invalidateQueries({queryKey:["suica"]});
    try{localStorage.removeItem("suica-chapter-draft-"+chapterForm.seriesId);}catch{/* noop */}
    setChapterForm(f=>({...f,number:f.number+1,title:"",content:"",scheduledAt:""}));
    window.setTimeout(()=>setChapterProgress(null),3200);
   }catch(e){setChapterProgress(null);setChapterError(e instanceof Error?e.message:"Saving failed. Try again.");}
   setChapterBusy(false);return;
  }
  if(!chapterBatches.length){setChapterError("Drop at least one .cbz/.zip, a folder of images, or page images first.");return;}
  const batches=chapterBatches;
  const totalPages=batches.reduce((a:number,b:D)=>a+b.pages.length,0)||1;
  let donePages=0;const results:string[]=[];
  setChapterBusy(true);
  try{
   for(const batch of batches){
    if(!batch.pages.length)throw new Error("“"+batch.name+"” has no pages left. Remove it or add images.");
    const uploadId=crypto.randomUUID();const keys:string[]=[];
    for(let i=0;i<batch.pages.length;i++){
     const pg=batch.pages[i];
     setBatchPageStatus(batch.id,pg.id,"compressing");
     setChapterProgress({percent:Math.round(donePages/totalPages*94),
      status:"Ch. "+batch.number+" — preparing page "+(i+1)+" of "+batch.pages.length});
     const prepared=await (await loadLazyTools()).compressPageImage(pg.blob,chapterPageMaxMb*1000000);
     if(prepared.blob.size>chapterPageMaxMb*1000000){setBatchPageStatus(batch.id,pg.id,"error");
      throw new Error("Ch. "+batch.number+" page "+(i+1)+" (“"+pg.name+"”) is still over "+chapterPageMaxMb+" MB after compression.");}
     setBatchPageStatus(batch.id,pg.id,"uploading");
     const r=await api.act({token,kind:"chapterPageUpload",payload:JSON.stringify(
      {uploadId,index:i,dataBase64:await blobToBase64(prepared.blob),mimeType:prepared.mime,
       groupId:source.groupId})});
     if(!r.ok||!r.data){setBatchPageStatus(batch.id,pg.id,"error");
      throw new Error("Ch. "+batch.number+" page "+(i+1)+" failed: "+r.message);}
     keys.push(r.data);donePages++;setBatchPageStatus(batch.id,pg.id,"done");
     setChapterProgress({percent:Math.round(donePages/totalPages*94),
      status:"Uploaded "+donePages+" of "+totalPages+" pages"});}
    const r=await api.act({token,kind:"createChapter",payload:JSON.stringify(
     {seriesId:chapterForm.seriesId,number:batch.number,title:batch.title,pageKeys:keys,
      groupId:source.groupId,sourceType:source.sourceType,sourceName:chapterForm.sourceName,edition:batch.edition,volume:batch.volume,
      intent,scheduledAt})});
    if(!r.ok)throw new Error(r.message);
    results.push(r.message);}
   setChapterProgress({percent:100,status:results.join(" ")});
   showToast(results.length===1?results[0]!:results.length+" chapters processed. "+results.join(" "));
   qc.invalidateQueries({queryKey:["suica"]});
   batches.forEach((b:D)=>b.pages.forEach((x:D)=>URL.revokeObjectURL(x.url)));
   setChapterBatches([]);void clearDraftBatches(chapterForm.seriesId);
   setChapterForm(f=>({...f,scheduledAt:""}));
   window.setTimeout(()=>setChapterProgress(null),4200);
  }catch(e){
   setChapterProgress(null);
   setChapterError((e instanceof Error?e.message:"Upload failed.")+" Your queue is still here — fix the problem and try again.");
  }
  setChapterBusy(false);
 };
 const uploadAvatar=async(dataBase64:string,mimeType:string)=>{
  setAvatarBusy(true);setAvatarError("");
  try{const r=await api.act({token,kind:"avatarUpload",payload:JSON.stringify({dataBase64,mimeType})});
   if(r.ok){showToast(r.message);closeAvatarCrop();qc.invalidateQueries({queryKey:["suica"]});}
   else setAvatarError(r.message);
  }catch{setAvatarError("The upload didn't go through. Check your connection and try again.");}
  setAvatarBusy(false);};
 const onAvatarFile=async(file:File|undefined)=>{
  if(!file)return;setAvatarError("");
  const okTypes=["image/jpeg","image/png","image/webp","image/gif"];
  if(!okTypes.includes(file.type)){setAvatarError("Choose a JPG, PNG, WebP, or GIF image.");return;}
  if(file.type==="image/gif"){
   if(file.size>2*1024*1024){setAvatarError("Animated GIF avatars must be under 2 MB.");return;}
   try{await uploadAvatar(await blobToBase64(file),"image/gif");}catch{setAvatarError("We couldn't read that GIF. Try a different file.");}
   return;}
  if(file.size>10*1024*1024){setAvatarError("That image is over 10 MB. Pick a smaller one.");return;}
  const url=URL.createObjectURL(file);const img=new Image();
  img.onload=()=>{const crop={url,w:img.naturalWidth,h:img.naturalHeight};
   if(!crop.w||!crop.h){URL.revokeObjectURL(url);setAvatarError("We couldn't read that image. Try a different file.");return;}
   setCropZoom(1);const sc=cropScale(crop,1);
   setCropPos({x:(AVATAR_BOX-crop.w*sc)/2,y:(AVATAR_BOX-crop.h*sc)/2});setAvatarCrop(crop);};
  img.onerror=()=>{URL.revokeObjectURL(url);setAvatarError("We couldn't read that image. Try a different file.");};
  img.src=url;};
 const saveAvatarCrop=async()=>{
  if(!avatarCrop||avatarBusy)return;setAvatarBusy(true);setAvatarError("");
  try{const img=new Image();await new Promise<void>((resolve,reject)=>{img.onload=()=>resolve();img.onerror=()=>reject(new Error("load"));img.src=avatarCrop.url;});
   const sc=cropScale(avatarCrop,cropZoom);const side=AVATAR_BOX/sc;
   const canvas=document.createElement("canvas");canvas.width=512;canvas.height=512;
   const cx=canvas.getContext("2d");if(!cx)throw new Error("canvas");
   cx.drawImage(img,-cropPos.x/sc,-cropPos.y/sc,side,side,0,0,512,512);
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",0.88));
   if(!blob)throw new Error("encode");
   setAvatarBusy(false);await uploadAvatar(await blobToBase64(blob),"image/jpeg");
  }catch{setAvatarBusy(false);setAvatarError("We couldn't process that image. Try a different file.");}};
 const removeAvatar=async()=>{
  if(avatarBusy)return;setAvatarBusy(true);setAvatarError("");
  try{const r=await api.act({token,kind:"avatarRemove",payload:"{}"});
   if(r.ok){showToast(r.message);qc.invalidateQueries({queryKey:["suica"]});}else setAvatarError(r.message);
  }catch{setAvatarError("Could not remove the avatar. Try again.");}
  setAvatarBusy(false);};
 // ----- profile banner upload: choose -> crop wide (3:1) -> compress -> save -----
 const BANNER_BOX={w:336,h:112};
 const bannerScale=(crop:D,zoom:number)=>Math.max(BANNER_BOX.w/crop.w,BANNER_BOX.h/crop.h)*zoom;
 const clampBanner=(crop:D,zoom:number,pos:{x:number;y:number})=>{const sc=bannerScale(crop,zoom);
  return{x:Math.min(0,Math.max(BANNER_BOX.w-crop.w*sc,pos.x)),y:Math.min(0,Math.max(BANNER_BOX.h-crop.h*sc,pos.y))};};
 const closeBannerCrop=()=>{if(bannerCrop?.url)URL.revokeObjectURL(bannerCrop.url);setBannerCrop(null);bannerDrag.current=null;};
 const uploadBanner=async(dataBase64:string,mimeType:string)=>{
  setBannerBusy(true);setBannerError("");
  try{const r=await api.act({token,kind:"profileBannerUpload",payload:JSON.stringify({dataBase64,mimeType})});
   if(r.ok){showToast(r.message);closeBannerCrop();qc.invalidateQueries({queryKey:["suica"]});}
   else setBannerError(r.message);
  }catch{setBannerError("The upload didn't go through. Check your connection and try again.");}
  setBannerBusy(false);};
 const onBannerFile=async(file:File|undefined)=>{
  if(!file)return;setBannerError("");
  const okTypes=["image/jpeg","image/png","image/webp","image/gif"];
  if(!okTypes.includes(file.type)){setBannerError("Choose a JPG, PNG, WebP, or GIF image.");return;}
  if(file.type==="image/gif"){
   if(file.size>2*1024*1024){setBannerError("Animated GIF banners must be under 2 MB.");return;}
   try{await uploadBanner(await blobToBase64(file),"image/gif");}catch{setBannerError("We couldn't read that GIF. Try a different file.");}
   return;}
  if(file.size>10*1024*1024){setBannerError("That image is over 10 MB. Pick a smaller one.");return;}
  const url=URL.createObjectURL(file);const img=new Image();
  img.onload=()=>{const crop={url,w:img.naturalWidth,h:img.naturalHeight};
   if(!crop.w||!crop.h){URL.revokeObjectURL(url);setBannerError("We couldn't read that image. Try a different file.");return;}
   setBannerZoom(1);const sc=bannerScale(crop,1);
   setBannerPos({x:(BANNER_BOX.w-crop.w*sc)/2,y:(BANNER_BOX.h-crop.h*sc)/2});setBannerCrop(crop);};
  img.onerror=()=>{URL.revokeObjectURL(url);setBannerError("We couldn't read that image. Try a different file.");};
  img.src=url;};
 const saveBannerCrop=async()=>{
  if(!bannerCrop||bannerBusy)return;setBannerBusy(true);setBannerError("");
  try{const img=new Image();await new Promise<void>((resolve,reject)=>{img.onload=()=>resolve();img.onerror=()=>reject(new Error("load"));img.src=bannerCrop.url;});
   const sc=bannerScale(bannerCrop,bannerZoom);
   const canvas=document.createElement("canvas");canvas.width=1500;canvas.height=500;
   const cx=canvas.getContext("2d");if(!cx)throw new Error("canvas");
   cx.drawImage(img,-bannerPos.x/sc,-bannerPos.y/sc,BANNER_BOX.w/sc,BANNER_BOX.h/sc,0,0,1500,500);
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",0.86));
   if(!blob)throw new Error("encode");
   setBannerBusy(false);await uploadBanner(await blobToBase64(blob),"image/jpeg");
  }catch{setBannerBusy(false);setBannerError("We couldn't process that image. Try a different file.");}};
 const removeBanner=async()=>{
  if(bannerBusy)return;setBannerBusy(true);setBannerError("");
  try{const r=await api.act({token,kind:"profileBannerRemove",payload:"{}"});
   if(r.ok){showToast(r.message);qc.invalidateQueries({queryKey:["suica"]});}else setBannerError(r.message);
  }catch{setBannerError("Could not remove the banner. Try again.");}
  setBannerBusy(false);};
 // ----- series cover/banner upload: choose -> crop -> compress -> save -----
 const ART_BOX={cover:{w:240,h:360,outW:600,outH:900},banner:{w:336,h:126,outW:1280,outH:480}};
 const artScale=(crop:D,zoom:number)=>{const box=ART_BOX[crop.kind as "cover"|"banner"];
  return Math.max(box.w/crop.w,box.h/crop.h)*zoom;};
 const clampArt=(crop:D,zoom:number,pos:{x:number;y:number})=>{const box=ART_BOX[crop.kind as "cover"|"banner"];const sc=artScale(crop,zoom);
  return{x:Math.min(0,Math.max(box.w-crop.w*sc,pos.x)),y:Math.min(0,Math.max(box.h-crop.h*sc,pos.y))};};
 const closeArtCrop=()=>{if(artCrop?.url)URL.revokeObjectURL(artCrop.url);setArtCrop(null);artDrag.current=null;};
 const pickArt=(seriesId:number,kind:"cover"|"banner")=>{artTargetRef.current={seriesId,kind};setArtError("");artFileRef.current?.click();};
 const pickNewCover=()=>{artTargetRef.current={kind:"cover",forNewSeries:true};setArtError("");setNewSeriesError("");artFileRef.current?.click();};
 const clearNewCover=()=>{if(newCover?.url)URL.revokeObjectURL(newCover.url);setNewCover(null);};
 const onArtFile=(file:File|undefined)=>{
  const target=artTargetRef.current;if(!file||!target)return;setArtError("");
  if(!["image/jpeg","image/png","image/webp"].includes(file.type)){showToast("Choose a JPG, PNG, or WebP image.");return;}
  if(file.size>12*1024*1024){showToast("That image is over 12 MB. Pick a smaller one.");return;}
  const url=URL.createObjectURL(file);const img=new Image();
  img.onload=()=>{const crop={...target,url,w:img.naturalWidth,h:img.naturalHeight};
   if(!crop.w||!crop.h){URL.revokeObjectURL(url);showToast("That image could not be read.");return;}
   setArtZoom(1);const box=ART_BOX[target.kind as "cover"|"banner"];const sc=artScale(crop,1);
   setArtPos({x:(box.w-crop.w*sc)/2,y:(box.h-crop.h*sc)/2});setArtCrop(crop);};
  img.onerror=()=>{URL.revokeObjectURL(url);showToast("That image could not be read.");};
  img.src=url;};
 const saveArtCrop=async()=>{
  if(!artCrop||artBusy)return;setArtBusy(true);setArtError("");
  try{const img=new Image();await new Promise<void>((resolve,reject)=>{img.onload=()=>resolve();img.onerror=()=>reject(new Error("load"));img.src=artCrop.url;});
   const box=ART_BOX[artCrop.kind as "cover"|"banner"];const sc=artScale(artCrop,artZoom);
   const canvas=document.createElement("canvas");canvas.width=box.outW;canvas.height=box.outH;
   const cx=canvas.getContext("2d");if(!cx)throw new Error("canvas");
   cx.drawImage(img,-artPos.x/sc,-artPos.y/sc,box.w/sc,box.h/sc,0,0,box.outW,box.outH);
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",0.86));
   if(!blob)throw new Error("encode");
   if(artCrop.forNewSeries){
    // New series cover: keep the cropped/compressed image in the form and
    // send it with createSeries, which stores it as the series cover.
    const dataBase64=await blobToBase64(blob);
    if(newCover?.url)URL.revokeObjectURL(newCover.url);
    setNewCover({url:URL.createObjectURL(blob),dataBase64,mimeType:"image/jpeg",size:blob.size});
    closeArtCrop();showToast("Cover ready — it will be saved with the series.");
    setArtBusy(false);return;}
   const r=await api.act({token,kind:artCrop.kind==="cover"?"coverUpload":"bannerUpload",
    payload:JSON.stringify({seriesId:artCrop.seriesId,dataBase64:await blobToBase64(blob),mimeType:"image/jpeg"})});
   if(r.ok){showToast(r.message);closeArtCrop();qc.invalidateQueries({queryKey:["suica"]});qc.invalidateQueries({queryKey:["suica-admin"]});}
   else setArtError(r.message);
  }catch{setArtError("We couldn't process that image. Try a different file.");}
  setArtBusy(false);};
 const submitNewSeries=async()=>{
  if(newSeriesBusy)return;
  if(!token){setAuthOpen(true);showToast("Sign in to publish a series.");return;}
  if(!uploadForm.title.trim()){setNewSeriesError("Give the series a title first.");return;}
  const source=effectiveUploadSource(uploadForm);
  if(source.sourceType==="credit"&&uploadForm.sourceName.trim().length<2){
   setNewSeriesError("Enter the translator credit for this source first.");return;}
  setNewSeriesBusy(true);setNewSeriesError("");
  try{
   const r=await api.act({token,kind:"createSeries",payload:JSON.stringify(
    {...uploadForm,type:uploadForm.format==="Novel"?"Novel":uploadForm.type,
     groupId:source.groupId,sourceType:source.sourceType,
     coverDataBase64:newCover?.dataBase64||"",coverMimeType:newCover?.mimeType||""})});
   if(!r.ok){setNewSeriesError(r.message);setNewSeriesBusy(false);return;}
   showToast(r.message);qc.invalidateQueries({queryKey:["suica"]});
   clearNewCover();
   setUploadForm({title:"",altTitles:"",format:"Comic",type:"Manga",status:"Ongoing",genres:"Fantasy",tags:"",synopsis:"",author:"",artist:"",year:new Date().getFullYear(),adult:false,aiAssistance:"",groupId:source.groupId,sourceType:source.sourceType,sourceName:uploadForm.sourceName,candidateCoverUrl:"",externalSource:"Manual",externalId:""});
   setDupQ("");setDupSearchedFor("");setCandidates([]);
   const seriesId=Number(r.data)||0;
   setUploadStep("hub");
   // Straight to Edit Series for the new series (details + characters),
   // not the chapter upload step. The series may still be in review;
   // Edit Series works either way for its manager.
   if(seriesId)openEditSeries(seriesId);
  }catch{setNewSeriesError("Publishing didn't go through. Check your connection and try again.");}
  setNewSeriesBusy(false);};
 // ----- Edit Series: simpan metadata + karakter -----
 // Simpan form metadata Edit Series; izin dicek ulang server
 // (canManageSeries), client hanya menampilkan formnya.
 const submitEditSeries=async(seriesId:number)=>{
  if(editBusy||!editForm)return;
  if(!token){setAuthOpen(true);showToast("Sign in to edit this series.");return;}
  if(!String(editForm.title||"").trim()){setEditError("Give the series a title first.");return;}
  setEditBusy(true);setEditError("");
  try{
   const r=await api.act({token,kind:"updateSeries",payload:JSON.stringify(
    {id:seriesId,...editForm,year:Number(editForm.year)||undefined,adult:!!editForm.adult})});
   if(!r.ok){setEditError(r.message);setEditBusy(false);return;}
   showToast(r.message);qc.invalidateQueries({queryKey:["suica"]});
  }catch{setEditError("That didn't save. Check your connection and try again.");}
  setEditBusy(false);};
 // Gambar karakter: potong tengah persegi + kompres di browser (pola
 // yang sama seperti avatar), lalu kirim base64 bersama nama karakter.
 const pickCharacterImage=async(file:File|undefined)=>{
  if(!file)return;setCharError("");
  if(!["image/jpeg","image/png","image/webp"].includes(file.type)){
   setCharError("Choose a JPG, PNG, or WebP image for the character.");return;}
  if(file.size>12*1024*1024){setCharError("That image is over 12 MB. Pick a smaller one.");return;}
  try{
   const url=URL.createObjectURL(file);
   const img=await new Promise<HTMLImageElement>((resolve,reject)=>{
    const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(new Error("load"));i.src=url;});
   const side=Math.min(img.naturalWidth,img.naturalHeight);
   if(!side)throw new Error("empty");
   const canvas=document.createElement("canvas");canvas.width=512;canvas.height=512;
   const cx=canvas.getContext("2d");if(!cx)throw new Error("canvas");
   cx.drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,0,0,512,512);
   URL.revokeObjectURL(url);
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",0.88));
   if(!blob)throw new Error("encode");
   const dataBase64=await blobToBase64(blob);
   setCharForm((f:D)=>{if(f.image?.url)URL.revokeObjectURL(f.image.url);
    return{...f,removeImage:false,
     image:{url:URL.createObjectURL(blob),dataBase64,mimeType:"image/jpeg"}};});
  }catch{setCharError("We couldn't read that image. Try a different file.");}};
 const clearCharacterImage=()=>{
  setCharForm((f:D)=>{if(f.image?.url)URL.revokeObjectURL(f.image.url);
   return{...f,image:null,removeImage:!!f.id};});};
 const resetCharacterForm=()=>{
  setCharForm((f:D)=>{if(f.image?.url)URL.revokeObjectURL(f.image.url);
   return{id:0,name:"",role:"Supporting",image:null,removeImage:false};});
  setCharError("");};
 // Tambah/ubah satu karakter (nama wajib, gambar opsional).
 const submitCharacter=async(seriesId:number)=>{
  if(charBusy)return;
  if(!token){setAuthOpen(true);showToast("Sign in to edit characters.");return;}
  if(!charForm.name.trim()){setCharError("Give the character a name first.");return;}
  setCharBusy(true);setCharError("");
  try{
   const r=await api.act({token,kind:"seriesCharacterSave",payload:JSON.stringify(
    {seriesId,characterId:charForm.id||undefined,name:charForm.name.trim(),role:charForm.role,
     imageDataBase64:charForm.image?.dataBase64||"",imageMimeType:charForm.image?.mimeType||"",
     removeImage:!!charForm.removeImage&&!charForm.image})});
   if(!r.ok){setCharError(r.message);setCharBusy(false);return;}
   showToast(r.message);qc.invalidateQueries({queryKey:["suica"]});resetCharacterForm();
  }catch{setCharError("Saving the character failed. Check your connection and try again.");}
  setCharBusy(false);};
 const deleteCharacter=async(seriesId:number,c:D)=>{
  if(charBusy)return;
  setCharBusy(true);setCharError("");
  try{
   const r=await api.act({token,kind:"seriesCharacterDelete",payload:JSON.stringify(
    {seriesId,characterId:c.id})});
   if(!r.ok){setCharError(r.message);setCharBusy(false);return;}
   showToast(r.message);qc.invalidateQueries({queryKey:["suica"]});
   if(charForm.id===c.id)resetCharacterForm();
  }catch{setCharError("Removing the character failed. Check your connection and try again.");}
  setCharBusy(false);};
 const authMut=useMutation({mutationFn:()=>api.auth({mode:authMode,username:authForm.username.trim(),
   profileName:authMode==="register"?authForm.profileName.trim():"",
   email:authForm.email.trim(),password:authForm.password,
   confirmPassword:authMode==="login"?"":authForm.confirmPassword,
   code:authForm.code.trim(),
   captchaId:captcha.id||"",captchaHoneypot:authForm.honeypot,
   captchaHoldMs:captcha.holdMs||0,turnstileToken:captcha.token||""}),
  onSuccess:(r)=>{showToast(r.message);
   if(!r.ok){setAuthError(r.message);if(authMode!=="reset")void refreshCaptcha();}
   if(!r.ok&&r.data==="totp-required")setTotpNeeded(true);
   if(r.ok&&r.token){localStorage.setItem("suica-token",r.token);setToken(r.token);setAuthOpen(false);setTotpNeeded(false);setAuthError("");
    setAuthForm({username:"",profileName:"",email:"",password:"",confirmPassword:"",code:"",honeypot:""});}},
  onError:(e)=>{showToast(String(e));if(authMode!=="reset")void refreshCaptcha();}});
 const stopTts=()=>{try{window.speechSynthesis?.cancel();}catch{/* noop */}setTtsOn(false);};
 const speak=async(text:string,chapterId?:number)=>{
  if(ttsOn){stopTts();return;}
  if(!("speechSynthesis" in window)){showToast("Text-to-speech is not available in this browser.");return;}
  // Listen mode is Premium: the server authorizes before any speech.
  if(!token){setAuthOpen(true);showToast("Listen mode is a Premium perk. Sign in first.");return;}
  try{const r=await api.act({token,kind:"listen",payload:JSON.stringify({chapterId})});
   if(!r.ok){showToast(r.message);return;}}
  catch{showToast("Could not check Premium status. Try again.");return;}
  window.speechSynthesis.cancel();
  const u=new SpeechSynthesisUtterance(text);u.rate=1;u.onend=()=>setTtsOn(false);u.onerror=()=>setTtsOn(false);
  window.speechSynthesis.speak(u);setTtsOn(true);};
 const downloadOffline=async(chapterId:number)=>{
  if(!token){setAuthOpen(true);showToast("Offline library is a Premium perk. Sign in first.");return;}
  if(offlineBusy)return;setOfflineBusy(chapterId);
  try{const r=await api.act({token,kind:"offlineDownload",payload:JSON.stringify({chapterId})});
   if(!r.ok){showToast(r.message);return;}
   const entry=JSON.parse(r.data||"{}");
   await saveOfflineChapter(entry);
   setOfflineChapters(await loadOfflineChapters());
   showToast(r.message);}
  catch{showToast("Download failed. Check your connection and storage, then try again.");}
  finally{setOfflineBusy(0);}};
 useEffect(()=>{void loadOfflineChapters().then(setOfflineChapters);},[]);
 useEffect(()=>{
  if(!appLoginState)return;
  if(!token){setAuthMode("login");setAuthOpen(true);return;}
  if(appReturnTriedRef.current)return;
  appReturnTriedRef.current=true;
  void (async()=>{
   try{
    const r=await api.appAuthCode({token,state:appLoginState});
    if(!r.ok||!r.data){appReturnTriedRef.current=false;setAuthMode("login");setAuthOpen(true);return;}
    const url="suica://auth?code="+encodeURIComponent(r.data)+"&state="+encodeURIComponent(appLoginState);
    setAppReturnUrl(url);
    try{sessionStorage.removeItem("suica-app-login-state");}catch{/* noop */}
    window.location.href=url;
   }catch{appReturnTriedRef.current=false;}
  })();
 },[appLoginState,token]); // eslint-disable-line
 const signOut=()=>{localStorage.removeItem("suica-token");setToken("");setAvatarMenu(false);setView({name:"home"});
  // Keluar akun selalu kembali ke beranda, termasuk URL-nya.
  if(window.location.pathname!=="/"||window.location.hash)window.history.pushState(null,"","/");
  window.scrollTo({top:0,behavior:"instant" as ScrollBehavior});showToast("Signed out.");};
 // Data terbaru untuk handler popstate (listener-nya dipasang sekali).
 const dataRef=useRef(data);dataRef.current=data;
 // Lookup ID publik opaque URL dari data bootstrap (id numerik internal
 // -> publicId acak tersimpan di DB); URL tidak memakai judul/id numerik.
 const routeLookup={
  seriesPublicId:(id:number)=>data.series.find((s:D)=>s.id===id)?.publicId,
  chapterPublicId:(id:number)=>data.chapters.find((c:D)=>c.id===id)?.publicId,
  groupPublicId:(id:number)=>data.groups.find((g:D)=>g.id===id)?.publicId,
  groupPostPublicId:(id:number)=>data.groupPosts.find((p:D)=>p.id===id)?.publicId,
  listPublicId:(id:number)=>data.lists.find((l:D)=>l.id===id)?.publicId,
  userPublicId:(id:number)=>data.users.find((u:D)=>u.id===id)?.publicId,
  communityPostPublicId:(id:number)=>(data.communityPosts||[]).find((x:D)=>x.id===id)?.publicId};
 // Resolve view dari URL (opaque / legacy numerik / chapter mandiri) ke
 // view internal ber-id numerik memakai data bootstrap; null bila
 // entitasnya tidak ada / tidak terlihat oleh pengunjung ini.
 const resolveRouteView=(v:D,rows:D=data):D=>{
  if(!v)return null;
  const byPublicId=(list:D[],publicId:string)=>list.find((x:D)=>x.publicId===publicId);
  switch(v.name){
   case "series":case "seriesEdit":{const s=v.publicId?byPublicId(rows.series,v.publicId)
     :rows.series.find((x:D)=>x.id===v.id);return s?{name:v.name,id:s.id}:null;}
   case "reader":{const c=v.chapterPublicId?byPublicId(rows.chapters,v.chapterPublicId)
     :rows.chapters.find((x:D)=>x.id===v.chapterId);
    // Chapter otoritatif untuk series-nya (segmen series yang salah
    // di URL akan dirapikan ke URL opaque yang benar).
    return c?{name:"reader",seriesId:c.seriesId,chapterId:c.id}:null;}
   case "group":{const g=v.publicId?byPublicId(rows.groups,v.publicId)
     :rows.groups.find((x:D)=>x.id===v.id);return g?{name:"group",id:g.id}:null;}
   case "groupPost":{const p=v.publicId?byPublicId(rows.groupPosts,v.publicId)
     :rows.groupPosts.find((x:D)=>x.id===v.id);
    return p?{name:"groupPost",id:p.id,groupId:p.groupId}:null;}
   case "list":{const l=v.publicId?byPublicId(rows.lists,v.publicId)
     :rows.lists.find((x:D)=>x.id===v.id);return l?{name:"list",id:l.id}:null;}
   case "userProfile":{const u=v.publicId?byPublicId(rows.users,v.publicId)
     :rows.users.find((x:D)=>x.id===v.id);return u?{name:"userProfile",id:u.id}:null;}
   case "communityPost":{const cp=v.publicId?byPublicId(rows.communityPosts||[],v.publicId)
     :((rows.communityPosts||[]).find((x:D)=>x.id===v.id));
    return cp?{name:"communityPost",id:cp.id}:null;}
   default:return v;}};
 const needsResolve=(v:D)=>!!(v?.publicId||v?.chapterPublicId||v?.groupPublicId
  ||(v?.name==="reader"&&v.seriesId==null)||(v?.name==="groupPost"&&v.groupId==null));
 // URL absolut shareable untuk satu view, mis. https://…/series/<publicId>.
 const absoluteUrl=(v:D)=>window.location.origin+pathForView(v,routeLookup);
 // Bagikan link view: share sheet bawaan bila ada, selain itu salin ke
 // clipboard + toast. Batal di share sheet bukan error.
 const shareLink=async(v:D,title:string,text?:string)=>{
  const url=absoluteUrl(v);
  if(typeof navigator.share==="function"){
   try{await navigator.share({title,text:text||title,url});return;}
   catch(e){if((e as D)?.name==="AbortError")return;/* lanjut ke clipboard */}}
  try{await navigator.clipboard.writeText(url);showToast("Link copied — paste it anywhere to share.");}
  catch{showToast("Could not copy on this device.");}};
 /* Fade-through tanpa ghost (port persis hosted): konten lama memudar
    keluar 85ms sampai benar-benar hilang, BARU view ditukar (scroll
    dilompatkan saat layar kosong), lalu konten baru masuk lewat
    .anim-page/.anim-content. Tap beruntun: exit tidak diulang dari
    opacity 1, tujuan terakhir yang menang. */
 const viewKeyOf=(v:D)=>[v?.name??"",v?.id??"",v?.chapterId??"",v?.section??"",
  v?.room??"",v?.cat??"",v?.postId??"",v?.groupId??"",v?.seriesId??""].join("-");
 const swapWithMotion=(selectors:string[],apply:()=>void)=>{
  if(reducedMotion()){apply();return;}
  if(navTimerRef.current!==null){navApplyRef.current=apply;return;}
  let el:HTMLElement|null=null;
  for(const sel of selectors){el=document.querySelector<HTMLElement>(sel);if(el)break;}
  if(!el||typeof el.animate!=="function"){apply();return;}
  navApplyRef.current=apply;
  el.animate([{opacity:window.getComputedStyle(el).opacity},{opacity:0}],
   {duration:85,easing:"cubic-bezier(.3,0,.8,.15)",fill:"forwards"});
  navTimerRef.current=window.setTimeout(()=>{
   navTimerRef.current=null;const fn=navApplyRef.current;navApplyRef.current=null;
   if(fn)fn();
  },92);};
 const go=(v:D)=>{
  // Post grup butuh groupId untuk path /group/<publicId>/post/<publicId>.
  if(v?.name==="groupPost"&&v.groupId==null)
   v={...v,groupId:data.groupPosts.find((p:D)=>p.id===v.id)?.groupId};
  // Sinkronkan URL asli (History API): tujuan sama tidak menumpuk entri
  // history (cukup replace), tujuan baru di-push supaya tombol
  // Back/Forward browser bekerja.
  try{
   const path=pathForView(v,routeLookup);
   const current=parsePath(hashRoutePath(window.location.hash)??window.location.pathname);
   if(isSameView(current?resolveRouteView(current):null,v))window.history.replaceState(null,"",path);
   else window.history.pushState(null,"",path);
  }catch{/* URL gagal diperbarui tidak boleh menggagalkan navigasi */}
  const closeMenus=()=>{setBurgerOpen(false);setNavMenuOpen(false);setAvatarMenu(false);
   setBellMenu(false);setBmMenu("");};
  // Tap tab yang sudah aktif: jangan kedipkan halaman yang sama.
  if(viewKeyOf(v)===viewKeyOf(view)&&navTimerRef.current===null){
   closeMenus();
   window.scrollTo({top:0,behavior:reducedMotion()?"auto":"smooth"});
   return;}
  setPendingView(v);
  const selectors=view.name==="profile"&&v.name==="profile"
   ?['[data-anim="profile-content"]','[data-anim="page"]']
   :view.name==="community"&&v.name==="community"
    ?['[data-anim="community-content"]','[data-anim="page"]']
    :['[data-anim="page"]'];
  swapWithMotion(selectors,()=>{
   setView(v);setPendingView(null);closeMenus();
   window.scrollTo({top:0,behavior:"instant" as ScrollBehavior});});};
 // Back/Forward browser: view mengikuti URL, scroll kembali ke atas.
 // Hash jangkar biasa (mis. #doc-… di halaman doc) bukan rute, abaikan.
 useEffect(()=>{
  const onPop=()=>{
   if(window.location.hash&&!hashRoutePath(window.location.hash))return;
   const parsed=viewFromLocation();
   // Resolve opaque -> id numerik langsung bila data sudah ada, supaya
   // tidak ada kedipan halaman 404; sisanya diselesaikan efek di bawah.
   const next=resolveRouteView(parsed,dataRef.current)??parsed;
   setView(next);setBurgerOpen(false);setNavMenuOpen(false);setAvatarMenu(false);setBellMenu(false);
   setSeriesOverflowOpen(false);if(next.name==="reader")setPageIdx(0);
   window.scrollTo({top:0,behavior:"instant" as ScrollBehavior});};
  window.addEventListener("popstate",onPop);
  return()=>window.removeEventListener("popstate",onPop);},[]); // eslint-disable-line
 // Deep link & rapikan URL tanpa entri history baru:
 // - view opaque dari URL di-resolve setelah bootstrap tiba, lalu URL
 //   di-replace ke bentuk opaque kanonis (juga mengubah link hash #/…);
 // - link legacy numerik/slug lama (/series/123) di-replace ke opaque;
 // - opaque tak dikenal / tak terlihat -> halaman 404, URL dibiarkan.
 useEffect(()=>{
  if(view.name==="notFound")return;
  if(window.location.hash&&!hashRoutePath(window.location.hash))return;
  if(needsResolve(view)){
   const resolved=resolveRouteView(view);
   if(resolved){setView(resolved);
    window.history.replaceState(null,"",pathForView(resolved,routeLookup));}
   else if(q.data)setView({name:"notFound"});
   return;}
  const canonical=pathForView(view,routeLookup);
  const current=parsePath(hashRoutePath(window.location.hash)??window.location.pathname);
  const currentResolved=current?resolveRouteView(current):null;
  if((hashRoutePath(window.location.hash)||isSameView(currentResolved,view))
   &&(window.location.pathname!==canonical||window.location.hash))
   window.history.replaceState(null,"",canonical);
 },[view,data]); // eslint-disable-line
 // Buka Edit Series untuk satu seri; form diisi ulang dari data terbaru
 // begitu serinya ada di bootstrap (seri yang baru dibuat mungkin belum
 // termuat, jadi editLoadingId menahan halaman di keadaan loading).
 const openEditSeries=(id:number)=>{
  setEditForm(null);setEditFormForId(0);setEditError("");
  setCharForm({id:0,name:"",role:"Supporting",image:null,removeImage:false});setCharError("");
  setEditLoadingId(seriesById(id)?0:id);
  setSeriesOverflowOpen(false);go({name:"seriesEdit",id});};
 const openSeries=(id:number)=>{setSeriesTab("Comments");setSeriesSection("Overview");setSeriesOverflowOpen(false);setChQ("");setChFilter("Overview");setChSearchOpen(false);setChUploader("All");setRateOpen(false);setTagsOpen(false);setGenresOpen(false);setStatsOpen(false);setAltOpen(false);setMomentsShown(false);setReplyTo(null);go({name:"series",id});};
 const openListPage=(id:number)=>{setListTab("Series");setListSort("Author's order");setHideBookmarked(false);setListAddOpen(false);setListAddQ("");setReplyTo(null);go({name:"list",id});
  if(token)api.act({token,kind:"listView",payload:JSON.stringify({id})}).then(()=>qc.invalidateQueries({queryKey:["suica"]})).catch(()=>{});};
 const openChapter=(seriesId:number,chapterId:number,page=0)=>{setReplyTo(null);setReaderWidth(seriesById(seriesId)?.type==="Novel"?560:760);setFindQ("");stopTts();setPageIdx(page);setReaderDrawer("");setReaderChrome(true);setReaderProgress(0);setDragX(0);setZoom({scale:1,x:0,y:0});lastScrollY.current=0;go({name:"reader",seriesId,chapterId});
  if(token)api.act({token,kind:"history",payload:JSON.stringify({seriesId,chapterId,progress:0})}).then(()=>qc.invalidateQueries({queryKey:["suica"]})).catch(()=>{});};


 // View count: buka halaman seri / reader kehitung satu view, termasuk
 // guest (token kosong tetap dikirim, server yang mutusin layak hitung
 // atau tidak). Guard sessionStorage 30 menit per item biar refresh,
 // back/forward, dan remount tidak dobel; server punya claim yang sama.
 useEffect(()=>{
  const kind=view.name==="series"?"seriesView":view.name==="reader"?"chapterView":null;
  const id=Number(view.name==="series"?view.id:view.name==="reader"?view.chapterId:0);
  if(!kind||!Number.isInteger(id)||id<=0)return;
  try{
   const key="suica-viewed:"+kind+":"+id;
   if(Date.now()-Number(sessionStorage.getItem(key)||0)<30*60000)return;
   sessionStorage.setItem(key,String(Date.now()));
   let viewer=localStorage.getItem("suica-viewer-id")||"";
   if(!/^[A-Za-z0-9-]{8,64}$/.test(viewer)){
    viewer=crypto.randomUUID();localStorage.setItem("suica-viewer-id",viewer);}
   api.act({token,kind,payload:JSON.stringify({id,viewer})})
    .then(()=>qc.invalidateQueries({queryKey:["suica"]}))
    .catch(()=>{try{sessionStorage.removeItem(key);}catch{/* noop */}});
  }catch{/* storage diblokir: view tidak kehitung, halaman tetap jalan */}
 },[view.name,view.id,view.chapterId,token]); // eslint-disable-line

 useEffect(()=>{const h=(e:D)=>{e.preventDefault();setInstallEvt(e);};window.addEventListener("beforeinstallprompt",h);return()=>window.removeEventListener("beforeinstallprompt",h);},[]);
 useEffect(()=>()=>{try{window.speechSynthesis?.cancel();}catch{/* noop */}},[view.chapterId]);
 useEffect(()=>{const h=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();setSearchOpen(true);}if(e.key==="Escape"){setSearchOpen(false);setBurgerOpen(false);setNavMenuOpen(false);setContentOpen(false);setNotifOpen(false);setAuthOpen(false);setSeriesOverflowOpen(false);setAgeConfirmOpen(false);setListAddOpen(false);}};window.addEventListener("keydown",h);return()=>window.removeEventListener("keydown",h);},[]);
 useEffect(()=>{if(!autoScroll)return;const t=window.setInterval(()=>{const el=scrollRef.current;if(el)el.scrollTop+=autoScroll;else window.scrollBy({top:autoScroll});},50);return()=>window.clearInterval(t);},[autoScroll]);
 useEffect(()=>{const onResize=()=>setViewportW(window.innerWidth);window.addEventListener("resize",onResize);return()=>window.removeEventListener("resize",onResize);},[]);
 // Dropdown desktop: klik di luar panel/tombolnya menutup; menyusut ke
 // lebar mobile juga menutup (di sana yang berlaku drawer kanan).
 useEffect(()=>{
  if(!navMenuOpen)return;
  const onDown=(e:PointerEvent)=>{if(navMenuRef.current&&!navMenuRef.current.contains(e.target as Node))setNavMenuOpen(false);};
  document.addEventListener("pointerdown",onDown);
  return()=>document.removeEventListener("pointerdown",onDown);},[navMenuOpen]);
 useEffect(()=>{if(viewportW<768)setNavMenuOpen(false);},[viewportW]);
 // Phone series page: keep the sticky section tabs in sync with scroll.
 useEffect(()=>{
  if(view.name!=="series"||viewportW>=768)return;
  let raf=0;
  const update=()=>{
   raf=0;
   const ids=["Overview","Chapters","Similar","Comments"];
   let current="Overview";
   for(const name of ids){
    const el=document.getElementById("series-mobile-"+name.toLowerCase());
    if(el&&el.getBoundingClientRect().top<=150)current=name;
   }
   setSeriesSection(prev=>prev===current?prev:current);
  };
  const onScroll=()=>{if(!raf)raf=window.requestAnimationFrame(update);};
  update();
  window.addEventListener("scroll",onScroll,{passive:true});
  return()=>{window.removeEventListener("scroll",onScroll);if(raf)window.cancelAnimationFrame(raf);};
 },[view.name,view.id,viewportW,data]);
 useEffect(()=>{if(view.name!=="reader")return;
  const tick=()=>setClockNow(new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}));
  tick();const t=window.setInterval(()=>{if(!document.hidden)tick();},20000);
  const nav=navigator as D;
  if(nav.getBattery)nav.getBattery().then((b:D)=>{const upd=()=>setBatteryPct(Math.round(b.level*100));upd();b.addEventListener("levelchange",upd);}).catch(()=>{});
  return()=>window.clearInterval(t);},[view.name]);
 useEffect(()=>{if(view.name!=="reader")setReaderChrome(true);},[view.name]);
 useEffect(()=>{if(view.name!=="reader")return;const h=(e:KeyboardEvent)=>readerKeyRef.current?.(e);
  window.addEventListener("keydown",h);return()=>window.removeEventListener("keydown",h);},[view.name]);
 useEffect(()=>{
  // Eksperimen infinite scroll mati = hanya tombol Load more manual.
  if(view.name!=="explore"||data.prefs?.expInfinite==="0")return;const el=loadMoreRef.current;if(!el)return;
  const ob=new IntersectionObserver(entries=>{if(entries[0]?.isIntersecting)setExCount(c=>c+18);},{rootMargin:"600px 0px"});
  ob.observe(el);return()=>ob.disconnect();
 },[view.name,exCount,data]);
 useEffect(()=>{if(data?.me)setProfileForm({bio:data.me.bio||"",profileName:data.me.profileName||data.me.username||""});},[data?.me?.id]); // eslint-disable-line
 // Isi form Edit Series sekali per seri dari data bootstrap; sesudah itu
 // ketikan pengguna tidak ditimpa refresh data (mis. simpan karakter).
 useEffect(()=>{
  if(view.name!=="seriesEdit"||!view.id||editFormForId===view.id)return;
  const s=data.series.find((x:D)=>x.id===view.id);if(!s)return;
  setEditForm({title:s.title,altTitles:s.altTitles||"",type:s.type,status:s.status,
   genres:s.genres||"",tags:s.tags||"",synopsis:s.synopsis||"",author:s.author||"",
   artist:s.artist||"",year:s.year,adult:!!s.adult,
   externalSource:String(s.externalSource||"").trim()||"Manual"});
  setEditFormForId(view.id);setEditLoadingId(0);
 },[view.name,view.id,data,editFormForId]); // eslint-disable-line
 useEffect(()=>{
  if(view.name!=="profile")return;
  const t=window.setTimeout(()=>{
   const wrap=profileTabsRef.current;const btn=wrap?.querySelector('[data-active="true"]') as HTMLElement|null;
   // Instan, bukan smooth: tab yang meluncur setelah ganti section
   // terlihat terpotong-potong di tengah transisi halaman di HP.
   if(wrap&&btn)wrap.scrollTo({left:Math.max(0,btn.offsetLeft-wrap.clientWidth/2+btn.offsetWidth/2),behavior:"auto"});
  },60);
  return()=>window.clearTimeout(t);
  // q.data ikut jadi pemicu: saat load pertama tab belum ter-render
  // (data masih pending), tanpa ini tab aktif tertinggal di luar layar.
 },[view.name,view.section,q.data]);
 // Panel dropdown bookmark posisinya fixed: kalau halaman digeser atau
 // layar berubah ukuran, panel tertinggal melayang di atas konten lain
 // (termasuk footer/tab bar). Tutup saja; scroll di dalam panel sendiri
 // tidak ikut menutup.
 useEffect(()=>{
  if(!bmMenu)return;
  const onScroll=(e:Event)=>{
   if((e.target as HTMLElement)?.closest?.(".bm-panel"))return;
   setBmMenu("");};
  const onResize=()=>setBmMenu("");
  window.addEventListener("scroll",onScroll,true);
  window.addEventListener("resize",onResize);
  return()=>{window.removeEventListener("scroll",onScroll,true);
   window.removeEventListener("resize",onResize);};
 },[bmMenu]);


 const me=data.me;
 const isPremium=!!data.prefs?.premium||me?.role==="admin";
 const premiumBadge=(u:D)=>u?.premium
  ?<span className="ml-1 inline-flex items-center gap-0.5 rounded border border-sky-400/50 bg-sky-500/15 px-1 py-px align-middle text-[10px] font-bold text-sky-200" title="Premium member"><Icon n="crown" size={10}/>PREMIUM</span>
  :null;
 const showAds=!!siteAdsEnabled(data)&&!isPremium;
 function siteAdsEnabled(d:D){return d.site?.adsEnabled;}
 // Isi slot iklan menurut mode admin (lihat ad-slot.tsx): teks+link,
 // gambar+link, kode HTML aman, atau tag JS di iframe sandbox.
 const adBody=(cfg:D)=><AdBody cfg={cfg}/>;
 // placement "reader" = sela-sela halaman/paragraf reader, bisa ditutup
 // pembaca setelah hitung mundur admin (adReaderCloseSeconds, 0 =
 // langsung bisa); "below" = bawah konten + akhir chapter, tanpa
 // tombol tutup. Masing-masing punya toggle admin. Premium/admin tidak
 // pernah melihat keduanya (showAds + server tidak mengirim isi iklan).
 const adSlot=(label:string,placement:"below"|"reader"="below")=>{
  const placed=placement==="reader"
   ?data.site?.adsReaderEnabled!==false:data.site?.adsBelowEnabled!==false;
  if(!showAds||!placed)return null;
  if(placement==="reader")return <ReaderAdSlot label={label} cfg={data.site}
   closeSeconds={data.site?.adReaderCloseSeconds??5}
   onPremium={()=>go({name:"premium"})}/>;
  // Tinggi dicadangkan sebelum kreatif iklan (gambar/iframe) selesai
  // dimuat, supaya konten di bawahnya tidak melompat (CLS).
  return <aside aria-label="Advertisement" className="mx-auto my-4 flex w-full max-w-[720px] flex-col items-center justify-center rounded-xl border border-dashed px-4 py-5 text-center" style={{borderColor:"var(--border-strong)",background:"var(--surface-alt)",minHeight:168}}>
    <span className="block text-[10px] font-bold uppercase tracking-[0.2em]" style={{color:"var(--faint)"}}>Ad · {label}</span>
    {adBody(data.site)}
    <button className="mt-2 text-xs font-semibold text-sky-300 hover:underline" onClick={()=>go({name:"premium"})}>Remove ads with Premium</button>
   </aside>;};
 const site=data.site||{siteName:"Suica",tagline:"Manga, manhwa, manhua, and novels, all in one place — keep your library tidy, make lists you'll actually come back to, and hang out with other readers.",announcement:"",announcementOn:false,maintenance:false,maintenanceMessage:"",registrationOpen:true,uploadApproval:false,commentsOpen:true,defaultContent:"safe",customGenres:[],customTags:[],seoDescription:"",seoKeywords:"",footerText:"",rulesText:"",defaultTheme:"Classic",chapterMaxPages:200,newUploaderDailyCap:5,groupCapPerUser:50,groupChatReputationGate:10,dmEnabled:true,communityPostingEnabled:true,leaderboardEnabled:true,publicApiKeysEnabled:true,premiumPageEnabled:true,premiumPriceText:"",adsEnabled:false,adText:"",adLink:"",adMode:"text",adImageUrl:"",adCode:"",adJsEnabled:false,adJsCode:"",adsReaderEnabled:true,adsBelowEnabled:true,adReaderEveryPages:5,adReaderEveryParagraphs:8,adReaderCloseSeconds:5,savedMediaQuota:2000,commentImageAttachmentsEnabled:true,adminTwoFactorRequired:false,logoUrl:"",faviconUrl:"",footerLinks:"",guideText:"",homeRailsDefault:[],chapterPageMaxMb:4,chapterMaxTotalMb:300,trustedAutoApprovedChapters:10,scheduledReleasesEnabled:true,seriesRequestsEnabled:true,groupCreationEnabled:true,commentMaxLength:2000,autoHideReportThreshold:0,notificationsEnabled:true,notifNewChaptersEnabled:true,notifUploadReviewsEnabled:true,notifGroupsEnabled:true,notifSocialEnabled:true,notifAccountEnabled:true,premiumPerksText:"",emailVerificationRequired:false,sessionLifetimeDays:30,emailConfigured:false,paymentConfigured:false,captchaMode:"slider",turnstileSiteKey:""};
 const siteName=site.siteName||"Suica";
 const allGenres:string[]=[...GENRES,...(site.customGenres||[]).filter((g:string)=>!GENRES.includes(g))];
 const adminQy=useQuery({queryKey:["suica-admin",token],queryFn:()=>api.adminData({token}),
  enabled:view.name==="admin"&&me?.role==="admin"});
 const adminData:D=useMemo(()=>{try{return adminQy.data?.ok?JSON.parse(adminQy.data.data):null;}catch{return null;}},[adminQy.data]);
 useEffect(()=>{if(adminData&&!siteForm)setSiteForm({...adminData.settings,
   emailApiKey:"",smtpPass:"",paymentSecretKey:"",turnstileSecretKey:"",
   storageS3AccessKey:"",storageS3SecretKey:"",storageBunnyZonePassword:""});},[adminData]); // eslint-disable-line
 useEffect(()=>{if(data.site&&localStorage.getItem("suica-safe")===null&&!safeTouchedRef.current)
   setSafeMode(site.defaultContent!=="adult");},[data.site]); // eslint-disable-line
 // The inline script in index.html already applied the device theme before
 // first paint; this keeps the DOM in sync if it ever drifts.
 useEffect(()=>{applyThemeDom(themeName);},[]); // eslint-disable-line
 // Bahasa: terapkan ke DOM tiap berubah (instan, tanpa reload).
 useEffect(()=>{applyLanguage(lang);},[lang]);
 // Pref bahasa akun yang login menang atas pilihan perangkat (pola tema).
 useEffect(()=>{const saved=data.prefs.language;
  if(me&&isLang(saved)&&saved!==lang){setLang(saved);localStorage.setItem(LANG_KEY,saved);}
 },[data.prefs.language,me?.id]); // eslint-disable-line
 // A signed-in account's saved theme wins over the device choice.
 useEffect(()=>{const saved=data.prefs.theme;
  if(me&&isTheme(saved)&&saved!==themeName){
   setThemeName(saved);localStorage.setItem("suica-theme",saved);applyThemeDom(saved,true);}
 },[data.prefs.theme,me?.id]); // eslint-disable-line
 // Admin default theme: only for visitors who never picked a theme on this
 // device and have no saved account theme. Their own choice always wins.
 useEffect(()=>{if(!data.site)return;
  if(localStorage.getItem("suica-theme")!==null||isTheme(data.prefs.theme))return;
  if(isTheme(site.defaultTheme)&&site.defaultTheme!==themeName){
   setThemeName(site.defaultTheme);applyThemeDom(site.defaultTheme,true);}
 },[data.site?.defaultTheme,data.prefs.theme]); // eslint-disable-line
 // SEO: title + description/keywords/Open Graph from admin settings.
 useEffect(()=>{if(!data.site)return;
  document.title=siteName;
  const setMeta=(attr:string,key:string,value:string)=>{
   if(!value)return;
   let el=document.head.querySelector(`meta[${attr}="${key}"]`);
   if(!el){el=document.createElement("meta");el.setAttribute(attr,key);document.head.appendChild(el);}
   el.setAttribute("content",value);};
  setMeta("name","description",site.seoDescription||site.tagline||"");
  setMeta("name","keywords",site.seoKeywords||"");
  setMeta("property","og:title",siteName);
  setMeta("property","og:description",site.seoDescription||site.tagline||"");
  setMeta("property","og:type","website");
  if(site.logoUrl)setMeta("property","og:image",site.logoUrl);
  if(site.faviconUrl){
   let link=document.head.querySelector('link[rel="icon"]') as HTMLLinkElement|null;
   if(!link){link=document.createElement("link");link.rel="icon";document.head.appendChild(link);}
   link.href=site.faviconUrl;}
 },[data.site,siteName]); // eslint-disable-line
 // In-app push alerts: while Suica is open, new notifications raise a browser
 // notification (background web push needs a service worker + push server,
 // which this hosted runtime does not provide).
 useEffect(()=>{if(!pushOn||!token)return;
  const t2=window.setInterval(()=>{if(!document.hidden)qc.invalidateQueries({queryKey:["suica"]});},45000);
  return()=>window.clearInterval(t2);},[pushOn,token]); // eslint-disable-line
 useEffect(()=>{const latest=data.notifications[0];
  if(notifSeenRef.current===null){notifSeenRef.current=latest?.id||0;return;}
  if(latest&&latest.id>notifSeenRef.current){
   notifSeenRef.current=latest.id;
   if(pushOn&&"Notification" in window&&Notification.permission==="granted"){
    try{new Notification(siteName,{body:latest.text});}catch{/* unsupported */}}}
 },[data.notifications]); // eslint-disable-line
 const isAdultSeries=(s:D)=>!!s&&(s.adult===1||s.adult===true
  ||String(s.tags||"").split(",").concat(String(s.genres||"").split(","))
   .some((t:string)=>t.trim().toLowerCase()==="18+"));
 const seriesTokens=(s:D)=>[...String(s?.genres||"").split(","),...String(s?.tags||"").split(",")]
  .map(t=>t.trim()).filter(Boolean);
 const seriesRating=(s:D)=>{const t=seriesTokens(s).map(x=>x.toLowerCase());
  if(t.includes("pornographic")||t.includes("hentai"))return "Pornographic";
  if(isAdultSeries(s))return "Erotica";
  if(t.includes("suggestive")||t.includes("ecchi")||t.includes("romance"))return "Suggestive";
  return "Safe";};
 // Novels are gated by Format, not Types; unknown comic types fall to Other.
 const contentTypeOf=(s:D)=>CONTENT_TYPES.some(([t])=>t===s.type)?s.type:s.type==="Novel"?null:"Other";
 const excludedLower=new Set((contentPrefs.excluded||[]).map((g:string)=>g.toLowerCase()));
 const allSeries:D[]=data.series.filter((s:D)=>{const tk=contentTypeOf(s);return isAdultSeries(s)!==safeMode
  &&contentPrefs.rating?.[seriesRating(s)]!==false
  &&(tk===null||contentPrefs.types?.[tk]!==false)
  &&(s.type==="Novel"?contentPrefs.format?.Novels!==false:contentPrefs.format?.Comics!==false)
  &&!seriesTokens(s).some(g=>excludedLower.has(g.toLowerCase()));});
 const chaptersOf=(sid:number)=>data.chapters.filter((c:D)=>c.seriesId===sid&&(!c.status||c.status==="published"||c.status==="scheduled")).sort((a:D,b:D)=>a.number-b.number);
 const seriesById=(id:number)=>data.series.find((s:D)=>s.id===id);
 const userById=(id:number)=>data.users.find((u:D)=>u.id===id);
 // Username clickable: profil publik user lain. Hanya user yang ada di
 // data.users (pub() server, banned/deleted tidak ikut) yang jadi link;
 // nama credit/banned/deleted tetap teks biasa. Email tidak pernah tampil.
 const resolvePublicUser=(x:D):D=>{
  if(typeof x==="number")return userById(x);
  if(typeof x==="string")return data.users.find((u:D)=>u.username===x);
  if(x?.id)return userById(x.id);
  if(x?.username)return data.users.find((u:D)=>u.username===x.username);
  return undefined;};
 const openUserProfile=(x:D)=>{
  const u=resolvePublicUser(x);
  const id=u?.id??(typeof x==="number"?x:x?.id);
  if(!id)return;
  setSearchOpen(false);setNotifOpen(false);
  if(me&&id===me.id){setPubMode("Preview");go({name:"profile",section:"Public profile"});return;}
  if(!u)return;
  go({name:"userProfile",id});};
 const userLink=(x:D,opts:{fallback?:string;className?:string;style?:D;suffix?:string;label?:string}={})=>{
  const u=resolvePublicUser(x);
  const name=opts.label||(u?dname(u):undefined)||(typeof x==="object"?(x?.profileName||x?.username):undefined)||opts.fallback||(typeof x==="string"?x:"reader");
  const cls=(opts.className||"")+" max-w-full truncate text-left align-baseline";
  if(!u&&!(me&&x?.id===me.id))
   return <span className={cls} style={opts.style}>{name}{opts.suffix||""}</span>;
  return <button type="button" className={cls+" cursor-pointer hover:underline focus-visible:underline"}
   style={opts.style} aria-label={`View ${name}'s profile`}
   onClick={e=>{e.stopPropagation();openUserProfile(u||x);}}>{name}{opts.suffix||""}</button>;};
 const userAvatarLink=(x:D,size=36,img?:string)=>{
  const u=resolvePublicUser(x);
  if(!u&&!(me&&x?.id===me.id))return <Avatar u={u||x} size={size} img={img}/>;
  return <button type="button" className="shrink-0 cursor-pointer rounded-full"
   aria-label={`View ${dname(u||x)}'s profile`}
   onClick={e=>{e.stopPropagation();openUserProfile(u||x);}}>
   <Avatar u={u||x} size={size} img={img}/></button>;};
 // Notifikasi hanya punya text (tanpa actor id); aktor biasanya prefix
 // "username ..." dari server, jadi username di awal yang cocok jadi link.
 const notifText=(n:D)=>{
  const text=String(n?.text||"");
  // Aktor prefix bisa profile name (baru) atau username (notifikasi lama).
  const matches=data.users.flatMap((u:D)=>[dname(u),u.username]
   .filter((name:string)=>text.startsWith(name+" ")).map((name:string)=>({u,name})))
   .sort((a:D,b:D)=>b.name.length-a.name.length);
  const actor=matches[0];
  if(!actor)return text;
  return <>{userLink(actor.u,{className:"font-semibold"})}{text.slice(actor.name.length)}</>;};
 const startDm=(name:string)=>{
  if(!me){setAuthOpen(true);return;}
  if(data.prefs.dmAttested!=="1"){setAttestFor(name);setAttestChecked(false);return;}
  setDmUser(name);setDmTab("Chats");setCommMode("dm");setCommMobileView("dm");go({name:"community"});};
 const bookmarkOf=(sid:number)=>data.bookmarks.find((b:D)=>b.seriesId===sid);
 const ratingOf=(sid:number)=>data.ratings.find((r:D)=>r.seriesId===sid)?.score;
 const unread=data.notifications.filter((n:D)=>!n.isRead).length;
 useEffect(()=>{if(view.name==="groupPost"&&token&&view.id&&!viewedPostsRef.current.has(view.id)){
  viewedPostsRef.current.add(view.id);
  api.act({token,kind:"groupPostView",payload:JSON.stringify({id:view.id})})
   .then(()=>qc.invalidateQueries({queryKey:["suica"]})).catch(()=>undefined);}},[view.name,view.id,token]); // eslint-disable-line
 useEffect(()=>{if(view.name==="communityPost"&&token&&view.id&&!commViewedRef.current.has(view.id)){
  commViewedRef.current.add(view.id);
  api.act({token,kind:"communityPostView",payload:JSON.stringify({id:view.id})})
   .then(()=>qc.invalidateQueries({queryKey:["suica"]})).catch(()=>undefined);}},[view.name,view.id,token]); // eslint-disable-line
 useEffect(()=>{if(view.name==="group"&&groupTab==="Chat"){const el=chatScrollRef.current;
  if(el){el.scrollTop=el.scrollHeight;setChatAtBottom(true);}}},[view.name,view.id,groupTab]);
 // Chat room Community: buka room langsung ke pesan terbaru; pesan baru
 // hanya auto-scroll bila pembaca memang sedang di bawah (selain itu
 // pill "Jump to present" yang mengantar).
 useEffect(()=>{if(view.name!=="community")return;
  if(commMobileView!=="chat"&&commMode!=="chats")return;
  const el=commChatScrollRef.current;if(!el)return;
  el.scrollTop=el.scrollHeight;commChatAtBottomRef.current=true;setCommChatAtBottom(true);
 },[view.name,commMobileView,commMode,channel]); // eslint-disable-line
 useEffect(()=>{if(view.name!=="community"||!commChatAtBottomRef.current)return;
  const el=commChatScrollRef.current;if(el)el.scrollTop=el.scrollHeight;
 },[data.posts.length]); // eslint-disable-line
 const allTags:string[]=[...new Set([...data.series.filter((s:D)=>isAdultSeries(s)!==safeMode).flatMap((s:D)=>String(s.tags).split(",").map((t:string)=>t.trim()).filter(Boolean)),...(site.customTags||[])])] as string[];
 const toggleIn=(arr:string[],v:string,set:(x:string[])=>void)=>set(arr.includes(v)?arr.filter(x=>x!==v):[...arr,v]);
 const setSafe=(v:boolean)=>{safeTouchedRef.current=true;setSafeMode(v);localStorage.setItem("suica-safe",v?"1":"0");if(token)actMut.mutate({kind:"pref",payload:{key:"safeMode",value:v?"1":"0"}});};
 const requestSafe=(v:boolean)=>{if(v===safeMode)return;if(!v){setAgeConfirmOpen(true);return;}setSafe(true);};
 const confirmAdultMode=()=>{setAgeConfirmOpen(false);
  if(!me){setAuthOpen(true);showToast("Sign in first — 18+ mode is saved to your account.");return;}
  act("adultOptIn",{confirm:true});setSafe(false);};
 const preset=(p:D)=>{setExBrowse("");setExSort(p.sort||"Most Popular");setExTypes(p.type?[p.type]:[]);setExStatus(p.status?[p.status]:[]);setExGenres(p.genre?[p.genre]:[]);setExCount(18);go({name:"explore"});};
 // Klik item Browse: buka halaman explore terfilter/terurut sesuai koleksi
 // (logika sortirnya di exploreResults), kecuali Advanced search (panel
 // filter dibuka) dan For You (halaman personalisasi yang sudah ada).
 const openBrowse=(label:string)=>{
  setExQ("");setExGenres([]);setExTypes([]);setExTags([]);setExStatus([]);
  setYearMin("");setYearMax("");setChMin("");setChMax("");setExCount(18);
  if(label==="Advanced search"){setExBrowse("");setExAdv(true);setExFiltersOpen(true);go({name:"explore"});return;}
  if(label==="For You"){setExBrowse("");go({name:"foryou"});return;}
  if(label==="Random")setExRandomSeed(Math.floor(Math.random()*1e9)+1);
  setExBrowse(label);setExAdv(false);setExFiltersOpen(false);go({name:"explore"});};
 const rememberSearch=(q:string)=>{const t=q.trim();if(!t)return;const next=[t,...recentSearches.filter(x=>x.toLowerCase()!==t.toLowerCase())].slice(0,8);setRecentSearches(next);localStorage.setItem("suica-recent-searches",JSON.stringify(next));};
 const saveContentPrefs=(next:D)=>{const n=normalizeContentPrefs(next);setContentPrefs(n);
  try{localStorage.setItem("suica-content-prefs",JSON.stringify(n));}catch{/* private mode */}
  if(token)actMut.mutate({kind:"pref",payload:{key:"contentPrefs",value:JSON.stringify(n)}});};
 // Signed-in account prefs win over the device copy, once per account.
 useEffect(()=>{const who=String(me?.id||"");if(!who||contentLoadedFor.current===who)return;
  const raw=data.prefs.contentPrefs;if(!raw)return;contentLoadedFor.current=who;
  try{const n=normalizeContentPrefs(JSON.parse(raw));setContentPrefs(n);
   localStorage.setItem("suica-content-prefs",JSON.stringify(n));}catch{/* keep device copy */}
 },[data.prefs.contentPrefs,me?.id]); // eslint-disable-line
 const homeLayout=():{id:string;on:boolean}[]=>{
  let saved:D=null;try{saved=JSON.parse(data.prefs.homeLayout||localStorage.getItem("suica-home")||"null");}catch{saved=null;}
  return normalizeHomeLayout(saved,site.homeRailsDefault);};
 const saveHomeLayout=(layout:{id:string;on:boolean}[])=>{
  try{localStorage.setItem("suica-home",JSON.stringify(layout));}catch{/* private mode */}
  if(token)actMut.mutate({kind:"pref",payload:{key:"homeLayout",value:JSON.stringify(layout)}});
  else qc.invalidateQueries({queryKey:["suica"]});};
 const openContentPrefs=()=>{setContentDraft({...normalizeContentPrefs(contentPrefs),sections:homeLayout()});
  setContentView("main");setExcludedQ("");setDragSection(null);setContentOpen(true);};
 // Continue Reading display + status filter: saved per account (pref
 // "continueReading") with a per-user localStorage mirror so it applies
 // instantly on this device; guests keep it in localStorage only.
 const normalizeCont=(raw:D)=>({display:CONT_DISPLAYS.includes(raw?.display)?raw.display:CONT_DEFAULT.display,
  statuses:Array.isArray(raw?.statuses)?CONT_STATUSES.filter(x=>raw.statuses.includes(x)):[...CONT_DEFAULT.statuses]});
 useEffect(()=>{const who=String(me?.id||"guest");if(contLoadedFor.current===who)return;contLoadedFor.current=who;
  const raw=data.prefs.continueReading||localStorage.getItem("suica-continue-"+who);
  if(!raw){setContPrefs(CONT_DEFAULT);return;}
  try{setContPrefs(normalizeCont(JSON.parse(raw)));}catch{setContPrefs(CONT_DEFAULT);}
 },[data.prefs.continueReading,me?.id]); // eslint-disable-line
 const saveContPrefs=(next:D)=>{const n=normalizeCont(next);setContPrefs(n);
  try{localStorage.setItem("suica-continue-"+(me?.id||"guest"),JSON.stringify(n));}catch{/* private mode */}
  if(token)api.act({token,kind:"pref",payload:JSON.stringify({key:"continueReading",value:JSON.stringify(n)})}).catch(()=>{});};
 // Library status -> Continue Reading filter bucket (see CONT_STATUSES).
 const contStatusOf=(seriesId:number,c:D)=>{const bm=bookmarkOf(seriesId);
  if(!bm)return "Reading";
  if(bm.status==="Plan to Read")return "Planned";
  if(bm.status==="On Hold")return "Paused";
  if(bm.status==="Completed"){const chs=chaptersOf(seriesId);const last=chs[chs.length-1];
   return last&&c&&c.number<last.number?"Rereading":"Completed";}
  if(bm.status==="Favorite")return "Reading";
  return CONT_STATUSES.includes(bm.status)?bm.status:"Reading";};
 // Progress across the whole series: finished chapters plus the current
 // chapter's page progress, as a 0-100 percentage.
 const contMeta=({h,s,c}:D)=>{const chs=chaptersOf(s.id);const last=chs[chs.length-1];
  const idx=Math.max(0,chs.findIndex((x:D)=>x.id===c.id));
  const overall=chs.length?Math.min(100,Math.round((idx+(h.progress||0)/100)/chs.length*100)):0;
  const caughtUp=!!last&&c.number>=last.number&&(h.progress||0)>=90;
  return{chs,last,lastNum:last?.number??c.number,overall,caughtUp,status:contStatusOf(s.id,c)};};
 // Picking a theme recolors the whole site at once (CSS variables keyed by
 // data-theme), remembers it on this device for guests, and saves it to the
 // account when signed in so it follows the user.
 const pickTheme=(name:string)=>{
  if(!isTheme(name))return;
  setThemeName(name);localStorage.setItem("suica-theme",name);applyThemeDom(name,true);
  if(token)actMut.mutate({kind:"pref",payload:{key:"theme",value:name}});
  else showToast("Theme: "+name);};
 // Memilih bahasa: simpan di perangkat (tamu) dan ke akun bila login,
 // lalu terjemahkan UI saat itu juga lewat applyLanguage di efek di atas.
 const pickLang=(next:Lang)=>{
  if(next===lang)return;
  setLang(next);localStorage.setItem(LANG_KEY,next);
  if(token)actMut.mutate({kind:"pref",payload:{key:"language",value:next}});
  showToast(next==="id"?"Bahasa diubah ke Bahasa Indonesia.":"Language changed to English.");};
 // Toggle ID/EN ringkas; data-no-i18n agar labelnya tidak ikut diterjemahkan.
 const langToggle=(compact=false)=>(
  <div data-no-i18n className="flex shrink-0 rounded-full p-0.5" style={{background:"var(--input)"}}
   role="group" aria-label="Language / Bahasa">
   {([["id","ID"],["en","EN"]] as [Lang,string][]).map(([value,label])=>(
    <button key={value} aria-pressed={lang===value} aria-label={value==="id"?"Bahasa Indonesia":"English"}
     className={`rounded-full font-semibold trans-soft ${compact?"px-2 py-1 text-[11px]":"px-3 py-1.5 text-[13px]"}`}
     style={lang===value?{background:"var(--raised)",color:"var(--on-raised)",boxShadow:"0 2px 10px rgba(0,0,0,.4)"}:{color:"var(--dim)"}}
     onClick={()=>pickLang(value)}>{label}</button>))}
  </div>);
 // Panel pilihan bahasa di Profil -> Preferences dan Settings.
 const langPanel=(
  <div className="panel flex items-center justify-between gap-3 p-3.5">
   <span className="flex min-w-0 items-center gap-2.5">
    <span style={{color:"var(--text-soft)"}}><Icon n="globe" size={18}/></span>
    <span className="min-w-0"><b className="block text-sm">Language</b>
     <span className="block text-xs" style={{color:"var(--dim)"}}>{lang==="id"?"Bahasa Indonesia":"English"}</span></span></span>
   {langToggle()}
  </div>);
 const themeCard=(t:(typeof THEMES)[number])=>{const on=themeName===t.name;return(
  <button key={t.name} role="radio" aria-checked={on} aria-label={`Theme ${t.name}`} className="text-left"
   onClick={()=>pickTheme(t.name)}>
   <span className="relative block overflow-hidden rounded-xl border p-2.5 trans-soft"
    style={{background:t.bg,borderColor:on?t.accent:"var(--border)",boxShadow:on?`0 0 0 1px ${t.accent}`:"none"}}>
    <span className="block rounded-lg p-2" style={{background:t.panel}}>
     <span className="flex items-center gap-1.5">
      <span className="block h-2.5 w-2.5 shrink-0 rounded-full" style={{background:t.accent}}/>
      <span className="block h-1.5 w-3/5 rounded-full" style={{background:t.line}}/></span>
     <span className="mt-2 block h-1.5 w-4/5 rounded-full" style={{background:t.line}}/>
     <span className="mt-1.5 block h-1.5 w-2/5 rounded-full" style={{background:t.accent,opacity:.75}}/></span>
    {on&&<span className="absolute bottom-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full text-white" style={{background:t.accent}}><Icon n="check" size={12}/></span>}
   </span>
   <span className="mt-1.5 block text-sm font-medium" style={{color:on?"var(--text)":"var(--dim)"}}>{t.name}</span>
  </button>);};

 function SeriesCard({s}:{s:D;idx?:number}){
  const chs=chaptersOf(s.id);const last=chs[chs.length-1];const bm=bookmarkOf(s.id);
  // Tanpa animasi masuk per kartu: ratusan animasi fadeUp serentak adalah
  // sumber jank utama home di HP; transisi halaman tetap ada di wrapper.
  return <div className="group cv-auto min-w-0">
   <button className="relative block w-full text-left" onClick={()=>openSeries(s.id)} aria-label={`Open ${s.title}`}>
    <Cover s={s} small/>
    <span className="absolute left-0 top-0 z-10 flex overflow-hidden rounded-br-lg text-[10px] font-bold leading-5 text-white shadow">
     {last&&<span className="bg-black/70 px-1.5 backdrop-blur-sm">{last.number}</span>}
     {bm&&<span className="px-1.5" style={{background:bm.status==="Reading"?"var(--accent-deep)":"var(--muted)"}}>{bm.status==="Plan to Read"?"Planned":bm.status}</span>}
    </span>
    <span className="absolute bottom-0 left-0 z-10 flex overflow-hidden rounded-tr-lg text-[10px] font-bold leading-5 text-white shadow">
     <span className="inline-flex items-center gap-0.5 px-1.5" style={{background:"#8a6d1f"}}><Icon n="star" size={10}/>{s.rating?Number(s.rating).toFixed(1):"—"}</span>
     <span className="hidden items-center gap-0.5 px-1.5 min-[360px]:inline-flex" style={{background:"var(--accent-deep)"}}><Icon n="eye" size={10}/>{fmt(s.views||0)}</span>
    </span>
   </button>
   <button data-no-i18n className="mt-1.5 block w-full text-left text-sm font-medium leading-snug line-clamp-2 hover:text-sky-300" onClick={()=>openSeries(s.id)}>{s.title}</button>
   {last&&<button className="mt-0.5 text-xs hover:text-sky-300" style={{color:"var(--dim)"}} onClick={()=>openChapter(s.id,last.id)}>{ago(last.createdAt)}</button>}
  </div>;
 }
 const grid=(list:D[])=> <div className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-6">{list.map((s:D,i:number)=><SeriesCard key={s.id} s={s} idx={i}/>)}</div>;
 const rail=(list:D[])=> <Rail ariaLabel="Series rail">{list.map((s:D,i:number)=><div key={s.id} className="w-[128px] shrink-0 sm:w-[150px]"><SeriesCard s={s} idx={i}/></div>)}</Rail>;
 const sectionHead=(title:string,icon:string,action?:()=>void,actionLabel="View all")=>(
  <div className="mb-3 mt-7 flex items-center justify-between gap-3 sm:mt-9">
   {action?<button className="group inline-flex min-w-0 items-center gap-1 text-left" onClick={action} aria-label={`${title} — ${actionLabel}`}>
     <h2 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">{title}</h2>
     <span className="shrink-0 transition-transform duration-300 group-hover:translate-x-1" style={{color:"var(--dim)"}}><Icon n="chev" size={19}/></span></button>
    :<h2 className="flex min-w-0 items-center gap-2 truncate text-xl font-semibold tracking-tight sm:text-2xl">{title}</h2>}
   <span className="sr-only">{icon}</span>
  </div>);
 const empty=(msg:string,btn?:string,onBtn?:()=>void)=>(<div className="panel p-8 text-center"><p style={{color:"var(--dim)"}}>{msg}</p>{btn&&<button className="btn mt-4" onClick={onBtn}>{btn}</button>}</div>);
 const needLogin=(what:string)=>empty(`Sign in to ${what}.`,"Sign in",()=>setAuthOpen(true));
 const emptyState=(variant:number,icon:string,title:string,msg:string,btn?:string,onBtn?:()=>void)=>{
  if(variant===1)return <div className="panel p-5 text-center sm:p-8">
   <span className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full text-sky-300" style={{background:"radial-gradient(circle at 35% 30%,color-mix(in srgb,var(--accent2) 45%,transparent),color-mix(in srgb,var(--accent) 12%,transparent))"}}><Icon n={icon} size={28}/></span>
   <h3 className="font-bold">{title}</h3><p className="mx-auto mt-1 max-w-sm text-sm" style={{color:"var(--dim)"}}>{msg}</p>
   {btn&&<button className="btn mt-4" onClick={onBtn}>{btn}</button>}</div>;
  if(variant===2)return <div className="rounded-2xl border border-dashed p-5 text-center sm:p-8" style={{borderColor:"var(--border-strong)"}}>
   <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full text-sky-300 sm:h-12 sm:w-12" style={{background:"color-mix(in srgb,var(--accent) 14%,transparent)"}}><Icon n={icon} size={22}/></span><h3 className="mt-2 font-bold">{title}</h3>
   <p className="mx-auto mt-1 max-w-sm text-sm" style={{color:"var(--dim)"}}>{msg}</p>
   {btn&&<button className="ghost mt-3 sm:mt-4" onClick={onBtn}>{btn}</button>}</div>;
  return <div className="flex flex-col items-center gap-2 py-10 text-center">
   <span className="flex h-12 w-12 items-center justify-center rounded-full" style={{background:"var(--surface-alt)",color:"var(--accent-soft)"}}><Icon n={icon} size={22}/></span>
   <h3 className="font-bold">{title}</h3><p className="max-w-sm text-sm" style={{color:"var(--dim)"}}>{msg}</p>
   {btn&&<button className="mt-2 text-sm font-semibold text-sky-300 hover:underline" onClick={onBtn}>{btn} →</button>}</div>;};
 const notFoundPage=(what="page")=>(
  <main className="mx-auto max-w-[1170px] px-4 py-14 text-center sm:px-4">
   <div className="text-7xl font-black tracking-tight" style={{background:"linear-gradient(135deg,var(--accent),var(--accent2))",WebkitBackgroundClip:"text",color:"transparent"}}>404</div>
   <h1 className="mt-2 text-2xl font-black">This {what} wandered off</h1>
   <p className="mx-auto mt-2 max-w-md text-sm" style={{color:"var(--dim)"}}>We couldn't find that {what} — it may have been moved, or it never existed. Your library is safe, though. Pick a way back:</p>
   <div className="mt-6 flex flex-wrap justify-center gap-2">
    <button className="btn" onClick={()=>go({name:"home"})}>Back home</button>
    <button className="ghost" onClick={()=>go({name:"explore"})}>Explore series</button>
    <button className="ghost" onClick={()=>setSearchOpen(true)}>Search Suica</button></div></main>);

 // ---------- Dropdown navbar desktop ----------
 // Panel dua kolom (~480px) menempel di bawah hamburger/logo, pola layout
 // referensi: SUICA, BROWSE, ACCOUNT, lalu baris tema + Safe/18+.
 // Hanya >=md; mobile tetap drawer kanan (burgerOpen) seperti sebelumnya.
 const navRow=(label:string,icon:string,fn:()=>void,extra?:ReactNode)=>(
  <button key={label} role="menuitem"
   className="flex w-full items-center gap-2.5 rounded-lg px-2 py-[7px] text-left text-sm leading-5 transition-colors hover:bg-white/5"
   onClick={()=>{setNavMenuOpen(false);fn();}}>
   <span className="flex w-5 shrink-0 justify-center" style={{color:"var(--text-soft)"}}><Icon n={icon} size={16}/></span>
   <span className="min-w-0 flex-1 truncate">{label}</span>{extra}</button>);
 const navHead=(label:string)=>(
  <h3 className="mb-1 px-2 text-[11px] font-bold uppercase tracking-[0.14em]" style={{color:"var(--dim)"}}>{label}</h3>);
 const navDivider=<div className="my-2.5 border-t" style={{borderColor:"var(--border-soft)"}}/>;
 // Item ACCOUNT: tamu diarahkan sign in dulu, anggota ke seksinya.
 const navAccountRow=(label:string,icon:string,section:string,extra?:ReactNode)=>
  navRow(label,icon,()=>{if(me)go({name:"profile",section});
   else{setAuthMode("login");setAuthOpen(true);}},extra);
 const navSuicaLeft:[string,string,()=>void][]=[
  ["Home","home",()=>go({name:"home"})],
  ["Community","msg",()=>{setCommMobileView("list");go({name:"community"});}],
  ...(site.leaderboardEnabled?[["Leaderboard","trophy",()=>go({name:"leaderboard"})] as [string,string,()=>void]]:[]),
  ["Guide","book",()=>go({name:"doc",id:"Guide"})],
  // Send feedback: Community forum kategori Feedback (form-nya ikut kategori itu).
  ["Send feedback","send",()=>{setCommMode("forums");setCommCat("Feedback");
   setCommForm(f=>({...f,category:"Feedback"}));go({name:"community"});}]];
 const navSuicaRight:[string,string,()=>void][]=[
  ["User lists","list",()=>go({name:"lists"})],
  ["Groups","users",()=>go({name:"groups"})],
  ["Rules","shield",()=>go({name:"doc",id:"Rules"})],
  ["Support","help",()=>go({name:"doc",id:"Guide"})]];
 const desktopNavMenu=navMenuOpen&&(
  <div className="panel dropdown-pop absolute left-0 top-[calc(100%+10px)] z-50 hidden max-h-[calc(100dvh-76px)] w-[480px] max-w-[calc(100vw-2rem)] overflow-y-auto p-3 shadow-2xl md:block"
   style={{background:"var(--surface-deep)",borderColor:"var(--border)",borderRadius:16,transformOrigin:"top left"}}
   role="menu" aria-label="Menu">
   {navHead(siteName)}
   <div className="grid grid-cols-2 gap-x-3">
    <div>{navSuicaLeft.map(([label,icon,fn])=>navRow(label,icon,fn))}</div>
    <div>{navSuicaRight.map(([label,icon,fn])=>navRow(label,icon,fn))}</div>
   </div>
   {navDivider}
   {navHead("Browse")}
   <div className="grid grid-cols-2 gap-x-3">
    {BROWSE_MENU.map(([label,icon])=>navRow(label,icon,()=>openBrowse(label)))}
   </div>
   {navDivider}
   {navHead("Account")}
   <div className="grid grid-cols-2 gap-x-3">
    {navAccountRow("Bookmarks","bookmark","Bookmarks")}
    {navAccountRow("Notifications","bell","Notifications",
      me&&unread>0?<span className="rounded-full px-2 py-0.5 text-[11px] font-bold"
       style={{background:"color-mix(in srgb,var(--accent) 20%,transparent)",color:"var(--accent-soft)"}}>{unread>99?"99+":unread}</span>:undefined)}
    {navAccountRow("Saved lists","heart","Saved lists")}
    {navAccountRow("My lists","list","My lists")}
   </div>
   {navDivider}
   {/* Baris bawah: tombol tema di kiri, toggle Safe/18+ di kanan.
       requestSafe menjaga konfirmasi umur untuk 18+ seperti drawer. */}
   <div className="flex items-center justify-between gap-3 px-1 pb-1">
    <span className="flex items-center gap-2 px-2 py-1.5 text-sm">
     <span style={{color:"var(--text-soft)"}}><Icon n="globe" size={17}/></span>Language</span>
    {langToggle()}
   </div>
   <div className="flex items-center justify-between gap-3 px-1 pb-0.5">
    <button className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-white/5"
     aria-label={`Theme: ${themeName}. Change theme`} title="Theme"
     onClick={()=>{setNavMenuOpen(false);setThemePickerOpen(true);}}>
     <span style={{color:"var(--text-soft)"}}><Icon n="palette" size={17}/></span>
     <span className="text-xs" style={{color:"var(--dim)"}}>{themeName}</span></button>
    <div className="flex w-[168px] rounded-full p-1" style={{background:"var(--input)"}}
     role="tablist" aria-label="Content mode">
     {([["Safe",true],["18+",false]] as [string,boolean][]).map(([label,isSafe])=>(
      <button key={label} role="tab" aria-selected={safeMode===isSafe}
       className="flex-1 rounded-full py-1 text-[13px] font-semibold trans-soft"
       style={safeMode===isSafe?{background:"var(--raised)",color:"var(--on-raised)",boxShadow:"0 2px 10px rgba(0,0,0,.4)"}:{color:"var(--dim)"}}
       onClick={()=>requestSafe(isSafe)}>{label}</button>))}
    </div>
   </div>
  </div>);

 // ---------- Header / footer / modals ----------
 const header=view.name!=="premium"&&view.name!=="reader"&&(
  <header className="sticky top-0 z-40 border-b pt-safe" style={{background:"color-mix(in srgb,var(--bg) 94%,transparent)",borderColor:"var(--border)",backdropFilter:"blur(10px)"}}>
   <div className="relative mx-auto flex h-14 max-w-[1170px] items-center gap-1 px-4 sm:gap-3">
    <div className="relative hidden shrink-0 md:block" ref={navMenuRef}>
     <button className="ghost !p-2" aria-label={navMenuOpen?"Close menu":"Open menu"} aria-haspopup="menu"
      aria-expanded={navMenuOpen}
      onClick={()=>{setNavMenuOpen(!navMenuOpen);setAvatarMenu(false);setBellMenu(false);}}><Icon n="menu"/></button>
     {desktopNavMenu}
    </div>
    {view.name==="series"&&<button className="inline-flex shrink-0 items-center gap-0.5 text-[17px] font-medium md:hidden"
     onClick={()=>go({name:"home"})} aria-label="Back to home">
     <span className="inline-flex" style={{transform:"rotate(180deg)"}}><Icon n="chev" size={20}/></span>Home</button>}
    {(view.name==="group"||view.name==="groupPost")&&<button className="inline-flex shrink-0 items-center gap-0.5 text-[17px] font-medium md:hidden"
     onClick={()=>go({name:"groups"})} aria-label="Back to groups">
     <span className="inline-flex" style={{transform:"rotate(180deg)"}}><Icon n="chev" size={20}/></span>Groups</button>}
    <button className={["series","group","groupPost"].includes(view.name)
      ?"absolute left-1/2 shrink-0 -translate-x-1/2 whitespace-nowrap text-[17px] font-black tracking-[0.12em] sm:text-xl md:static md:translate-x-0"
      :"shrink-0 whitespace-nowrap text-lg font-black tracking-[0.14em] sm:text-xl"}
     onClick={()=>go({name:"home"})} aria-label={`${siteName} home`}>
     {site.logoUrl?<span className="inline-flex items-center gap-2"><img src={site.logoUrl} alt="" className="h-8 w-auto max-w-[120px] object-contain"/>{siteName.toUpperCase()}</span>:siteName.toUpperCase()}</button>
    <button className="inp mx-auto hidden max-w-md flex-1 items-center gap-2 text-left text-sm md:flex" style={{color:"var(--dim)"}} onClick={()=>setSearchOpen(true)} aria-label="Search">
     <Icon n="search" size={16}/><span className="flex-1">Search series, users, groups…</span><kbd className="rounded border px-1.5 text-[11px]" style={{borderColor:"var(--border-strong)"}}>Ctrl K</kbd>
    </button>
    <div className="ml-auto flex items-center gap-0.5 sm:gap-2">
     {!IS_SUICA_APP&&!["series","group","groupPost"].includes(view.name)&&<button className="!p-2 md:hidden" aria-label="Get the Android app" onClick={()=>go({name:"doc",id:"Install"})}><Icon n="download"/></button>}
     <div className="relative">
      <button className="relative !p-2" aria-label={unread?`Notifications, ${unread} unread`:"Notifications"} onClick={()=>{if(!me){setAuthOpen(true);return;}
       if(window.innerWidth<768){setNotifTab("All");setNotifShown(8);setNotifOpen(true);}else{setBellMenu(!bellMenu);setAvatarMenu(false);}}}><Icon n="bell"/>
       {unread>0&&<span className="absolute -right-0.5 -top-0.5 rounded-full px-1 text-[10px] font-bold leading-4 text-white" style={{background:"var(--accent)"}}>{unread>99?"99+":unread}</span>}</button>
      {bellMenu&&<div className="panel dropdown-pop absolute right-0 top-12 z-50 hidden w-[320px] max-w-[86vw] p-2 shadow-2xl md:block">
       <div className="flex items-center justify-between px-2 py-1"><b>Notifications</b><button className="text-xs text-sky-300" onClick={()=>act("notifRead",{})}>Mark all read</button></div>
       <div className="max-h-80 overflow-y-auto">{data.notifications.length===0?<p className="p-3 text-sm" style={{color:"var(--dim)"}}>Nothing new right now — you're all caught up.</p>:data.notifications.slice(0,20).map((n:D)=>(
        <div key={n.id} role="button" tabIndex={0} className="block w-full cursor-pointer rounded-lg px-2 py-2 text-left text-sm hover:bg-white/5"
         onClick={()=>{act("notifRead",{id:n.id});go({name:"profile",section:"Notifications"});}}
         onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();act("notifRead",{id:n.id});go({name:"profile",section:"Notifications"});}}}>
         <span className={n.isRead?"":"font-semibold"}>{notifText(n)}</span><span className="block text-xs" style={{color:"var(--dim)"}}>{ago(n.createdAt)}</span></div>))}</div>
      </div>}
     </div>
     {!["series","group","groupPost"].includes(view.name)&&<button className="!p-2 md:hidden" aria-label="Content preferences" onClick={openContentPrefs}><Icon n="sliders"/></button>}
     <button className="!p-2 md:hidden" aria-label="Search" onClick={()=>setSearchOpen(true)}><Icon n="search"/></button>
     <button className="!p-2 md:hidden" aria-label="Open menu" aria-expanded={burgerOpen} onClick={()=>setBurgerOpen(true)}>
      <span className="flex flex-col items-end gap-[7px]" aria-hidden="true"><span className="block h-[2px] w-6 rounded bg-current"/><span className="block h-[2px] w-6 rounded bg-current"/></span></button>
     <span className="hidden md:block">{langToggle(true)}</span>
     <button className="ghost hidden !p-2 md:block" aria-label="Explore" data-tip="Explore" data-tip-pos="bottom" onClick={()=>go({name:"explore"})}><Icon n="compass"/></button>
     <button className="ghost hidden !p-2 md:block" aria-label="My bookmarks" data-tip="Bookmarks" data-tip-pos="bottom" onClick={()=>me?go({name:"profile",section:"Bookmarks"}):setAuthOpen(true)}><Icon n="bookmark"/></button>
     {me?<div className="relative hidden md:block">
       <button aria-label="Account menu" onClick={()=>{setAvatarMenu(!avatarMenu);setBellMenu(false);}}><Avatar u={me} size={36}/></button>
       {avatarMenu&&<div className="panel dropdown-pop absolute right-0 top-12 z-50 w-56 p-2 shadow-2xl">
        <div className="px-2 py-2"><div className="font-bold">{dname(me)} <span className="font-normal" style={{color:"var(--dim)"}}>@{me.username}</span> {me.role==="admin"&&<span className="ml-1 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">ADMIN</span>}</div>
        <div className="text-xs" style={{color:"var(--dim)"}}>Level {level(me.exp)} · {fmt(me.exp)} EXP{data.prefs.premium?" · Premium":""}</div></div>
        {[["Overview","home"],["Bookmarks","bookmark"],["My lists","list"],["History","clock"],["Notifications","bell"],["Settings","settings"],["Upload","upload"]].map(([label,icon])=>(
         <button key={label} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-white/5" onClick={()=>label==="Upload"?go({name:"upload"}):go({name:"profile",section:label})}><Icon n={icon||"home"} size={16}/>{label}</button>))}
        {me.role==="admin"&&<button className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-semibold text-sky-300 hover:bg-sky-500/10" onClick={()=>go({name:"admin"})}><Icon n="shield" size={16}/>Admin Dashboard</button>}
        <button className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-white/5" onClick={()=>{setAvatarMenu(false);setThemePickerOpen(true);}}>
         <Icon n="palette" size={16}/>Theme<span className="ml-auto text-xs" style={{color:"var(--dim)"}}>{themeName}</span></button>
        <div className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm">
         <Icon n="globe" size={16}/>Language<span className="ml-auto">{langToggle(true)}</span></div>
        <button className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-red-300 hover:bg-white/5" onClick={signOut}><Icon n="x" size={16}/>Sign out</button>
       </div>}
      </div>
     :<><button className="ghost hidden shrink-0 whitespace-nowrap !px-3.5 text-sm md:block" onClick={()=>{setAuthMode("login");setAuthOpen(true);}}>Sign in</button>
       <button className="btn hidden shrink-0 whitespace-nowrap !px-4 text-sm md:block" onClick={()=>{setAuthMode("register");setAuthOpen(true);}}>Register</button></>}
    </div>
   </div>
  </header>);

 const footerGroups:[string,[string,string,()=>void][]][]=[
  ["Browse",[["Home","home",()=>go({name:"home"})],["Explore","compass",()=>go({name:"explore"})],["For You","flame",()=>go({name:"foryou"})],["Browse Lists","list",()=>go({name:"lists"})],["Popular Manga","book",()=>preset({type:"Manga",sort:"Most Popular"})],["Popular Manhwa","book",()=>preset({type:"Manhwa",sort:"Most Popular"})],["Popular Manhua","book",()=>preset({type:"Manhua",sort:"Most Popular"})],["Popular Novels","book",()=>preset({type:"Novel",sort:"Most Popular"})]]],
  ["Community",[["Community feed","msg",()=>{setCommMobileView("list");go({name:"community"});}],["Groups","users",()=>go({name:"groups"})],...(site.leaderboardEnabled?[["Leaderboard","trophy",()=>go({name:"leaderboard"})] as [string,string,()=>void]]:[]),["Upload a series","upload",()=>go({name:"upload"})],...(site.premiumPageEnabled?[["Premium","crown",()=>go({name:"premium"})] as [string,string,()=>void]]:[])]],
  ["Account",[["Bookmarks","bookmark",()=>me?go({name:"profile",section:"Bookmarks"}):setAuthOpen(true)],["My lists","list",()=>me?go({name:"profile",section:"My lists"}):setAuthOpen(true)],["History","clock",()=>me?go({name:"profile",section:"History"}):setAuthOpen(true)],["Notifications","bell",()=>me?go({name:"profile",section:"Notifications"}):setAuthOpen(true)],["Settings","settings",()=>me?go({name:"profile",section:"Settings"}):setAuthOpen(true)]]],
  ["Help",[["Rules","shield",()=>go({name:"doc",id:"Rules"})],["Guide","book",()=>go({name:"doc",id:"Guide"})],["Privacy","lock",()=>go({name:"doc",id:"Privacy"})],["Changelog","list",()=>go({name:"doc",id:"Changelog"})],...(IS_SUICA_APP?[]:[["Install the app","download",()=>go({name:"doc",id:"Install"})] as [string,string,()=>void]])]]];
 const footer=view.name!=="premium"&&view.name!=="reader"&&(
  <footer className="mt-16 border-t" style={{borderColor:"var(--border)",background:"var(--surface-deep)"}}>
   <div className="mx-auto max-w-[1170px] px-4 py-8 md:hidden">
    <div className="text-xl font-black tracking-[0.18em]">{siteName.toUpperCase()}</div>
    <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>{site.tagline}</p>
    {footerGroups.map(([group,links])=>{const open=footerOpen===group;return(
     <div key={group} className="mt-2 border-b" style={{borderColor:"var(--surface-alt)"}}>
      <button className="flex min-h-12 w-full items-center gap-2 text-left text-[15px] font-semibold"
       aria-expanded={open} onClick={()=>setFooterOpen(open?"":group)}>
       <span className="flex-1">{group}</span>
       <span className="acc-chev inline-flex" style={{color:"var(--dim)",transform:open?"rotate(90deg)":"none"}}><Icon n="chev" size={16}/></span>
      </button>
      <div className={`acc ${open?"open":""}`}><div>
       {links.map(([label,icon,fn])=>(
        <button key={label} className="flex min-h-11 w-full items-center gap-3 py-2 pl-1 text-left text-[15px]" onClick={fn}>
         <span className="text-sky-400"><Icon n={icon} size={18}/></span>{label}</button>))}
      </div></div>
     </div>);})}
   </div>
   <div className="mx-auto hidden max-w-[1170px] gap-8 px-4 py-10 sm:grid-cols-2 md:grid lg:grid-cols-4">
    <div><div className="text-xl font-black tracking-[0.18em]">{siteName.toUpperCase()}</div><p className="mt-2 text-sm" style={{color:"var(--dim)"}}>{site.tagline}</p></div>
    {footerGroups.slice(0,3).map(([group,links])=>(
     <div key={group}><h4 className="mb-2 font-bold">{group}</h4>
      {links.slice(0,5).map(([label,icon,fn])=><button key={label} className="flex items-center gap-2 py-1 text-sm hover:text-sky-300" style={{color:"var(--dim)"}} onClick={fn}><Icon n={icon} size={14}/>{label}</button>)}</div>))}
   </div>
   {(()=>{const links=String(site.footerLinks||"").split("\n").map((x:string)=>x.trim()).filter(Boolean)
     .map((line:string)=>{const [label,url]=line.split("|").map((y:string)=>y?.trim());
      return label&&url&&/^https:\/\//.test(url)?{label,url}:null;}).filter(Boolean) as {label:string;url:string}[];
    return links.length?<nav aria-label="Footer links" className="flex flex-wrap justify-center gap-x-5 gap-y-2 border-t px-4 py-3 text-sm" style={{borderColor:"var(--border)"}}>
     {links.map(l=><a key={l.label+l.url} href={l.url} target="_blank" rel="noreferrer" className="hover:text-sky-300" style={{color:"var(--dim)"}}>{l.label}</a>)}
    </nav>:null;})()}
   <div className="whitespace-pre-wrap border-t px-4 py-4 text-center text-xs" style={{borderColor:"#2a2a2a",color:"var(--faint)"}}>{site.footerText?.trim()?site.footerText:siteName+" — read more, one chapter at a time."}</div>
  </footer>);

 const searchResults=useMemo(()=>{
  const t=searchQ.trim().toLowerCase(); if(!t)return{series:allSeries.slice(0,8),users:data.users.slice(0,8),groups:data.groups,lists:data.lists.slice(0,8),characters:data.characters.filter((c:D)=>allSeries.some((x:D)=>x.id===c.seriesId)).slice(0,8)};
  return{series:allSeries.filter((s:D)=>(s.title+" "+s.author+" "+s.genres+" "+s.tags).toLowerCase().includes(t)).slice(0,12),
   users:data.users.filter((u:D)=>(u.username+" "+(u.profileName||"")).toLowerCase().includes(t)).slice(0,12),
   groups:data.groups.filter((g:D)=>(g.name+" "+g.description).toLowerCase().includes(t)),
   lists:data.lists.filter((l:D)=>(l.name+" "+l.description).toLowerCase().includes(t)).slice(0,12),
   characters:data.characters.filter((c:D)=>allSeries.some((x:D)=>x.id===c.seriesId)&&c.name.toLowerCase().includes(t)).slice(0,12)};
 },[searchQ,data,safeMode,contentPrefs]); // eslint-disable-line


 // ---------- Mobile burger / sheets ----------
 // Baris panel kanan: ringkas di mobile (font/ikon/padding kecil), lega di sm+.
 const burgerRow=(label:string,icon:string,fn:()=>void,extra?:ReactNode)=>(
  <button key={label} className="flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2 py-[7px] text-left text-[14px] leading-5 hover:bg-white/5 sm:gap-3.5 sm:rounded-xl sm:py-2.5 sm:text-[16px]" onClick={fn}>
   <span className="flex w-5 shrink-0 justify-center sm:w-6" style={{color:"var(--text-soft)"}}><Icon n={icon} size={viewportW<640?17:21}/></span>
   <span className="min-w-0 flex-1 truncate">{label}</span>{extra}</button>);
 const burgerHead=(label:string)=><h3 key={label} className="mb-0.5 mt-5 px-2 text-[11.5px] font-bold uppercase tracking-[0.14em] sm:mb-1 sm:mt-6 sm:text-[13px]" style={{color:"var(--dim)"}}>{label}</h3>;
 const sheetToggle=(label:string,on:boolean,fn:()=>void,icon?:ReactNode)=>(
  <div key={label} className="flex items-center gap-3 py-3">
   {icon}<span className="min-w-0 flex-1 text-[16px]" style={{color:on?"var(--text)":"var(--dim)"}}>{label}</span>
   <button role="switch" aria-checked={on} aria-label={label} className="relative h-8 w-[52px] shrink-0 rounded-full transition-colors duration-300"
    style={{background:on?"var(--accent)":"var(--border-strong)"}} onClick={fn}>
    <span className="toggle-knob absolute left-1 top-1 h-6 w-6 rounded-full bg-white shadow" style={{transform:on?"translateX(20px)":"translateX(0)"}}/></button>
  </div>);
 const sheetShell=(label:string,title:string,close:()=>void,children:ReactNode,footer?:ReactNode)=>(
  <div className="modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4" onClick={close}>
   <div className="sheet-pop flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[26px] border shadow-2xl sm:rounded-[26px]"
    style={{background:"var(--surface-deep)",borderColor:"var(--border)"}} onClick={e=>e.stopPropagation()} role="dialog" aria-modal="true" aria-label={label}>
    <div className="shrink-0 px-5 pb-3 pt-2.5">
     <span className="mx-auto mb-3 block h-1 w-12 rounded-full sm:hidden" style={{background:"var(--border-strong)"}} aria-hidden="true"/>
     <div className="flex items-center justify-between gap-3">
      <h3 className="min-w-0 truncate text-[26px] font-bold tracking-tight">{title}</h3>
      <button className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border" style={{background:"var(--input)",borderColor:"var(--border-strong)"}} aria-label={`Close ${label}`} onClick={close}><Icon n="x" size={17}/></button>
     </div></div>
    <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
    {footer}
   </div></div>);

 const popular=[...allSeries].sort((a:D,b:D)=>b.views-a.views);
 const modals=<>
  {searchOpen&&<div className="modal-backdrop fixed inset-0 z-50 flex items-start justify-center bg-black/70 p-0 sm:p-3 sm:pt-[8vh]" onClick={()=>setSearchOpen(false)}>
   <div className="panel modal-panel flex max-h-[100dvh] w-full max-w-2xl flex-col overflow-hidden !rounded-none pt-safe shadow-2xl sm:!rounded-[14px] sm:pt-0" onClick={e=>e.stopPropagation()} role="dialog" aria-label="Search Suica">
    <div className="flex items-center gap-2 border-b p-3" style={{borderColor:"var(--border)"}}>
     <Icon n="search"/><input autoFocus className="flex-1 bg-transparent text-base outline-none" placeholder="Search Suica…" aria-label="Search query" value={searchQ} onChange={e=>setSearchQ(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")rememberSearch(searchQ);}}/>
     <button className="shrink-0 px-2 py-1.5 text-sm font-semibold text-sky-300" onClick={()=>setSearchOpen(false)}>Cancel</button></div>
    <div className="flex gap-1 overflow-x-auto border-b p-2 no-scrollbar" style={{borderColor:"var(--border)"}}>
     {["Series","Users","Groups","Lists","Characters"].map(t=><button key={t} className={`chip ${searchTab===t?"on":""}`} onClick={()=>setSearchTab(t)}>{t}</button>)}</div>
    <div className="min-h-0 flex-1 overflow-y-auto p-2 sm:max-h-[55vh]">
     {!searchQ.trim()&&<div className="px-2 pb-2 pt-1">
      {recentSearches.length>0&&<>
       <div className="mb-2 flex items-center justify-between"><h4 className="text-sm font-bold">Recent searches</h4>
        <button className="text-sm font-semibold text-sky-300" onClick={()=>{setRecentSearches([]);localStorage.removeItem("suica-recent-searches");}}>Clear</button></div>
       <div className="mb-4 flex flex-wrap gap-1.5">{recentSearches.map(r=>(
        <button key={r} className="chip inline-flex items-center gap-1.5" onClick={()=>setSearchQ(r)}><Icon n="clock" size={13}/>{r}</button>))}</div></>}
      <h4 className="mb-2 text-sm font-bold">Popular searches</h4>
      <div className="flex flex-wrap gap-1.5">
       {[...popular.slice(0,6).map((x:D)=>x.title),"Action","Romance","Fantasy","Completed"].filter((v,i,a)=>a.indexOf(v)===i).map(r=>(
        <button key={r} className="chip inline-flex items-center gap-1.5" onClick={()=>{setSearchQ(r);rememberSearch(r);}}><Icon n="flame" size={13}/>{r}</button>))}
      </div>
      <h4 className="mb-1 mt-5 text-sm font-bold">{searchTab==="Series"?"Trending series":searchTab}</h4>
     </div>}
     {searchTab==="Series"&&(searchResults.series.length?searchResults.series.map((s:D)=>(
       <button key={s.id} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-white/5" onClick={()=>{rememberSearch(searchQ||s.title);setSearchOpen(false);openSeries(s.id);}}>
        <span className="w-10 shrink-0"><Cover s={s} small/></span><span className="min-w-0"><b data-no-i18n className="block truncate">{s.title}</b>
        <span className="text-xs" style={{color:"var(--dim)"}}>{s.type} · {s.status} · ★ {Number(s.rating||0).toFixed(1)} · {chaptersOf(s.id).length} chapters</span></span></button>))
      :<p className="p-4 text-sm" style={{color:"var(--dim)"}}>{searchQ.trim()?`No series match “${searchQ}” in ${safeMode?"Safe":"18+"} mode.`:`No ${safeMode?"non-18+":"18+"} series to show in ${safeMode?"Safe":"18+"} mode.`}</p>)}
     {searchTab==="Users"&&searchResults.users.map((u:D)=>(<button key={u.id} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-white/5" onClick={()=>{rememberSearch(searchQ||u.username);setSearchOpen(false);openUserProfile(u);}}><Avatar u={u}/><span><b>{dname(u)}</b> <span className="text-xs" style={{color:"var(--dim)"}}>@{u.username}</span><span className="block text-xs" style={{color:"var(--dim)"}}>Level {level(u.exp)} · {fmt(u.exp)} EXP</span></span></button>))}
     {searchTab==="Groups"&&searchResults.groups.map((g:D)=>(<button key={g.id} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-white/5" onClick={()=>{rememberSearch(searchQ||g.name);setSearchOpen(false);openGroup(g.id);}}><GroupIcon g={g} size={36}/><span><b data-no-i18n>{g.name}</b><span className="block text-xs" style={{color:"var(--dim)"}}>{fmt(g.members)} members</span></span></button>))}
     {searchTab==="Lists"&&searchResults.lists.map((l:D)=>(<button key={l.id} className="block w-full rounded-xl p-3 text-left hover:bg-white/5" onClick={()=>{rememberSearch(searchQ||l.name);setSearchOpen(false);openListPage(l.id);}}><b data-no-i18n>{l.name}</b><span className="block text-xs" style={{color:"var(--dim)"}}>by {dname(userById(l.userId))} · {data.listItems.filter((i:D)=>i.listId===l.id).length} series</span></button>))}
     {searchTab==="Characters"&&searchResults.characters.map((c:D)=>(<button key={c.id} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-white/5" onClick={()=>{rememberSearch(searchQ||c.name);setSearchOpen(false);openSeries(c.seriesId);}}><Avatar u={{username:c.name,hue:c.hue}} img={charPortrait(c,seriesById(c.seriesId)?.title)}/><span><b>{c.name}</b><span className="block text-xs" style={{color:"var(--dim)"}}>{c.role} · {seriesById(c.seriesId)?.title}</span></span></button>))}
    </div>
    <div className="hidden border-t px-3 py-2 text-xs sm:block" style={{borderColor:"var(--border)",color:"var(--faint)"}}>Press Esc to close · Ctrl+K anywhere to search</div>
   </div></div>}
  {authOpen&&<div className="modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-3" onClick={()=>setAuthOpen(false)}>
   <form className="panel modal-panel max-h-[94dvh] w-full max-w-sm overflow-y-auto !rounded-b-none !rounded-t-[26px] p-5 pb-safe shadow-2xl sm:!rounded-[14px] sm:p-6" onClick={e=>e.stopPropagation()}
    onSubmit={e=>{e.preventDefault();setAuthError("");
     if(authMode!=="login"&&!passwordStrong(authForm.password)){setAuthError("Your password doesn't tick every box below yet.");return;}
     if(authMode!=="login"&&authForm.confirmPassword!==authForm.password){setAuthError("Those passwords don't match.");return;}
     if(authMode!=="reset"&&!captcha.done){setAuthError("Complete the verification first.");return;}
     authMut.mutate();}} role="dialog" aria-label="Account">
    <div className="mb-1 text-center text-2xl font-black tracking-[0.18em]">{siteName.toUpperCase()}</div>
    <p className="mb-5 text-center text-sm" style={{color:"var(--dim)"}}>{authMode==="register"?"Create your account — the very first one becomes the admin.":authMode==="reset"?"Type in the reset code from an admin, then pick a new password.":"Welcome back, reader."}</p>
    {authMode!=="reset"&&<Segmented className="mb-4" ariaLabel="Account mode" options={["Sign in","Register"]} value={authMode==="login"?"Sign in":"Register"} onChange={v=>{setAuthMode(v==="Sign in"?"login":"register");setTotpNeeded(false);setAuthError("");}}/>}
    {authMode==="register"&&!site.registrationOpen&&<p className="mb-4 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-amber-200">Sign-ups are closed for now. If you already have an account, you can still sign in.</p>}
    <label className="mb-1 block text-sm font-medium" htmlFor="auth-user">Username</label>
    <input id="auth-user" aria-label="Username" className="inp mb-3" autoComplete="username" {...FIELDS.auth.username} value={authForm.username} onChange={e=>setAuthForm({...authForm,username:e.target.value})} required/>
    {authMode==="register"&&<><label className="mb-1 block text-sm font-medium" htmlFor="auth-profile-name">Profile name <span style={{color:"var(--dim)"}}>(shown to other readers)</span></label>
    <input id="auth-profile-name" aria-label="Profile name" className="inp mb-1" autoComplete="nickname" maxLength={40}
     placeholder={authForm.username.trim()||"e.g. Sakura Reads"} value={authForm.profileName}
     onChange={e=>setAuthForm({...authForm,profileName:e.target.value})}/>
    <p className="mb-3 text-xs" style={{color:"var(--dim)"}}>Leave blank to use your username. Your @username stays your sign-in handle.</p>
    <label className="mb-1 block text-sm font-medium" htmlFor="auth-email">Email</label>
    <input id="auth-email" aria-label="Email" type="email" className="inp mb-3" autoComplete="email" {...FIELDS.auth.email} value={authForm.email} onChange={e=>setAuthForm({...authForm,email:e.target.value})} required/></>}
    <label className="mb-1 block text-sm font-medium" htmlFor="auth-pass">{authMode==="reset"?"New password":"Password"}</label>
    <input id="auth-pass" aria-label="Password" type="password" className={"inp "+(authMode==="login"?"mb-4":"mb-2")} autoComplete={authMode==="login"?"current-password":"new-password"} minLength={authMode==="login"?undefined:8} placeholder={authMode==="login"?undefined:"At least 8 characters"} {...FIELDS.auth.password} value={authForm.password} onChange={e=>setAuthForm({...authForm,password:e.target.value})} required/>
    {authMode!=="login"&&<PasswordMeter password={authForm.password}/>}
    {authMode!=="login"&&<><label className="mb-1 block text-sm font-medium" htmlFor="auth-pass-confirm">Confirm password</label>
    <input id="auth-pass-confirm" aria-label="Confirm password" type="password" className="inp mb-1" autoComplete="new-password"
     aria-invalid={!!authForm.confirmPassword&&authForm.confirmPassword!==authForm.password}
     value={authForm.confirmPassword} onChange={e=>setAuthForm({...authForm,confirmPassword:e.target.value})} required/>
    {authForm.confirmPassword&&authForm.confirmPassword!==authForm.password
     ?<p className="mb-3 text-sm text-red-300" role="alert">Those passwords don't match.</p>
     :authForm.confirmPassword?<p className="mb-3 text-sm text-emerald-300">Passwords match.</p>:<p className="mb-3"/>}</>}
    {/* Honeypot: manusia tidak melihat/mengisi ini; bot yang mengisi ditolak server. */}
    <input type="text" name="website" aria-hidden="true" tabIndex={-1} autoComplete="off"
     className="pointer-events-none absolute h-0 w-0 opacity-0" value={authForm.honeypot}
     onChange={e=>setAuthForm({...authForm,honeypot:e.target.value})}/>
    {authMode!=="reset"&&(captcha.mode==="turnstile"
     ?<div className="mb-4 flex min-h-[65px] justify-center"><div ref={turnstileBoxRef} aria-label="Captcha"/></div>
     :<div className="mb-4">
       <div className="relative h-12 touch-none select-none overflow-hidden rounded-full border"
        style={{borderColor:captcha.done?"#34d399":"var(--border-strong)",background:"var(--input)"}}
        role="slider" aria-label="Slide to verify" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={Math.round(sliderValue)} tabIndex={0}
        onPointerDown={e=>sliderPointer(e,"down")} onPointerMove={e=>sliderPointer(e,"move")}
        onPointerUp={e=>sliderPointer(e,"up")} onPointerCancel={e=>sliderPointer(e,"up")}
        onKeyDown={e=>{
         if(captcha.done)return;
         if(e.key==="ArrowRight"||e.key==="ArrowUp"){e.preventDefault();
          if(!captchaDragRef.current)captchaDragRef.current={startT:performance.now()};
          const next=Math.min(100,sliderValue+10);setSliderValue(next);
          if(next>=100){const dur=performance.now()-captchaDragRef.current.startT;
           captchaDragRef.current=null;
           if(dur>=350)captchaComplete(dur);
           else{setSliderValue(0);setAuthError("A bit slower — that slide was too fast to verify.");}}}
         if(e.key==="ArrowLeft"||e.key==="ArrowDown"){e.preventDefault();setSliderValue(Math.max(0,sliderValue-10));}}}>
        <div className="absolute inset-y-0 left-0 transition-[width] duration-75"
         style={{width:sliderValue+"%",background:captcha.done?"rgba(52,211,153,.35)":"color-mix(in srgb,var(--accent) 35%,transparent)"}}/>
        <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold"
         style={{color:captcha.done?"#34d399":"var(--dim)"}}>
         {captcha.done?"Verified ✓":"Slide to verify →"}</span>
        <span className="absolute top-1 flex h-10 w-10 items-center justify-center rounded-full text-white shadow"
         style={{left:`calc(${sliderValue}% - ${sliderValue*0.4}px + 2px)`,background:captcha.done?"#059669":"var(--accent)"}}
         aria-hidden="true">{captcha.done?"✓":"›"}</span>
       </div>
       {!captcha.done&&<button type="button" className="relative mt-2 w-full overflow-hidden rounded-full border py-2 text-sm font-medium"
        style={{borderColor:"var(--border-strong)",color:"var(--dim)"}}
        aria-label="Press and hold to verify"
        onPointerDown={startHold} onPointerUp={endHold} onPointerLeave={endHold} onPointerCancel={endHold}
        onKeyDown={e=>{if((e.key===" "||e.key==="Enter")&&!e.repeat){e.preventDefault();startHold();}}}
        onKeyUp={e=>{if(e.key===" "||e.key==="Enter")endHold();}}>
        <span className="absolute inset-y-0 left-0" style={{width:holdProgress+"%",background:"color-mix(in srgb,var(--accent) 35%,transparent)"}}/>
        <span className="relative">or press and hold to verify</span></button>}
      </div>)}
    {(totpNeeded||authMode==="reset")&&<><label className="mb-1 block text-sm font-medium" htmlFor="auth-code">{authMode==="reset"?"Reset code from admin":"Authenticator code"}</label>
    <input id="auth-code" aria-label={authMode==="reset"?"Reset code":"Authenticator code"} className="inp mb-4 font-mono tracking-[0.35em]" inputMode="numeric" autoComplete="one-time-code" {...FIELDS.auth.code} placeholder="6-digit code" value={authForm.code} onChange={e=>setAuthForm({...authForm,code:e.target.value.replace(/\D/g,"")})} required/></>}
    {authError&&<p className="mb-3 rounded-xl border border-red-500/50 bg-red-500/10 p-3 text-sm text-red-200" role="alert">{authError}</p>}
    <button className="btn w-full" disabled={authMut.isPending||(authMode==="register"&&!site.registrationOpen)
     ||(authMode!=="reset"&&!captcha.done)
     ||(authMode!=="login"&&(!passwordStrong(authForm.password)||authForm.confirmPassword!==authForm.password))}>{authMut.isPending?"One moment…":authMode==="register"?"Create account":authMode==="reset"?"Reset password":totpNeeded?"Verify & sign in":"Sign in"}</button>
    {authMode==="login"&&<button type="button" className="mt-2 w-full py-1.5 text-sm text-sky-300 hover:underline" onClick={()=>{setAuthMode("reset");setTotpNeeded(false);setAuthError("");}}>Forgot password? Use a reset code</button>}
    {authMode==="reset"&&<button type="button" className="mt-2 w-full py-1.5 text-sm text-sky-300 hover:underline" onClick={()=>setAuthMode("login")}>Back to sign in</button>}
    <button type="button" className="mt-1 w-full py-2 text-sm" style={{color:"var(--dim)"}} onClick={()=>setAuthOpen(false)}>Cancel</button>
   </form></div>}
  {listFor!==null&&<div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3" onClick={()=>setListFor(null)}>
   <div className="panel modal-panel w-full max-w-sm p-5 shadow-2xl" onClick={e=>e.stopPropagation()} role="dialog" aria-label="Add to list">
    <h3 className="mb-3 font-bold">Add to list</h3>
    {data.lists.filter((l:D)=>me&&l.userId===me.id).map((l:D)=>{const has=data.listItems.some((i:D)=>i.listId===l.id&&i.seriesId===listFor);return(
     <button key={l.id} className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-left text-sm hover:bg-white/5" onClick={()=>act("toggleListItem",{listId:l.id,seriesId:listFor})}>
      <span data-no-i18n>{l.name}</span>{has&&<span className="text-sky-300"><Icon n="check" size={16}/></span>}</button>);})}
    {me&&data.lists.filter((l:D)=>l.userId===me.id).length===0&&<p className="text-sm" style={{color:"var(--dim)"}}>You have no lists yet. Create one below.</p>}
    <form className="mt-3 flex gap-2" onSubmit={e=>{e.preventDefault();if(newListName.trim()){act("createList",{name:newListName.trim(),description:"",isPublic:true,seriesId:listFor});setNewListName("");}}}>
     <input className="inp" placeholder="New list name" aria-label="New list name" value={newListName} onChange={e=>setNewListName(e.target.value)}/>
     <button className="btn shrink-0">Create</button></form>
    <button className="mt-3 w-full py-1 text-sm" style={{color:"var(--dim)"}} onClick={()=>setListFor(null)}>Close</button>
   </div></div>}
  {ageConfirmOpen&&<div className="modal-backdrop fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3" onClick={()=>setAgeConfirmOpen(false)}>
   <div className="panel modal-panel w-full max-w-sm p-6 shadow-2xl" onClick={e=>e.stopPropagation()} role="alertdialog" aria-modal="true" aria-labelledby="age-confirm-title" aria-describedby="age-confirm-desc">
    <span className="inline-flex rounded-lg bg-red-600 px-2 py-1 text-sm font-black text-white">18+</span>
    <h3 id="age-confirm-title" className="mt-3 text-lg font-bold">Are you 18 or older?</h3>
    <p id="age-confirm-desc" className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>18+ mode shows only series tagged 18+ and hides everything else. Confirm you're at least 18 to continue. You'll need to be signed in — the choice is saved to your account and enforced by the server.</p>
    <div className="mt-5 flex gap-2">
     <button className="ghost flex-1" onClick={()=>setAgeConfirmOpen(false)}>Cancel</button>
     <button className="btn flex-1" autoFocus onClick={confirmAdultMode}>Confirm — I am 18+</button>
    </div>
   </div></div>}
  {attestFor&&<div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3" onClick={()=>setAttestFor("")}>
   <div className="panel modal-panel w-full max-w-sm p-6 shadow-2xl" onClick={e=>e.stopPropagation()} role="dialog" aria-label="Before you chat">
    <span className="text-sky-300"><Icon n="shield" size={30}/></span>
    <h3 className="mt-2 text-lg font-bold">Before you chat</h3>
    <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>Direct messages are private between you and {attestFor}. To keep Suica safe, please confirm:</p>
    <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm" style={{borderColor:attestChecked?"var(--accent)":"var(--border)"}}>
     <Checkbox aria-label="I confirm I will use direct messages respectfully" className="mt-0.5 h-5 w-5 shrink-0 accent-sky-500" checked={attestChecked} onChange={e=>setAttestChecked(e.target.checked)}/>
     <span>I am old enough to use direct messages, I will be respectful, and I understand I can block or report anyone at any time.</span></label>
    <button className="btn mt-4 w-full" disabled={!attestChecked} style={{opacity:attestChecked?1:.5}}
     onClick={()=>{act("dmAttest",{confirm:true});setDmUser(attestFor);setDmTab("Chats");setCommMode("dm");setCommMobileView("dm");setAttestFor("");if(view.name!=="community")go({name:"community"});}}>I understand — start chatting</button>
    <button className="mt-2 w-full py-1.5 text-sm" style={{color:"var(--dim)"}} onClick={()=>setAttestFor("")}>Not now</button>
   </div></div>}
  {burgerOpen&&<div className="modal-backdrop fixed inset-0 z-50 bg-black/60" onClick={()=>setBurgerOpen(false)}>
   <aside className="drawer-pop absolute bottom-2 right-2 top-2 flex w-[78vw] max-w-[300px] flex-col overflow-hidden rounded-[22px] border shadow-2xl sm:w-[86vw] sm:max-w-[368px] sm:rounded-[24px]"
    style={{background:"var(--surface-deep)",borderColor:"var(--border)"}} onClick={e=>e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Menu">
    <div className="flex shrink-0 items-center justify-between border-b px-4 pb-2 pt-3 sm:px-5 sm:pb-2.5 sm:pt-4" style={{borderColor:"var(--border-soft)"}}>
     <span className="text-base font-black tracking-[0.14em] sm:text-lg">{siteName.toUpperCase()}</span>
     <button className="!p-1.5" aria-label="Close menu" onClick={()=>setBurgerOpen(false)}><Icon n="x" size={19}/></button></div>
    <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 sm:px-4">
     <div className="mt-1 flex rounded-full p-1" style={{background:"var(--input)"}} role="tablist" aria-label="Content mode">
      {[["Safe",true],["18+",false]].map(([label,isSafe]:D)=>(
       <button key={label} role="tab" aria-selected={safeMode===isSafe} className="flex-1 rounded-full py-1.5 text-[14px] font-semibold trans-soft sm:py-2 sm:text-[15px]"
        style={safeMode===isSafe?{background:"var(--raised)",color:"var(--on-raised)",boxShadow:"0 2px 10px rgba(0,0,0,.4)"}:{color:"var(--dim)"}}
        onClick={()=>requestSafe(isSafe)}>{label}</button>))}
     </div>
     {burgerHead("Preferences")}
     {burgerRow("Theme","palette",()=>setThemePickerOpen(true),<span className="text-sm" style={{color:"var(--dim)"}}>{themeName}</span>)}
     <div className="flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2 py-[7px] text-[14px] leading-5 sm:gap-3.5 sm:rounded-xl sm:py-2.5 sm:text-[16px]">
      <span className="flex w-5 shrink-0 justify-center sm:w-6" style={{color:"var(--text-soft)"}}><Icon n="globe" size={viewportW<640?17:21}/></span>
      <span className="min-w-0 flex-1 truncate">Language</span>{langToggle(true)}</div>
     {burgerRow("Content","sliders",()=>{setBurgerOpen(false);openContentPrefs();})}
     <div className="my-2 border-t" style={{borderColor:"var(--border-soft)"}}/>
     {burgerHead("Account")}
     {me?<>
       <button className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[14.5px] hover:bg-white/5 sm:gap-3.5 sm:rounded-xl sm:py-2.5 sm:text-[16px]" onClick={()=>go({name:"profile",section:"Overview"})}>
        <Avatar u={me} size={30}/><span data-no-i18n className="min-w-0 flex-1 truncate font-medium">{dname(me)}</span>
        <span className="text-xs" style={{color:"var(--dim)"}}>Lv. {level(me.exp)}</span></button>
       {burgerRow("Bookmarks","bookmark",()=>go({name:"profile",section:"Bookmarks"}))}
       {burgerRow("Saved lists","heart",()=>go({name:"profile",section:"Saved lists"}))}
       {burgerRow("My lists","list",()=>go({name:"profile",section:"My lists"}))}
       {burgerRow("Public profile","idcard",()=>go({name:"profile",section:"Public profile"}))}
       {burgerRow("Settings","settings",()=>go({name:"profile",section:"Settings"}))}
       {burgerRow("Integrations","link",()=>go({name:"profile",section:"Integrations"}))}
       {burgerRow("Preferences","sliders",()=>go({name:"profile",section:"Preferences"}))}
       {burgerRow("History","clock",()=>go({name:"profile",section:"History"}))}
       {burgerRow("Notifications","bell",()=>{setBurgerOpen(false);setNotifTab("All");setNotifShown(8);setNotifOpen(true);},
         unread>0?<span className="rounded-full px-2 py-0.5 text-[11px] font-bold text-white" style={{background:"var(--accent)"}}>{unread>99?"99+":unread}</span>:undefined)}
       {burgerRow("My Comments","msg",()=>go({name:"profile",section:"My comments"}))}
       {burgerRow("My posts","msg",()=>go({name:"profile",section:"My posts"}))}
       {burgerRow("Upload","upload",()=>go({name:"upload"}))}
       {me.role==="admin"&&burgerRow("Admin Dashboard","shield",()=>go({name:"admin"}))}
       {site.premiumPageEnabled&&burgerRow("Premium","crown",()=>go({name:"premium"}))}
       {burgerRow("Sign out","x",()=>{setBurgerOpen(false);signOut();})}
      </>:<>
       <button className="btn mb-2 mt-1 w-full" onClick={()=>{setBurgerOpen(false);setAuthMode("register");setAuthOpen(true);}}>Create account</button>
       <button className="ghost w-full" onClick={()=>{setBurgerOpen(false);setAuthMode("login");setAuthOpen(true);}}>Sign in</button>
      </>}
     <div className="my-2 border-t" style={{borderColor:"var(--border-soft)"}}/>
     {burgerHead("Browse")}
     {BROWSE_MENU.map(([label,icon])=>burgerRow(label,icon,()=>openBrowse(label)))}
     <div className="my-2 border-t" style={{borderColor:"var(--border-soft)"}}/>
     {burgerHead("Social")}
     {burgerRow("Browse Lists","list",()=>go({name:"lists"}))}
     {burgerRow("Groups","users",()=>go({name:"groups"}))}
     {site.leaderboardEnabled&&burgerRow("Leaderboard","trophy",()=>go({name:"leaderboard"}))}
     {burgerRow("Community","msg",()=>{setCommMobileView("list");go({name:"community"});})}
     <div className="my-2 border-t" style={{borderColor:"var(--border-soft)"}}/>
     {burgerHead("Suica")}
     {burgerRow("Rules","shield",()=>go({name:"doc",id:"Rules"}))}
     {burgerRow("Guide","book",()=>go({name:"doc",id:"Guide"}))}
     {burgerRow("Privacy","lock",()=>go({name:"doc",id:"Privacy"}))}
     {burgerRow("Changelog","list",()=>go({name:"doc",id:"Changelog"}))}
     {!IS_SUICA_APP&&burgerRow("Install the app","download",()=>go({name:"doc",id:"Install"}))}
    </div>
   </aside></div>}
  {contOpen&&sheetShell("Continue reading options","Continue reading",()=>setContOpen(false),<>
    <h4 className="mb-2 text-[13px] font-bold uppercase tracking-wider" style={{color:"var(--dim)"}}>Display</h4>
    <Segmented ariaLabel="Continue reading display" options={CONT_DISPLAYS} value={contPrefs.display}
     icons={{Grid:"grid",Detail:"rows",Poster:"image"}}
     onChange={v=>saveContPrefs({...contPrefs,display:v})}/>
    <h4 className="mb-1 mt-6 text-[13px] font-bold uppercase tracking-wider" style={{color:"var(--dim)"}}>Statuses</h4>
    {CONT_STATUSES.map(st=>sheetToggle(st,contPrefs.statuses.includes(st),
     ()=>saveContPrefs({...contPrefs,statuses:contPrefs.statuses.includes(st)
      ?contPrefs.statuses.filter((x:string)=>x!==st):[...contPrefs.statuses,st]})))}
    <div className="my-2 border-t" style={{borderColor:"var(--border-soft)"}}/>
    {[["History","history","History"],["Edit","pencil","Bookmarks"]].map(([label,icon,section]:D)=>(
     <button key={label} className="flex w-full items-center gap-3 py-3.5 text-left text-[16px]"
      onClick={()=>{setContOpen(false);if(me)go({name:"profile",section});else setAuthOpen(true);}}>
      <span className="flex w-6 shrink-0 justify-center" style={{color:"var(--text-soft)"}}><Icon n={icon} size={21}/></span>
      <span className="min-w-0 flex-1">{label}</span>
      <span style={{color:"var(--dim)"}}><Icon n="chev" size={17}/></span></button>))}
   </>)}
  {contentOpen&&contentDraft&&(()=>{const draft=contentDraft;
   const excluded:string[]=draft.excluded||[];
   const sections:{id:string;on:boolean}[]=Array.isArray(draft.sections)?draft.sections:homeLayout();
   const setDraft=(patch:D)=>setContentDraft({...draft,...patch});
   const toggleExcluded=(name:string)=>setDraft({excluded:excluded.includes(name)
    ?excluded.filter(x=>x!==name):[...excluded,name]});
   const moveSection=(from:number,to:number)=>{if(to<0||to>=sections.length||from===to)return;
    const next=[...sections];const [item]=next.splice(from,1);next.splice(to,0,item!);
    setDraft({sections:next});};
   const head=(label:string)=><h4 className="mb-1 mt-4 text-[13px] font-bold uppercase tracking-wider first:mt-0" style={{color:"var(--dim)"}}>{label}</h4>;
   const divider=<div className="my-2 border-t" style={{borderColor:"var(--border-soft)"}}/>;
   const browseRow=(label:string,detail:string,view:"excluded"|"sections")=>(
    <button className="flex w-full items-center gap-3 py-3.5 text-left" onClick={()=>setContentView(view)}
     aria-label={`${label}, ${detail}`}>
     <span className="min-w-0 flex-1 text-[16px]">{label}</span>
     <span className="shrink-0 text-sm" style={{color:"var(--dim)"}}>{detail}</span>
     <span className="shrink-0" style={{color:"var(--dim)"}}><Icon n="chev" size={17}/></span></button>);
   const selectedChips=excluded.length?<div className="flex flex-wrap gap-1.5 pb-1">
     {excluded.map(name=>(
      <span key={name} className="inline-flex max-w-full items-center gap-1 rounded-full border py-1 pl-2.5 pr-1 text-sm"
       style={{borderColor:"var(--border-strong)",background:"var(--input)"}}>
       <span className="truncate">{name}</span>
       <button className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-red-400 hover:bg-red-500/15"
        aria-label={`Remove ${name} from excluded`} onClick={()=>toggleExcluded(name)}>
        <Icon n="x" size={12}/></button></span>))}
    </div>:null;
   const mainView=<>
    {head("Types")}
    {CONTENT_TYPES.map(([t,flag])=>
     sheetToggle(t,draft.types[t]!==false,()=>setDraft({types:{...draft.types,[t]:draft.types[t]===false}}),
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg" style={{background:"var(--input)"}} aria-hidden="true">{flag}</span>))}
    {divider}
    {head("Format")}
    {["Comics","Novels"].map(f=>sheetToggle(f,draft.format[f]!==false,
     ()=>setDraft({format:{...draft.format,[f]:draft.format[f]===false}})))}
    {divider}
    {head("Content rating")}
    {CONTENT_RATINGS.map(r=>sheetToggle(r,!!draft.rating[r],
     ()=>setDraft({rating:{...draft.rating,[r]:!draft.rating[r]}})))}
    <p className="pb-1 text-[13px] leading-relaxed" style={{color:"var(--dim)"}}>
     {safeMode
      ?"Erotica and Pornographic only apply in 18+ mode. Safe mode never shows 18+ series."
      :"Safe and Suggestive only apply in Safe mode. 18+ mode shows only 18+ series."}</p>
    {divider}
    {head("Excluded genres & tags")}
    {selectedChips}
    {browseRow("Browse",excluded.length?`${excluded.length} excluded`:"None excluded","excluded")}
    {divider}
    {head("Sections")}
    {browseRow("Arrange",`${sections.filter(x=>x.on).length} of ${sections.length} shown`,"sections")}
   </>;
   const excludedGroups:[string,string[]][]=[["Genres",allGenres],["Demographics",DEMOGRAPHICS],["Tags",allTags]];
   const q=excludedQ.trim().toLowerCase();
   const shownGroups=excludedGroups
    .map(([label,items]):[string,string[]]=>[label,[...new Set(items)].filter(x=>!q||x.toLowerCase().includes(q))])
    .filter(([,items])=>items.length);
   const excludedView=<>
    <div className="relative mb-2">
     <span className="absolute left-3 top-1/2 -translate-y-1/2" style={{color:"var(--dim)"}}><Icon n="search" size={16}/></span>
     <input className="inp !pl-9" placeholder="Search genres and tags…" aria-label="Search genres and tags"
      value={excludedQ} onChange={e=>setExcludedQ(e.target.value)}/></div>
    {selectedChips}
    {shownGroups.length?shownGroups.map(([label,items])=>(
     <div key={label}>
      {head(label)}
      {items.map(name=>{const on=excluded.includes(name);return(
       <div key={label+"|"+name} className="flex items-center gap-3 py-2.5">
        <span className="min-w-0 flex-1 truncate text-[15.5px]" style={{color:on?"var(--dim)":"var(--text)"}}>{name}</span>
        <Checkbox aria-label={`Exclude ${name}`} checked={on} onChange={()=>toggleExcluded(name)}/>
       </div>);})}
     </div>))
     :<p className="py-6 text-center text-sm" style={{color:"var(--dim)"}}>
       No genres or tags match “{excludedQ.trim()}”.</p>}
   </>;
   const sectionsView=<>
    <p className="mb-3 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
     Drag to reorder your homepage sections, or use the arrows. Tap the eye to show or hide one.</p>
    <div className="space-y-1.5">
     {sections.map((item,i)=>{const label=HOME_SECTIONS.find(([id])=>id===item.id)?.[1]||item.id;return(
      <div key={item.id} draggable
       onDragStart={e=>{setDragSection(item.id);e.dataTransfer.effectAllowed="move";
        try{e.dataTransfer.setData("text/plain",item.id);}catch{/* older browsers */}}}
       onDragOver={e=>{e.preventDefault();if(!dragSection||dragSection===item.id)return;
        moveSection(sections.findIndex(x=>x.id===dragSection),i);}}
       onDragEnd={()=>setDragSection(null)} onDrop={e=>e.preventDefault()}
       className="flex items-center gap-1.5 rounded-xl border px-2 py-1.5"
       style={{borderColor:dragSection===item.id?"var(--accent)":"var(--border)",
        background:"var(--surface-alt)",opacity:item.on?1:.55}}>
       <span className="shrink-0 cursor-grab px-0.5" style={{color:"var(--faint)"}} aria-hidden="true"><Icon n="grip" size={16}/></span>
       <span className="min-w-0 flex-1 truncate text-sm font-medium"
        style={{textDecoration:item.on?"none":"line-through"}}>{label}</span>
       <button className="ghost shrink-0 !px-2 !py-1 text-xs" aria-label={`Move ${label} up`}
        disabled={i===0} style={{opacity:i===0?.35:1}} onClick={()=>moveSection(i,i-1)}>↑</button>
       <button className="ghost shrink-0 !px-2 !py-1 text-xs" aria-label={`Move ${label} down`}
        disabled={i===sections.length-1} style={{opacity:i===sections.length-1?.35:1}}
        onClick={()=>moveSection(i,i+1)}>↓</button>
       <button className="shrink-0 rounded-lg p-1.5" aria-pressed={item.on}
        aria-label={`${item.on?"Hide":"Show"} ${label}`}
        style={{color:item.on?"var(--text-soft)":"var(--faint)"}}
        onClick={()=>setDraft({sections:sections.map(x=>x.id===item.id?{...x,on:!x.on}:x)})}>
        <Icon n="eye" size={18}/></button>
      </div>);})}
    </div>
   </>;
   const save=()=>{
    if(!Object.values(draft.format).some(Boolean)){showToast("Keep at least one format on.");return;}
    if(!Object.values(draft.types).some(Boolean)&&!draft.format.Novels){
     showToast("Keep at least one type on.");return;}
    saveContentPrefs(draft);saveHomeLayout(sections);
    setContentOpen(false);showToast("Content preferences saved.");};
   return sheetShell("Content preferences",
    contentView==="excluded"?"Excluded genres & tags"
     :contentView==="sections"?"Arrange sections":"Content preferences",
    ()=>setContentOpen(false),
    contentView==="excluded"?excludedView:contentView==="sections"?sectionsView:mainView,
    <div className="flex shrink-0 items-center gap-2 border-t px-5 py-3 pb-safe" style={{borderColor:"var(--border-soft)"}}>
     {contentView==="main"
      ?<button className="ghost inline-flex items-center gap-1.5 !px-3 text-sm"
        onClick={()=>setContentDraft({...normalizeContentPrefs(null),
         sections:normalizeHomeLayout(null,site.homeRailsDefault)})}>
        <Icon n="reload" size={15}/>Reset defaults</button>
      :<button className="ghost inline-flex items-center gap-1 text-sm" onClick={()=>setContentView("main")}>
        <span className="inline-flex" style={{transform:"rotate(180deg)"}}><Icon n="chev" size={15}/></span>Back</button>}
     <span className="flex-1"/>
     <button className="ghost text-sm" onClick={()=>setContentOpen(false)}>Cancel</button>
     <button className="btn !px-6" onClick={save}>Save</button>
    </div>);})()}
  {notifOpen&&sheetShell("Notifications","Notifications",()=>setNotifOpen(false),<>
    <div className="mb-3 flex flex-wrap items-center gap-2">
     <button className={pushOn?"ghost inline-flex items-center gap-2 text-sm":"btn inline-flex items-center gap-2 text-sm"}
      onClick={async()=>{if(pushOn){setPushOn(false);localStorage.setItem("suica-push","0");showToast("Push notifications off.");return;}
       try{const perm=("Notification" in window)?await Notification.requestPermission():"denied";
        if(perm==="granted"){setPushOn(true);localStorage.setItem("suica-push","1");showToast("Push notifications enabled.");}
        else showToast("This browser didn't allow push notifications.");}catch{showToast("Push is not available here.");}}}>
      <Icon n="bell" size={15}/>{pushOn?"In-app alerts on":"Enable in-app alerts"}</button>
     <button className="ghost text-sm" onClick={()=>{setNotifOpen(false);go({name:"profile",section:"Notifications"});}}>View all</button>
     {unread>0&&<button className="ml-auto text-sm font-semibold text-sky-300" onClick={()=>act("notifRead",{})}>Mark all read</button>}
    </div>
    {(()=>{const catOf=(n:D)=>n.category||(/chapter/i.test(n.text)?"New Chapters":"Social");
     const filtered=data.notifications.filter((n:D)=>notifTab==="All"
      ||(notifTab==="Groups"?catOf(n).startsWith("Group"):catOf(n)===notifTab));
     if(!filtered.length)return emptyState(3,"bell","All caught up",notifTab==="All"?"New chapters, replies, and gifts will show up here when they arrive.":`No ${notifTab.toLowerCase()} notifications yet.`);
     return <div>
      {filtered.slice(0,notifShown).map((n:D)=>{const ser=data.series.find((x:D)=>n.text.includes(x.title));
       return <div key={n.id} role="button" tabIndex={0} className="flex w-full cursor-pointer items-start gap-3 border-b py-3.5 text-left" style={{borderColor:"var(--surface-alt)"}}
        onClick={()=>{act("notifRead",{id:n.id});setNotifOpen(false);if(ser)openSeries(ser.id);else go({name:"profile",section:"Notifications"});}}
        onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();act("notifRead",{id:n.id});setNotifOpen(false);if(ser)openSeries(ser.id);else go({name:"profile",section:"Notifications"});}}}>
        <span className="mt-2 h-2 w-2 shrink-0 rounded-full" style={{background:n.isRead?"transparent":"var(--accent)"}} aria-label={n.isRead?"Read":"Unread"}/>
        <span className="min-w-0 flex-1">
         <span className={`block text-[15px] leading-snug ${n.isRead?"":"font-semibold"}`}>{notifText(n)}</span>
         <span className="mt-0.5 block text-sm" style={{color:"var(--dim)"}}>{catOf(n)==="New Chapters"?"A new chapter just dropped!":catOf(n)}</span>
         <span className="mt-1 block text-[13px]" style={{color:"var(--faint)"}}>{ago(n.createdAt)}</span></span>
        {ser?<span className="w-11 shrink-0 overflow-hidden rounded-lg"><Cover s={ser} small/></span>
         :<span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-sky-300" style={{background:"var(--surface-alt)"}}><Icon n="bell" size={19}/></span>}
       </div>;})}
      {filtered.length>notifShown&&<button className="w-full py-4 text-center text-[15px] font-medium hover:text-sky-300" onClick={()=>setNotifShown(notifShown+8)}>Load more</button>}
     </div>;})()}
   </>,
   <div className="shrink-0 border-t px-4 py-3 pb-safe" style={{borderColor:"var(--border-soft)"}}>
    <Segmented ariaLabel="Notification filter" options={["All","New Chapters","Upload Reviews","Groups","Social"]} value={notifTab} onChange={v=>{setNotifTab(v);setNotifShown(8);}}/>
   </div>)}
  <input ref={artFileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label="Choose series art image"
   onChange={e=>{onArtFile(e.target.files?.[0]);e.target.value="";}}/>
  <input ref={bannerFileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" aria-label="Choose a profile banner image"
   onChange={e=>{const f=e.target.files?.[0];e.target.value="";void onBannerFile(f);}}/>
  {themePickerOpen&&<div className="modal-backdrop fixed inset-0 z-[80] flex items-end justify-center bg-black/70 p-3 sm:items-center" onClick={()=>setThemePickerOpen(false)}>
   <div className="panel modal-panel max-h-[88dvh] w-full max-w-lg overflow-y-auto p-5 shadow-2xl" onClick={e=>e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Choose a theme">
    <div className="flex items-start justify-between gap-3">
     <div><h3 className="flex items-center gap-2 font-bold"><span className="text-sky-300"><Icon n="palette" size={18}/></span>Theme</h3>
      <p className="mt-0.5 text-sm" style={{color:"var(--dim)"}}>{me?"Saved to your account and this device.":"Saved on this device. Sign in to keep it saved to your account too."}</p></div>
     <button className="ghost shrink-0 !p-1.5" aria-label="Close theme picker" onClick={()=>setThemePickerOpen(false)}><Icon n="x" size={16}/></button></div>
    <div className="mt-4 grid grid-cols-3 gap-3" role="radiogroup" aria-label="Theme">
     {THEMES.map(themeCard)}
    </div>
   </div></div>}
  {confirmBox&&<div className="modal-backdrop fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3" onClick={()=>setConfirmBox(null)}>
   <div className="panel modal-panel w-full max-w-sm p-5 shadow-2xl" onClick={e=>e.stopPropagation()} role="alertdialog" aria-label={confirmBox.title}>
    <h3 className="font-bold">{confirmBox.title}</h3>
    <p className="mt-1.5 text-sm leading-relaxed" style={{color:"var(--dim)"}}>{confirmBox.body}</p>
    <div className="mt-4 flex gap-2">
     <button className="ghost flex-1" onClick={()=>setConfirmBox(null)}>Cancel</button>
     <button className="flex-1 rounded-[10px] px-4 py-2 font-semibold text-white" style={{background:"#b91c1c"}}
      onClick={()=>{const run=confirmBox.run;setConfirmBox(null);run();}}>Confirm</button></div>
   </div></div>}
  {reportFor&&<div className="modal-backdrop fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3" onClick={()=>setReportFor(null)}>
   <form className="panel modal-panel w-full max-w-sm p-5 shadow-2xl" onClick={e=>e.stopPropagation()} role="dialog" aria-label="Report"
    onSubmit={e=>{e.preventDefault();act("report",{targetType:reportFor.targetType,targetId:reportFor.targetId,reason:reportReason.trim()});setReportFor(null);}}>
    <h3 className="flex items-center gap-2 font-bold"><span className="text-sky-300"><Icon n="shield" size={18}/></span>Report {reportFor.label}</h3>
    <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>An admin will review this report in the moderation queue.</p>
    <label className="mt-3 block text-sm">Reason
     <textarea className="inp mt-1" rows={3} aria-label="Report reason" placeholder="Spam, harassment, wrong content rating…" value={reportReason} onChange={e=>setReportReason(e.target.value)}/></label>
    <div className="mt-4 flex gap-2">
     <button type="button" className="ghost flex-1" onClick={()=>setReportFor(null)}>Cancel</button>
     <button className="btn flex-1">Send report</button></div>
   </form></div>}
  {artCrop&&(()=>{const box=ART_BOX[artCrop.kind as "cover"|"banner"];const sc=artScale(artCrop,artZoom);return(
   <div className="modal-backdrop fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-3" onClick={closeArtCrop}>
    <div className="panel modal-panel max-h-[92dvh] w-full max-w-md overflow-y-auto p-5 shadow-2xl" onClick={e=>e.stopPropagation()} role="dialog" aria-label={`Crop ${artCrop.kind}`}>
     <h3 className="font-bold">Crop {artCrop.kind} <span className="text-sm font-normal" style={{color:"var(--dim)"}}>({artCrop.kind==="cover"?"2:3 portrait":"wide banner"})</span></h3>
     <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>Drag to position, use the slider to zoom. It's compressed before upload.</p>
     <div className="relative mx-auto mt-4 touch-none overflow-hidden rounded-xl" role="img" aria-label={`${artCrop.kind} crop preview`}
      style={{width:box.w,height:box.h,maxWidth:"100%",background:"#111",cursor:"grab"}}
      onPointerDown={e=>{artDrag.current={x:e.clientX-artPos.x,y:e.clientY-artPos.y};(e.target as HTMLElement).setPointerCapture(e.pointerId);}}
      onPointerMove={e=>{if(artDrag.current)setArtPos(clampArt(artCrop,artZoom,{x:e.clientX-artDrag.current.x,y:e.clientY-artDrag.current.y}));}}
      onPointerUp={()=>{artDrag.current=null;}}>
      <img src={artCrop.url} alt="" draggable={false} className="absolute left-0 top-0 max-w-none select-none"
       style={{width:artCrop.w*sc,height:artCrop.h*sc,transform:`translate(${artPos.x}px,${artPos.y}px)`}}/>
      <span className="pointer-events-none absolute inset-0 rounded-xl border-2 border-sky-400/70"/>
     </div>
     <label className="mt-4 block text-sm">Zoom
      <Slider min={1} max={3} step={0.01} className="range-pill w-full" aria-label="Crop zoom" value={artZoom}
       onChange={e=>{const z=Number(e.target.value);setArtZoom(z);setArtPos(clampArt(artCrop,z,artPos));}}/></label>
     {artError&&<p className="mt-2 text-sm text-red-300" role="alert">{artError}</p>}
     <div className="mt-4 flex gap-2">
      <button className="ghost flex-1" onClick={closeArtCrop}>Cancel</button>
      <button className="btn flex-1" disabled={artBusy} onClick={saveArtCrop}>{artBusy?"Saving…":artCrop.forNewSeries?"Use this cover":"Save "+artCrop.kind}</button></div>
    </div></div>);})()}
  {bannerCrop&&(()=>{const sc=bannerScale(bannerCrop,bannerZoom);return(
   <div className="modal-backdrop fixed inset-0 z-[80] flex items-end justify-center p-4 sm:items-center" style={{background:"rgba(0,0,0,.72)"}}
    role="dialog" aria-modal="true" aria-label="Crop your profile banner">
    <div className="panel modal-panel w-full max-w-md p-5">
     <h3 className="text-base font-bold">Crop your profile banner</h3>
     <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>Drag to position, then zoom. The wide strip is how it'll look on your profile.</p>
     <div className="relative mx-auto mt-4 touch-none overflow-hidden rounded-xl" role="img" aria-label="Profile banner crop preview"
      style={{width:BANNER_BOX.w,height:BANNER_BOX.h,maxWidth:"100%",background:"#111",cursor:bannerDrag.current?"grabbing":"grab"}}
      onPointerDown={e=>{bannerDrag.current={id:e.pointerId,sx:e.clientX,sy:e.clientY,px:bannerPos.x,py:bannerPos.y};(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);}}
      onPointerMove={e=>{const d=bannerDrag.current;if(!d||d.id!==e.pointerId)return;
       setBannerPos(clampBanner(bannerCrop,bannerZoom,{x:d.px+(e.clientX-d.sx),y:d.py+(e.clientY-d.sy)}));}}
      onPointerUp={()=>{bannerDrag.current=null;}} onPointerCancel={()=>{bannerDrag.current=null;}}>
      <img src={bannerCrop.url} alt="Profile banner preview" draggable={false}
       className="absolute max-w-none select-none"
       style={{left:bannerPos.x,top:bannerPos.y,width:bannerCrop.w*sc,height:bannerCrop.h*sc}}/>
      <span className="pointer-events-none absolute inset-0 rounded-xl border-2 border-sky-400/70"/>
     </div>
     <label className="mt-4 block text-sm" style={{color:"var(--dim)"}}>Zoom
      <Slider min={1} max={3} step={0.01} className="mt-1 w-full" aria-label="Profile banner zoom" value={bannerZoom}
       onChange={e=>{const z=Number(e.target.value);setBannerZoom(z);setBannerPos(p=>clampBanner(bannerCrop,z,p));}}/></label>
     {bannerError&&<p className="mt-2 text-sm text-red-300" role="alert">{bannerError}</p>}
     <div className="mt-4 flex gap-2">
      <button type="button" className="ghost flex-1" disabled={bannerBusy} onClick={closeBannerCrop}>Cancel</button>
      <button type="button" className="btn flex-1" disabled={bannerBusy} onClick={()=>void saveBannerCrop()}>{bannerBusy?"Uploading…":"Save banner"}</button>
     </div>
    </div>
   </div>);})()}
  {toast&&<div className="toast-pop fixed bottom-6 left-0 right-0 z-[60] mx-auto w-fit max-w-[92vw] rounded-full px-4 py-2 text-center text-sm font-medium text-white shadow-2xl pb-safe" style={{background:"var(--border)",border:"1px solid var(--accent)"}} role="status">{toast}</div>}
 </>;

 // ---------- Home / Explore / For You ----------
 const homePage=()=>{
  const prefIds=new Set(allSeries.map((x:D)=>x.id));
  const contAll=data.history.map((h:D)=>({h,s:seriesById(h.seriesId),c:data.chapters.find((x:D)=>x.id===h.chapterId)})).filter((x:D)=>x.s&&x.c&&prefIds.has(x.s.id));
  const cont=contAll.filter((x:D)=>contPrefs.statuses.includes(contStatusOf(x.s.id,x.c)));
  const myBm=data.bookmarks.map((b:D)=>seriesById(b.seriesId)).filter((s:D)=>s&&prefIds.has(s.id));
  const myGenres=new Set([...data.bookmarks.flatMap((b:D)=>String(seriesById(b.seriesId)?.genres||"").split(",")),...interests]);
  const modeEmpty=data.series.length>0&&!data.series.some((s:D)=>isAdultSeries(s)!==safeMode);
  const periodFactor:Record<string,number>={"1D":0.02,"1W":0.11,"1M":0.38,All:1};
  const byUpdated=[...allSeries].sort((a:D,b:D)=>new Date(b.updatedAt).getTime()-new Date(a.updatedAt).getTime());
  const byAdded=[...allSeries].sort((a:D,b:D)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime());
  const genreScore=(s:D)=>String(s.genres).split(",").filter(g=>myGenres.has(g)).length;
  const commentCount=(sid:number)=>data.comments.filter((c:D)=>c.seriesId===sid&&!c.chapterId).length;
  const pubLists=data.lists.filter((l:D)=>l.isPublic);
  // Lists rails stay off the homepage entirely while there are no lists to show.
  const listRail=(title:string,lists:D[],label:string)=>lists.length?(
   <div>{listSectionHead(title)}
    <Rail ariaLabel={label} mandatory>{lists.slice(0,8).map((l:D,i:number)=><div key={l.id} className="w-[86vw] max-w-[520px] shrink-0 snap-start sm:w-[460px]">{listCard(l,i)}</div>)}</Rail></div>):null;
  const seriesRail=(id:string,title:string,list:D[],action?:()=>void)=>(
   <div key={id}>{sectionHead(title,"book",action)}{list.length?rail(list.slice(0,12)):emptyState(2,"book","Nothing here yet","This shelf is still empty, but new series will land here as the catalog grows.","Explore",()=>go({name:"explore"}))}</div>);
  const seedSeries=cont[0]?.s||myBm[0]||popular[0];
  const spotlightGenre=allGenres[Math.floor(Date.now()/86400000)%allGenres.length]!;
  const layout=homeLayout();
  const renderSection=(id:string)=>{
   switch(id){
    case "continue":return <div key={id}>
     <div className="mb-3 mt-7 flex items-center gap-2">
      <button className="group inline-flex min-w-0 items-center gap-1 text-left" onClick={()=>setContOpen(true)} aria-label="Continue Reading options" aria-haspopup="dialog">
       <h2 className="truncate text-[22px] font-semibold tracking-tight">Continue Reading</h2>
       <span className="shrink-0 transition-transform duration-300 group-hover:translate-x-1" style={{color:"var(--dim)"}}><Icon n="chev" size={19}/></span></button>
      <span className="ml-auto flex shrink-0 items-center gap-1">
       <button className="!p-2" aria-label="Reading history" onClick={()=>me?go({name:"profile",section:"History"}):setAuthOpen(true)}><Icon n="history" size={21}/></button>
       <button className="!p-2" aria-label="Completed chapters" onClick={()=>me?go({name:"profile",section:"Bookmarks"}):setAuthOpen(true)}><Icon n="squareCheck" size={21}/></button>
       <button className="!p-2" aria-label="Continue reading settings" aria-haspopup="dialog" onClick={()=>setContOpen(true)}><Icon n="sliders" size={21}/></button>
      </span></div>
     {cont.length?contPrefs.display==="Poster"
      ?<div className="rail flex gap-3 overflow-x-auto pb-2 no-scrollbar" aria-label="Continue reading" style={{scrollSnapType:"x mandatory"}}>
        {cont.slice(0,18).map((x:D)=>{const{h,s,c}=x;const m=contMeta(x);return(
         <button key={h.id} className="w-[118px] shrink-0 snap-start self-start text-left sm:w-[142px]"
          onClick={()=>openChapter(s.id,c.id)} aria-label={`Continue ${s.title} chapter ${c.number}`}>
          <span className="relative block overflow-hidden rounded-lg">
           <Cover s={s} small/>
           <span className="absolute inset-x-0 bottom-0 block h-1" style={{background:"rgba(0,0,0,.55)"}} aria-hidden="true">
            <span className="progress-fill block h-full" style={{transform:`scaleX(${Math.min(100,Math.max(0,m.overall))/100})`,background:"linear-gradient(90deg,var(--accent-deep),var(--accent2))"}}/></span>
          </span>
          <span data-no-i18n className="mt-2 block text-sm font-medium leading-snug line-clamp-2">{s.title}</span>
          <span className="mt-0.5 block truncate text-xs" style={{color:"var(--dim)"}}>{m.status} · {s.type}</span>
          <span className="block truncate text-xs" style={{color:"var(--dim)"}}>Chapter {c.number} / {m.lastNum}</span>
         </button>);})}
       </div>
      :contPrefs.display==="Grid"
      ?<div className="grid grid-cols-1 gap-2 min-[560px]:grid-cols-2 lg:grid-cols-3" aria-label="Continue reading">
        {cont.slice(0,9).map((x:D)=>{const{h,s,c}=x;const m=contMeta(x);const ring=2*Math.PI*15;return(
         <button key={h.id} className="flex items-center gap-3 rounded-xl p-2.5 text-left transition-colors active:bg-white/5"
          style={{background:"var(--surface)"}} onClick={()=>openChapter(s.id,c.id)} aria-label={`Continue ${s.title} chapter ${c.number}, ${m.overall}% read`}>
          <span className="w-10 shrink-0"><Cover s={s} small/></span>
          <span className="min-w-0 flex-1">
           <span data-no-i18n className="block truncate text-sm font-medium">{s.title}</span>
           <span className="mt-0.5 block truncate text-xs" style={{color:"var(--dim)"}}>Chapter {c.number} / {m.lastNum}</span>
          </span>
          <span className="relative flex h-10 w-10 shrink-0 items-center justify-center" aria-hidden="true">
           <svg width="40" height="40" viewBox="0 0 40 40" className="-rotate-90">
            <circle cx="20" cy="20" r="15" fill="none" strokeWidth="3.5" style={{stroke:"var(--border)"}}/>
            <circle cx="20" cy="20" r="15" fill="none" strokeWidth="3.5" strokeLinecap="round"
             strokeDasharray={ring} strokeDashoffset={ring*(1-m.overall/100)} style={{stroke:"var(--accent)"}}/></svg>
           <span className="absolute text-[10px] font-bold">{m.overall}%</span>
          </span>
         </button>);})}
       </div>
      :<div className="space-y-2" aria-label="Continue reading">
        {cont.slice(0,6).map((x:D)=>{const{h,s,c}=x;const m=contMeta(x);
         const page=c.pages&&h.progress?Math.min(c.pages,Math.max(1,Math.round(h.progress/100*c.pages))):0;return(
         <button key={h.id} className="flex w-full items-center gap-3.5 overflow-hidden rounded-xl px-3 py-2.5 text-left transition-colors active:bg-white/5"
          style={{background:"var(--surface)"}} onClick={()=>openChapter(s.id,c.id)} aria-label={`Continue ${s.title} chapter ${c.number}`}>
          <span className="w-12 shrink-0"><Cover s={s} small/></span>
          <span className="min-w-0 flex-1">
           <span data-no-i18n className="block truncate text-[16px] font-medium">{s.title}</span>
           <span className="mt-0.5 block truncate text-[13.5px]" style={{color:"var(--dim)"}}>
            Chapter {c.number}{page?` · Page ${page}`:""} · {ago(h.updatedAt)}</span>
           <span className="mt-2 block h-1 overflow-hidden rounded-full" style={{background:"var(--border)"}} aria-hidden="true">
            <span className="progress-fill block h-full rounded-full" style={{transform:`scaleX(${Math.min(100,Math.max(0,m.overall))/100})`,background:"linear-gradient(90deg,var(--accent-deep),var(--accent2))"}}/></span>
          </span>
         </button>);})}
        {cont.length>6&&<div className="flex justify-end pt-1">
         <button className="ghost inline-flex items-center gap-1 !py-1.5 text-sm" onClick={()=>go({name:"profile",section:"History"})}>See all <Icon n="chev" size={14}/></button></div>}
       </div>
      :contAll.length?emptyState(2,"filter","Nothing matches these statuses","Your history has series under other statuses. Turn more statuses on to see them here.","Continue reading options",()=>setContOpen(true))
      :emptyState(2,"clock","Nothing in progress",me?"Start a chapter in any series and we'll keep your place right here.":"Sign in, and we'll remember where you left off.",me?"Explore series":"Sign in",me?()=>go({name:"explore"}):()=>setAuthOpen(true))}</div>;
    case "updatesForYou":return seriesRail(id,"Updates For You",
      [...byUpdated].sort((a:D,b:D)=>(genreScore(b)*1e13+new Date(b.updatedAt).getTime())-(genreScore(a)*1e13+new Date(a.updatedAt).getTime())),
      ()=>go({name:"foryou"}));
    case "bookmarks":return <div key={id}>{sectionHead("Your Bookmarks","bookmark",me?()=>go({name:"profile",section:"Bookmarks"}):undefined)}
     {myBm.length?rail(myBm.slice(0,12)):emptyState(1,"bookmark","Your library is empty",me?"Open a series and set its reading status — that's all it takes to start your library.":"Sign in first, then start adding the series you love.",me?"Browse popular":"Sign in",me?()=>preset({sort:"Most Popular"}):()=>setAuthOpen(true))}</div>;
    case "hotUpdates":return seriesRail(id,"Hot Updates",
      [...byUpdated.slice(0,14)].sort((a:D,b:D)=>b.views-a.views),()=>preset({sort:"Recently Updated"}));
    case "updated":return seriesRail(id,"Recently Updated",byUpdated,()=>preset({sort:"Recently Updated"}));
    case "popular":return <div key={id}>
     <div className="mb-3 mt-9 flex flex-wrap items-center justify-between gap-3">
      <button className="group inline-flex items-center gap-1 text-left" onClick={()=>preset({sort:"Most Popular"})} aria-label="Popular — view all">
       <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">Popular</h2>
       <span className="transition-transform duration-300 group-hover:translate-x-1" style={{color:"var(--dim)"}}><Icon n="chev" size={19}/></span></button>
      <Segmented ariaLabel="Popular period" options={["1D","1W","1M","All"]} value={period} onChange={setPeriod}/></div>
     {rail([...allSeries].sort((a:D,b:D)=>((b.trendingPin||0)-(a.trendingPin||0))||((b.views*periodFactor[period]!+b.follows)-(a.views*periodFactor[period]!+a.follows))).slice(0,12))}</div>;
    case "rising":return seriesRail(id,"Rising",
      [...allSeries].sort((a:D,b:D)=>(b.follows/Math.max(1,(Date.now()-new Date(b.createdAt).getTime())/86400000))-(a.follows/Math.max(1,(Date.now()-new Date(a.createdAt).getTime())/86400000))),
      ()=>preset({sort:"Trending Now"}));
    case "hotArrivals":return seriesRail(id,"Hot Arrivals",
      [...byAdded.slice(0,14)].sort((a:D,b:D)=>b.views-a.views),()=>preset({sort:"Recently Added"}));
    case "mostBookmarked":return seriesRail(id,"Most Bookmarked",
      [...allSeries].sort((a:D,b:D)=>b.follows-a.follows),()=>preset({sort:"Most Followed"}));
    case "recommended":return seriesRail(id,"Recommended For You",
      [...allSeries].sort((a:D,b:D)=>(genreScore(b)*10+b.rating)-(genreScore(a)*10+a.rating)),()=>go({name:"foryou"}));
    case "because":return seedSeries?seriesRail(id,`Because you read ${seedSeries.title}`,
      allSeries.filter((s:D)=>s.id!==seedSeries.id&&String(s.genres).split(",").some(g=>String(seedSeries.genres).split(",").includes(g)))
       .sort((a:D,b:D)=>b.rating-a.rating),()=>openSeries(seedSeries.id)):null;
    case "community":{const ids=[...new Set([...data.allMoments.map((m:D)=>m.seriesId),...data.comments.map((c:D)=>c.seriesId).filter(Boolean)])];
     const list=ids.map((sid:D)=>seriesById(sid)).filter((s:D)=>s&&allSeries.some((x:D)=>x.id===s.id));
     return seriesRail(id,"From the Community",list.length?list:popular,()=>go({name:"community"}));}
    case "spotlight":return seriesRail(id,`${spotlightGenre} Spotlight`,
      popular.filter((s:D)=>String(s.genres).split(",").includes(spotlightGenre)),()=>preset({genre:spotlightGenre}));
    case "listsForYou":{const scored=[...pubLists].map((l:D)=>({l,score:listItemsOf(l.id).reduce((n:number,s:D)=>n+genreScore(s),0)*1000+(l.likes||0)})).sort((a,b)=>b.score-a.score).map(x=>x.l);
     return <div key={id}>{listRail("Lists For You",scored,"Lists for you")}</div>;}
    case "topLists":return <div key={id}>{listRail("Top Lists",
      [...pubLists].sort((a:D,b:D)=>((b.likes||0)*10+(b.views||0)/100)-((a.likes||0)*10+(a.views||0)/100)),"Top lists")}</div>;
    case "talked":return seriesRail(id,"Most Talked About",
      [...allSeries].sort((a:D,b:D)=>commentCount(b.id)-commentCount(a.id)||b.views-a.views),()=>go({name:"community"}));
    case "added":return seriesRail(id,"Recently Added",byAdded,()=>preset({sort:"Recently Added"}));
    case "rated":return seriesRail(id,"Top Rated",
      [...allSeries].sort((a:D,b:D)=>b.rating-a.rating),()=>preset({sort:"Highest Rated"}));
    case "hotLists":return <div key={id}>{listRail("Hot Lists",
      [...pubLists].sort((a:D,b:D)=>(b.views||0)-(a.views||0)),"Hot lists")}</div>;
    case "hiddenGems":return <div key={id}>{listRail("Hidden Gems",
      [...pubLists].sort((a:D,b:D)=>((b.likes||0)/Math.max(1,b.views||0))-((a.likes||0)/Math.max(1,a.views||0))),"Hidden gems")}</div>;
    case "newLists":return <div key={id}>{listRail("New Lists",
      [...pubLists].sort((a:D,b:D)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()),"New lists")}</div>;
    case "binge":return seriesRail(id,"Binge-Worthy",
      allSeries.filter((s:D)=>s.status==="Completed").sort((a:D,b:D)=>b.rating-a.rating),()=>preset({status:"Completed"}));
    case "oneSitting":return seriesRail(id,"Read in One Sitting",
      [...allSeries].sort((a:D,b:D)=>chaptersOf(a.id).length-chaptersOf(b.id).length||b.rating-a.rating),()=>preset({sort:"Fewest Chapters"}));
    case "polarizing":return seriesRail(id,"Most Polarizing",
      [...allSeries].sort((a:D,b:D)=>(commentCount(b.id)*3+Math.abs(8-b.rating)*10)-(commentCount(a.id)*3+Math.abs(8-a.rating)*10)),()=>preset({sort:"Highest Rated"}));
    default:return null;}};
  return <main className="mx-auto max-w-[1170px] px-4 pb-4 sm:px-4">
   {!IS_SUICA_APP&&!appBannerGone&&<div className="anim-fade mt-3 flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 md:hidden" style={{borderColor:"var(--border)",background:"var(--surface)"}} role="region" aria-label="Android app">
    <span className="shrink-0" style={{color:"var(--dim)"}}><Icon n="android" size={26}/></span>
    <p className="min-w-0 flex-1 text-[15px]">Try the Android app</p>
    <button className="ghost shrink-0 !px-4 !py-2 text-sm font-semibold" onClick={async()=>{
      if(installEvt){installEvt.prompt();try{await installEvt.userChoice;}catch{/* dismissed */}setInstallEvt(null);}
      else go({name:"doc",id:"Install"});}}>Install</button>
    <button className="shrink-0 !p-1.5" aria-label="Dismiss Android app banner" onClick={()=>{setAppBannerGone(true);localStorage.setItem("suica-app-banner","1");}}><Icon n="x" size={18}/></button></div>}
   {site.announcementOn&&site.announcement&&localStorage.getItem("suica-announce")!==site.announcement&&!announceGone&&<div className="anim-fade mt-4 flex items-center gap-3 rounded-2xl border px-4 py-3" style={{borderColor:"color-mix(in srgb,var(--accent2) 50%,transparent)",background:"linear-gradient(100deg,color-mix(in srgb,var(--accent-deep) 35%,transparent),color-mix(in srgb,var(--accent2) 12%,transparent))"}} role="region" aria-label="Announcement">
    <span className="shrink-0 text-sky-300"><Icon n="sparkle"/></span>
    <p data-no-i18n className="min-w-0 flex-1 text-sm">{site.announcement}</p>
    <button className="ghost shrink-0 !p-1.5" aria-label="Dismiss announcement" onClick={()=>{setAnnounceGone(true);localStorage.setItem("suica-announce",site.announcement);}}><Icon n="x" size={15}/></button></div>}
   {!modeEmpty&&allSeries.length===0&&data.series.some((s:D)=>isAdultSeries(s)!==safeMode)
    ?<div className="panel anim-fade mx-auto mt-8 max-w-lg p-6 text-center" role="status">
     <span style={{color:"var(--dim)"}}><Icon n="filter" size={28}/></span>
     <h2 className="mt-2 text-lg font-bold">Your content preferences are hiding everything here</h2>
     <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
      Types, format, rating, or excluded genres &amp; tags are filtering out every
      {safeMode?" safe":" 18+"} series. Loosen a toggle or two to see your shelves again.</p>
     <button className="btn mt-4" onClick={openContentPrefs}>Open content preferences</button>
    </div>
   :modeEmpty?<div className="panel anim-fade mx-auto mt-8 max-w-lg p-6 text-center" role="status">
    <span className={`inline-flex rounded-lg px-2 py-1 text-sm font-black text-white ${safeMode?"":"bg-red-600"}`} style={safeMode?{background:"var(--accent)"}:undefined}>{safeMode?"Safe":"18+"}</span>
    <h2 className="mt-3 text-lg font-bold">{safeMode?"No safe series to show":"No 18+ series yet"}</h2>
    <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>{safeMode
     ?"Everything in the catalog right now is tagged 18+, so Safe mode is hiding all of it."
     :"Nothing here is tagged 18+ yet, and while 18+ mode is on, everything without that tag stays hidden."}</p>
    <button className="btn mt-4" onClick={()=>requestSafe(!safeMode)}>{safeMode?"Switch to 18+ mode":"Back to Safe mode"}</button>
   </div>:<>
   <div className="hidden md:block"><HeroSlider items={[...new Map([...allSeries.filter((x:D)=>x.featured),...allSeries.filter((x:D)=>x.trendingPin&&!x.featured),...popular].map((x:D)=>[x.id,x])).values()].slice(0,5)} onOpen={openSeries} onExplore={()=>go({name:"explore"})}/></div>
   {layout.filter(x=>x.on).map((x,i)=><LazyHomeSection key={x.id} eager={i<2} render={()=>renderSection(x.id)}/>) }
   </>}
   <div className="mt-10 flex justify-center">
    <button className="ghost inline-flex items-center gap-2 !px-5 !py-2.5 font-semibold" onClick={()=>setCustomizeOpen(true)}>
     <Icon n="settings" size={16}/>Customize home</button></div>
   {customizeOpen&&<div className="modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-start sm:p-3 sm:py-8" onClick={()=>setCustomizeOpen(false)}>
    <div className="panel sheet-pop max-h-[92dvh] w-full max-w-md overflow-y-auto !rounded-t-[26px] p-5 shadow-2xl sm:!rounded-[14px]" onClick={e=>e.stopPropagation()} role="dialog" aria-label="Customize home">
     <div className="mb-1 flex items-center justify-between"><h3 className="text-lg font-bold">Customize home</h3>
      <button className="ghost !p-1.5" aria-label="Close customize" onClick={()=>setCustomizeOpen(false)}><Icon n="x" size={16}/></button></div>
     <p className="mb-3 text-sm" style={{color:"var(--dim)"}}>Pick which sections show up here and use the arrows to put them in the order you like. It's saved to your account.</p>
     <div className="space-y-1.5">{layout.map((item,i)=>{const label=HOME_SECTIONS.find(([id])=>id===item.id)?.[1]||item.id;return(
      <div key={item.id} className="flex items-center gap-2 rounded-xl border px-3 py-2" style={{borderColor:"var(--border)",background:"var(--surface-alt)",opacity:item.on?1:.55}}>
       <span className="min-w-0 flex-1 truncate text-sm font-medium">{label}</span>
       <button className="ghost !px-2 !py-1 text-xs" aria-label={`Move ${label} up`} disabled={i===0} style={{opacity:i===0?.35:1}}
        onClick={()=>{const next=[...layout];const t=next[i-1]!;next[i-1]=next[i]!;next[i]=t;saveHomeLayout(next);}}>↑</button>
       <button className="ghost !px-2 !py-1 text-xs" aria-label={`Move ${label} down`} disabled={i===layout.length-1} style={{opacity:i===layout.length-1?.35:1}}
        onClick={()=>{const next=[...layout];const t=next[i+1]!;next[i+1]=next[i]!;next[i]=t;saveHomeLayout(next);}}>↓</button>
       <button role="switch" aria-checked={item.on} aria-label={`Show ${label}`} className="relative h-6 w-11 shrink-0 rounded-full" style={{background:item.on?"var(--accent)":"var(--border-strong)"}}
        onClick={()=>saveHomeLayout(layout.map(x=>x.id===item.id?{...x,on:!x.on}:x))}>
        <span className="toggle-knob absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white" style={{transform:item.on?"translateX(20px)":"translateX(0)"}}/></button>
      </div>);})}</div>
     <div className="mt-4 flex gap-2 pb-safe">
      <button className="ghost flex-1" onClick={()=>{localStorage.removeItem("suica-home");
       if(token)actMut.mutate({kind:"pref",payload:{key:"homeLayout",value:""}});else qc.invalidateQueries({queryKey:["suica"]});}}>Reset to default</button>
      <button className="btn flex-1" onClick={()=>setCustomizeOpen(false)}>Done</button></div>
    </div></div>}
  </main>;
 };

 const exploreResults=useMemo(()=>{
  let list=allSeries.filter((s:D)=>{
   const t=exQ.trim().toLowerCase();
   if(t&&!(s.title+" "+s.author+" "+s.artist+" "+s.genres+" "+s.tags).toLowerCase().includes(t))return false;
   if(exGenres.length&&!exGenres.every(g=>String(s.genres).split(",").includes(g)))return false;
   if(exTypes.length&&!exTypes.includes(s.type))return false;
   if(exStatus.length&&!exStatus.includes(s.status))return false;
   if(exTags.length&&!exTags.every(g=>String(s.tags).split(",").map((x:string)=>x.trim()).includes(g)))return false;
   if(yearMin&&s.year<Number(yearMin))return false; if(yearMax&&s.year>Number(yearMax))return false;
   const n=chaptersOf(s.id).length; if(chMin&&n<Number(chMin))return false; if(chMax&&n>Number(chMax))return false;
   return true;});
  // Koleksi Browse dari panel navbar: filter + sortir khusus per label,
  // memakai data yang sudah ada (views/follows/rating/tanggal/komentar/bab).
  if(exBrowse){
   const now=Date.now();
   const days=(d:D)=>Math.max(0,(now-new Date(d).getTime())/86400000);
   const chN=(x:D)=>chaptersOf(x.id).length;
   const talk=(x:D)=>data.comments.filter((c:D)=>c.seriesId===x.id).length;
   const hot=(x:D,d:D)=>(x.views||0)/(1+days(d))+(x.follows||0)/(1+days(d));
   switch(exBrowse){
    case "Popular":return list.sort((a:D,b:D)=>(b.views-a.views)||(b.follows-a.follows));
    case "Trending":return list.sort((a:D,b:D)=>((b.trendingPin||0)-(a.trendingPin||0))||(hot(b,b.updatedAt)-hot(a,a.updatedAt)));
    case "Rising":return list.sort((a:D,b:D)=>(b.follows/Math.max(1,days(b.createdAt)))-(a.follows/Math.max(1,days(a.createdAt)))||(b.views-a.views));
    case "Hot updates":return list.sort((a:D,b:D)=>hot(b,b.updatedAt)-hot(a,a.updatedAt));
    case "Recently updated":return list.sort((a:D,b:D)=>new Date(b.updatedAt).getTime()-new Date(a.updatedAt).getTime());
    case "Recently added":return list.sort((a:D,b:D)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime());
    case "Hot arrivals":return list.sort((a:D,b:D)=>hot(b,b.createdAt)-hot(a,a.createdAt));
    case "Top rated":return list.sort((a:D,b:D)=>(b.rating-a.rating)||(b.views-a.views));
    case "Most bookmarked":return list.sort((a:D,b:D)=>(b.follows-a.follows)||(b.views-a.views));
    case "Most talked about":return list.sort((a:D,b:D)=>(talk(b)-talk(a))||(b.views-a.views));
    case "Binge-worthy":{const done=list.filter((x:D)=>x.status==="Completed");
     return (done.length?done:list).sort((a:D,b:D)=>(chN(b)*Math.max(1,b.rating))-(chN(a)*Math.max(1,a.rating)));}
    case "Read in one sitting":{const short=list.filter((x:D)=>chN(x)>=1&&chN(x)<=12);
     return (short.length?short:list).sort((a:D,b:D)=>(chN(a)-chN(b))||(b.rating-a.rating));}
    case "Hidden gems":{const views=[...list].map((x:D)=>x.views||0).sort((a:number,b:number)=>a-b);
     const median=views.length?views[Math.floor(views.length/2)]!:0;
     const gems=list.filter((x:D)=>(x.views||0)<=median);
     return (gems.length?gems:list).sort((a:D,b:D)=>(b.rating-a.rating)||((a.views||0)-(b.views||0)));}
    // Polarizing: rating menengah (dekat 7, bukan yang dicintai semua)
    // tapi ramai dibaca/diikuti/dikomentari = banyak yang pro-kontra.
    case "Most polarizing":{const score=(x:D)=>
      (Math.log10((x.views||0)+10)+Math.log10((x.follows||0)+10)+talk(x)*0.5)
      *Math.max(1,10-Math.abs(7-(x.rating||0))*2);
     return list.sort((a:D,b:D)=>score(b)-score(a));}
    case "Novels":return list.filter((x:D)=>x.type==="Novel")
     .sort((a:D,b:D)=>(b.views-a.views)||(b.rating-a.rating));
    // Random: hash id+seed, stabil selama halaman dibuka, beda tiap klik menu.
    case "Random":{const hash=(x:D)=>{let h=(x.id^exRandomSeed)>>>0;
      h=Math.imul(h^(h>>>16),2246822507);h=Math.imul(h^(h>>>13),3266489909);
      return (h^(h>>>16))>>>0;};
     return list.sort((a:D,b:D)=>hash(a)-hash(b));}
   }}
  const by:Record<string,(a:D,b:D)=>number>={"Most Popular":(a,b)=>b.views-a.views,"Trending Now":(a,b)=>b.follows-a.follows,"Highest Rated":(a,b)=>b.rating-a.rating,"Most Followed":(a,b)=>b.follows-a.follows,"Most Viewed":(a,b)=>b.views-a.views,"Recently Updated":(a,b)=>new Date(b.updatedAt).getTime()-new Date(a.updatedAt).getTime(),"Recently Added":(a,b)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime(),"Oldest Added":(a,b)=>new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime(),"Title A–Z":(a,b)=>a.title.localeCompare(b.title),"Title Z–A":(a,b)=>b.title.localeCompare(a.title),"Most Chapters":(a,b)=>chaptersOf(b.id).length-chaptersOf(a.id).length,"Fewest Chapters":(a,b)=>chaptersOf(a.id).length-chaptersOf(b.id).length,"Newest Year":(a,b)=>b.year-a.year,"Oldest Year":(a,b)=>a.year-b.year,"Rating: Low to High":(a,b)=>a.rating-b.rating,"Views: Low to High":(a,b)=>a.views-b.views,"Follows: Low to High":(a,b)=>a.follows-b.follows,"Random":(a,b)=>((a.id*2654435761)%997)-((b.id*2654435761)%997)};
  return list.sort(by[exSort]||by["Most Popular"]);
 },[data,exQ,exGenres,exTypes,exTags,exStatus,exSort,exBrowse,exRandomSeed,yearMin,yearMax,chMin,chMax,safeMode,contentPrefs]); // eslint-disable-line

 const filterRow=(label:string,options:string[],sel:string[],set:(x:string[])=>void)=>(
  <div className="mb-3"><div className="mb-1.5 text-xs font-bold uppercase tracking-wider" style={{color:"var(--dim)"}}>{label}</div>
   <div className="flex flex-wrap gap-1.5">{options.map(o=><button key={o} className={`chip ${sel.includes(o)?"on":""}`} aria-pressed={sel.includes(o)} onClick={()=>{toggleIn(sel,o,set);setExCount(18);}}>{o}</button>)}</div></div>);

 const explorePage=()=>(
  <main className="mx-auto max-w-[1170px] px-4 pb-4 sm:px-4">
   <h1 className="mt-6 flex items-center gap-2 text-2xl font-black"><span className="text-sky-400"><Icon n={BROWSE_MENU.find(([l])=>l===exBrowse)?.[1]||"compass"}/></span>{exBrowse||"Explore"}</h1>
   {exBrowse&&<p className="mt-1 text-sm" style={{color:"var(--dim)"}}>{BROWSE_MENU.find(([l])=>l===exBrowse)?.[2]}</p>}
   <div className="panel mt-4 p-3.5 sm:p-4">
    <div className="flex flex-col gap-2 sm:flex-row">
     <div className="relative flex-1"><span className="absolute left-3 top-2.5" style={{color:"var(--dim)"}}><Icon n="search" size={16}/></span>
      <input className="inp !pl-9" placeholder="Search title, author, genre, tag…" aria-label="Explore search" value={exQ} onChange={e=>{setExQ(e.target.value);setExCount(18);}}/></div>
     <div className="flex gap-2">
      <label className="sr-only" htmlFor="sort">Sort by</label>
      <span className="min-w-0 flex-1 sm:flex-none"><Select id="sort" className="inp sm:w-56" value={exSort} onChange={e=>{setExBrowse("");setExSort(e.target.value);}}>{SORTS.map(s=><option key={s}>{s}</option>)}</Select></span>
      <button className="ghost inline-flex shrink-0 items-center gap-2 md:hidden" aria-expanded={exFiltersOpen}
       onClick={()=>setExFiltersOpen(!exFiltersOpen)}><Icon n="filter" size={16}/>Filters
       {(exGenres.length+exTypes.length+exStatus.length+exTags.length)>0&&
        <span className="rounded-full px-1.5 text-[11px] font-bold leading-5 text-white" style={{background:"var(--accent)"}}>{exGenres.length+exTypes.length+exStatus.length+exTags.length}</span>}
      </button>
      <button className="ghost hidden shrink-0 items-center gap-2 md:inline-flex" aria-expanded={exAdv} onClick={()=>setExAdv(!exAdv)}><Icon n="filter" size={16}/>Advanced</button>
     </div>
    </div>
    <div className={`${exFiltersOpen?"mt-4 block":"hidden"} md:mt-4 md:block`}>
     {filterRow("Genres",allGenres,exGenres,setExGenres)}{filterRow("Types",TYPES,exTypes,setExTypes)}{filterRow("Status",STATUSES,exStatus,setExStatus)}{filterRow("Tags",allTags.slice(0,24),exTags,setExTags)}
     <button className="ghost inline-flex items-center gap-2 md:hidden" aria-expanded={exAdv} onClick={()=>setExAdv(!exAdv)}><Icon n="filter" size={16}/>Advanced filters</button>
    </div>
    {exAdv&&<div className={`mt-2 grid grid-cols-2 gap-3 border-t pt-4 sm:grid-cols-4 ${exFiltersOpen?"":"max-md:hidden"}`} style={{borderColor:"var(--border)"}}>
     {[["Year from",yearMin,setYearMin],["Year to",yearMax,setYearMax],["Min chapters",chMin,setChMin],["Max chapters",chMax,setChMax]].map(([label,val,set]:D)=>(
      <label key={label} className="text-sm">{label}<input type="number" className="inp mt-1" aria-label={label||""} value={val} onChange={e=>set(e.target.value)}/></label>))}
     <div className="col-span-2 flex flex-wrap items-end gap-2 sm:col-span-4">
      <span className="min-w-0 flex-1 text-sm" style={{color:"var(--dim)"}}>Format is the Types filter above. Content mode: {safeMode?"Safe — only non-18+ series":"18+ — only 18+ series"}.</span>
      <button className="ghost ml-auto shrink-0" onClick={()=>{setExBrowse("");setExQ("");setExGenres([]);setExTypes([]);setExTags([]);setExStatus([]);setYearMin("");setYearMax("");setChMin("");setChMax("");}}>Clear all filters</button></div>
    </div>}
   </div>
   <p className="my-4 text-sm" style={{color:"var(--dim)"}}>{exploreResults.length} series{exBrowse?` · ${exBrowse}`:` · sorted by ${exSort}`}</p>
   {exploreResults.length?grid(exploreResults.slice(0,exCount))
    :(data.series.length>0&&!data.series.some((s:D)=>isAdultSeries(s)!==safeMode))
     ?empty(safeMode?"Everything in the catalog right now is tagged 18+, so Safe mode is hiding all of it.":"Nothing is tagged 18+ yet, and 18+ mode hides everything that isn't.",
       safeMode?"Switch to 18+ mode":"Back to Safe mode",()=>requestSafe(!safeMode))
     :allSeries.length===0&&data.series.some((s:D)=>isAdultSeries(s)!==safeMode)
     ?empty("Your content preferences are hiding every series here. Loosen a type, format, rating, or excluded genre/tag.","Open content preferences",openContentPrefs)
     :empty("Nothing matches those filters. Try loosening one or two.","Clear filters",()=>{setExBrowse("");setExQ("");setExGenres([]);setExTypes([]);setExTags([]);setExStatus([]);})}
   {exCount<exploreResults.length&&<div ref={loadMoreRef} className="mt-8 flex flex-col items-center gap-3 text-center">
     <span className="spinner" aria-hidden="true"/><span className="text-sm" style={{color:"var(--dim)"}}>Loading more series…</span>
     <button className="btn" onClick={()=>setExCount(exCount+18)}>Load more ({exploreResults.length-exCount} remaining)</button></div>}
  </main>);

 const forYouPage=()=>{
  const myGenres=new Set(data.bookmarks.flatMap((b:D)=>String(seriesById(b.seriesId)?.genres||"").split(",")));
  const picks=[...allSeries].map((s:D)=>({s,score:String(s.genres).split(",").filter(g=>myGenres.has(g)||interests.includes(g)).length*10+s.rating})).sort((a,b)=>b.score-a.score).slice(0,18).map(x=>x.s);
  return <main className="mx-auto max-w-[1170px] px-4 pb-4 sm:px-4">
   <h1 className="mt-6 flex items-center gap-2 text-2xl font-black"><span className="text-sky-400"><Icon n="flame"/></span>For You</h1>
   <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>{me&&myGenres.size?"Picked from the genres in your bookmarks and the interests below.":"Pick genres you love and we'll tune these picks to you. Bookmark a few series and they get smarter."}</p>
   <div className="my-4 flex flex-wrap gap-1.5">{allGenres.map(g=><button key={g} className={`chip ${interests.includes(g)?"on":""}`} aria-pressed={interests.includes(g)} onClick={()=>toggleIn(interests,g,setInterests)}>{g}</button>)}</div>
   {picks.length?grid(picks)
    :empty("No picks match your content preferences right now. Loosen a toggle or excluded genre/tag.","Open content preferences",openContentPrefs)}
  </main>;
 };

 // ---------- Lists / Groups / Leaderboard ----------
 const listItemsOf=(listId:number):D[]=>data.listItems.filter((i:D)=>i.listId===listId).map((i:D)=>seriesById(i.seriesId)).filter((s:D)=>s&&isAdultSeries(s)!==safeMode);
 const listSectionHead=(title:string)=>(
  <div className="mb-3 mt-9">
   <button className="group inline-flex items-center gap-1.5 text-left" onClick={()=>go({name:"lists"})} aria-label={`${title} — browse all lists`}>
    <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h2>
    <span className="transition-transform duration-300 group-hover:translate-x-1" style={{color:"var(--dim)"}}><Icon n="chev" size={20}/></span>
   </button>
  </div>);
 // Strip cover miring untuk kartu list (list biasa + Favorites/Marinating).
 const coverStrips=(items:D[])=>{
  const strips=(items.length?items:[null,null,null,null,null,null,null,null]).slice(0,8);
  return <span className="absolute inset-0 flex transition-transform duration-500 group-hover:scale-[1.04]" aria-hidden="true">
      {strips.map((s:D,i:number)=>{const h=s?.hue??(212+i*24);const art=coverSrc(s);return(
       <span key={i} className="relative block h-full flex-1 overflow-hidden" style={{transform:"skewX(-9deg) scale(1.18)",marginLeft:i?-6:0,background:`linear-gradient(165deg,hsl(${h} 68% 46%),hsl(${(h+70)%360} 72% 20%) 72%)`,boxShadow:"inset -8px 0 14px rgba(0,0,0,.45)"}}>
        {art
         ?<img src={art} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" style={{objectPosition:"50% 18%",transform:"skewX(9deg) scale(1.25)"}}/>
         :<><span className="absolute rounded-full opacity-35" style={{width:"150%",height:"62%",right:"-55%",top:"-14%",background:`radial-gradient(circle,hsl(${(h+45)%360} 92% 78%),transparent 70%)`}}/>
        <span className="absolute rounded-full border border-white/25" style={{width:"120%",aspectRatio:"1",left:"-45%",bottom:"16%"}}/>
        {s&&<span className="absolute left-1/2 top-[16%] -translate-x-1/2 font-black tracking-wide text-white/85 drop-shadow" style={{fontSize:15,transform:"translateX(-50%) skewX(9deg)"}}>{initials(s.title)}</span>}</>}
       </span>);})}
     </span>;
 };
 // Wide list card: slanted cover-strip collage, big title overlay, stats footer.
 const listCard=(l:D,_idx=0)=>{
  const items=listItemsOf(l.id);
  const owner=userById(l.userId);
  return <div key={l.id} className="cv-auto-list">
   <div className="group block w-full rounded-[18px] border p-2 text-left trans-soft hover:-translate-y-1 hover:shadow-[0_18px_40px_rgba(0,0,0,.55)]"
    style={{background:"var(--surface)",borderColor:"var(--border)"}}>
    <button className="block w-full text-left" onClick={()=>openListPage(l.id)} aria-label={`Open list ${l.name} by ${dname(owner)}, ${items.length} series`}>
    <span className="relative block overflow-hidden rounded-xl" style={{aspectRatio:"2.25/1",background:"var(--input)"}}>
     {coverStrips(items)}
     <span className="absolute inset-0" style={{background:"linear-gradient(transparent 34%,rgba(0,0,0,.55) 62%,rgba(0,0,0,.88))"}} aria-hidden="true"/>
     {!l.isPublic&&<span className="absolute right-2.5 top-2.5 rounded-full px-2 py-0.5 text-[11px] font-bold text-white" style={{background:"rgba(0,0,0,.65)"}}>Private</span>}
     <span className="absolute inset-x-0 bottom-0 block p-3.5 sm:p-4">
      <span data-no-i18n className="block text-[19px] font-extrabold leading-[1.18] tracking-tight text-white line-clamp-2 sm:text-[22px]" style={{textShadow:"0 2px 14px rgba(0,0,0,.7)"}}>{l.name}</span>
     </span>
    </span></button>
    <span className="flex items-center gap-4 px-1.5 pb-1 pt-2.5 text-[13px]" style={{color:"var(--text-soft)"}}>
     <span className="inline-flex items-center gap-1.5" title="Views"><Icon n="eye" size={16}/>{(l.views||0).toLocaleString("en-US")}</span>
     <span className="inline-flex items-center gap-1.5" title="Likes"><Icon n="thumb" size={15}/>{(l.likes||0).toLocaleString("en-US")}</span>
     <span className="inline-flex items-center gap-1.5" title="Series in this list"><Icon n="book" size={15}/>{items.length}</span>
     <span className="ml-auto inline-flex min-w-0 items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2.5" style={{background:"var(--input)"}}>
      {userAvatarLink(owner,20)}{userLink(owner,{className:"max-w-[130px] truncate font-medium text-white"})}
     </span>
    </span>
   </div>
  </div>;
 };
 const DONUT_COLORS:Record<string,string>={Manga:"#8b7cf6",Manhwa:"var(--accent)",Manhua:"#e07b2a",Novel:"#14b8a6",Other:"var(--dim)"};
 const listDetailPage=(id:number)=>{
  const l=data.lists.find((x:D)=>x.id===id);
  if(!l||(!l.isPublic&&(!me||l.userId!==me.id)))return notFoundPage("list");
  const owner=userById(l.userId);const mine=!!me&&l.userId===me.id;
  const items=listItemsOf(id);
  const liked=(data.prefs.likedLists||"").split(",").includes(String(id));
  const disliked=(data.prefs.dislikedLists||"").split(",").includes(String(id));
  const saved=(data.prefs.savedLists||"").split(",").includes(String(id));
  const typeCounts=["Manga","Manhwa","Manhua","Novel"].map(t=>({t,n:items.filter((s:D)=>s.type===t).length}));
  const otherN=items.length-typeCounts.reduce((a,c)=>a+c.n,0);
  const donut=[...typeCounts.filter(c=>c.n>0),...(otherN>0?[{t:"Other",n:otherN}]:[])];
  const total=Math.max(1,items.length);
  const R=52,C=2*Math.PI*R;let acc=0;
  const genreCounts=new Map<string,number>();
  for(const s of items)for(const g of String(s.genres).split(",").map((x:string)=>x.trim()).filter(Boolean))genreCounts.set(g,(genreCounts.get(g)||0)+1);
  const genres=[...genreCounts.entries()].sort((a,b)=>b[1]-a[1]);
  const avgRating=items.length?items.reduce((a:number,s:D)=>a+(Number(s.rating)||0),0)/items.length:0;
  const created=new Date(l.createdAt);
  const ordinal=(d:number)=>d+(d%10===1&&d!==11?"st":d%10===2&&d!==12?"nd":d%10===3&&d!==13?"rd":"th");
  const createdLabel=created.toLocaleDateString("en-US",{month:"long"})+" "+ordinal(created.getDate())+", "+created.getFullYear();
  let shown=items.filter((s:D)=>!hideBookmarked||!bookmarkOf(s.id));
  if(listSort==="Title A–Z")shown=[...shown].sort((a:D,b:D)=>a.title.localeCompare(b.title));
  else if(listSort==="Highest rated")shown=[...shown].sort((a:D,b:D)=>b.rating-a.rating);
  else if(listSort==="Most viewed")shown=[...shown].sort((a:D,b:D)=>b.views-a.views);
  else if(listSort==="Recently updated")shown=[...shown].sort((a:D,b:D)=>new Date(b.updatedAt).getTime()-new Date(a.updatedAt).getTime());
  const listComments=data.comments.filter((c:D)=>c.listId===id&&!c.parentId);
  // Kandidat picker "Add series" (owner): katalog yang sedang tampil
  // (mode Safe/18+ + content prefs, sama seperti search global), dan
  // series yang sudah ada dikeluarkan berdasarkan list_items mentah —
  // bukan `items` yang terfilter mode — supaya klik picker tidak pernah
  // men-toggle (menghapus) series yang sedang tersembunyi oleh mode.
  // Tambahnya sendiri memakai aksi toggleListItem yang sama dengan
  // "Add to list" di halaman series; server tetap mengecek owner.
  const inListIds=new Set(data.listItems.filter((i:D)=>i.listId===id).map((i:D)=>i.seriesId));
  const addQ=listAddQ.trim().toLowerCase();
  const addCandidates=allSeries.filter((s:D)=>!inListIds.has(s.id)
   &&(!addQ||(s.title+" "+(s.altTitles||"")+" "+s.author+" "+s.genres+" "+s.tags).toLowerCase().includes(addQ)))
   .sort((a:D,b:D)=>(b.views||0)-(a.views||0)).slice(0,20);
  const openAddPicker=()=>{setListAddQ("");setListAddOpen(true);};
  const shareList=async()=>{
   // Ringkasan list + URL shareable-nya (/list/:id) supaya penerima
   // bisa langsung membuka list ini, bukan cuma membaca daftar judul.
   const text=l.name+" — a Suica list by "+dname(owner)+" ("+items.length+" series):\n"+absoluteUrl({name:"list",id})+"\n"+items.slice(0,20).map((s:D,i:number)=>(i+1)+". "+s.title).join("\n");
   try{await navigator.clipboard.writeText(text);showToast("List summary copied — paste it anywhere to share.");}
   catch{showToast("Could not copy on this device.");}};
  const actionBtn=(active:boolean)=>({background:active?"linear-gradient(135deg,var(--accent-deep),var(--accent2))":"var(--input)",borderColor:active?"transparent":"var(--border-strong)",color:active?"var(--on-accent)":"var(--text)"});
  return <main className="mx-auto max-w-[1170px] px-4 pb-4 sm:px-4">
   <button className="mt-4 inline-flex items-center gap-1 text-sm font-medium hover:text-sky-300" style={{color:"var(--dim)"}} onClick={()=>go({name:"lists"})} aria-label="Back to browse lists">
    <span style={{transform:"rotate(180deg)",display:"inline-flex"}}><Icon n="chev" size={16}/></span>Lists</button>
   <div className="mt-3 flex items-center gap-2.5">
    {userAvatarLink(owner,34)}
    <span className="min-w-0">{userLink(owner,{className:"block truncate font-bold"})}
     <span className="block text-xs" style={{color:"var(--dim)"}}>Level {level(owner?.exp||0)} · {l.isPublic?"Public list":"Private list"}</span></span>
    {mine&&<button className="ghost ml-auto shrink-0 text-sm text-red-300" onClick={()=>{act("deleteList",{id});go({name:"lists"});}}>Delete list</button>}
   </div>
   <h1 data-no-i18n className="mt-3 text-3xl font-black leading-tight tracking-tight sm:text-4xl">{l.name}</h1>
   {l.description&&<p className="mt-2 max-w-3xl text-sm leading-relaxed sm:text-base" style={{color:"var(--dim)"}}>{l.description}</p>}
   <section className="panel mt-5 p-4 sm:p-5" aria-label="List statistics">
    <div className="flex items-center gap-4 sm:gap-8">
     <div className="relative shrink-0" role="img" aria-label={"Type composition: "+donut.map(c=>c.t+" "+Math.round(c.n/total*100)+"%").join(", ")}>
      <svg className="h-[118px] w-[118px] sm:h-[132px] sm:w-[132px]" viewBox="0 0 132 132" style={{transform:"rotate(-90deg)"}}>
       <circle cx="66" cy="66" r={R} fill="none" style={{stroke:"var(--input)"}} strokeWidth="17"/>
       {donut.map(c=>{const frac=c.n/total;const el=<circle key={c.t} cx="66" cy="66" r={R} fill="none" style={{stroke:DONUT_COLORS[c.t]}} strokeWidth="17"
         strokeDasharray={`${Math.max(0,frac*C-2)} ${C}`} strokeDashoffset={-acc*C} strokeLinecap="butt"/>;acc+=frac;return el;})}
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center"><b className="text-xl leading-none">{items.length}</b>
       <span className="mt-1 text-[10px] font-bold uppercase tracking-wider" style={{color:"var(--dim)"}}>Series</span></span>
     </div>
     <ul className="min-w-0 flex-1 space-y-1.5">
      {["Manga","Manhwa","Manhua","Other","Novel"].map(t=>{const n=t==="Other"?otherN:(typeCounts.find(c=>c.t===t)?.n||0);return(
       <li key={t} className="flex items-center gap-2.5 text-sm">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{background:DONUT_COLORS[t],opacity:n?1:.3}}/>
        <span style={{color:n?"var(--text)":"var(--faint)"}}>{t}</span>
        <b className="ml-auto" style={{color:n?"var(--on-raised)":"var(--faint)"}}>{items.length?Math.round(n/total*100):0}%</b>
       </li>);})}
     </ul>
    </div>
    <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 border-t pt-4 sm:grid-cols-3 lg:grid-cols-6" style={{borderColor:"var(--border)"}}>
     {[["Views",fmt(l.views||0)],["Upvotes",(l.likes||0).toLocaleString("en-US")],["Series",String(items.length)],["Avg. rating",items.length?avgRating.toFixed(1):"—"],["Bookmarks",(l.saves||0).toLocaleString("en-US")],["Created",createdLabel]].map(([label,value])=>(
      <div key={label}><div className="text-[11px] font-bold uppercase tracking-wider" style={{color:"var(--dim)"}}>{label}</div>
       <div className="mt-0.5 text-[15px] font-semibold sm:text-base">{value}</div></div>))}
    </div>
   </section>
   {genres.length>0&&<div className="rail mt-4 flex gap-2 overflow-x-auto pb-1 no-scrollbar" aria-label="Genres in this list">
    {genres.map(([g,n])=><button key={g} className="chip shrink-0 !px-3.5 !py-1.5 !text-sm" onClick={()=>preset({genre:g})} aria-label={`Explore ${g} series`}>{g} <span style={{color:"var(--dim)"}}>· {n}</span></button>)}
   </div>}
   <div className="mt-4 flex flex-wrap gap-2">
    <button className="inline-flex items-center gap-2 rounded-[10px] border px-4 py-2 text-sm font-semibold transition-transform active:scale-95" style={actionBtn(liked)} aria-pressed={liked} onClick={()=>act("likeList",{id})}><Icon n="thumb" size={16}/>Like</button>
    <button className="inline-flex items-center rounded-[10px] border px-3 py-2 transition-transform active:scale-95" style={actionBtn(disliked)} aria-pressed={disliked} aria-label="Dislike this list" onClick={()=>act("dislikeList",{id})}><Icon n="thumbDown" size={16}/></button>
    <button className="inline-flex items-center gap-2 rounded-[10px] border px-4 py-2 text-sm font-semibold transition-transform active:scale-95" style={actionBtn(saved)} aria-pressed={saved} onClick={()=>act("saveList",{id})}><Icon n="heart" size={16}/>{saved?"Saved":"Save"}</button>
    <button className="ghost inline-flex items-center gap-2 text-sm font-semibold" onClick={shareList}><Icon n="share" size={16}/>Share</button>
    {!mine&&<button className="ghost inline-flex items-center gap-2 text-sm font-semibold" onClick={()=>act("forkList",{id})}><Icon n="fork" size={16}/>Fork</button>}
   </div>
   <div className="mt-6 inline-flex rounded-xl p-1" style={{background:"var(--surface-alt)"}} role="tablist" aria-label="List content">
    {[["Series","list"],["Comments","msg"]].map(([t="",icon=""])=>(
     <button key={t} role="tab" aria-selected={listTab===t} className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors"
      style={listTab===t?{background:"var(--border-strong)",color:"var(--on-raised)"}:{color:"var(--dim)"}} onClick={()=>setListTab(t||"Series")}>
      <Icon n={icon||"list"} size={15}/>{t}{t==="Comments"&&listComments.length?" ("+listComments.length+")":""}</button>))}
   </div>
   {listTab==="Series"?<div key="Series" className="anim-tab">
    <div className="mt-4 flex flex-wrap items-center gap-2">
     {mine&&<button className="btn inline-flex items-center gap-1.5 !py-2 text-sm" onClick={openAddPicker}><Icon n="plus" size={15}/>Add series</button>}
     <label className="inline-flex cursor-pointer items-center gap-2 rounded-[10px] border px-3.5 py-2 text-sm font-medium" style={{background:"var(--input)",borderColor:hideBookmarked?"var(--accent)":"var(--border-strong)"}}>
      <Checkbox className="h-4 w-4 accent-sky-500" checked={hideBookmarked} onChange={e=>setHideBookmarked(e.target.checked)}/>Hide bookmarked</label>
     <label className="sr-only" htmlFor="list-sort">Sort series</label>
     <Select id="list-sort" className="inp !w-auto !py-2 text-sm font-medium" value={listSort} onChange={e=>setListSort(e.target.value)}>
      {["Author's order","Title A–Z","Highest rated","Most viewed","Recently updated"].map(o=><option key={o}>{o}</option>)}
     </Select>
     <span className="ml-auto text-sm" style={{color:"var(--dim)"}}>{shown.length} of {items.length} series</span>
    </div>
    {shown.length?<div className="mt-4 grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-6">
     {shown.map((s:D,i:number)=>{const bm=bookmarkOf(s.id);return(
      <div key={s.id} className="group anim-card cv-auto relative min-w-0" style={{animationDelay:Math.min(i,7)*16+"ms"}}>
       <button className="relative block w-full text-left" onClick={()=>openSeries(s.id)} aria-label={`Open ${s.title}`}>
        <Cover s={s}/>
        {bm&&<span className="absolute left-1.5 top-8 rounded px-1.5 py-0.5 text-[10px] font-bold text-white shadow" style={{background:"var(--accent-deep)"}}>{bm.status}</span>}
        <span className="absolute bottom-1.5 left-1.5 flex gap-1">
         <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-bold text-white shadow" style={{background:"rgba(146,104,0,.92)"}}><Icon n="star" size={11}/>{s.rating?Number(s.rating).toFixed(1):"—"}</span>
         <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-bold text-white shadow" style={{background:"color-mix(in srgb,var(--accent-deep) 92%,transparent)"}}><Icon n="eye" size={11}/>{fmt(s.views||0)}</span>
        </span>
       </button>
       {mine&&<button className="absolute right-1.5 top-8 flex h-7 w-7 items-center justify-center rounded-full text-white shadow transition-transform active:scale-90" style={{background:"rgba(0,0,0,.72)"}}
         aria-label={`Remove ${s.title} from this list`} onClick={()=>act("toggleListItem",{listId:id,seriesId:s.id})}><Icon n="x" size={14}/></button>}
       <button data-no-i18n className="mt-2 block w-full text-left text-sm font-semibold leading-snug line-clamp-2 hover:text-sky-300" onClick={()=>openSeries(s.id)}>{s.title}</button>
      </div>);})}
    </div>:emptyState(2,"book",items.length?"Everything here is bookmarked":"This list is empty",
      items.length?"Switch off Hide bookmarked and the whole list comes back.":mine?"Search the catalog and add the first series to this list.":"The curator hasn't added anything to this one yet.",
      items.length?"Show all":mine?"Add series":undefined,items.length?()=>setHideBookmarked(false):mine?openAddPicker:undefined)}
   </div>:<div key="Comments" className="anim-tab mt-4 space-y-3">
    {commentForm(null,null,"listcomment",id)}
    {listComments.length?listComments.map((c:D)=>commentBlock(c)):empty("No comments yet — tell the curator what you think of their picks.")}
   </div>}
   {mine&&listAddOpen&&sheetShell("Add series to this list","Add series",()=>setListAddOpen(false),<>
    <p className="text-sm" style={{color:"var(--dim)"}}>Search the catalog and tap a series to add it to “{l.name}”. Series already in this list don't show here, and the picker stays open so you can add a few in a row.</p>
    <div className="mt-3 flex items-center gap-2 rounded-[10px] border px-3" style={{background:"var(--input)",borderColor:"var(--border)"}}>
     <span style={{color:"var(--dim)"}}><Icon n="search" size={16}/></span>
     <input autoFocus className="min-w-0 flex-1 bg-transparent py-2.5 text-base outline-none" placeholder="Search series…" aria-label="Search series to add" value={listAddQ} onChange={e=>setListAddQ(e.target.value)}/>
     {listAddQ&&<button className="shrink-0 text-sm font-semibold text-sky-300" onClick={()=>setListAddQ("")}>Clear</button>}
    </div>
    <h4 className="mb-1 mt-4 text-sm font-bold">{addQ?"Results":"Popular series"}</h4>
    {addCandidates.length?addCandidates.map((s:D)=>(
     <button key={s.id} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-white/5 disabled:opacity-50" disabled={actMut.isPending}
      aria-label={`Add ${s.title} to this list`} onClick={()=>act("toggleListItem",{listId:id,seriesId:s.id})}>
      <span className="w-10 shrink-0"><Cover s={s} small/></span>
      <span className="min-w-0 flex-1"><b data-no-i18n className="block truncate">{s.title}</b>
       <span className="block truncate text-xs" style={{color:"var(--dim)"}}>{s.type} · {s.status} · ★ {Number(s.rating||0).toFixed(1)} · {chaptersOf(s.id).length} chapters</span></span>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white" style={{background:"var(--accent)"}}><Icon n="plus" size={16}/></span>
     </button>))
     :<p className="py-6 text-center text-sm" style={{color:"var(--dim)"}}>{addQ?`No series match “${listAddQ.trim()}” that aren't already in this list.`:`Every ${safeMode?"non-18+":"18+"} series is already in this list, or the catalog is empty in ${safeMode?"Safe":"18+"} mode.`}</p>}
   </>,<div className="shrink-0 border-t px-5 py-3 pb-safe" style={{borderColor:"var(--border)"}}>
    <button className="btn w-full" onClick={()=>setListAddOpen(false)}>Done</button></div>)}
  </main>;
 };
 const listsPage=()=>(
  <main className="mx-auto max-w-[1170px] px-4 pb-4 sm:px-4">
   <h1 className="mt-6 flex items-center gap-2 text-2xl font-black"><span className="text-sky-400"><Icon n="list"/></span>Browse Lists</h1>
   {me&&<form className="panel mt-4 flex flex-col gap-2 p-4 sm:flex-row" onSubmit={e=>{e.preventDefault();if(listForm.name.trim()){act("createList",listForm);setListForm({name:"",description:"",isPublic:true});}}}>
    <input className="inp sm:max-w-xs" placeholder="List name" aria-label="List name" value={listForm.name} onChange={e=>setListForm({...listForm,name:e.target.value})} required/>
    <input className="inp flex-1" placeholder="Description (optional)" aria-label="List description" value={listForm.description} onChange={e=>setListForm({...listForm,description:e.target.value})}/>
    <label className="flex items-center gap-2 text-sm"><Checkbox checked={listForm.isPublic} onChange={e=>setListForm({...listForm,isPublic:e.target.checked})}/>Public</label>
    <button className="btn shrink-0">Create list</button></form>}
   <div className="mt-5 grid gap-4 md:grid-cols-2">{[...data.lists.filter((l:D)=>l.isPublic||(me&&l.userId===me.id))].sort((a:D,b:D)=>((b.likes||0)*10+(b.views||0)/100)-((a.likes||0)*10+(a.views||0)/100)).map((l:D,i:number)=>listCard(l,i))}</div>
  </main>);

 // ---------- Groups (directory + detail) ----------
 const openGroup=(id:number,tab="Forum")=>{setGroupTab(tab);setGroupTabQ("");setForumSort("Hot");setForumCat("All");
  setWallSort("Relevant");setChatSearchOpen(false);setChatPinOpen(false);setForumOpen(false);setForumMenuId(null);go({name:"group",id});};
 const groupBanner=(g:D)=>{const art=groupArt(g);return(<div className="relative overflow-hidden" style={{aspectRatio:"4/1",background:`linear-gradient(115deg,hsl(${g.hue} 65% 40%),hsl(${(g.hue+70)%360} 70% 20%) 70%)`}} aria-hidden="true">
  {art?.banner
   ?<img src={art.banner} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover"/>
   :<><div className="absolute rounded-full opacity-35" style={{width:"55%",aspectRatio:"1",right:"-12%",top:"-95%",background:`radial-gradient(circle,hsl(${(g.hue+50)%360} 90% 72%),transparent 70%)`}}/>
  <div className="absolute rounded-full border border-white/20" style={{width:"34%",aspectRatio:"1",left:"16%",bottom:"-125%"}}/>
  <div className="absolute rounded-full border border-white/15" style={{width:"22%",aspectRatio:"1",right:"18%",bottom:"-90%"}}/></>}
  <div className="absolute inset-x-0 bottom-0 h-1/2" style={{background:"linear-gradient(to top,rgba(0,0,0,.35),transparent)"}}/></div>);};
 const groupIcon=(g:D,size=56)=>(<GroupIcon g={g} size={size}/>);
 const groupCard=(g:D)=>{const leader=userById(g.ownerId);return(
  <div key={g.id} className="panel block w-full overflow-hidden text-left transition duration-300 hover:-translate-y-0.5">
   <button className="block w-full text-left" onClick={()=>openGroup(g.id)} aria-label={`Open group ${g.name}`}>
   {groupBanner(g)}
   <div className="px-4">
    <div className="flex items-end justify-between gap-2">
     <span className="relative z-10 -mt-7 block">{groupIcon(g,56)}</span>
     <span className="flex items-center gap-3 pb-1 text-[13px] font-semibold" style={{color:"var(--dim)"}}>
      <span className="inline-flex items-center gap-1" title="Reputation"><Icon n="trophy" size={14}/>{fmt(g.rep||0)}</span>
      <span className="inline-flex items-center gap-1" title="Members"><Icon n="users" size={14}/>{fmt(g.members)}</span></span></div>
    <h3 data-no-i18n className="mt-2 flex items-center gap-1.5 truncate text-[17px] font-bold">{g.name}
     {!!g.verified&&<span className="shrink-0 text-sky-400" title="Verified scanlator/uploader group"><Icon n="check2" size={15}/></span>}</h3>
    <span className="mt-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium" style={{background:"var(--surface-alt)",color:"var(--dim)"}}><Icon n="tag" size={11}/>{g.tag||g.type||"Friends"}</span>
    {["Uploader","Scanlator"].includes(g.type)&&<span className="ml-1.5 mt-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium" style={{background:"color-mix(in srgb,var(--accent) 16%,transparent)",color:"var(--accent-soft)"}}>
     <Icon n="upload" size={11}/>{fmt(g.releases||0)} releases · {fmt(g.points||0)} pts</span>}
   </div></button>
   <div className="mx-4 mb-4 mt-2.5 flex items-center gap-2 text-sm">
     {leader?userAvatarLink(leader,22):<GroupIcon g={g} size={22} round/>}
     {userLink(leader,{fallback:"Suica",className:"truncate font-medium text-sky-300"})}
     {leader&&<span className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold" style={{background:"color-mix(in srgb,var(--accent) 22%,transparent)",color:"var(--accent-soft)"}}>{fmt(leader.exp)} EXP</span>}
    </div>
   </div>);};
 const createGroupForm=(onDone?:()=>void)=>(
  <form className="panel mt-4 grid gap-2 p-4 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();
    if(groupForm.name.trim()){act("createGroup",{...groupForm,type:me?.role==="admin"?groupForm.type:"Friends",hue:Math.floor(Math.random()*360)});setGroupForm({name:"",description:"",type:"Friends",tag:"",link:""});onDone?.();}}}>
   <input className="inp" placeholder="Group name" aria-label="Group name" value={groupForm.name} onChange={e=>setGroupForm({...groupForm,name:e.target.value})} required/>
   <Select className="inp" aria-label="Group type" value={me?.role==="admin"?groupForm.type:"Friends"}
    onChange={e=>setGroupForm({...groupForm,type:e.target.value})}>
    {(me?.role==="admin"?["Friends","Scanlator","Uploader"]:["Friends"]).map(t=><option key={t} value={t}>{t}</option>)}</Select>
   <input className="inp" placeholder="Tag (e.g. Manhwa, Recs, Releases)" aria-label="Group tag" maxLength={24} value={groupForm.tag} onChange={e=>setGroupForm({...groupForm,tag:e.target.value})}/>
   <input className="inp" placeholder="What is this group about?" aria-label="Group description" value={groupForm.description} onChange={e=>setGroupForm({...groupForm,description:e.target.value})}/>
   <input className="inp" placeholder="External link (optional, e.g. Discord invite)" aria-label="Group external link" value={groupForm.link} onChange={e=>setGroupForm({...groupForm,link:e.target.value})}/>
   <button className="btn sm:col-span-2" disabled={!groupForm.name.trim()}>Create group</button>
   {me?.role!=="admin"&&<p className="text-sm leading-relaxed sm:col-span-2" style={{color:"var(--dim)"}}>
    Uploader and scanlator groups are verified production teams: they need admin approval, and only members with the Uploader role or higher can publish under them.
    <button type="button" className="ml-1 font-semibold text-sky-300 hover:underline"
     onClick={()=>{setNewGroupOpen(false);go({name:"upload"});}}>Start an uploader group from Upload</button></p>}
  </form>);
 const pendingInvitesPanel=()=>{
  if(!me)return null;
  const mine=(data.groupInvites||[]).filter((i:D)=>i.toUserId===me.id);
  if(!mine.length)return null;
  return <section className="panel mt-4 rounded-2xl p-4" aria-label="Group invites"
   style={{borderColor:"color-mix(in srgb,var(--accent2) 45%,transparent)"}}>
   <h2 className="flex items-center gap-2 font-bold"><span className="text-sky-300"><Icon n="mail" size={17}/></span>
    Group invites ({mine.length})</h2>
   <div className="mt-3 space-y-2">{mine.map((i:D)=>{
    const g=data.groups.find((x:D)=>x.id===i.groupId);
    const from=userById(i.fromUserId);
    if(!g)return null;
    return <div key={i.id} className="flex flex-wrap items-center gap-3 rounded-xl border p-3" style={{borderColor:"var(--border-soft)"}}>
     {groupIcon(g,40)}
     <span className="min-w-0 flex-1">
      <b data-no-i18n className="block truncate text-sm">{g.name}</b>
      <span className="block text-xs" style={{color:"var(--dim)"}}>
       {from?userLink(from):"A group admin"} invited you as <b style={{color:"var(--accent-soft)"}}>{normGroupRole(i.role)}</b>
       {["Uploader","Scanlator"].includes(g.type)&&normGroupRole(i.role)!=="Member"?" — you will be able to upload under this group":""}
       {" · "}{ago(i.createdAt)}</span>
     </span>
     <span className="flex shrink-0 gap-1.5">
      <button className="btn !py-1.5 text-sm" onClick={()=>act("groupInviteRespond",{id:i.id,accept:true})}>Accept</button>
      <button className="ghost !py-1.5 text-sm" onClick={()=>act("groupInviteRespond",{id:i.id,accept:false})}>Decline</button>
     </span>
    </div>;})}
   </div>
   <p className="mt-2 text-xs" style={{color:"var(--dim)"}}>
    Turn invites off anytime with Allow group invites in Profile → Preferences.</p>
  </section>;};
 const groupsPage=()=>{
  const q=groupQ.trim().toLowerCase();
  const rows=data.groups.filter((g:D)=>(groupType==="All"||g.type===groupType)
   &&(!q||(g.name+" "+(g.tag||"")+" "+(g.type||"")+" "+g.description+" "+(userById(g.ownerId)?.username||"")+" "+(userById(g.ownerId)?.profileName||"")).toLowerCase().includes(q)))
   .sort((a:D,b:D)=>groupSort==="Most members"?b.members-a.members
    :groupSort==="Most followers"?(b.followers||0)-(a.followers||0)
    :groupSort==="Newest"?new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()
    :(b.rep||0)-(a.rep||0));
  return <main className="mx-auto max-w-[1170px] px-4 pb-4 sm:px-4">
   <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center">
    <h1 className="text-2xl font-black">Groups</h1>
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:ml-auto">
     <span className="relative block sm:w-56">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{color:"var(--dim)"}}><Icon n="search" size={16}/></span>
      <input className="inp !pl-9" placeholder="Search groups…" aria-label="Search groups" value={groupQ} onChange={e=>setGroupQ(e.target.value)}/></span>
     <Segmented ariaLabel="Group type" options={["All","Scanlator","Uploader","Friends"]} value={groupType} onChange={setGroupType}/>
     <Select className="inp !w-auto font-medium" aria-label="Sort groups" value={groupSort} onChange={e=>setGroupSort(e.target.value)}>
      {["Most rep","Most members","Most followers","Newest"].map(o=><option key={o} value={o}>{o}</option>)}</Select>
     {(site.groupCreationEnabled||me?.role==="admin")&&<button className="btn inline-flex items-center justify-center gap-1.5" aria-expanded={newGroupOpen}
      onClick={()=>me?setNewGroupOpen(!newGroupOpen):setAuthOpen(true)}><Icon n="plus" size={15}/>New group</button>}
    </div></div>
   {pendingInvitesPanel()}
   {me&&<p className="mt-3 text-sm" style={{color:"var(--dim)"}}>
    You are in <b style={{color:"var(--text)"}}>{data.groupIds.length}</b> of {site.groupCapPerUser} groups.
    Following a group is separate from joining it — follow for release pings, join to post and chat.</p>}
   {newGroupOpen&&me&&(data.prefs.emailVerified!=="1"
    ?<div className="panel mt-4 flex flex-wrap items-center gap-3 border p-4" style={{borderColor:"color-mix(in srgb,var(--accent2) 50%,transparent)"}}>
      <span className="text-sky-300"><Icon n="mail"/></span>
      <p className="min-w-0 flex-1 text-sm"><b>Creating a group needs a verified email.</b> <span style={{color:"var(--dim)"}}>Anyone can join or follow.</span></p>
      <button className="btn shrink-0" onClick={()=>go({name:"profile",section:"Developers"})}>Verify email</button></div>
    :createGroupForm(()=>setNewGroupOpen(false)))}
   {rows.length
    ?<div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{rows.map((g:D)=>groupCard(g))}</div>
    :<div className="panel mt-5 px-5 py-12 text-center">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full text-sky-300" style={{background:"color-mix(in srgb,var(--accent) 14%,transparent)"}}><Icon n="users" size={22}/></span>
      <h3 className="mt-3 font-bold">No groups match</h3>
      <p className="mx-auto mt-1 max-w-xs text-sm" style={{color:"var(--dim)"}}>Try a different search or type — or start the group yourself.</p>
      <button className="ghost mt-4" onClick={()=>{setGroupQ("");setGroupType("All");}}>Clear filters</button></div>}
  </main>;
 };
 // ---------- Group detail (info header + Forum / Wall / Chat / Members) ----------
 const GROUP_EMOJIS=["🔥","💙","😂","😭","🥹","😴","🤔","👀","💀","🫡","🎉","⭐","🌙","📚","🍜","🐱","🦊","🌸","⚡","💎","👑","🏆","🎨","🖤","🤍","💜","🫶","🙏"];
 const FORUM_CATS:[string,string][]=[["All",""],["Announcement","megaphone"],["Media","image"],["Question","info"],["Recommendations","star"],["Discussion","msg"],["Memes","sparkle"]];
 const userBadges=(u:D)=>{if(!u)return null;const b:[string,string,string][]=[];
  if(u.role==="admin")b.push(["shield","#f87171","Admin"]);
  if(isGroupLeader(u.id))b.push(["crown","var(--accent2)","Scanlator group leader"]);
  const tier=uploaderTier(u.uploaderPoints||0);
  if(tier)b.push(["upload",tier.color,tier.label+" · "+fmt(tier.points)+" finished reads"]);
  if(u.exp>=25000)b.push(["trophy","#fbbf24","Top reader"]);
  else if(u.exp>=15000)b.push(["flame","#fb923c","On fire"]);
  else if(u.exp>=8000)b.push(["star","var(--accent2)","Star reader"]);
  if(level(u.exp)>=12)b.push(["zap","#facc15","Level "+level(u.exp)]);
  return b.slice(0,4).map(([icon,color,label])=><span key={label} title={label} className="inline-flex shrink-0" style={{color}}><Icon n={icon} size={13}/></span>);};
 const repPill=(u:D)=>u?<span className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold" title="Reputation"
   style={{background:"color-mix(in srgb,var(--accent) 20%,transparent)",color:"var(--accent-soft)"}}><Icon n="zap" size={11}/>{fmt(u.exp||0)}</span>:null;
 const authorName=(u:D,colored=false)=>(<span className="inline-flex min-w-0 flex-wrap items-center gap-1.5">
   {userLink(u,{className:"truncate text-sm font-bold",style:colored&&u?{color:`hsl(${u.hue??212} 85% 74%)`}:{}})}{userBadges(u)}{repPill(u)}</span>);
 // :name: renders the group's custom emoji inline (animated GIF/WebP keeps
 // animating). Outside a group it resolves against every group's emojis.
 const emojiByShortcode=(name:string,groupId?:number):D=>{
  const all=((data.groupEmojis||[]) as D[]).filter((e:D)=>e.name===name&&e.url);
  return (groupId?all.find((e:D)=>e.groupId===groupId):undefined)
   ||[...all].sort((a:D,b:D)=>a.groupId-b.groupId)[0];};
 const richText=(body:string,groupId?:number):ReactNode=>String(body||"")
  .split(/(\*\*[^*]+\*\*|\*[^*\n]+\*|@[A-Za-z0-9_.-]+|(?<![\w:]):[a-z0-9][a-z0-9_-]{0,31}:(?![\w:]))/g)
  .map((part,i)=>{
   if(part.startsWith("**")&&part.endsWith("**")&&part.length>4)
    return <b key={i}>{richText(part.slice(2,-2),groupId)}</b>;
   if(part.startsWith("*")&&part.endsWith("*")&&part.length>2)
    return <i key={i}>{richText(part.slice(1,-1),groupId)}</i>;
   if(part.startsWith("@")){const mentioned=resolvePublicUser(part.slice(1));
    return mentioned?<span key={i}>{userLink(mentioned,{label:part,className:"font-semibold text-sky-300"})}</span>
     :<span key={i} className="font-semibold text-sky-300">{part}</span>;}
   const m=part.match(/^:([a-z0-9][a-z0-9_-]{0,31}):$/);
   if(m){const e=emojiByShortcode(m[1]!,groupId);
    if(e)return <img key={i} src={e.url} alt={part} title={part} loading="lazy"
     className="mx-0.5 inline-block h-[1.4em] w-auto max-w-[2.4em] rounded-[4px] object-contain align-[-0.32em]"/>;}
   return <span key={i}>{part}</span>;});
 // Emoji picker: this group's custom emojis first (or, outside a group, the
 // emojis of groups you joined/lead), then the built-in set.
 const emojiPicker=(insert:(t:string)=>void,groupId?:number)=>{
  const myGroupIds=new Set([...(data.groupIds||[]),
   ...(data.groups||[]).filter((g:D)=>me&&g.ownerId===me.id).map((g:D)=>g.id)]);
  const sections:{label:string;rows:D[]}[]=[];
  if(groupId){const g=(data.groups||[]).find((x:D)=>x.id===groupId);
   sections.push({label:(g?.name||"Group")+" emojis",rows:groupEmojisOf(groupId)});}
  else for(const g of (data.groups||[]).filter((g:D)=>myGroupIds.has(g.id))){
   const rows=groupEmojisOf(g.id);if(rows.length)sections.push({label:g.name+" emojis",rows});}
  return <div className="mt-2 max-h-52 overflow-y-auto rounded-xl p-2" style={{background:"var(--input)"}}
   role="group" aria-label="Insert emoji">
   {sections.map(sec=><div key={sec.label} className="mb-1.5">
    <div className="px-1 pb-1 text-[11px] font-bold uppercase tracking-wide" style={{color:"var(--accent-soft)"}}>{sec.label}</div>
    {sec.rows.length?<div className="flex flex-wrap gap-1">{sec.rows.map((e:D)=>
     <button key={e.id} type="button" className="flex h-10 w-10 items-center justify-center rounded-lg transition hover:bg-white/10"
      aria-label={`Insert emoji :${e.name}:`} title={`:${e.name}:`}
      onClick={()=>insert(":"+e.name+": ")}>
      <img src={e.url} alt="" loading="lazy" className="h-8 w-8 rounded object-contain"/></button>)}</div>
    :<p className="px-1 pb-1 text-xs" style={{color:"var(--dim)"}}>No custom emojis yet — the group leader can add some.</p>}
   </div>)}
   <div className="px-1 pb-1 text-[11px] font-bold uppercase tracking-wide" style={{color:"var(--dim)"}}>Built-in</div>
   <div className="flex flex-wrap gap-1">
    {GROUP_EMOJIS.map(e=><button key={e} type="button" className="flex h-9 w-9 items-center justify-center rounded-lg text-xl transition hover:bg-white/10"
     aria-label={`Insert emoji ${e}`} onClick={()=>insert(e)}>{e}</button>)}
   </div></div>;};
 const likedCommentIds=(data.prefs.likedComments||"").split(",").filter(Boolean);
 const dislikedCommentIds=(data.prefs.dislikedComments||"").split(",").filter(Boolean);
 const sortComments=(rows:D[],sort:string)=>[...rows].sort((a:D,b:D)=>
  sort==="Newest"?new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()
  :sort==="Oldest"?new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime()
  :sort==="Most liked"?b.likes-a.likes
  :(b.likes-a.likes)||(new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()));
 const commentSortRow=(sort:string,set:(v:string)=>void,label:string)=>(<div className="mt-4 flex items-center gap-2">
   <Select className="inp !w-auto !rounded-xl font-medium" aria-label={label} value={sort} onChange={e=>set(e.target.value)}>
    {["Relevant","Newest","Oldest","Most liked"].map(o=><option key={o} value={o}>{o}</option>)}</Select>
   <button className="ghost !rounded-xl !px-3" aria-pressed={showReplies}
    aria-label={showReplies?"Hide replies":"Show replies"} title={showReplies?"Hide replies":"Show replies"}
    style={showReplies?{borderColor:"var(--accent)",color:"var(--accent-soft)"}:{}}
    onClick={()=>setShowReplies(!showReplies)}><Icon n="sliders" size={17}/></button></div>);
 const composer=(o:{id:string;value:string;set:(v:string)=>void;placeholder:string;onSubmit:()=>void;allowImage?:boolean;groupId?:number})=>{
  const allowImage=!!o.allowImage&&(site.commentImageAttachmentsEnabled||me?.role==="admin");
  const insert=(t:string)=>o.set(o.value+t);
  // Tombol alat composer hanya ikon; target sentuh 40x40.
  const toolBtn="flex h-10 w-10 items-center justify-center rounded-lg text-sm font-bold transition hover:bg-white/5";
  return <form className="panel rounded-2xl p-3" onSubmit={e=>{e.preventDefault();o.onSubmit();}}>
   <label className="sr-only" htmlFor={o.id}>{o.placeholder}</label>
   <textarea id={o.id} rows={3} maxLength={site.commentMaxLength||2000} className="w-full resize-none bg-transparent px-1 py-1 text-[15px] outline-none"
    placeholder={o.placeholder} value={o.value} onChange={e=>o.set(e.target.value)}/>
   {allowImage&&commentImage&&<div className="relative mt-1 w-fit max-w-full">
    <img src={commentImage.url} alt={`Attached image ${commentImage.name}`}
     className="block max-h-52 w-auto max-w-full rounded-xl border object-contain" style={{borderColor:"var(--border)"}}/>
    <button type="button" className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full text-white shadow"
     style={{background:"var(--accent)"}} aria-label="Remove attached image" onClick={clearCommentImage}><Icon n="x" size={14}/></button>
    <span className="mt-1 block max-w-full truncate text-xs" style={{color:"var(--dim)"}}>{commentImage.name}</span></div>}
   {allowImage&&commentImageError&&<p className="mt-2 text-sm text-red-300" role="alert">{commentImageError}</p>}
   {emojiBarFor===o.id&&emojiPicker(insert,o.groupId)}
   <div className="mt-1 flex items-center justify-end gap-0.5" style={{color:"var(--dim)"}}>
    <button type="button" className={toolBtn} aria-label="Bold" title="Bold" onClick={()=>insert("**bold**")}>B</button>
    <button type="button" className={toolBtn+" italic"} aria-label="Italic" title="Italic" onClick={()=>insert("*italic*")}>I</button>
    <button type="button" className={toolBtn} aria-label="Mention" title="Mention" onClick={()=>insert("@")}>@</button>
    <button type="button" className={toolBtn} aria-label="Emoji" title="Emoji" aria-expanded={emojiBarFor===o.id}
     style={emojiBarFor===o.id?{color:"var(--accent2)"}:{}} onClick={()=>setEmojiBarFor(emojiBarFor===o.id?"":o.id)}><Icon n="smile" size={18}/></button>
    {allowImage&&<label className={toolBtn+" cursor-pointer"} title="Attach image" aria-label="Attach image">
     {commentImageBusy?<span className="spinner" style={{width:15,height:15,borderWidth:2}}/>:<Icon n="paperclip" size={18}/>}
     <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" aria-label="Attach image file"
      onChange={e=>{pickCommentImage(e.target.files?.[0]);e.target.value="";}}/></label>}
    <button className="btn ml-1 flex !h-9 !w-10 items-center justify-center !rounded-lg !px-0" aria-label="Send"
     disabled={(!o.value.trim()&&!(allowImage&&commentImage))||commentImageBusy}><Icon n="arrowUp" size={18}/></button>
   </div></form>;};
 const commentThread=(c:D,depth:number,ctx:{groupId:number;postId?:number;canReply:boolean})=>{const u=userById(c.userId);
  const replies=showReplies?data.comments.filter((x:D)=>x.parentId===c.id)
   .sort((a:D,b:D)=>new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime()):[];
  const liked=likedCommentIds.includes(String(c.id));const disliked=dislikedCommentIds.includes(String(c.id));
  return <div key={c.id} className={depth?"relative ml-5 mt-4 pl-4 sm:ml-7":"mt-5"}>
   {depth>0&&<span className="absolute bottom-1 left-0 top-1 w-px" style={{background:"var(--border-strong)"}} aria-hidden="true"/>}
   <div className="flex items-center gap-2.5">{userAvatarLink(u,depth?28:34)}
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">{authorName(u)}
     {c.hidden?<span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">HIDDEN — pending review</span>:null}
     <span className="text-xs" style={{color:"var(--dim)"}}>· {ago(c.createdAt)}</span></span></div>
   <div className="mt-1.5" style={{marginLeft:depth?38:44}}>
    <p data-no-i18n className="whitespace-pre-wrap text-[15px] leading-relaxed">{richText(c.body,ctx.groupId)}</p>
    {c.imageUrl&&<img src={c.imageUrl} alt="Comment attachment"
     className="mt-2 max-h-72 w-auto max-w-full rounded-xl border object-contain" style={{borderColor:"var(--border)"}}/>}
    <div className="mt-1.5 flex flex-wrap items-center gap-4 text-[13px]" style={{color:"var(--dim)"}}>
     <span className="inline-flex items-center gap-1">
      <button aria-label="Upvote comment" aria-pressed={liked} style={liked?{color:"var(--accent2)"}:{}}
       onClick={()=>act("likeComment",{id:c.id})}><Icon n="arrowUp" size={15}/></button>
      <b style={{color:"var(--text-soft)"}}>{fmt(c.likes)}</b>
      <button aria-label="Downvote comment" aria-pressed={disliked} style={disliked?{color:"#f87171"}:{}}
       onClick={()=>act("dislikeComment",{id:c.id})}><Icon n="arrowDown" size={15}/></button></span>
     <button className="inline-flex items-center gap-1 font-medium hover:text-sky-300"
      onClick={()=>{if(!me){setAuthOpen(true);return;}
       if(!ctx.canReply){showToast("Join the group to reply. Uploader groups are invite-only.");return;}
       setWallReplyTo(wallReplyTo===c.id?null:c.id);setWallReplyBody("");}}><Icon n="msg" size={14}/>Reply</button>
     {me&&(c.userId===me.id||me.role==="admin")&&<button className="text-red-300"
      onClick={()=>askConfirm("Delete comment?","This comment will be deleted.",()=>act("deleteComment",{id:c.id}))}>Delete</button>}
     {me&&c.userId!==me.id&&<button className="hover:text-sky-300"
      onClick={()=>openReport("comment",c.id,"comment by "+dname(u))}>Report</button>}
    </div>
    {wallReplyTo===c.id&&<div className="mt-3">
     {emojiBarFor==="reply-"+c.id&&emojiPicker((txt:string)=>setWallReplyBody(wallReplyBody+txt),ctx.groupId)}
     <form className="mt-1.5 flex gap-1.5" onSubmit={e=>{e.preventDefault();
      if(!wallReplyBody.trim())return;
      act("comment",ctx.postId?{groupPostId:ctx.postId,parentId:c.id,kind:"forumpost",body:wallReplyBody.trim()}
       :{groupId:ctx.groupId,parentId:c.id,kind:"wall",body:wallReplyBody.trim()});
      setWallReplyBody("");setWallReplyTo(null);setEmojiBarFor("");}}>
     <input className="inp !rounded-xl" placeholder={`Reply to ${dname(u)}…`} aria-label="Reply"
      value={wallReplyBody} onChange={e=>setWallReplyBody(e.target.value)} autoFocus/>
     <button type="button" className="ghost flex shrink-0 items-center !rounded-xl !px-2.5" aria-label="Emoji" title="Emoji"
      aria-expanded={emojiBarFor==="reply-"+c.id}
      style={emojiBarFor==="reply-"+c.id?{color:"var(--accent2)",borderColor:"var(--accent)"}:{}}
      onClick={()=>setEmojiBarFor(emojiBarFor==="reply-"+c.id?"":"reply-"+c.id)}><Icon n="smile" size={18}/></button>
     <button className="btn shrink-0 !rounded-xl !px-3" disabled={!wallReplyBody.trim()}>Reply</button></form></div>}
    {replies.map((r:D)=>commentThread(r,depth+1,ctx))}
   </div></div>;};
 const groupDetailPage=(id:number)=>{
  const g=data.groups.find((x:D)=>x.id===id);
  if(!g)return <main className="mx-auto max-w-[760px] px-4 pb-4"><div className="panel mt-6 px-5 py-12 text-center">
   <h1 className="text-xl font-black">Group not found</h1>
   <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>It might have been deleted by its leader or an admin.</p>
   <button className="btn mt-4" onClick={()=>go({name:"groups"})}>Browse groups</button></div></main>;
  const leader=userById(g.ownerId);
  const joined=!!me&&(data.groupIds.includes(g.id)||g.ownerId===me.id);
  const following=(data.groupFollowIds||[]).includes(g.id);
  const canPost=joined||me?.role==="admin";
  const isUploadGroup=["Uploader","Scanlator"].includes(g.type);
  const inviteOnly=isUploadGroup&&!joined&&me?.role!=="admin";
  const q=groupTabQ.trim().toLowerCase();
  const switchTab=(t:string)=>{setGroupTab(t);setGroupTabQ("");setMemberRole("All roles");setChatSearchOpen(false);};
  const joinPrompt=(what:string)=>(<div className="panel mt-4 flex flex-wrap items-center gap-3 rounded-2xl p-4">
    <span className="text-sky-300"><Icon n="users"/></span>
    <p className="min-w-0 flex-1 text-sm">{!me?<><b>Sign in</b> <span style={{color:"var(--dim)"}}>to {what}.</span></>
      :inviteOnly?<><b>{g.name} is invite-only.</b> <span style={{color:"var(--dim)"}}>It is a verified production team: only members with the Uploader role (or higher) can publish under it, so the leader or an administrator invites members. Follow the group for releases, or start your own uploader group from Upload.</span></>
      :<><b>Join {g.name}</b> <span style={{color:"var(--dim)"}}>to {what}.</span></>}</p>
    {!me?<button className="btn shrink-0" onClick={()=>setAuthOpen(true)}>Sign in</button>
      :inviteOnly?<button className="btn shrink-0" onClick={()=>go({name:"upload"})}>Start an uploader group</button>
      :<button className="btn shrink-0" onClick={()=>act("joinGroup",{id:g.id})}>Join group</button>}</div>);
  const replyCount=(postId:number)=>data.comments.filter((c:D)=>c.groupPostId===postId).length;
  const hotScore=(x:D)=>x.likes/Math.pow(Math.max(1,(Date.now()-new Date(x.createdAt).getTime())/3600000),0.6);
  const forumPosts=data.groupPosts.filter((x:D)=>x.groupId===g.id
    &&(forumCat==="All"||x.category===forumCat)
    &&(!q||(x.title+" "+x.body+" "+x.category+" "+(userById(x.userId)?.username||"")+" "+(userById(x.userId)?.profileName||"")).toLowerCase().includes(q)))
   .sort((a:D,b:D)=>(b.pinned-a.pinned)||(forumSort==="New"?new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()
    :forumSort==="Old"?new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime()
    :forumSort==="Top"?b.likes-a.likes
    :hotScore(b)-hotScore(a)));
  const wallTop=sortComments(data.comments.filter((c:D)=>c.groupId===g.id&&!c.parentId),wallSort);
  const chatMsgs=data.posts.filter((x:D)=>x.channel==="group:"+g.id
    &&(!q||(x.body+" "+(userById(x.userId)?.username||"")+" "+(userById(x.userId)?.profileName||"")).toLowerCase().includes(q)))
   .sort((a:D,b:D)=>new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime());
  const pinnedPost=data.groupPosts.filter((x:D)=>x.groupId===g.id&&x.pinned===1)[0];
  const roleRank=(r:string)=>-(GROUP_ROLE_RANK[r]||0);
  const memberRoleOf=(uid:number)=>{const r=data.groupMembers.find((m:D)=>m.groupId===g.id&&m.userId===uid)?.role;
   return r?normGroupRole(r):undefined;};
  const myRole=myGroupRole(g);
  const canModerate=(GROUP_ROLE_RANK[myRole]||0)>=3;
  const isLeader=!!me&&(g.ownerId===me.id||me.role==="admin");
  const releases=data.chapters.filter((c:D)=>(c.groupId===g.id||seriesById(c.seriesId)?.groupId===g.id)&&(!c.status||c.status==="published")
   &&(()=>{const ser=seriesById(c.seriesId);return !!ser&&isAdultSeries(ser)!==safeMode;})())
   .sort((a:D,b:D)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime());
  const releaseSeries=new Set(releases.map((c:D)=>c.seriesId)).size;
  const hiddenReleases=data.chapters.filter((c:D)=>(c.groupId===g.id||seriesById(c.seriesId)?.groupId===g.id)&&(!c.status||c.status==="published")&&(()=>{const ser=seriesById(c.seriesId);return !!ser&&isAdultSeries(ser)===safeMode;})()).length;
  const pendingInvites=(data.groupInvites||[]).filter((i:D)=>i.groupId===g.id);
  const memberRows=data.groupMembers.filter((m:D)=>m.groupId===g.id)
   .map((m:D)=>({...m,user:userById(m.userId)}))
   .filter((m:D)=>m.user&&(memberRole==="All roles"||m.role===memberRole)
    &&(!q||(m.user.username+" "+(m.user.profileName||"")+" "+m.role).toLowerCase().includes(q)))
   .sort((a:D,b:D)=>roleRank(a.role)-roleRank(b.role)||b.user.exp-a.user.exp);
  const createdLabel=new Date(g.createdAt).toLocaleDateString(undefined,{month:"long",day:"numeric",year:"numeric"});
  const linkHost=(()=>{try{return g.link?new URL(g.link).hostname.replace(/^www\./,""):"";}catch{return "";}})();
  const linkLabel=linkHost.includes("discord")?"Discord":linkHost||"Website";
  const customEmojis=groupEmojisOf(g.id);
  const canManageEmojis=!!me&&(me.role==="admin"||g.ownerId===me.id||myRole==="Leader");
  const stagedHere=emojiStageGroup===g.id?emojiStage:[];
  const insertGroupEmoji=(e:string)=>{
   if(groupTab==="Chat"){setChatBody(chatBody+e);}
   else if(groupTab==="Forum"&&canPost){setForumOpen(true);
    setForumForm(f=>({...f,body:f.body+e}));}
   else{switchTab("Wall");setWallBody(wallBody+e);}
   showToast("Emoji added to your message.");};
  return <main className="mx-auto max-w-[760px] px-4 pb-4">
   <button className="mt-5 hidden items-center gap-1 text-sm font-medium text-sky-300 md:inline-flex" onClick={()=>go({name:"groups"})}>
    <span className="inline-flex" style={{transform:"rotate(180deg)"}}><Icon n="chev" size={16}/></span>Groups</button>
   <div className="mt-3 overflow-hidden rounded-2xl">{groupBanner(g)}</div>
   <div className="mt-4 flex items-start gap-3.5">
    {groupIcon(g,72)}
    <div className="min-w-0 flex-1 pt-0.5">
     <h1 data-no-i18n className="flex items-center gap-2 text-[26px] font-extrabold leading-tight">{g.name}
      {!!g.verified&&<span className="shrink-0 text-sky-400" title="Verified scanlator/uploader group"><Icon n="check2" size={20}/></span>}</h1>
     <div className="mt-2 flex flex-wrap gap-1.5">
      {g.tag&&<span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-medium"
       style={{background:"var(--surface-alt)",color:"var(--text-soft)"}}><Icon n="tag" size={12}/>{g.tag}</span>}
      <span className="inline-flex items-center rounded-full px-2.5 py-1 text-[13px] font-medium"
       style={{background:"var(--surface-alt)",color:"var(--text-soft)"}}>{g.type||"Friends"}{g.verified?" · Verified":""}</span>
      {joined&&myRole&&<span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[13px] font-bold"
       style={{background:"color-mix(in srgb,var(--accent) 20%,transparent)",color:"var(--accent-soft)"}}>
       <Icon n={myRole==="Leader"?"crown":myRole==="Uploader"?"upload":"users"} size={12}/>You: {myRole}</span>}
     </div>
    </div>
   </div>
   <div className="mt-4 flex flex-wrap items-center gap-2">
    <button className="ghost inline-flex items-center gap-1.5 !rounded-lg" aria-pressed={following}
     style={following?{borderColor:"var(--accent)",color:"var(--accent-soft)"}:{}}
     onClick={()=>act("followGroup",{id:g.id})}><Icon n="bell" size={15}/>{following?"Following":"Follow"}</button>
    <button className="ghost inline-flex items-center gap-1.5 !rounded-lg" onClick={()=>switchTab("Chat")}><Icon n="msg" size={15}/>Chat</button>
    <button className="ghost inline-flex items-center gap-1.5 !rounded-lg" onClick={()=>void shareLink({name:"group",id:g.id},g.name)}><Icon n="share" size={15}/>Share</button>
    {isLeader&&<button className="ghost inline-flex items-center gap-1.5 !rounded-lg" aria-expanded={pingOpen}
     title="Ping all members and followers (leader only)" onClick={()=>setPingOpen(!pingOpen)}>
     <Icon n="megaphone" size={15}/>Ping group</button>}
    {inviteOnly
     ?<span className="ghost inline-flex items-center gap-1.5 !rounded-lg" aria-label="Uploader group membership is invite-only">
       <Icon n="lock" size={15}/>Invite only</span>
     :<button className={(joined?"ghost":"btn")+" inline-flex items-center gap-1.5 !rounded-lg"} aria-pressed={joined}
       onClick={()=>act("joinGroup",{id:g.id})}><Icon n="users" size={15}/>{joined?"Joined — leave":"Join group"}</button>}
    <span className="text-sm" style={{color:"var(--dim)"}}><b style={{color:"var(--text)"}}>{fmt(g.members)}</b> members</span>
    <span className="text-sm" style={{color:"var(--dim)"}}><b style={{color:"var(--text)"}}>{fmt(g.followers||0)}</b> followers</span>
   </div>
   {pingOpen&&isLeader&&<form className="panel mt-3 flex flex-col gap-2 rounded-2xl p-4 sm:flex-row"
     onSubmit={e=>{e.preventDefault();if(pingBody.trim()){
      act("groupPing",{groupId:g.id,body:pingBody.trim()});setPingBody("");setPingOpen(false);}}}>
     <label className="min-w-0 flex-1 text-sm font-medium">Ping members &amp; followers
      <input className="inp mt-1 !rounded-xl" placeholder="e.g. New chapter is out — Ch. 42 just dropped!"
       aria-label="Group ping message" maxLength={300} autoFocus
       value={pingBody} onChange={e=>setPingBody(e.target.value)}/></label>
     <button className="btn shrink-0 self-end" disabled={!pingBody.trim()}>Send ping</button>
     <p className="text-xs leading-relaxed sm:basis-full" style={{color:"var(--dim)"}}>
      Leader only. Everyone in the group and everyone following it gets a notification.</p>
    </form>}
   <p className="mt-3 text-sm" style={{color:"var(--dim)"}}>{fmt(g.rep||0)} rep · Created {createdLabel}
    {isUploadGroup&&<> · <b style={{color:"var(--text)"}}>{fmt(g.releases??releases.length)}</b> releases
     · <b style={{color:"var(--text)"}}>{fmt(g.points||0)}</b> uploader points from finished reads</>}</p>
   {isUploadGroup&&g.translates&&<p className="mt-2 text-sm leading-relaxed" style={{color:"var(--text-soft)"}}>
    <b>Translates:</b> {g.translates}</p>}
   {(g.link||leader?.links?.discord)&&<div className="mt-3 flex flex-wrap gap-1.5">
    {g.link&&<a className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium transition hover:border-sky-400"
     style={{background:"var(--surface-alt)",color:"var(--text-soft)",border:"1px solid var(--border)"}}
     href={g.link} target="_blank" rel="noreferrer"><Icon n={linkLabel==="Discord"?"discord":"globe"} size={14}/>{linkLabel}</a>}
    {!g.link&&leader?.links?.discord&&<button className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium"
     style={{background:"var(--surface-alt)",color:"var(--text-soft)",border:"1px solid var(--border)"}}
     onClick={()=>{navigator.clipboard?.writeText(String(leader.links.discord)).catch(()=>undefined);
      showToast("Leader's Discord handle copied: "+leader.links.discord);}}><Icon n="discord" size={14}/>Discord</button>}
   </div>}
   {leader&&<div className="mt-3 flex items-center gap-2 text-sm" style={{color:"var(--dim)"}}>
    {userAvatarLink(leader,22)}<span>Led by {userLink(leader,{className:"font-bold text-sky-300"})}</span></div>}
   {g.description&&<p data-no-i18n className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed" style={{color:"var(--text-soft)"}}>{g.description}</p>}
   {!!me&&(me.role==="admin"||["Leader","Administrator"].includes(myRole))&&<div className="mt-3 flex flex-wrap items-center gap-2" aria-label="Group art">
    <span className="text-sm font-semibold" style={{color:"var(--text-soft)"}}>Group art</span>
    {(["icon","banner"] as const).map(kind=><span key={kind} className="inline-flex items-center gap-1.5">
     <label className="ghost inline-flex cursor-pointer items-center gap-1.5 !rounded-lg !px-2.5 !py-1.5 text-[13px]">
      <Icon n="image" size={14}/>{(kind==="icon"?g.iconUrl:g.bannerUrl)?"Change "+kind:"Upload "+kind}
      <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,image/gif"
       aria-label={`Upload group ${kind}`}
       onChange={e=>{const f=e.target.files?.[0];e.target.value="";void pickGroupArt(g,kind,f);}}/></label>
     {(kind==="icon"?g.iconUrl:g.bannerUrl)&&<button className="ghost !rounded-lg !px-2.5 !py-1.5 text-[13px] text-red-300"
      aria-label={`Remove group ${kind}`}
      onClick={()=>askConfirm("Remove group "+kind+"?","The uploaded group "+kind+" will be deleted from storage.",
       ()=>act("groupArtRemove",{groupId:g.id,artKind:kind}))}>Remove</button>}
    </span>)}
    <span className="text-xs" style={{color:"var(--dim)"}}>JPG, PNG, WebP, or GIF, max 4 MB. Leader/administrator only.</span>
   </div>}
   {(customEmojis.length>0||canManageEmojis)&&<div className="mt-5 flex flex-wrap items-center gap-2">
    {customEmojis.length>0&&<><h2 className="text-sm font-semibold" style={{color:"var(--text-soft)"}}>Emojis from this group</h2>
    <span className="text-xs" style={{color:"var(--dim)"}}>{customEmojis.length}/{EMOJI_MAX_PER_GROUP} custom</span></>}
    {canManageEmojis&&<button className="ghost ml-auto inline-flex items-center gap-1.5 !rounded-lg !px-2.5 !py-1.5 text-[13px]"
     aria-expanded={emojiManageFor===g.id}
     style={emojiManageFor===g.id?{borderColor:"var(--accent)",color:"var(--accent-soft)"}:{}}
     onClick={()=>{setEmojiManageFor(emojiManageFor===g.id?0:g.id);setEmojiError("");}}>
     <Icon n="smile" size={15}/>{emojiManageFor===g.id?"Close emoji manager":"Manage emojis"}</button>}
   </div>}
   {customEmojis.length>0&&<div className="mt-2 flex flex-wrap items-center gap-0.5" role="group" aria-label="Emojis from this group">
    {customEmojis.map((e:D)=><button key={e.id} className="flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-white/10"
     aria-label={`Use emoji :${e.name}:`} title={`:${e.name}: — add to your message`}
     onClick={()=>insertGroupEmoji(":"+e.name+": ")}>
     <img src={e.url} alt="" loading="lazy" className="h-7 w-7 rounded object-contain"/></button>)}
   </div>}
   {canManageEmojis&&emojiManageFor===g.id&&<section className="panel mt-3 rounded-2xl p-4" aria-label="Manage group emojis">
    <h3 className="flex items-center gap-2 font-bold"><span className="text-sky-300"><Icon n="upload" size={17}/></span>Upload group emojis</h3>
    <p className="mt-1 text-[13px] leading-relaxed" style={{color:"var(--dim)"}}>
     Leader/admin only. One image, several images, or a ZIP of images — file names become shortcodes
     (e.g. <b style={{color:"var(--accent-soft)"}}>wave-cat.gif</b> → <b style={{color:"var(--accent-soft)"}}>:wave-cat:</b>).
     JPG, PNG, WebP, or GIF (animated GIF/WebP stays animated), max 2 MB and 512×512 px each,
     up to {EMOJI_MAX_PER_GROUP} emojis per group.</p>
    <div className="mt-3 flex flex-wrap items-center gap-2">
     <label className={"btn inline-flex cursor-pointer items-center gap-1.5 !rounded-xl"+(emojiBusy?" pointer-events-none opacity-60":"")}>
      {emojiBusy&&!emojiProgress?<span className="spinner" style={{width:15,height:15,borderWidth:2}}/>:<Icon n="image" size={16}/>}
      Add images or ZIP
      <input ref={emojiFileRef} type="file" multiple className="sr-only"
       accept="image/jpeg,image/png,image/webp,image/gif,.zip,.cbz"
       aria-label="Choose emoji images or a ZIP of emoji images"
       onChange={e=>{const fs=Array.from(e.target.files||[]);e.target.value="";
        void stageEmojiFiles(fs,g);}}/></label>
     {stagedHere.length>0&&<button className="ghost !rounded-xl" disabled={emojiBusy}
      onClick={clearStagedEmojis}>Clear preview</button>}
     <span className="text-xs" style={{color:"var(--dim)"}}>{customEmojis.length} uploaded
      {stagedHere.length?" · "+stagedHere.length+" in preview":""}</span>
    </div>
    {emojiError&&<p className="mt-2 text-sm text-red-300" role="alert">{emojiError}</p>}
    {stagedHere.length>0&&<>
     <div className="mt-3 grid grid-cols-2 gap-2 min-[420px]:grid-cols-3 sm:grid-cols-4" aria-label="Emoji upload preview">
      {stagedHere.map((e:D)=><div key={e.id} className="relative rounded-xl border p-2"
        style={{borderColor:e.error?"rgba(248,113,113,.55)":"var(--border)",background:"var(--input)"}}>
       <img src={e.url} alt={`Preview of :${e.name}:`} className="mx-auto h-14 w-14 rounded-lg object-contain"/>
       {e.animated&&<span className="absolute left-1.5 top-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white"
        style={{background:"var(--accent)"}}>GIF</span>}
       <button type="button" className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full text-white"
        style={{background:"rgba(0,0,0,.65)"}} aria-label={`Remove ${e.fileName} from preview`}
        disabled={emojiBusy} onClick={()=>removeStagedEmoji(e.id)}><Icon n="x" size={12}/></button>
       <label className="mt-1.5 block text-[11px] font-medium" style={{color:"var(--dim)"}}>Shortcode
        <span className="mt-0.5 flex items-center gap-0.5">
         <span aria-hidden="true">:</span>
         <input className="inp min-w-0 flex-1 !rounded-lg !px-1.5 !py-1 text-[13px]"
          aria-label={`Shortcode name for ${e.fileName}`} value={e.name} disabled={emojiBusy}
          onChange={ev=>setEmojiStage((rows:D[])=>rows.map((r:D)=>r.id===e.id?{...r,name:ev.target.value}:r))}
          onBlur={ev=>setEmojiStage((rows:D[])=>rows.map((r:D)=>r.id===e.id
           ?{...r,name:sanitizeEmojiName(ev.target.value)||r.name}:r))}/>
         <span aria-hidden="true">:</span></span></label>
       <span className="mt-1 block truncate text-[11px]" style={{color:"var(--dim)"}}
        title={e.fileName}>{e.width}×{e.height} · {fmtBytes(e.blob.size)}</span>
       {e.error&&<span className="mt-0.5 block text-[11px] text-red-300">{e.error}</span>}
      </div>)}
     </div>
     {emojiProgress&&<div className="mt-3" role="progressbar" aria-label="Emoji upload progress"
       aria-valuemin={0} aria-valuemax={emojiProgress.total} aria-valuenow={emojiProgress.done}>
      <div className="h-2 overflow-hidden rounded-full" style={{background:"var(--input)"}}>
       <div className="progress-fill h-full rounded-full" style={{background:"var(--accent)",
        transform:`scaleX(${(emojiProgress.total?emojiProgress.done/emojiProgress.total:0)})`}}/></div>
      <p className="mt-1 text-xs" style={{color:"var(--dim)"}}>Uploading {emojiProgress.done}/{emojiProgress.total}…</p></div>}
     <button className="btn mt-3 inline-flex items-center gap-1.5 !rounded-xl" disabled={emojiBusy}
      onClick={()=>void uploadStagedEmojis(g)}>
      {emojiBusy?<span className="spinner" style={{width:15,height:15,borderWidth:2}}/>:<Icon n="upload" size={16}/>}
      Upload {stagedHere.length} emoji{stagedHere.length>1?"s":""}</button>
    </>}
    {customEmojis.length>0&&<div className="mt-4 border-t pt-3" style={{borderColor:"var(--border-soft)"}}>
     <h4 className="text-sm font-semibold">Uploaded emojis</h4>
     <div className="mt-2 grid grid-cols-2 gap-2 min-[420px]:grid-cols-3 sm:grid-cols-4">
      {customEmojis.map((e:D)=><div key={e.id} className="relative rounded-xl border p-2 text-center"
        style={{borderColor:"var(--border)",background:"var(--input)"}}>
       <img src={e.url} alt={`:${e.name}:`} loading="lazy" className="mx-auto h-12 w-12 rounded-lg object-contain"/>
       {!!e.animated&&<span className="absolute left-1.5 top-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white"
        style={{background:"var(--accent)"}}>GIF</span>}
       <span className="mt-1 block truncate text-xs font-medium" title={`:${e.name}:`}>:{e.name}:</span>
       <button className="mt-1 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-300 transition hover:bg-white/5"
        aria-label={`Delete emoji :${e.name}:`}
        onClick={()=>askConfirm("Delete emoji :"+e.name+":?",
         "Members will no longer be able to use :"+e.name+": in "+g.name+". Old messages will show the :"+e.name+": text.",
         ()=>act("groupEmojiDelete",{id:e.id}))}><Icon n="trash" size={13}/>Delete</button>
      </div>)}
     </div></div>}
   </section>}
   <div className="sticky z-30 -mx-4 px-4 py-2" style={{top:"calc(3.5rem + env(safe-area-inset-top,0px))",background:"var(--bg)"}}>
    <Segmented ariaLabel="Group sections"
     options={isUploadGroup?["Forum","Releases","Wall","Chat","Members"]:["Forum","Wall","Chat","Members"]}
     className="[&_button]:!px-1.5 [&_button]:text-[13px] sm:[&_button]:!px-3 sm:[&_button]:text-sm"
     value={groupTab} onChange={switchTab}/>
   </div>
   {groupTab==="Forum"&&<section className="anim-tab mt-2" aria-label="Group forum">
    <div className="flex flex-wrap items-center gap-2">
     <div className="flex rounded-xl p-1" style={{background:"var(--input)"}} role="tablist" aria-label="Sort forum posts">
      {["Hot","Top","New","Old"].map(o=><button key={o} role="tab" aria-selected={forumSort===o}
       className="rounded-lg px-2.5 py-1.5 text-sm font-medium transition"
       style={forumSort===o?{background:"var(--raised)",color:"var(--text)"}:{color:"var(--dim)"}}
       onClick={()=>setForumSort(o)}>{o}</button>)}
     </div>
     <span className="relative block min-w-[118px] flex-1">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{color:"var(--dim)"}}><Icon n="search" size={16}/></span>
      <input className="inp !rounded-xl !pl-9" placeholder="Search posts" aria-label="Search posts"
       value={groupTabQ} onChange={e=>setGroupTabQ(e.target.value)}/></span>
    </div>
    <div className="mt-3 flex justify-end">
     {canPost
      ?<button className="ghost inline-flex items-center gap-1.5 !rounded-lg" aria-expanded={forumOpen}
        onClick={()=>setForumOpen(!forumOpen)}><Icon n="plus" size={15}/>New post</button>
      :<button className="ghost inline-flex items-center gap-1.5 !rounded-lg"
        onClick={()=>{if(!me)setAuthOpen(true);
         else if(inviteOnly)showToast(g.name+" is invite-only. Ask its leader to add you.");
         else act("joinGroup",{id:g.id});}}><Icon n="plus" size={15}/>New post</button>}
    </div>
    {forumOpen&&canPost&&<form className="panel mt-3 grid gap-2 rounded-2xl p-4" onSubmit={e=>{e.preventDefault();
      if(forumForm.title.trim()){act("groupPost",{groupId:g.id,...forumForm});
       setForumForm({category:"Discussion",title:"",body:""});setForumOpen(false);setEmojiBarFor("");}}}>
     <div className="grid gap-2 sm:grid-cols-[190px_1fr]">
      <Select className="inp" aria-label="Forum category" value={forumForm.category}
       onChange={e=>setForumForm({...forumForm,category:e.target.value})}>
       {FORUM_CATS.slice(1).map(([c])=><option key={c} value={c}>{c}</option>)}</Select>
      <input className="inp" placeholder="Post title" aria-label="Forum post title"
       value={forumForm.title} onChange={e=>setForumForm({...forumForm,title:e.target.value})} required/></div>
     <textarea className="inp" rows={4} placeholder="Write your post… :emoji: works too" aria-label="Forum post body"
      value={forumForm.body} onChange={e=>setForumForm({...forumForm,body:e.target.value})}/>
     {emojiBarFor==="forum-new"&&emojiPicker((txt:string)=>setForumForm(f=>({...f,body:f.body+txt})),g.id)}
     <div className="flex flex-wrap gap-2"><button className="btn" disabled={!forumForm.title.trim()}>Publish post</button>
      <button type="button" className="ghost flex h-10 w-10 shrink-0 items-center justify-center !p-0" aria-label="Emoji" title="Emoji"
       aria-expanded={emojiBarFor==="forum-new"}
       style={emojiBarFor==="forum-new"?{color:"var(--accent2)",borderColor:"var(--accent)"}:{}}
       onClick={()=>setEmojiBarFor(emojiBarFor==="forum-new"?"":"forum-new")}><Icon n="smile" size={19}/></button>
      <button type="button" className="ghost" onClick={()=>setForumOpen(false)}>Cancel</button></div></form>}
    <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Forum categories">
     {FORUM_CATS.map(([c,icon])=><button key={c} aria-pressed={forumCat===c}
      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium transition"
      style={forumCat===c?{background:"var(--accent)",color:"var(--on-accent)"}
       :{background:"var(--surface-alt)",color:"var(--text-soft)",border:"1px solid var(--border)"}}
      onClick={()=>setForumCat(c)}>{icon&&<Icon n={icon} size={13}/>}{c}</button>)}
    </div>
    <div className="mt-4 space-y-3">
     {forumPosts.length?forumPosts.map((x:D)=>{const u=userById(x.userId);return(
      <article key={x.id} className="panel cursor-pointer rounded-2xl p-4 transition hover:border-sky-500/50"
       onClick={()=>{setPostSort("Relevant");setPostMenuOpen(false);setForumMenuId(null);go({name:"groupPost",id:x.id,groupId:g.id});}}
       aria-label={`Open post ${x.title}`}>
       <div className="flex items-start gap-3">
        {userAvatarLink(u,38)}
        <div className="min-w-0 flex-1">
         <h3 data-no-i18n className="text-[16px] font-bold leading-snug">{x.title}</h3>
         <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]" style={{color:"var(--dim)"}}>
          {authorName(u)}
          {x.pinned===1&&<span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
           style={{background:"color-mix(in srgb,var(--accent) 20%,transparent)",color:"var(--accent-soft)"}}><Icon n="thumbtack" size={11}/>Pinned</span>}
          <span className="rounded-full px-2 py-0.5 text-[11px] font-medium" style={{background:"var(--surface-alt)"}}>{x.category}</span>
          {x.tag&&<span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
           style={{background:"color-mix(in srgb,var(--accent) 18%,transparent)",color:"var(--accent-soft)"}}><Icon n="tag" size={10}/>{x.tag}</span>}
          {!!x.closed&&<span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
           style={{background:"rgba(248,113,113,.14)",color:"var(--danger-soft)"}}><Icon n="lock" size={10}/>Closed</span>}
         </div>
         <div className="mt-1.5 flex items-center gap-3 text-[13px]" style={{color:"var(--dim)"}}>
          <span>{ago(x.createdAt)}</span>
          <span className="inline-flex items-center gap-1"><Icon n="arrowUp" size={13}/>{fmt(x.likes)}</span>
          <span className="inline-flex items-center gap-1"><Icon n="msg" size={13}/>{replyCount(x.id)}</span>
         </div>
        </div>
        {canModerate&&<span className="relative shrink-0" onClick={e=>e.stopPropagation()}>
         <button className="flex h-10 w-10 items-center justify-center rounded-lg transition hover:bg-white/5"
          aria-label={`Post actions for ${x.title}`} aria-haspopup="menu" aria-expanded={forumMenuId===x.id}
          onClick={()=>setForumMenuId(forumMenuId===x.id?null:x.id)}><Icon n="dots" size={19}/></button>
         {forumMenuId===x.id&&<span className="panel dropdown-pop absolute right-0 top-11 z-40 block w-52 max-w-[calc(100vw-2rem)] p-1.5 shadow-2xl" role="menu">
          <button className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5" role="menuitem"
           onClick={()=>{setForumMenuId(null);act("groupPostPin",{id:x.id});}}>
           <Icon n="thumbtack" size={15}/>{x.pinned?"Unpin thread":"Pin thread"}</button>
          <label className="block px-2.5 py-1.5 text-sm">Tag thread
           <Select className="inp mt-1 !py-1.5 text-sm" aria-label={`Tag for thread ${x.title}`} value={x.tag||""}
            onChange={e=>{setForumMenuId(null);act("groupPostTag",{id:x.id,tag:e.target.value});}}>
            <option value="">No tag</option>
            {["Release","Recruiting","Announcement","Spoiler","Solved","Important"].map(tag=><option key={tag} value={tag}>{tag}</option>)}
           </Select></label>
          <button className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5" role="menuitem"
           onClick={()=>{setForumMenuId(null);act("groupPostClose",{id:x.id});}}>
           <Icon n="lock" size={15}/>{x.closed?"Reopen thread":"Close thread"}</button>
          <button className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-red-300 hover:bg-white/5" role="menuitem"
           onClick={()=>{setForumMenuId(null);
            askConfirm("Delete post?","“"+x.title+"” and its comments will be deleted.",()=>act("groupPostDelete",{id:x.id}));}}>
           <Icon n="trash" size={15}/>Delete post</button>
         </span>}
        </span>}
       </div>
      </article>);})
     :<p className="panel rounded-2xl p-5 text-center text-sm" style={{color:"var(--dim)"}}>
       {q||forumCat!=="All"?"No forum posts match that. Try a different search or category.":"No forum posts yet. Start the first thread and get things going."}</p>}
    </div></section>}
   {groupTab==="Releases"&&isUploadGroup&&<section className="anim-tab mt-2" aria-label="Group releases">
    <div className="panel rounded-2xl p-4">
     <div className="flex flex-wrap items-center gap-2">
      <h2 className="text-lg font-bold">Releases</h2>
      <span className="relative block min-w-[110px] flex-1 basis-0">
       <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{color:"var(--dim)"}}><Icon n="search" size={16}/></span>
       <input className="inp !rounded-xl !pl-9" placeholder="Search releases" aria-label="Search releases"
        value={groupTabQ} onChange={e=>setGroupTabQ(e.target.value)}/></span>
     </div>
     <div className="mt-3 grid grid-cols-3 gap-2 text-center">
      {[[fmt(releases.length),"chapters released"],[fmt(releaseSeries),"series"],
        [fmt(g.points||0),"finished-read points"]].map(([n,label])=>(
       <div key={label} className="rounded-xl px-2 py-3" style={{background:"var(--surface-alt)"}}>
        <b className="block text-lg leading-none">{n}</b>
        <span className="mt-1 block text-[11px] font-medium" style={{color:"var(--dim)"}}>{label}</span>
       </div>))}
     </div>
     <p className="mt-3 text-xs leading-relaxed" style={{color:"var(--dim)"}}>
      Chapters published under {g.name}. Points grow by one every time a reader finishes a chapter.</p>
    </div>
    <div className="mt-3 space-y-2">
     {releases.filter((c:D)=>{const ser=seriesById(c.seriesId);
       return !q||((ser?.title||"")+" "+c.number+" "+c.title).toLowerCase().includes(q);})
      .slice(0,60).map((c:D)=>{const ser=seriesById(c.seriesId);const up=userById(c.uploaderId);
       // Edit/hapus rilis: leader grup ini atau uploader chapter itu saja
       // (server mengecek ulang, ini hanya menyembunyikan menunya).
       const canManageRelease=!!me&&(me.role==="admin"||c.uploaderId===me.id
        ||(myRole==="Leader"&&(c.groupId==null||c.groupId===g.id)));return(
      <div key={c.id} className="panel rounded-2xl px-3.5 py-3">
       <div className="flex items-center gap-3">
       {ser&&<button className="w-10 shrink-0" onClick={()=>openSeries(ser.id)} aria-label={`Open ${ser.title}`}><Cover s={ser} small/></button>}
       <div className="min-w-0 flex-1">
        <button className="block max-w-full text-left" onClick={()=>ser&&openChapter(ser.id,c.id)}
         aria-label={`Read ${ser?.title||"series"} chapter ${c.number}`}>
         <b className="block truncate text-sm">{ser?.title||"Series"} — Ch. {c.number}{c.title?" · "+c.title:""}</b></button>
        <span className="mt-0.5 block text-xs" style={{color:"var(--dim)"}}>
         {ago(c.createdAt)} · {c.pages} {ser?.type==="Novel"?"paragraphs":"pages"} · {fmt(c.views)} views
         {up?<>{' · uploaded by '}{userLink(up)}</>:null}</span>
       </div>
       <span data-no-i18n className="hidden shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold min-[480px]:inline-block"
        style={{background:"color-mix(in srgb,var(--accent) 20%,transparent)",color:"var(--accent-soft)"}}>{g.name}</span>
       {canManageRelease&&<span className="relative shrink-0">
        <button className="flex h-10 w-10 items-center justify-center rounded-lg transition hover:bg-white/5"
         aria-label={`Chapter actions for ${ser?.title||"series"} chapter ${c.number}`}
         aria-haspopup="menu" aria-expanded={releaseMenuId===c.id}
         onClick={()=>setReleaseMenuId(releaseMenuId===c.id?null:c.id)}><Icon n="dots" size={19}/></button>
        {releaseMenuId===c.id&&<span className="panel dropdown-pop absolute right-0 top-11 z-40 block w-48 max-w-[calc(100vw-2rem)] p-1.5 shadow-2xl" role="menu">
         <button className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5" role="menuitem"
          onClick={()=>{setReleaseMenuId(null);
           setReleaseEdit(releaseEdit?.id===c.id?null:{id:c.id});}}>
          <Icon n="pencil" size={15}/>{releaseEdit?.id===c.id?"Close editor":"Edit chapter"}</button>
         <button className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-red-300 hover:bg-white/5" role="menuitem"
          onClick={()=>{setReleaseMenuId(null);
           askConfirm("Delete chapter?","“"+(ser?.title||"Series")+"” Ch. "+c.number
            +(c.title?" · "+c.title:"")+" and its comments will be deleted. This can't be undone.",
            ()=>{if(releaseEdit?.id===c.id)setReleaseEdit(null);
             act("deleteUploadChapter",{id:c.id});});}}>
          <Icon n="trash" size={15}/>Delete chapter</button>
        </span>}
       </span>}
       </div>
       {canManageRelease&&releaseEdit?.id===c.id&&
        <ChapterEditForm key={c.id} chapter={c} isNovel={ser?.type==="Novel"}
         maxPages={chapterMaxPages} pageMaxMb={chapterPageMaxMb} maxTotalMb={chapterMaxTotalMb}
         onUploadPage={uploadChapterEditPage(c.id)}
         onUploadNovelImage={file=>uploadNovelImage(file,c.groupId||g.id,c.id)}
         onCancel={()=>setReleaseEdit(null)}
         onSave={async payload=>{
          const err=await saveChapterEdit("act",{id:c.id,intent:"keep",
           groupId:c.groupId||g.id,...payload});
          if(!err)setReleaseEdit(null);
          return err;}}/>}
      </div>);})}
     {!releases.length&&(hiddenReleases>0
      ?<div className="panel rounded-2xl p-5 text-center text-sm" style={{color:"var(--dim)"}}>
        <p>{g.name} has {hiddenReleases} release{hiddenReleases===1?"":"s"}, hidden in {safeMode?"Safe":"18+"} mode because {hiddenReleases===1?"its series is":"their series are"} tagged {safeMode?"18+":"non-18+"}.</p>
        <button className="btn-primary mt-3" onClick={()=>requestSafe(!safeMode)}>Switch to {safeMode?"18+":"Safe"} mode</button></div>
      :<p className="panel rounded-2xl p-5 text-center text-sm" style={{color:"var(--dim)"}}>
        No releases yet. When members with the Uploader role publish chapters under {g.name} from Upload, they'll appear here.</p>)}
    </div>
   </section>}
   {groupTab==="Wall"&&<section className="anim-tab mt-2" aria-label="Group wall">
    {composer({id:"group-wall",value:wallBody,set:setWallBody,placeholder:"Share your thoughts…",allowImage:true,groupId:g.id,
       onSubmit:()=>{if(!me){setAuthOpen(true);showToast("Sign in to write on the wall.");return;}
        if(!canPost){showToast(inviteOnly?g.name+" is invite-only. Ask its leader to add you.":"Join "+g.name+" to write on its wall.");return;}
        if(wallBody.trim()||commentImage){act("comment",{groupId:g.id,kind:"wall",body:wallBody.trim(),
        ...((site.commentImageAttachmentsEnabled||me?.role==="admin")&&commentImage?{imageBase64:commentImage.dataBase64,imageMimeType:commentImage.mimeType}:{})});
        setWallBody("");clearCommentImage();setEmojiBarFor("");}}})}
    {commentSortRow(wallSort,setWallSort,"Sort wall posts")}
    <div className="mt-1">
     {wallTop.length?wallTop.map((c:D)=>commentThread(c,0,{groupId:g.id,canReply:canPost}))
      :<p className="panel mt-4 rounded-2xl p-5 text-center text-sm" style={{color:"var(--dim)"}}>The wall is quiet. Leave the first message.</p>}
    </div></section>}
   {groupTab==="Chat"&&<section className="anim-tab mt-2" aria-label="Group chat">
    <div className="panel relative overflow-hidden rounded-2xl">
     <div className="flex items-center justify-end gap-1 border-b px-3 py-2" style={{borderColor:"var(--border-soft)"}}>
      <button className="flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-white/5" aria-pressed={following}
       aria-label={following?"Mute group notifications":"Get group notifications"} title="Notifications"
       style={{color:following?"var(--accent2)":"var(--dim)"}} onClick={()=>act("followGroup",{id:g.id})}><Icon n="bell" size={18}/></button>
      <button className="flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-white/5" aria-pressed={chatPinOpen}
       aria-label="Pinned post" title="Pinned post" style={{color:chatPinOpen?"var(--accent2)":"var(--dim)"}}
       onClick={()=>setChatPinOpen(!chatPinOpen)}><Icon n="thumbtack" size={18}/></button>
      <button className="flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-white/5" aria-pressed={chatSearchOpen}
       aria-label="Search chat" title="Search chat" style={{color:chatSearchOpen?"var(--accent2)":"var(--dim)"}}
       onClick={()=>{setChatSearchOpen(!chatSearchOpen);if(chatSearchOpen)setGroupTabQ("");}}><Icon n="search" size={18}/></button>
     </div>
     {chatPinOpen&&(pinnedPost
      ?<button className="flex w-full items-center gap-2 border-b px-4 py-2.5 text-left text-sm" style={{borderColor:"var(--border-soft)",background:"color-mix(in srgb,var(--accent) 10%,transparent)"}}
        onClick={()=>go({name:"groupPost",id:pinnedPost.id,groupId:g.id})}>
        <span className="text-sky-300"><Icon n="thumbtack" size={15}/></span>
        <span className="min-w-0 flex-1 truncate"><b>Pinned:</b> {pinnedPost.title}</span>
        <Icon n="chev" size={15}/></button>
      :<p className="border-b px-4 py-2.5 text-sm" style={{borderColor:"var(--border-soft)",color:"var(--dim)"}}>Nothing pinned in this group yet.</p>)}
     {chatSearchOpen&&<div className="border-b px-3 py-2" style={{borderColor:"var(--border-soft)"}}>
      <span className="relative block">
       <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{color:"var(--dim)"}}><Icon n="search" size={16}/></span>
       <input className="inp !rounded-xl !pl-9" placeholder="Search messages" aria-label="Search messages" autoFocus
        value={groupTabQ} onChange={e=>setGroupTabQ(e.target.value)}/></span></div>}
     <div ref={chatScrollRef} className="max-h-[52dvh] space-y-4 overflow-y-auto px-4 py-4"
      onScroll={e=>{const el=e.currentTarget;setChatAtBottom(el.scrollHeight-el.scrollTop-el.clientHeight<60);}}>
      {chatMsgs.length?chatMsgs.map((x:D)=>{const u=userById(x.userId);const role=memberRoleOf(x.userId)||"Guest";return(
       <div key={x.id} className="flex items-start gap-3">
        {userAvatarLink(u,38)}
        <div className="min-w-0 flex-1">
         <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {userLink(u,{className:"truncate text-sm font-bold",style:{color:`hsl(${u?.hue??212} 85% 74%)`}})}
          <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
           style={role==="Leader"?{background:"color-mix(in srgb,var(--accent) 24%,transparent)",color:"var(--accent-soft)"}
            :role==="Administrator"||role==="Uploader"?{background:"color-mix(in srgb,var(--accent) 14%,transparent)",color:"var(--accent-soft)"}
            :{background:"var(--surface-alt)",color:"var(--dim)"}}>{role}</span>
          <span className="text-xs" style={{color:"var(--dim)"}}>
           {new Date(x.createdAt).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})}</span>
         </div>
         <p data-no-i18n className="mt-0.5 whitespace-pre-wrap text-[15px] leading-relaxed">{richText(x.body,g.id)}</p>
        </div>
       </div>);})
      :<p className="py-8 text-center text-sm" style={{color:"var(--dim)"}}>
        {q?"No messages match that search.":"No messages yet. Say hello to the group and get things started."}</p>}
     </div>
     {!chatAtBottom&&<button className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full px-4 py-2 text-sm font-semibold text-white shadow-xl"
      style={{background:"var(--accent)"}}
      onClick={()=>{const el=chatScrollRef.current;if(el){el.scrollTo({top:el.scrollHeight,behavior:"smooth"});setChatAtBottom(true);}}}>
      Jump to present</button>}
    </div>
    {!me||((me.exp||0)<=site.groupChatReputationGate&&me.role!=="admin")
     ?<div className="panel mt-3 flex flex-wrap items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-center text-sm" style={{color:"var(--text-soft)"}}>
       <span>You need more than {site.groupChatReputationGate} reputation to chat here</span>
       {!me&&<button className="font-semibold text-sky-300" onClick={()=>setAuthOpen(true)}>Sign in</button>}</div>
     :canPost
      ?<div className="mt-3">
        {emojiBarFor==="group-chat"&&emojiPicker((txt:string)=>setChatBody(chatBody+txt),g.id)}
        <form className="mt-1.5 flex gap-1.5" onSubmit={e=>{e.preventDefault();
         if(chatBody.trim()){act("post",{channel:"group:"+g.id,body:chatBody.trim()});setChatBody("");setEmojiBarFor("");}}}>
         <input className="inp !rounded-xl" placeholder={`Message ${g.name}…`} aria-label="Group chat message"
          value={chatBody} onChange={e=>setChatBody(e.target.value)}/>
         <button type="button" className="ghost flex shrink-0 items-center !rounded-xl !px-2.5" aria-label="Emoji" title="Emoji"
          aria-expanded={emojiBarFor==="group-chat"}
          style={emojiBarFor==="group-chat"?{color:"var(--accent2)",borderColor:"var(--accent)"}:{}}
          onClick={()=>setEmojiBarFor(emojiBarFor==="group-chat"?"":"group-chat")}><Icon n="smile" size={18}/></button>
         <button className="btn flex shrink-0 items-center gap-1.5 !rounded-xl" disabled={!chatBody.trim()}>
          <Icon n="send" size={15}/>Send</button></form></div>
      :joinPrompt("chat with members")}
   </section>}
   {groupTab==="Members"&&<section className="anim-tab mt-2" aria-label="Group members">
    <div className="panel rounded-2xl p-4">
     <div className="flex flex-wrap items-center gap-2">
      <h2 className="text-lg font-bold">Members</h2>
      <span className="relative block min-w-[110px] flex-1 basis-0">
       <input className="inp !rounded-xl" placeholder="Find a member" aria-label="Find a member"
        value={groupTabQ} onChange={e=>setGroupTabQ(e.target.value)}/></span>
      <Select className="inp !w-auto !rounded-xl font-medium" aria-label="Filter members by role" value={memberRole}
       onChange={e=>setMemberRole(e.target.value)}>
       {["All roles","Leader","Administrator","Uploader","Member"].map(o=><option key={o} value={o}>{o==="All roles"?"Role":o}</option>)}</Select>
     </div>
    </div>
    {canModerate&&<form className="panel mt-3 rounded-2xl p-4"
      onSubmit={e=>{e.preventDefault();if(groupMemberName.trim()){
       act("groupInvite",{groupId:g.id,username:groupMemberName.trim(),role:groupInviteRole});setGroupMemberName("");}}}>
      <div className="flex flex-col gap-2 sm:flex-row">
       <label className="min-w-0 flex-1 text-sm font-medium">Invite by username
        <input className="inp mt-1 !rounded-xl" placeholder="e.g. sakura_reads" aria-label="Username to invite"
         value={groupMemberName} onChange={e=>setGroupMemberName(e.target.value)}/></label>
       <label className="text-sm font-medium">Role
        <Select className="inp mt-1 !rounded-xl" aria-label="Invite role" value={groupInviteRole}
         onChange={e=>setGroupInviteRole(e.target.value)}>
         {(isLeader?["Member","Uploader","Administrator"]:["Member","Uploader"]).map(r=><option key={r} value={r}>{r}</option>)}
        </Select></label>
       <button className="btn shrink-0 self-end" disabled={!groupMemberName.trim()}>Send invite</button>
      </div>
      <p className="mt-2 text-xs leading-relaxed" style={{color:"var(--dim)"}}>
       {isUploadGroup
        ?"Only Uploader and above can publish under "+g.name+"; Members can post and chat. "
        :""}
       Invites respect the other reader's Allow group invites setting, and they join once they accept.</p>
      {pendingInvites.length>0&&<div className="mt-3 space-y-1.5" aria-label="Pending invites">
       <h3 className="text-xs font-bold uppercase tracking-wide" style={{color:"var(--dim)"}}>Pending invites</h3>
       {pendingInvites.map((i:D)=>{const to=userById(i.toUserId);return(
        <div key={i.id} className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm" style={{borderColor:"var(--border-soft)"}}>
         <span className="min-w-0 flex-1 truncate">{userLink(to,{className:"font-bold"})}
          <span style={{color:"var(--dim)"}}> · invited as {normGroupRole(i.role)} · {ago(i.createdAt)}</span></span>
         <button className="ghost shrink-0 !py-1 text-xs" aria-label={`Cancel invite to ${dname(to)}`}
          onClick={()=>act("groupInviteRespond",{id:i.id,accept:false})}>Cancel</button>
        </div>);})}
      </div>}
     </form>}
    <div className="mt-3 space-y-3">
     {memberRows.length?memberRows.map((m:D)=>(
      <div key={m.id} className="panel flex items-center gap-3 rounded-2xl px-4 py-3.5">
       {userAvatarLink(m.user,46)}
       <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
         {userLink(m.user,{className:"truncate font-bold",style:{color:`hsl(${m.user.hue??212} 85% 74%)`},suffix:me&&m.user.id===me.id?" (you)":""})}
         {userBadges(m.user)}{repPill(m.user)}
        </span>
        <span className="mt-0.5 block text-[13px]" style={{color:"var(--dim)"}}>{normGroupRole(m.role)}
         {isUploadGroup&&normGroupRole(m.role)!=="Member"?" · can publish under this group":""}
         {(m.user.uploaderPoints||0)>0?" · "+fmt(m.user.uploaderPoints)+" uploader pts":""}</span>
       </span>
       {canModerate&&m.user.id!==g.ownerId&&(GROUP_ROLE_RANK[normGroupRole(m.role)]||0)<(GROUP_ROLE_RANK[myRole]||0)
        &&<span className="flex shrink-0 flex-wrap justify-end gap-1.5">
        <Select className="inp !w-auto !rounded-xl !py-1.5 text-sm font-medium" aria-label={`Role for ${dname(m.user)}`}
         value={normGroupRole(m.role)} onChange={e=>act("groupRole",{groupId:g.id,userId:m.user.id,role:e.target.value})}>
         {(isLeader?["Administrator","Uploader","Member"]:["Uploader","Member"]).map(r=><option key={r} value={r}>{r}</option>)}</Select>
        <button className="ghost !rounded-xl !py-1.5 text-sm text-red-300"
         aria-label={`Kick ${dname(m.user)} from ${g.name}`}
         onClick={()=>askConfirm("Kick "+dname(m.user)+"?",dname(m.user)+" will lose access to "+g.name+(isUploadGroup?", including uploading under this group.":".")+" They can only come back with a new invite.",
          ()=>act("groupRemoveMember",{groupId:g.id,userId:m.user.id}))}>Kick</button>
       </span>}
      </div>))
     :<p className="panel rounded-2xl p-5 text-center text-sm" style={{color:"var(--dim)"}}>
       {q||memberRole!=="All roles"?"No members match those filters.":"No members yet."}</p>}
    </div>
    <p className="mt-2 text-xs" style={{color:"var(--dim)"}}>Showing {memberRows.length} of {fmt(g.members)} members with a Suica account.</p>
   </section>}
  </main>;
 };
 const groupPostPage=(postId:number)=>{
  const x=data.groupPosts.find((p:D)=>p.id===postId);
  if(!x)return <main className="mx-auto max-w-[760px] px-4 pb-4"><div className="panel mt-6 px-5 py-12 text-center">
   <h1 className="text-xl font-black">Post not found</h1>
   <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>It may have been deleted by its author or a moderator.</p>
   <button className="btn mt-4" onClick={()=>go({name:"groups"})}>Browse groups</button></div></main>;
  const g=data.groups.find((gr:D)=>gr.id===x.groupId);
  const u=userById(x.userId);
  const joined=!!me&&g&&(data.groupIds.includes(g.id)||g.ownerId===me.id);
  const canPost=joined||me?.role==="admin";
  const comments=sortComments(data.comments.filter((c:D)=>c.groupPostId===x.id&&!c.parentId),postSort);
  const likedPosts=(data.prefs.likedGroupPosts||"").split(",").filter(Boolean);
  const dislikedPosts=(data.prefs.dislikedGroupPosts||"").split(",").filter(Boolean);
  const savedPosts=(data.prefs.savedGroupPosts||"").split(",").filter(Boolean);
  const liked=likedPosts.includes(String(x.id));const disliked=dislikedPosts.includes(String(x.id));
  const saved=savedPosts.includes(String(x.id));
  const canModerate=!!me&&g&&(GROUP_ROLE_RANK[myGroupRole(g)]||0)>=3;
  return <main className="mx-auto max-w-[760px] px-4 pb-4">
   <button className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-sky-300"
    onClick={()=>g?openGroup(g.id,"Forum"):go({name:"groups"})}>
    <span className="inline-flex" style={{transform:"rotate(180deg)"}}><Icon n="chev" size={16}/></span>Back</button>
   <article className="panel mt-3 rounded-2xl p-4 sm:p-5">
    <div className="flex items-start gap-3">
     {userAvatarLink(u,42)}
     <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">{authorName(u)}</div>
      {g&&<button className="mt-1 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium"
       style={{background:"var(--surface-alt)",color:"var(--text-soft)"}} onClick={()=>openGroup(g.id)}>
       <Icon n="users" size={12}/>{g.name}</button>}
     </div>
     <span className="flex shrink-0 flex-wrap justify-end gap-1.5">
      <span className="rounded-full px-2.5 py-1 text-[12px] font-bold"
       style={{background:"color-mix(in srgb,var(--accent) 20%,transparent)",color:"var(--accent-soft)"}}>{x.category}</span>
      {x.tag&&<span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-bold"
       style={{background:"color-mix(in srgb,var(--accent) 18%,transparent)",color:"var(--accent-soft)"}}><Icon n="tag" size={11}/>{x.tag}</span>}
      {!!x.closed&&<span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-bold"
       style={{background:"rgba(248,113,113,.14)",color:"var(--danger-soft)"}}><Icon n="lock" size={11}/>Closed</span>}
     </span>
    </div>
    <h1 data-no-i18n className="mt-4 text-[24px] font-extrabold leading-tight">{x.title}</h1>
    {x.body&&<p data-no-i18n className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed" style={{color:"var(--text-soft)"}}>{richText(x.body,x.groupId)}</p>}
    <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm" style={{color:"var(--dim)"}}>
     <span className="inline-flex items-center gap-1.5">
      <button aria-label="Upvote post" aria-pressed={liked} style={liked?{color:"var(--accent2)"}:{}}
       onClick={()=>act("groupPostLike",{id:x.id})}><Icon n="arrowUp" size={17}/></button>
      <b style={{color:"var(--text)"}}>{fmt(x.likes)}</b>
      <button aria-label="Downvote post" aria-pressed={disliked} style={disliked?{color:"#f87171"}:{}}
       onClick={()=>act("groupPostDislike",{id:x.id})}><Icon n="arrowDown" size={17}/></button></span>
     <span>{ago(x.createdAt)}</span>
     <span className="inline-flex items-center gap-1.5"><Icon n="eye" size={16}/>{fmt(x.views||0)}</span>
     <span className="ml-auto inline-flex items-center gap-1">
      <button className="flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-white/5"
       aria-label={saved?"Remove from saved posts":"Save post"} aria-pressed={saved} title={saved?"Saved":"Save"}
       style={saved?{color:"var(--accent2)"}:{}} onClick={()=>act("groupPostSave",{id:x.id})}><Icon n="bookmark" size={17}/></button>
      <span className="relative">
       <button className="flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-white/5"
        aria-label="Post actions" aria-expanded={postMenuOpen} onClick={()=>setPostMenuOpen(!postMenuOpen)}>
        <span className="flex gap-[3px]" aria-hidden="true">{[0,1,2].map(i=><span key={i} className="h-1 w-1 rounded-full bg-current"/>)}</span></button>
       {postMenuOpen&&<span className="panel dropdown-pop absolute right-0 top-10 z-40 block w-48 p-1.5 shadow-2xl">
        {canModerate&&<button className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5"
         onClick={()=>{setPostMenuOpen(false);act("groupPostPin",{id:x.id});}}>
         <Icon n="thumbtack" size={15}/>{x.pinned?"Unpin thread":"Pin thread"}</button>}
        {canModerate&&<label className="block px-2.5 py-1.5 text-sm">Tag thread
         <Select className="inp mt-1 !py-1.5 text-sm" aria-label="Tag this thread" value={x.tag||""}
          onChange={e=>{setPostMenuOpen(false);act("groupPostTag",{id:x.id,tag:e.target.value});}}>
          <option value="">No tag</option>
          {["Release","Recruiting","Announcement","Spoiler","Solved","Important"].map(tag=><option key={tag} value={tag}>{tag}</option>)}
         </Select></label>}
        {canModerate&&<button className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5"
         onClick={()=>{setPostMenuOpen(false);act("groupPostClose",{id:x.id});}}>
         <Icon n="lock" size={15}/>{x.closed?"Reopen thread":"Close thread"}</button>}
        {me&&x.userId!==me.id&&<button className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5"
         onClick={()=>{setPostMenuOpen(false);openReport("post",x.id,"forum post “"+x.title+"”");}}>
         <Icon n="shield" size={15}/>Report post</button>}
        {me&&(x.userId===me.id||canModerate)&&<button className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-red-300 hover:bg-white/5"
         onClick={()=>{setPostMenuOpen(false);
          askConfirm("Delete post?","“"+x.title+"” and its comments will be deleted.",
           ()=>{act("groupPostDelete",{id:x.id});if(g)openGroup(g.id,"Forum");});}}>
         <Icon n="trash" size={15}/>Delete post</button>}
        {!me&&<button className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5"
         onClick={()=>{setPostMenuOpen(false);setAuthOpen(true);}}><Icon n="user" size={15}/>Sign in</button>}
       </span>}
      </span>
     </span>
    </div>
   </article>
   <h2 className="mt-6 text-lg font-bold">Comments</h2>
   <div className="mt-3">
    {x.closed&&!canModerate
     ?<div className="panel flex items-center gap-2.5 rounded-2xl p-4 text-sm" style={{color:"var(--dim)"}}>
       <span className="text-sky-300"><Icon n="lock" size={16}/></span>
       This thread is closed by the group moderators. You can still read the replies.</div>
     :composer({id:"post-comment",value:postReply,set:setPostReply,placeholder:"Your comment here…",allowImage:true,groupId:x.groupId,
       onSubmit:()=>{if(!me){setAuthOpen(true);showToast("Sign in to comment.");return;}
        if(!canPost){showToast("Join "+(g?.name||"the group")+" to comment on this post.");return;}
        if(postReply.trim()||commentImage){act("comment",{groupPostId:x.id,kind:"forumpost",body:postReply.trim(),
        ...((site.commentImageAttachmentsEnabled||me?.role==="admin")&&commentImage?{imageBase64:commentImage.dataBase64,imageMimeType:commentImage.mimeType}:{})});
        setPostReply("");clearCommentImage();setEmojiBarFor("");}}})}
   </div>
   {commentSortRow(postSort,setPostSort,"Sort comments")}
   <div className="mt-1 pb-2">
    {comments.length?comments.map((c:D)=>commentThread(c,0,{groupId:x.groupId,postId:x.id,canReply:canPost&&(!x.closed||canModerate)}))
     :<p className="panel mt-4 rounded-2xl p-5 text-center text-sm" style={{color:"var(--dim)"}}>Quiet in here so far. Why not start the discussion?</p>}
   </div>
  </main>;
 };
 const leaderboardPage=()=>{
  if(!site.leaderboardEnabled)return <main className="mx-auto max-w-[720px] px-4 py-14 text-center">
   <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full text-sky-300" style={{background:"color-mix(in srgb,var(--accent) 16%,transparent)"}}><Icon n="trophy" size={30}/></span>
   <h1 className="mt-4 text-2xl font-black">Leaderboard is off</h1>
   <p className="mx-auto mt-2 max-w-md text-sm" style={{color:"var(--dim)"}}>The leaderboard is off for now.</p>
   <button className="btn mt-6" onClick={()=>go({name:"home"})}>Back home</button></main>;
  const factor:Record<string,number>={"This Week":0.06,"This Month":0.24,"All Time":1,"Uploaders":0.5,"Commenters":0.35};
  const ranked=[...data.users].map((u:D)=>({...u,score:lbTab==="Uploaders"?(u.uploaderPoints||0)
   :Math.round(u.exp*(factor[lbTab]||1))+(lbTab==="Commenters"?data.comments.filter((c:D)=>c.userId===u.id).length*300:0)}))
   .sort((a:D,b:D)=>b.score-a.score);
  const myRank=me?ranked.findIndex((u:D)=>u.id===me.id):-1;
  const row=(u:D,i:number,sticky=false)=>(
   <div key={u.id} className="flex items-center gap-3 rounded-xl px-3 py-2.5" style={{background:me&&u.id===me.id?"color-mix(in srgb,var(--accent) 18%,transparent)":"transparent",border:sticky?"1px solid var(--accent)":"1px solid transparent"}}>
    <span className="w-8 text-center font-black" style={{color:i===0?"#fbbf24":i===1?"var(--text-soft)":i===2?"#d97706":"var(--dim)"}}>{i+1}</span>
    {userAvatarLink(u,36)}<span className="min-w-0 flex-1">{userLink(u,{className:"block truncate font-bold",suffix:me&&u.id===me.id?" (you)":""})}
    <span className="flex items-center gap-1 text-xs" style={{color:"var(--dim)"}}>Level {level(u.exp)}{u.role==="admin"?" · Admin":""}{premiumBadge(u)}</span></span>
    <b className="shrink-0 font-mono">{fmt(u.score)} <span className="text-xs font-normal" style={{color:"var(--dim)"}}>{lbTab==="Uploaders"?"pts":"EXP"}</span></b></div>);
  return <main className="mx-auto max-w-[1170px] px-4 pb-4 sm:px-4">
   <h1 className="mt-6 flex items-center gap-2 text-2xl font-black"><span className="text-sky-400"><Icon n="trophy"/></span>Leaderboard</h1>
   <div className="mt-4 grid min-w-0 gap-4 md:grid-cols-[200px_minmax(0,1fr)]">
    <nav className="mobile-sticky-nav panel flex gap-1 overflow-x-auto p-2 no-scrollbar md:flex-col" aria-label="Leaderboard categories">
     {Object.keys(factor).map(t=><button key={t} className="nav-btn whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium" style={lbTab===t?{background:"var(--accent)",color:"var(--on-accent)"}:{color:"var(--dim)"}} onClick={()=>setLbTab(t)}>{t}</button>)}
    </nav>
    <div className="panel min-w-0 p-2">{ranked.map((u:D,i:number)=>row(u,i))}
     {me&&myRank>=0&&<div className="sticky bottom-3 mt-2 rounded-xl" style={{background:"var(--surface-alt)"}}>{row(ranked[myRank],myRank,true)}</div>}
     {!me&&<p className="p-3 text-sm" style={{color:"var(--dim)"}}>Sign in to see your own rank pinned here. <button className="text-sky-300 underline" onClick={()=>setAuthOpen(true)}>Sign in</button></p>}
    </div></div></main>;
 };

 // ---------- Series detail ----------
 const commentBlock=(c:D,showSeries=false)=>{const u=userById(c.userId);const replies=data.comments.filter((x:D)=>x.parentId===c.id);return(
  <div key={c.id} className="panel p-3">
   <div className="flex items-center gap-2">{userAvatarLink(u,32)}
    <span className="min-w-0 flex-1">{userLink(u,{className:"text-sm font-bold"})}{premiumBadge(u)}{u?.role==="admin"&&<span className="ml-1 rounded bg-red-500/20 px-1 text-[10px] font-bold text-red-300">ADMIN</span>}
    <span className="block text-xs" style={{color:"var(--dim)"}}>{ago(c.createdAt)}{showSeries&&c.seriesId?" · "+(seriesById(c.seriesId)?.title||""):""}{showSeries&&c.chapterId?" · Chapter "+(data.chapters.find((x:D)=>x.id===c.chapterId)?.number??""):""}{c.kind==="review"?" · Review":""}</span></span></div>
   {c.body&&<p className="mt-2 whitespace-pre-wrap text-sm">{/^¶\d+ /.test(c.body)?<><span className="mr-1.5 rounded bg-sky-500/20 px-1.5 py-0.5 text-[11px] font-bold text-sky-200">{c.body.split(" ")[0]}</span>{richText(c.body.replace(/^¶\d+ /,""),c.groupId||undefined)}</>:richText(c.body,c.groupId||undefined)}</p>}
   {c.imageUrl&&<img src={c.imageUrl} alt={`Image attached to ${dname(u)}'s comment`} loading="lazy"
     className="mt-2.5 block max-h-[420px] w-auto max-w-full rounded-xl border object-contain" style={{borderColor:"var(--border)"}}/>}
   <div className="mt-2 flex gap-3 text-xs" style={{color:"var(--dim)"}}>
    <button className="hover:text-sky-300" onClick={()=>act("likeComment",{id:c.id})}>♥ {c.likes}</button>
    <button className="hover:text-sky-300" aria-pressed={(data.prefs.savedComments||"").split(",").includes(String(c.id))}
     onClick={()=>{const cur=(data.prefs.savedComments||"").split(",").filter(Boolean);const has=cur.includes(String(c.id));
      act("pref",{key:"savedComments",value:(has?cur.filter((x:string)=>x!==String(c.id)):[...cur,String(c.id)]).join(",")});}}>
     {(data.prefs.savedComments||"").split(",").includes(String(c.id))?"Saved":"Save"}</button>
    <button className="hover:text-sky-300" onClick={()=>{if(!me){setAuthOpen(true);return;}setReplyTo(c.id);}}>Reply</button>
    {me&&c.userId!==me.id&&<button className="hover:text-red-300" onClick={()=>openReport("comment",c.id,"comment by "+dname(u))}>Report</button>}
    {me&&(c.userId===me.id||me.role==="admin")&&<button className="text-red-300" onClick={()=>act("deleteComment",{id:c.id})}>Delete</button>}
   </div>
   {replies.map((r:D)=>{const ru=userById(r.userId);return <div key={r.id} className="ml-8 mt-3 border-l pl-3" style={{borderColor:"var(--border)"}}>
     <div className="flex items-center gap-2">{userAvatarLink(ru,24)}{userLink(ru,{className:"text-sm font-bold"})}<span className="text-xs" style={{color:"var(--dim)"}}>{ago(r.createdAt)}</span></div>
     {r.body&&<p data-no-i18n className="mt-1 whitespace-pre-wrap text-sm">{richText(r.body,r.groupId||c.groupId||undefined)}</p>}
     {r.imageUrl&&<img src={r.imageUrl} alt={`Image attached to ${dname(ru)}'s reply`} loading="lazy"
       className="mt-2 block max-h-[300px] w-auto max-w-full rounded-xl border object-contain" style={{borderColor:"var(--border)"}}/>}</div>;})}
  </div>);};
 const commentForm=(seriesId:number|null,chapterId:number|null,kind="comment",listId:number|null=null)=>(
  !site.commentsOpen&&me?.role!=="admin"
   ?<div className="panel flex items-center gap-2.5 p-3.5 text-sm" style={{color:"var(--dim)"}}><span className="text-sky-300"><Icon n="lock" size={16}/></span>Comments are off for now.</div>
  :me?<form className="panel p-3" onSubmit={e=>{e.preventDefault();
    if(commentBody.trim()||commentImage){act("comment",{seriesId,chapterId,listId,parentId:replyTo,kind,body:commentBody.trim(),
     ...((site.commentImageAttachmentsEnabled||me?.role==="admin")&&commentImage?{imageBase64:commentImage.dataBase64,imageMimeType:commentImage.mimeType}:{})});
     setCommentBody("");setReplyTo(null);clearCommentImage();setEmojiBarFor("");}}}>
   {replyTo&&<div className="mb-2 text-xs text-sky-300">Replying to a comment <button type="button" className="underline" onClick={()=>setReplyTo(null)}>cancel</button></div>}
   <label className="sr-only" htmlFor={`cb-${kind}-${seriesId}-${chapterId}-${listId}`}>{kind==="review"?"Write a review":"Write a comment"}</label>
   <textarea id={`cb-${kind}-${seriesId}-${chapterId}-${listId}`} className="inp" rows={3} maxLength={site.commentMaxLength||2000} placeholder={kind==="review"?"Share your review…":kind==="listcomment"?"What do you think of this list?":"Your comment here…"} value={commentBody} onChange={e=>setCommentBody(e.target.value)}/>
   {(site.commentImageAttachmentsEnabled||me?.role==="admin")&&commentImage&&<div className="relative mt-2.5 w-fit max-w-full">
     <img src={commentImage.url} alt={`Attached image ${commentImage.name}`} className="block max-h-52 w-auto max-w-full rounded-xl border object-contain" style={{borderColor:"var(--border)"}}/>
     <button type="button" className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full text-white shadow-lg transition-transform active:scale-90"
      style={{background:"rgba(0,0,0,.72)"}} aria-label="Remove attached image" onClick={clearCommentImage}><Icon n="x" size={15}/></button>
     <span className="mt-1 block max-w-full truncate text-xs" style={{color:"var(--dim)"}}>{commentImage.name}</span></div>}
   {commentImageError&&<p className="mt-2 text-sm text-red-300" role="alert">{commentImageError}</p>}
   {emojiBarFor==="comment-form"&&emojiPicker((txt:string)=>setCommentBody(commentBody+txt))}
   {(site.commentImageAttachmentsEnabled||me?.role==="admin")&&<input ref={commentImageRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only"
    aria-label="Attach an image to your comment" onChange={e=>{pickCommentImage(e.target.files?.[0]);e.target.value="";}}/>}
   <div className="mt-2 flex items-center gap-2">
    {/* Tombol gambar/emoji hanya ikon (40x40), label teksnya di
        aria-label + title supaya tetap jelas untuk pembaca layar. */}
    {(site.commentImageAttachmentsEnabled||me?.role==="admin")
     ?<button type="button" className="ghost flex h-10 w-10 shrink-0 items-center justify-center !p-0" disabled={commentImageBusy}
       onClick={()=>commentImageRef.current?.click()}
       aria-label={commentImageBusy?"Preparing image":commentImage?"Replace image":"Add image"}
       title={commentImageBusy?"Preparing…":commentImage?"Replace image":"Add image"}>
       {commentImageBusy?<span className="spinner" style={{width:16,height:16,borderWidth:2}}/>:<Icon n="image" size={19}/>}</button>
     :<span className="text-xs" style={{color:"var(--dim)"}}>Image attachments are off for now.</span>}
    <button type="button" className="ghost flex h-10 w-10 shrink-0 items-center justify-center !p-0" aria-label="Emoji" title="Emoji"
     aria-expanded={emojiBarFor==="comment-form"}
     style={emojiBarFor==="comment-form"?{color:"var(--accent2)",borderColor:"var(--accent)"}:{}}
     onClick={()=>setEmojiBarFor(emojiBarFor==="comment-form"?"":"comment-form")}><Icon n="smile" size={19}/></button>
    <span className="flex-1"/>
    <button className="btn" disabled={(!commentBody.trim()&&!((site.commentImageAttachmentsEnabled||me?.role==="admin")&&commentImage))||commentImageBusy}>Post {kind==="review"?"review":"comment"}</button></div></form>
  :needLogin(kind==="review"?"write a review":"comment"));

 const seriesPage=(id:number)=>{
  const s=seriesById(id); if(!s)return notFoundPage("series");
  const chs=chaptersOf(id); const bm=bookmarkOf(id); const myRating=ratingOf(id);
  const uploader=userById(s.uploaderId);
  const seriesGroup=data.groups.find((g:D)=>g.id===s.groupId);
  const uploaderName=seriesGroup?.name||(uploader?dname(uploader):"Suica team");
  // Label sumber metadata seri: katalog eksternal asal kandidat
  // (MangaDex/Naver/Open Library), atau Manual bila ditambah sendiri.
  const sourceLabel=String(s.externalSource||"").trim()||"Manual";
  const chapterGroupName=(c:D)=>sourceOf(c).label;
  const seriesSources=sourcesOf(id);
  const chapterUploaders:string[]=seriesSources.map((src:D)=>src.label);
  const canManage=!!me&&(me.role==="admin"
   ||(canUploadNow()&&(s.uploaderId===me.id||myUploadGroups().some((g:D)=>g.id===s.groupId))));
  const readSet=new Set<number>([...readChapters,
   ...data.history.filter((h:D)=>h.seriesId===id).map((h:D)=>h.chapterId)]);
  const readCount=chs.filter((c:D)=>readSet.has(c.id)).length;
  const allRead=chs.length>0&&readCount===chs.length;
  const saveReadChapters=(next:number[])=>{setReadChapters(next);
   localStorage.setItem("suica-read-chapters",JSON.stringify(next));};
  const toggleReadChapter=(cid:number)=>saveReadChapters(
   readChapters.includes(cid)?readChapters.filter(x=>x!==cid):[...readChapters,cid]);
  const toggleAllRead=()=>{const ids=chs.map((c:D)=>c.id);
   saveReadChapters(allRead?readChapters.filter(x=>!ids.includes(x))
    :[...new Set([...readChapters,...ids])]);
   showToast(allRead?"Chapters marked as unread.":"All chapters marked as read.");};
  const genres=String(s.genres||"").split(",").map((g:string)=>g.trim()).filter(Boolean);
  const tags=String(s.tags||"").split(",").map((t:string)=>t.trim()).filter(Boolean);
  const altNames=String(s.altTitles||"").split(",").map((t:string)=>t.trim()).filter(Boolean);
  const totalPages=chs.reduce((a:number,c:D)=>a+(c.pages||0),0);
  const readMins=Math.round(totalPages*(s.type==="Novel"?1.6:0.75));
  const readTime=readMins>=60?`~${Math.floor(readMins/60)}h ${readMins%60}m read time`
   :`~${Math.max(1,readMins)}m read time`;
  const contHist=data.history.find((h:D)=>h.seriesId===id);
  const contChapter=contHist?chs.find((c:D)=>c.id===contHist.chapterId):undefined;
  const startChapter=contChapter||chs[0];
  const reviews=data.comments.filter((c:D)=>c.seriesId===id&&!c.chapterId&&c.kind==="review"&&!c.parentId);
  const comments=data.comments.filter((c:D)=>c.seriesId===id&&!c.chapterId&&c.kind==="comment"&&!c.parentId);
  const sortedComments=[...comments].sort((a:D,b:D)=>commentSort==="Newest"
   ?new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()
   :commentSort==="Oldest"?new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime()
   :b.likes-a.likes);
  const topReviews=[...reviews].sort((a:D,b:D)=>b.likes-a.likes).slice(0,3);
  const chars=data.characters.filter((c:D)=>c.seriesId===id);
  const seriesMoments=data.allMoments.filter((m:D)=>m.seriesId===id);
  const posterCounts=new Map<number,number>();
  [...comments,...reviews,...seriesMoments].forEach((x:D)=>
   posterCounts.set(x.userId,(posterCounts.get(x.userId)||0)+1));
  const topPosters=[...posterCounts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5)
   .map(([uid,n])=>({u:userById(uid),n})).filter(x=>x.u);
  const relations=allSeries.filter((x:D)=>x.id!==id
   &&((s.author&&x.author===s.author)||(s.artist&&x.artist===s.artist))).slice(0,4);
  const similar=allSeries.filter((x:D)=>x.id!==id)
   .map((x:D)=>({x,score:String(x.genres).split(",").filter(g=>genres.includes(g.trim())).length}))
   .filter(o=>o.score>0).sort((a,b)=>b.score-a.score||b.x.rating-a.x.rating)
   .slice(0,12).map(o=>o.x);
  const featuredIn=data.lists.filter((l:D)=>
   data.listItems.some((i:D)=>i.listId===l.id&&i.seriesId===id)).slice(0,4);
  // ----- chapters: search + Overview/All/Read/Unread + uploader filter + sort,
  // grouped by chapter number like the reference (CH. n card, one row per upload)
  const chQuery=chQ.trim().toLowerCase();
  let chRows=chs.filter((c:D)=>!chQuery
   ||(String(c.number)+" "+c.title+" "+chapterGroupName(c)).toLowerCase().includes(chQuery));
  if(chFilter==="Read")chRows=chRows.filter((c:D)=>readSet.has(c.id));
  if(chFilter==="Unread")chRows=chRows.filter((c:D)=>!readSet.has(c.id));
  if(chUploader==="Liked")chRows=chRows.filter((c:D)=>data.likedChapterIds.includes(c.id));
  else if(chUploader!=="All")chRows=chRows.filter((c:D)=>chapterGroupName(c)===chUploader);
  const groupsMap=new Map<number,D[]>();
  chRows.forEach((c:D)=>{const arr=groupsMap.get(c.number)||[];arr.push(c);groupsMap.set(c.number,arr);});
  const chGroups=[...groupsMap.entries()].sort((a,b)=>chSortAsc?a[0]-b[0]:b[0]-a[0]);
  const overviewLimit=8;
  const shownGroups=chFilter==="Overview"&&!chQuery?chGroups.slice(0,overviewLimit):chGroups;
  const scrollToDiscussion=(tab:string)=>{setSeriesTab(tab);setSeriesSection("Comments");
   window.setTimeout(()=>document.getElementById(viewportW<768?"series-mobile-comments":"series-discussion")
    ?.scrollIntoView({behavior:viewportW<768?"auto":"smooth",block:"start"}),60);};
  const scrollToSeriesSection=(name:string)=>{
   setSeriesSection(name);
   if(name==="Comments")setSeriesTab("Comments");
   window.setTimeout(()=>document.getElementById("series-mobile-"+name.toLowerCase())
    ?.scrollIntoView({behavior:"auto",block:"start"}),30);};
  const goUploadChapter=()=>{if(!me){setAuthOpen(true);showToast("Sign in to upload chapters.");return;}
   if(!canUploadNow()){go({name:"upload"});return;}
   openChapterUpload(id);};
  const goEditVolumes=()=>{if(me?.role==="admin"){setChapterSeriesId(id);setAdminTab("Chapters");go({name:"admin"});}
   else go({name:"upload"});};
  const coverArt=(
   <div className="relative w-full overflow-hidden rounded-xl" style={{aspectRatio:"2/3",
     background:coverSrc(s)?"var(--surface-alt)"
      :`linear-gradient(160deg,hsl(${s.hue} 65% 42%),hsl(${(s.hue+70)%360} 70% 18%) 70%)`}}
    role="img" aria-label={`Cover of ${s.title}`}>
    {coverSrc(s)
     ?<img src={coverSrc(s)} alt="" decoding="async" className="absolute inset-0 h-full w-full object-cover"/>
     :<><div className="absolute rounded-full opacity-30" aria-hidden="true"
        style={{width:"85%",height:"55%",right:"-30%",top:"-12%",
         background:`radial-gradient(circle,hsl(${(s.hue+40)%360} 90% 75%),transparent 70%)`}}/>
       <div className="absolute inset-x-0 bottom-0 p-3" aria-hidden="true"
        style={{background:"linear-gradient(transparent,rgba(0,0,0,.82))"}}>
        <div className="text-sm font-bold leading-tight text-white line-clamp-3 break-words">{s.title}</div>
        <div className="mt-0.5 truncate text-[11px] text-white/70">{s.author}</div></div></>}
    {s.adult===1&&<span className="absolute right-1.5 top-1.5 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">18+</span>}
    {s.approved===0&&<span className="absolute bottom-1.5 left-1.5 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-black">Pending approval</span>}
   </div>);
  const mobileCover=(
   <div className="relative w-[112px] shrink-0 min-[400px]:w-[120px]" aria-label={`Cover of ${s.title}`}>
    <Cover s={s} small/>
    <span className="absolute right-1.5 top-1.5 rounded-full px-1.5 py-0.5 text-xs font-semibold text-white"
     style={{background:"rgba(0,0,0,.62)",backdropFilter:"blur(4px)"}}>1/1</span>
    {s.approved===0&&<span className="absolute bottom-1.5 left-1.5 rounded bg-amber-500 px-1.5 py-0.5 text-xs font-bold text-black">Pending</span>}
   </div>);
  const statusSelect=(selectId:string,emptyLabel="Add to library",floating=false)=>(
   <Select id={selectId}
    className={floating?"inp !px-3.5 text-base font-medium":"inp !px-3.5 text-base font-semibold"}
    aria-label="Reading status"
    style={floating
     ?{background:"color-mix(in srgb,var(--accent-deep) 52%,var(--surface))",
       borderColor:"color-mix(in srgb,var(--accent2) 65%,transparent)",color:"var(--on-accent)"}
     :{background:"color-mix(in srgb,var(--accent) 24%,var(--input))",
       borderColor:"color-mix(in srgb,var(--accent) 55%,transparent)"}}
    value={bm?.status||""} onChange={e=>act("bookmark",{seriesId:id,status:e.target.value})}>
    <option value="">{emptyLabel}</option>
    {READ_STATUSES.map(x=><option key={x}>{x}</option>)}
   </Select>);
  const ratingStars=(
   <div className="flex flex-wrap items-center gap-0.5" role="radiogroup" aria-label="Rate this series from 0 to 10">
    {[1,2,3,4,5,6,7,8,9,10].map(n=>(
     <button key={n} role="radio" aria-checked={myRating===n}
      aria-label={`Rate ${n} out of 10`} className="flex h-9 w-7 min-w-0 shrink-0 items-center justify-center px-0 text-xl leading-none transition-transform hover:scale-125"
      style={{color:myRating&&n<=myRating?"#fbbf24":"var(--muted)"}}
      onClick={()=>act("rate",{seriesId:id,score:n})}>★</button>))}
    {myRating
     ?<span className="ml-1.5 text-xs" style={{color:"var(--dim)"}}>You rated {myRating}/10</span>
     :<span className="ml-1.5 text-xs" style={{color:"var(--dim)"}}>Tap a star</span>}
   </div>);
  const sideBtn=(label:string,icon:string,onClick:()=>void,extra?:ReactNode,active=false)=>(
   <button key={label} className="ghost flex w-full items-center gap-1.5 !px-2.5 py-2.5 text-left text-xs font-medium leading-tight md:gap-2 md:!px-3.5 md:text-sm"
    style={active?{borderColor:"var(--accent)",color:"var(--accent-soft)"}:undefined}
    aria-label={label} onClick={onClick}>
    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{label}</span>{extra}
    <span className="hidden shrink-0 md:inline-flex" style={{color:"var(--dim)"}}><Icon n={icon} size={16}/></span>
   </button>);
  const posterAvatars=topPosters.length?(
   <span className="flex shrink-0 -space-x-2" aria-hidden="true">
    {topPosters.map(({u}:D,i:number)=><span key={u.id} className={`rounded-full ring-2 ${i>=3?"hidden md:block":""}`} style={{["--tw-ring-color" as string]:"var(--surface)"}}>
     <Avatar u={u} size={24}/></span>)}
   </span>):undefined;
  const discussionTabs:[string,string,number][]=[
   ["Comments","msg",comments.length],["Reviews","star",reviews.length],
   ["Moments","crop",seriesMoments.length],
   ["Uploaders","upload",chapterUploaders.length||1]];
  const chapterSection=(<section id="series-mobile-chapters" className="series-mobile-section">
      {/* ---- chapters ---- */}
      <h2 className="mb-3 mt-8 text-[22px] font-bold tracking-tight">Chapters</h2>
      <div className="flex flex-wrap items-center gap-2">
       <button className="ghost shrink-0 !p-2.5" aria-label="Search chapters" aria-expanded={chSearchOpen}
        style={chSearchOpen||chQ?{borderColor:"var(--accent)",color:"var(--accent-soft)"}:undefined}
        onClick={()=>{setChSearchOpen(!chSearchOpen);if(chSearchOpen)setChQ("");}}>
        <Icon n="search" size={17}/></button>
       <div className="flex min-w-0 flex-1 items-center gap-0.5 rounded-xl p-1 md:flex-none"
        style={{background:"var(--input)"}} role="tablist" aria-label="Chapter filter">
        {["Overview","All","Read","Unread"].map(t=>(
         <button key={t} role="tab" aria-selected={chFilter===t}
          className="min-w-0 flex-1 whitespace-nowrap rounded-lg px-1.5 py-2 text-[13px] font-medium transition-colors min-[400px]:px-2.5 sm:text-sm md:flex-none md:px-3.5"
          style={chFilter===t
           ?{background:"linear-gradient(135deg,var(--accent-deep),var(--accent2))",color:"var(--on-accent)"}
           :{color:"var(--dim)"}}
          onClick={()=>setChFilter(t)}>{t}</button>))}
       </div>
      </div>
      {chSearchOpen&&<div className="anim-fade relative mt-2">
       <input autoFocus className="inp pr-10" placeholder="Search chapters by number or title…"
        aria-label="Search chapters" value={chQ} onChange={e=>setChQ(e.target.value)}/>
       {chQ&&<button className="absolute right-2 top-1/2 -translate-y-1/2 !p-1.5" aria-label="Clear chapter search"
        onClick={()=>setChQ("")}><Icon n="x" size={15}/></button>}
      </div>}
      <div className="mt-2 flex items-center gap-2">
       <div className="w-40 max-w-[46vw] shrink-0 md:w-44">
        <Select className="inp !py-2 text-sm" aria-label="Filter chapters by source"
         value={chUploader} onChange={e=>setChUploader(e.target.value)}>
         <option value="All">All sources</option>
         {chapterUploaders.map((name:string)=><option key={name} value={name}>{name}</option>)}
         <option value="Liked">Liked chapters</option>
        </Select>
       </div>
       <div className="flex shrink-0 items-center gap-0.5 rounded-xl p-1"
        style={{background:"var(--input)"}} role="group" aria-label="Chapter order">
        <button className="rounded-lg px-2.5 py-1.5 text-sm font-bold" aria-label="Oldest chapters first"
         aria-pressed={chSortAsc}
         style={chSortAsc?{background:"var(--surface-deep)",color:"var(--text)"}:{color:"var(--dim)"}}
         onClick={()=>setChSortAsc(true)}>↑</button>
        <button className="rounded-lg px-2.5 py-1.5 text-sm font-bold" aria-label="Newest chapters first"
         aria-pressed={!chSortAsc}
         style={!chSortAsc?{background:"var(--surface-deep)",color:"var(--text)"}:{color:"var(--dim)"}}
         onClick={()=>setChSortAsc(false)}>↓</button>
       </div>
       <span className="ml-auto whitespace-nowrap text-xs" style={{color:"var(--dim)"}}>
        {readCount}/{chs.length} read</span>
      </div>
      <div className="mt-3 space-y-2.5">
       {shownGroups.length?shownGroups.map(([num,rows]:D)=>(
        <div key={num} className="w-full rounded-xl px-3.5 py-1.5 sm:px-4 sm:py-2.5" style={{background:"var(--surface)"}}>
         <div className="hidden pb-1 pt-0.5 text-xs font-bold uppercase tracking-[0.1em] sm:block"
          style={{color:"var(--dim)"}}>CH. {num}</div>
         {rows.map((c:D)=>{const isRead=readSet.has(c.id);
          const src=sourceOf(c);
          const liked=data.likedChapterIds.includes(c.id);return(
          <div key={c.id} className="group flex min-h-[54px] items-center gap-2.5 py-1 sm:min-h-[52px]">
           <button className="flex min-h-[54px] min-w-0 flex-1 flex-col justify-center text-left sm:min-h-[52px]" onClick={()=>openChapter(id,c.id)}
            aria-label={`Read chapter ${c.number}${c.title?": "+c.title:""}`}>
            <span className="flex min-w-0 items-center gap-1.5 text-[15px]">
             <span className="shrink-0 font-medium" style={{color:isRead?"var(--dim)":"var(--text)"}}>
              Chapter {c.number}</span>
             <span className="shrink-0" style={{color:"var(--faint)"}}>|</span>
             {/* Sumber chapter: nama grup/credit/uploader teks biasa
                 tanpa badge (terpotong di mobile bila panjang);
                 hanya Official yang memakai badge. */}
             {c.earlyAccess&&<span className="shrink-0 rounded border border-sky-400/50 bg-sky-500/15 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-sky-200">Early · Premium{c.scheduledAt&&<span className="hidden sm:inline"> · {new Date(c.scheduledAt).toLocaleDateString()}</span>}</span>}
             {src.type==="official"
              ?<span className="shrink-0 rounded px-1.5 py-px text-[10px] font-bold uppercase tracking-wide"
                style={{background:"color-mix(in srgb,var(--accent) 18%,transparent)",color:"var(--accent-soft)"}}>
                Official</span>
              :<span className={`min-w-0 max-w-[36vw] truncate text-sm sm:max-w-[240px] ${c.earlyAccess?"hidden sm:block":""}`}
                title={src.label} style={{color:"var(--dim)"}}>{src.label}</span>}
            </span>
            <span className="block truncate text-xs" style={{color:"var(--faint)"}}>
             {c.title?c.title+" · ":""}{c.edition&&c.edition!=="Standard"?c.edition+" · ":""}{c.volume!=null?"Vol. "+c.volume+" · ":""}{c.pages} {s.type==="Novel"?"paragraphs":"pages"} · {fmt(c.views)} views{isRead?" · Read":""}</span>
           </button>
           <span className={`shrink-0 text-xs ${c.earlyAccess?"hidden sm:block":""}`} style={{color:"var(--dim)"}}>{ago(c.createdAt)}</span>
           <button className="shrink-0 !p-1.5" aria-label={offlineChapters.some((x:D)=>x.chapterId===c.id)?`Chapter ${c.number} downloaded for offline reading`:`Download chapter ${c.number} for offline reading (Premium)`}
            aria-pressed={offlineChapters.some((x:D)=>x.chapterId===c.id)} disabled={offlineBusy===c.id}
            style={{color:offlineChapters.some((x:D)=>x.chapterId===c.id)?"#38bdf8":"var(--dim)"}}
            onClick={()=>void downloadOffline(c.id)}><Icon n="download" size={16}/></button>
           <button className="hover-reveal hidden shrink-0 !p-1.5 sm:block" aria-label={`Like chapter ${c.number}`}
            aria-pressed={liked} style={liked?{color:"#f472b6"}:{color:"var(--dim)"}}
            onClick={()=>act("likeChapter",{id:c.id})}><Icon n="heart" size={16}/></button>
           <Checkbox className="!h-6 !w-6 shrink-0" checked={isRead} aria-label={`Mark chapter ${c.number} as ${isRead?"unread":"read"}`}
            onChange={()=>toggleReadChapter(c.id)}/>
          </div>);})}
        </div>))
       :<div className="panel p-6 text-center text-sm" style={{color:"var(--dim)"}}>
         {chs.length===0?"No chapters yet — upload the first one and get this series going."
          :chFilter==="Read"?"You haven't marked any chapters as read yet."
          :chFilter==="Unread"?"Every chapter is read. Nice work."
          :"No chapters match your search."}
         {chs.length===0&&<div><button className="btn mt-3" onClick={goUploadChapter}>Upload chapter</button></div>}
        </div>}
      </div>
      {chFilter==="Overview"&&!chQuery&&chGroups.length>overviewLimit&&(
       <button className="ghost mt-3 w-full py-2.5 text-sm font-semibold"
        onClick={()=>setChFilter("All")}>
        Show all chapters ({chs.length})</button>)}
  </section>);
  const reviewsSection=(<>
      {/* ---- top reviews ---- */}
      <h2 className="mb-3 mt-9 text-[22px] font-bold tracking-tight">Top Reviews</h2>
      {topReviews.length?<>
       <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {topReviews.map((r:D,i:number)=>{const u=userById(r.userId);return(
         <article key={r.id} className={`panel cursor-pointer p-4 text-left trans-soft hover:-translate-y-0.5 ${i>0?"hidden sm:block":""}`}
          onClick={()=>scrollToDiscussion("Reviews")}
          aria-label={`Review by ${dname(u)}: ${String(r.body).slice(0,60)}`}>
          <span className="flex items-baseline gap-2">
           <b className="text-sky-300">♥ {r.likes}</b>
           <b className="min-w-0 flex-1 truncate">{String(r.body).split(".")[0]||"Review"}</b></span>
          <span className="mt-1.5 block text-sm leading-relaxed line-clamp-3" style={{color:"var(--dim)"}}>{r.body}</span>
          {r.imageUrl&&<img src={r.imageUrl} alt="" loading="lazy"
           className="mt-2 block max-h-36 w-auto max-w-full rounded-lg object-contain"/>}
          <span className="mt-3 flex items-center gap-2 text-xs" style={{color:"var(--dim)"}}>
           {userAvatarLink(u,22)}{userLink(u,{className:"font-bold",style:{color:"var(--text-soft)"}})}
           <span>{ago(r.createdAt)}</span></span>
         </article>);})}
       </div>
       <div className="mt-2.5 text-right">
        <button className="ghost inline-flex items-center gap-1 !py-1.5 text-sm"
         onClick={()=>scrollToDiscussion("Reviews")}>See all<Icon n="chev" size={14}/></button>
       </div></>
      :<div className="panel flex flex-wrap items-center gap-3 p-4 text-sm" style={{color:"var(--dim)"}}>
        <span className="min-w-0 flex-1">No reviews yet. Be the first to tell other readers what you think.</span>
        <button className="btn !py-2 text-sm" onClick={()=>scrollToDiscussion("Reviews")}>Write a review</button>
       </div>}
  </>);
  const similarSection=(<>
      {/* ---- relations / similar / featured ---- */}
      {relations.length>0&&<>
       <h2 className="mb-3 mt-9 text-[22px] font-bold tracking-tight">Relations</h2>
       <div className="grid grid-cols-3 gap-3 md:grid-cols-4">
        {relations.map((x:D)=>(
         <div key={x.id} className="group min-w-0">
          <button className="relative block w-full text-left" onClick={()=>openSeries(x.id)}
           aria-label={`Open ${x.title}`}>
           <Cover s={x} small/>
           <span className="absolute bottom-1.5 left-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
            style={{background:"var(--accent-deep)"}}>
            {x.author===s.author?"Same author":"Same artist"}</span>
          </button>
          <button className="mt-1.5 block w-full text-left text-sm font-medium leading-snug line-clamp-2 hover:text-sky-300"
           onClick={()=>openSeries(x.id)}>{x.title}</button>
         </div>))}
       </div></>}
      {similar.length>0&&<>
       <h2 className="mb-3 mt-9 text-[22px] font-bold tracking-tight">Similar {s.type}</h2>
       {viewportW<768
        ?<div className="grid grid-cols-3 gap-x-3 gap-y-5">
          {similar.slice(0,9).map((x:D,i:number)=><SeriesCard key={x.id} s={x} idx={i}/>)}
         </div>
        :rail(similar)}</>}
      {featuredIn.length>0&&<>
       <h2 className="mb-3 mt-9 text-[22px] font-bold tracking-tight">Featured in</h2>
       <div className="grid gap-3 sm:grid-cols-2">
        {featuredIn.map((l:D,i:number)=>listCard(l,i))}
       </div></>}
  </>);
  // Karakter seri: nama + gambar upload (atau potret dummy/inisial).
  // Tanpa karakter section ini tidak dirender sama sekali.
  const charactersSection=chars.length>0&&(<section aria-label="Characters">
      <h2 className="mb-3 mt-8 text-[22px] font-bold tracking-tight">Characters</h2>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
       {chars.map((c:D)=>{const fav=data.favCharIds.includes(c.id);
        const art=charPortrait(c,s.title);return(
        <div key={c.id} className="min-w-0">
         <div className="relative flex w-full items-center justify-center overflow-hidden rounded-xl"
          style={{aspectRatio:"3/4",
           background:`linear-gradient(165deg,hsl(${c.hue} 62% 44%),hsl(${(c.hue+70)%360} 68% 18%) 72%)`}}
          role="img" aria-label={c.name}>
          {art
           ?<img src={art} alt="" loading="lazy" decoding="async"
             className="absolute inset-0 h-full w-full object-cover"
             style={{objectPosition:"50% 18%"}}/>
           :<><span className="absolute rounded-full opacity-30" aria-hidden="true"
             style={{width:"90%",height:"55%",right:"-30%",top:"-12%",
              background:`radial-gradient(circle,hsl(${(c.hue+40)%360} 90% 78%),transparent 70%)`}}/>
            <span className="relative text-3xl font-black tracking-wide text-white drop-shadow">
             {initials(c.name)}</span></>}
          <button className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full text-white shadow transition-transform active:scale-90"
           style={{background:"rgba(0,0,0,.55)",color:fav?"#f472b6":"#fff"}}
           aria-label={`Favorite ${c.name}`} aria-pressed={fav}
           onClick={()=>act("favChar",{id:c.id})}><Icon n="heart" size={15}/></button>
         </div>
         <b className="mt-1.5 block truncate text-sm">{c.name}</b>
         <span className="text-xs" style={{color:"var(--dim)"}}>{c.role}</span>
        </div>);})}
      </div>
     </section>);
  const discussionSection=(<>
      {/* ---- discussion tabs ---- */}
      <div id="series-discussion" className="mt-10 scroll-mt-20">
       <div className="flex gap-1 overflow-x-auto border-b no-scrollbar"
        style={{borderColor:"var(--border)"}} role="tablist" aria-label="Series discussion">
        {discussionTabs.map(([t,icon,n])=>(
         <button key={t} role="tab" aria-selected={seriesTab===t}
          className="tab-btn inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-sm font-semibold"
          style={{color:seriesTab===t?"var(--text)":"var(--dim)"}}
          onClick={()=>setSeriesTab(t)}>
          <Icon n={icon} size={15}/>{t}
          {t!=="Uploaders"&&<span className="text-xs" style={{color:"var(--faint)"}}>{n}</span>}
         </button>))}
       </div>
       <div key={seriesTab} className="anim-tab mt-4">
        {seriesTab==="Comments"&&<div className="space-y-3">
         {commentForm(id,null)}
         <div className="flex items-center gap-2">
          <div className="w-40">
           <Select className="inp !py-2 text-sm" aria-label="Sort comments"
            value={commentSort} onChange={e=>setCommentSort(e.target.value)}>
            {["Relevant","Newest","Oldest"].map(x=><option key={x}>{x}</option>)}
           </Select>
          </div>
          <span className="text-xs" style={{color:"var(--dim)"}}>{comments.length} comments</span>
         </div>
         {sortedComments.length?sortedComments.map((c:D)=>commentBlock(c))
          :empty("Quiet in here so far. Why not start the discussion?")}
        </div>}
        {seriesTab==="Reviews"&&<div className="space-y-3">
         {commentForm(id,null,"review")}
         {reviews.length?[...reviews].sort((a:D,b:D)=>b.likes-a.likes).map((c:D)=>commentBlock(c))
          :empty("No reviews yet. Read a bit, then be the first to share your take.")}
        </div>}
        {seriesTab==="Moments"&&<div className="space-y-3">
         {!momentsShown
          ?<div className="panel mx-auto max-w-md p-6 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full text-amber-300"
             style={{background:"color-mix(in srgb,#f59e0b 18%,transparent)"}}>
             <Icon n="shield" size={22}/></span>
            <h3 className="mt-3 font-bold">Moments contain spoilers</h3>
            <p className="mx-auto mt-1 max-w-xs text-sm" style={{color:"var(--dim)"}}>
             Panels captured from any chapter of this series, including ones you have not read.</p>
            <div className="mt-4 flex justify-center gap-2">
             <button className="ghost" onClick={()=>setSeriesTab("Comments")}>Cancel</button>
             <button className="btn" onClick={()=>setMomentsShown(true)}>Show me</button>
            </div>
           </div>
          :<>
           <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm" style={{color:"var(--dim)"}}>
             {seriesMoments.length} saved moment{seriesMoments.length===1?"":"s"} from readers</span>
            <span className="flex-1"/>
            <button className="ghost inline-flex items-center gap-1.5 text-sm"
             onClick={()=>act("moment",{seriesId:id,note:"Saved from series page"})}>
             <Icon n="crop" size={15}/>Save a moment</button>
           </div>
           {seriesMoments.length?seriesMoments.map((m:D)=>{const u=userById(m.userId);
             const ch=m.chapterId?chs.find((c:D)=>c.id===m.chapterId):undefined;return(
            <div key={m.id} className="panel p-3.5">
             <div className="flex items-center gap-2">
              {userAvatarLink(u,28)}
              {userLink(u,{className:"text-sm font-bold"})}
              <span className="text-xs" style={{color:"var(--dim)"}}>{ago(m.createdAt)}</span>
              {ch&&<button className="ml-auto text-xs font-semibold text-sky-300 hover:underline"
               onClick={()=>openChapter(id,ch.id)}>Chapter {ch.number}</button>}
             </div>
             {coverSrc(s)&&<div className="relative mt-2.5 overflow-hidden rounded-lg" style={{aspectRatio:"16/9"}} aria-hidden="true">
              <img src={coverSrc(s)} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover"
               style={{objectPosition:["50% 18%","30% 42%","70% 55%","50% 72%"][m.id%4]}}/>
             </div>}
             <p className="mt-2 text-sm" style={{color:"var(--text-soft)"}}>{m.note}</p>
            </div>);})
            :empty(me?"No moments saved yet. Grab one from the reader and it'll live here."
              :"Sign in to save moments from this series.",
              me?undefined:"Sign in",()=>setAuthOpen(true))}
          </>}
        </div>}
        {seriesTab==="Uploaders"&&<div className="space-y-3">
         <div className="panel flex flex-wrap items-center gap-3 p-4">
          {seriesGroup
           ?<button className="shrink-0" onClick={()=>openGroup(seriesGroup.id)} aria-label={`Open uploader group ${seriesGroup.name}`}>
             {groupIcon(seriesGroup,52)}</button>
           :userAvatarLink(uploader,52)}
          <div className="min-w-0 flex-1">
           {seriesGroup
            ?<button className="block max-w-full truncate text-left font-bold hover:text-sky-300"
              onClick={()=>openGroup(seriesGroup.id)}>{seriesGroup.name}</button>
            :userLink(uploader,{fallback:uploaderName,className:"block truncate font-bold"})}
           <p className="text-sm" style={{color:"var(--dim)"}}>
            {seriesGroup?seriesGroup.type+" group · ":""}Uploaded this series · {seriesGroup
             ?data.series.filter((x:D)=>x.groupId===seriesGroup.id).length
             :data.series.filter((x:D)=>x.uploaderId===s.uploaderId).length} series · {chs.length} chapters here
            {uploader&&seriesGroup?<>{' · by '}{userLink(uploader)}</>:null}</p>
           <p className="mt-1 text-xs" style={{color:"var(--dim)"}}>
            {seriesSources.length} translation source{seriesSources.length===1?"":"s"} on this series — uploader groups, Official, and translator credits can all release the same chapter number.</p>
          </div>
          <button className="btn !py-2 text-sm" onClick={goUploadChapter}>Upload chapters</button>
         </div>
         {seriesSources.map((src:D)=>{
          const grp=src.groupId?data.groups.find((g:D)=>g.id===src.groupId):null;
          const usr=src.userId?userById(src.userId):null;
          const pct=src.totalVotes?Math.round(src.votes/src.totalVotes*100):0;
          return <div key={src.key} className="panel p-4">
           <div className="flex flex-wrap items-center gap-3">
            {grp?<button className="shrink-0" onClick={()=>openGroup(grp.id,"Releases")}
              aria-label={`Open group ${grp.name} releases`}>{groupIcon(grp,46)}</button>
             :usr?userAvatarLink(usr,46):<Avatar u={{username:src.label,hue:212}} img={groupArt({name:src.label})?.icon} size={46}/>}
            <div className="min-w-0 flex-1">
             <b className="flex flex-wrap items-center gap-1.5">
              {grp?<button className="max-w-full truncate text-left hover:text-sky-300"
                onClick={()=>openGroup(grp.id,"Releases")}>{src.label}</button>:usr?userLink(usr,{className:"truncate font-bold"}):<span className="truncate">{src.label}</span>}
              {!!grp?.verified&&<span className="shrink-0 text-sky-400" title="Verified scanlator/uploader group"><Icon n="check2" size={14}/></span>}
              <span className="rounded px-1.5 py-px text-[10px] font-bold uppercase tracking-wide"
               style={{background:"color-mix(in srgb,var(--accent) 18%,transparent)",color:"var(--accent-soft)"}}>
               {SOURCE_TYPE_LABEL[src.type]||src.type}</span>
             </b>
             <p className="mt-0.5 text-[13px]" style={{color:"var(--dim)"}}>
              {src.chapters.length} chapter{src.chapters.length===1?"":"s"} · {src.range}
              {" · "}covers {src.nums.length} of {src.totalNumbers} chapter numbers ({src.coverage}%)
              {" · "}latest {ago(src.latest)}
              {grp?" · "+fmt(grp.points||0)+" group points":""}
              {usr&&(usr.uploaderPoints||0)>0?" · "+fmt(usr.uploaderPoints)+" uploader pts":""}
             </p>
             <div className="mt-2 h-1.5 overflow-hidden rounded-full" style={{background:"var(--border)"}}
              role="progressbar" aria-label={`Coverage of ${src.label}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={src.coverage}>
              <div className="progress-fill h-full rounded-full" style={{transform:`scaleX(${Math.min(100,Math.max(0,src.coverage))/100})`,
               background:"linear-gradient(90deg,var(--accent-deep),var(--accent2))"}}/>
             </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
             <button className={(src.voted?"btn":"ghost")+" inline-flex items-center gap-1.5 !py-1.5 text-sm"}
              aria-pressed={src.voted} aria-label={`Vote for ${src.label} translation`}
              onClick={()=>me?act("sourceVote",{seriesId:id,sourceKey:src.key}):setAuthOpen(true)}>
              <Icon n="thumb" size={14}/>{src.voted?"Voted":"Vote"} · {fmt(src.votes)}{src.totalVotes?" ("+pct+"%)":""}
             </button>
             <button className="text-xs font-semibold text-sky-300 hover:underline"
              onClick={()=>{setChUploader(src.label);setChFilter("All");scrollToSeriesSection("Chapters");}}>
              Show only this source</button>
            </div>
           </div>
          </div>;})}
         {!seriesSources.length&&<p className="panel p-5 text-center text-sm" style={{color:"var(--dim)"}}>
          No chapters yet, so there are no translation sources either. Upload the first chapter and you'll be the first one.</p>}
         <p className="text-xs leading-relaxed" style={{color:"var(--dim)"}}>
          One vote per reader per series — voting for another source moves your vote.
          In the reader, the source button switches translation without losing your chapter.</p>
         {topPosters.length>0&&<div className="panel p-4">
          <h3 className="mb-2 text-sm font-bold">Top posters</h3>
          <div className="space-y-2">
           {topPosters.map(({u,n}:D)=>(
            <div key={u.id} className="flex items-center gap-2.5">
             {userAvatarLink(u,32)}
             {userLink(u,{className:"min-w-0 flex-1 truncate text-sm font-bold"})}
             <span className="text-xs" style={{color:"var(--dim)"}}>
              {n} post{n===1?"":"s"} on this series</span>
            </div>))}
          </div>
         </div>}
        </div>}
       </div>
      </div>
  </>);
  const desktopPage=(<main className="relative pb-10">
   {(s.bannerUrl||coverSrc(s))&&<div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-64"
     style={{backgroundImage:`url(${s.bannerUrl||coverSrc(s)})`,backgroundSize:"cover",backgroundPosition:"center 22%",
      opacity:0.32,filter:s.bannerUrl?undefined:"blur(10px) saturate(1.25)",transform:s.bannerUrl?undefined:"scale(1.08)",
      maskImage:"linear-gradient(black,transparent)",
      WebkitMaskImage:"linear-gradient(black,transparent)"}}/>}
   <div className="relative mx-auto max-w-[1170px] px-4 pt-6">
    <h1 data-no-i18n className="text-[34px] font-extrabold leading-tight tracking-tight">{s.title}</h1>
    <div className="mt-5 grid grid-cols-[228px_minmax(0,1fr)] gap-5 lg:gap-7">
     {/* ---- left column (desktop): sticky cover + actions ---- */}
     <aside className="no-scrollbar sticky top-[72px] max-h-[calc(100dvh-88px)] self-start overflow-y-auto pb-1">
      <div className="space-y-2">
       {coverArt}
       <button className="btn flex w-full items-center justify-between gap-1 px-4 py-3 text-left text-base leading-tight"
        disabled={!startChapter}
        aria-label={startChapter?(contChapter?`Continue reading chapter ${startChapter.number}`:`Start reading chapter ${startChapter.number}`):"No chapters yet"}
        onClick={()=>startChapter&&openChapter(id,startChapter.id)}>
        <span className="min-w-0">
         <span className="block font-semibold leading-tight">
          {startChapter?`Chapter ${startChapter.number}`:"No chapters yet"}</span>
         {contChapter&&<span className="block text-xs leading-tight opacity-80">Continue reading</span>}
        </span>
        <span className="shrink-0"><Icon n="book" size={18}/></span>
       </button>
       <div className="flex gap-2">
        <div className="min-w-0 flex-1">{statusSelect("read-status","Add to library")}</div>
        <button className="ghost shrink-0 !px-3" aria-label="Save a moment from this series"
         onClick={()=>act("moment",{seriesId:id,note:"Saved from series page"})}>
         <Icon n="pencil" size={16}/></button>
       </div>
       <div className="flex gap-2">
        <button className="ghost min-w-0 flex-1 !px-3.5 py-2.5 text-left text-sm font-medium leading-tight"
         onClick={()=>{if(!me){setAuthOpen(true);return;}setListFor(id);}}>Add to list</button>
        <div className="flex gap-2">
        <button className="ghost shrink-0 !px-3" aria-label="Favorite this series"
         aria-pressed={bm?.status==="Favorite"}
         style={bm?.status==="Favorite"?{color:"#f472b6",borderColor:"#f472b6"}:undefined}
         onClick={()=>act("bookmark",{seriesId:id,status:bm?.status==="Favorite"?"Reading":"Favorite"})}>
         <Icon n="heart" size={16}/></button>
        <button className="ghost shrink-0 !px-3" aria-label="Plan to read this series"
         aria-pressed={bm?.status==="Plan to Read"}
         style={bm?.status==="Plan to Read"?{color:"var(--accent-soft)",borderColor:"var(--accent)"}:undefined}
         onClick={()=>act("bookmark",{seriesId:id,status:bm?.status==="Plan to Read"?"Reading":"Plan to Read"})}>
         <Icon n="clock" size={16}/></button>
        </div>
       </div>
       {sideBtn("Share series","share",()=>void shareLink({name:"series",id},s.title))}
       {sideBtn(myRating?`Rate · ${myRating}/10`:"Rate","star",()=>setRateOpen(!rateOpen))}
       {rateOpen&&<div className="panel anim-fade p-3">{ratingStars}</div>}
       {sideBtn(allRead?"Mark as unread":"Mark as read","check",toggleAllRead,
        chs.length?<span className="shrink-0 text-xs" style={{color:"var(--dim)"}}>{readCount}/{chs.length}</span>:undefined,allRead)}
       {sideBtn("Top posters","users",()=>scrollToDiscussion("Uploaders"),posterAvatars)}
       {sideBtn("Moments","crop",()=>scrollToDiscussion("Moments"),
        seriesMoments.length?<span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold"
         style={{background:"color-mix(in srgb,var(--accent) 24%,transparent)",color:"var(--accent-soft)"}}>
         {seriesMoments.length}</span>:undefined)}
       <div className="grid grid-cols-4 gap-2" aria-label="Integrations">
        {LINK_PROVIDERS.map(([key,label])=>(
         <button key={key} className="panel flex aspect-square items-center justify-center trans-soft hover:-translate-y-0.5"
          aria-label={`${label} integration`}
          onClick={()=>me?go({name:"profile",section:"Integrations"}):setAuthOpen(true)}>
          <ProviderLogo provider={key} size={30}/></button>))}
       </div>
       {(!me||s.uploaderId!==me.id)&&sideBtn("Report issue","shield",
        ()=>openReport("series",id,"series “"+s.title+"”"))}
       {sideBtn("Upload chapters","upload",goUploadChapter)}
       {canManage&&sideBtn("Edit series","pencil",()=>openEditSeries(id))}
       {canManage&&sideBtn("Edit volumes","list",goEditVolumes)}
       {canManage&&<div className="grid grid-cols-2 gap-2">
        <button className="ghost inline-flex items-center justify-center gap-1.5 text-sm" onClick={()=>pickArt(id,"cover")}><Icon n="image" size={15}/>Cover</button>
        <button className="ghost inline-flex items-center justify-center gap-1.5 text-sm" onClick={()=>pickArt(id,"banner")}><Icon n="image" size={15}/>Banner</button>
        {s.coverUrl&&<button className="ghost text-sm" onClick={()=>act("coverRemove",{seriesId:id})}>Remove cover</button>}
        {s.bannerUrl&&<button className="ghost text-sm" onClick={()=>act("bannerRemove",{seriesId:id})}>Remove banner</button>}
       </div>}
       {canManage&&<button className="ghost w-full text-sm text-red-300"
        onClick={()=>askConfirm("Delete series?","“"+s.title+"” and all its chapters and comments will be deleted.",
         ()=>{act("deleteSeries",{id});go({name:"home"});})}>Delete series</button>}
      </div>
     </aside>
     {/* ---- right column ---- */}
     <section className="min-w-0">
      {/* genres: text links on desktop, chips on mobile */}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[15px]">
       {genres.map((g:string,i:number)=>(
        <span key={g} className="inline-flex items-center gap-1.5">
         {i>0&&<span aria-hidden="true" style={{color:"var(--faint)"}}>·</span>}
         <button className="font-medium hover:text-sky-300" onClick={()=>preset({genre:g})}>{g}</button>
        </span>))}
       {s.adult===1&&<span className="ml-1 rounded bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white">18+</span>}
      </div>
      {tags.length>0&&<div className="mt-2.5 flex flex-wrap gap-1.5">
       {(tagsOpen?tags:tags.slice(0,8)).map((t:string)=>(
        <button key={t} className="chip text-[13px]" style={{color:"var(--text-soft)"}}
         onClick={()=>{setExTags([t]);preset({});setExTags([t]);}}>{t}</button>))}
       {tags.length>8&&<button className="chip inline-flex items-center gap-1 text-[13px] font-semibold"
        aria-expanded={tagsOpen} onClick={()=>setTagsOpen(!tagsOpen)}>
        {tagsOpen?"Show less":"All tags"}<Icon n="chev" size={13}/></button>}
      </div>}
      <div className="mt-3.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-sm" style={{color:"var(--text-soft)"}}>
       <span className="inline-flex items-center gap-1.5">
        <Icon n="star" size={16}/><b style={{color:"var(--text)"}}>{s.rating?Number(s.rating).toFixed(1):"—"}/10</b>
        <span className="hidden sm:inline">average rating</span></span>
       <span aria-hidden="true" style={{color:"var(--faint)"}}>·</span>
       <span className="inline-flex items-center gap-1.5"><Icon n="eye" size={16}/>
        <b style={{color:"var(--text)"}}>{fmt(s.views)}</b> views</span>
       <span aria-hidden="true" style={{color:"var(--faint)"}}>·</span>
       <span className="inline-flex items-center gap-1.5"><Icon n="book" size={15}/>
        <b style={{color:"var(--text)"}}>{chs.length}</b> chapters</span>
       <span aria-hidden="true" style={{color:"var(--faint)"}}>·</span>
       <span className="inline-flex items-center gap-1.5"><Icon n="clock" size={15}/>{readTime}</span>
       <button className="chip inline-flex items-center gap-1.5 font-medium" aria-expanded={statsOpen}
        onClick={()=>setStatsOpen(!statsOpen)}><Icon n="chart" size={14}/>Your stats</button>
      </div>
      {statsOpen&&<div className="panel anim-fade mt-3 grid grid-cols-2 gap-3 p-4 text-sm sm:grid-cols-4">
       {[[`${readCount} / ${chs.length}`,"Chapters read"],
         [chs.length?Math.round((readCount/chs.length)*100)+"%":"—","Progress"],
         [myRating?myRating+" / 10":"Not rated","Your rating"],
         [bm?.status||"Not in library","Your status"],
         [fmt(s.follows),"Followers"],[fmt(s.views),"Views"],
         [String(comments.length+reviews.length),"Comments & reviews"],
         [ago(s.updatedAt),"Last updated"]].map(([v,l])=>(
        <div key={l}><div className="font-bold">{v}</div>
         <div className="text-xs" style={{color:"var(--dim)"}}>{l}</div></div>))}
      </div>}
      <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-4 sm:grid-cols-3 lg:grid-cols-5"
       style={{borderColor:"var(--border-soft)"}}>
       {[["Type",s.type],["Status",s.status],["Year",String(s.year)],
         ["Authors",s.author||"—"]].map(([k,v])=>(
        <div key={k} className="min-w-0">
         <dt className="text-[11px] font-bold uppercase tracking-[0.12em]" style={{color:"var(--dim)"}}>{k}</dt>
         <dd className="mt-0.5 truncate font-medium" title={v}>{v}</dd></div>))}
       {altNames.length>0
        ?<div className="min-w-0">
          <dt className="text-[11px] font-bold uppercase tracking-[0.12em]" style={{color:"var(--dim)"}}>Other names</dt>
          <dd className="mt-0.5"><button className="inline-flex items-center gap-1 font-medium hover:text-sky-300"
           aria-expanded={altOpen} onClick={()=>setAltOpen(!altOpen)}>
           {altOpen?"Show less":"Show all"}
           <span className="inline-flex transition-transform" style={{transform:altOpen?"rotate(-90deg)":"rotate(90deg)"}}>
            <Icon n="chev" size={14}/></span></button></dd></div>
        :<div className="min-w-0">
          <dt className="text-[11px] font-bold uppercase tracking-[0.12em]" style={{color:"var(--dim)"}}>Artist</dt>
          <dd className="mt-0.5 truncate font-medium" title={s.artist||"—"}>{s.artist||"—"}</dd></div>}
      </dl>
      {altOpen&&altNames.length>0&&<ul className="anim-fade mt-2 space-y-1 text-sm" style={{color:"var(--text-soft)"}}>
       {altNames.map((n:string)=><li key={n}>{n}</li>)}</ul>}
      <div className="mt-4">
       <SynopsisText text={s.synopsis} lang={lang} enabled={expOn("expSynopsisTranslate")} className="leading-relaxed"
        style={{color:"var(--text-soft)"}}/>
       <p className="mt-2 text-sm" style={{color:"var(--dim)"}}>
        Source: {sourceLabel} · Updated {ago(s.updatedAt)}</p>
      </div>
      {s.approved===0&&<div className="mt-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-amber-200">
       Pending approval — only you and admins can see this series until an admin approves it.</div>}
      {chapterSection}
      {charactersSection}
      {reviewsSection}
      {similarSection}
      {discussionSection}
     </section>
    </div>
   </div>
  </main>);
  const overflowSheet=seriesOverflowOpen&&(
   <div className="modal-backdrop fixed inset-0 z-[70] bg-black/70" onClick={()=>setSeriesOverflowOpen(false)}>
    <div className="sheet-pop absolute inset-x-0 bottom-0 mx-auto max-h-[88dvh] w-full max-w-[640px] overflow-y-auto rounded-t-[26px] border-t px-4 pb-safe pt-2 shadow-2xl"
     style={{background:"var(--surface)",borderColor:"var(--border-strong)"}}
     onClick={e=>e.stopPropagation()} role="dialog" aria-modal="true" aria-label="More series actions">
     <div className="mx-auto mb-2 h-1.5 w-11 rounded-full" style={{background:"var(--border-strong)"}} aria-hidden="true"/>
     <div className="flex items-center gap-3 pb-2">
      <div className="min-w-0 flex-1">
       <h2 data-no-i18n className="truncate text-lg font-bold">{s.title}</h2>
       <p className="text-sm" style={{color:"var(--dim)"}}>{s.type} · {s.status} · {chs.length} chapters</p>
      </div>
      <button className="ghost shrink-0 !p-2" aria-label="Close series actions"
       onClick={()=>setSeriesOverflowOpen(false)}><Icon n="x" size={18}/></button>
     </div>
     <div className="panel p-3.5">
      <div className="mb-2 flex items-center gap-2 text-[15px] font-semibold">
       <Icon n="star" size={18}/>Your rating
       <span className="ml-auto text-sm font-medium" style={{color:"var(--dim)"}}>
        {myRating?myRating+"/10":"Not rated"}</span>
      </div>
      {ratingStars}
     </div>
     <div className="mt-3 space-y-2">
      <button className="series-overflow-row" onClick={()=>{setSeriesOverflowOpen(false);
        void shareLink({name:"series",id},s.title);}}>
       <Icon n="share" size={19}/><span className="min-w-0 flex-1">Share series</span><Icon n="chev" size={16}/></button>
      <button className="series-overflow-row" onClick={()=>{setSeriesOverflowOpen(false);
        if(!me){setAuthOpen(true);return;}setListFor(id);}}>
       <Icon n="list" size={19}/><span className="min-w-0 flex-1">Add to list</span><Icon n="chev" size={16}/></button>
      <div className="grid grid-cols-2 gap-2">
       <button className="series-overflow-row justify-center" aria-pressed={bm?.status==="Favorite"}
        style={bm?.status==="Favorite"?{color:"#f472b6",border:"1px solid #f472b6"}:undefined}
        onClick={()=>act("bookmark",{seriesId:id,status:bm?.status==="Favorite"?"Reading":"Favorite"})}>
        <Icon n="heart" size={18}/>Favorite</button>
       <button className="series-overflow-row justify-center" aria-pressed={bm?.status==="Plan to Read"}
        style={bm?.status==="Plan to Read"?{color:"var(--accent-soft)",border:"1px solid var(--accent)"}:undefined}
        onClick={()=>act("bookmark",{seriesId:id,status:bm?.status==="Plan to Read"?"Reading":"Plan to Read"})}>
        <Icon n="clock" size={18}/>Plan to read</button>
      </div>
      <button className="series-overflow-row" aria-pressed={allRead} onClick={toggleAllRead}>
       <Icon n="check" size={19}/>
       <span className="min-w-0 flex-1">{allRead?"Mark as unread":"Mark as read"}</span>
       <span className="text-sm" style={{color:"var(--dim)"}}>{readCount}/{chs.length}</span></button>
      <button className="series-overflow-row" onClick={()=>{setSeriesOverflowOpen(false);scrollToDiscussion("Uploaders");}}>
       <Icon n="users" size={19}/><span className="min-w-0 flex-1">Top posters</span>{posterAvatars}</button>
      <button className="series-overflow-row" onClick={()=>{setSeriesOverflowOpen(false);scrollToDiscussion("Moments");}}>
       <Icon n="crop" size={19}/><span className="min-w-0 flex-1">Moments</span>
       <span className="rounded-full px-2 py-0.5 text-xs font-bold"
        style={{background:"color-mix(in srgb,var(--accent) 24%,transparent)",color:"var(--accent-soft)"}}>
        {seriesMoments.length}</span></button>
      <button className="series-overflow-row" onClick={()=>act("moment",{seriesId:id,note:"Saved from series page"})}>
       <Icon n="pencil" size={19}/><span className="min-w-0 flex-1">Save a moment</span></button>
      <button className="series-overflow-row" onClick={()=>{setSeriesOverflowOpen(false);goUploadChapter();}}>
       <Icon n="upload" size={19}/><span className="min-w-0 flex-1">Upload chapters</span><Icon n="chev" size={16}/></button>
      {canManage&&<button className="series-overflow-row" onClick={()=>openEditSeries(id)}>
       <Icon n="pencil" size={19}/><span className="min-w-0 flex-1">Edit series</span><Icon n="chev" size={16}/></button>}
      {canManage&&<button className="series-overflow-row" onClick={()=>{setSeriesOverflowOpen(false);goEditVolumes();}}>
       <Icon n="list" size={19}/><span className="min-w-0 flex-1">Edit volumes</span><Icon n="chev" size={16}/></button>}
      {canManage&&<div className="grid grid-cols-2 gap-2">
       <button className="series-overflow-row justify-center" onClick={()=>{setSeriesOverflowOpen(false);pickArt(id,"cover");}}>
        <Icon n="image" size={17}/>Cover</button>
       <button className="series-overflow-row justify-center" onClick={()=>{setSeriesOverflowOpen(false);pickArt(id,"banner");}}>
        <Icon n="image" size={17}/>Banner</button>
       {s.coverUrl&&<button className="series-overflow-row justify-center"
        onClick={()=>act("coverRemove",{seriesId:id})}>Remove cover</button>}
       {s.bannerUrl&&<button className="series-overflow-row justify-center"
        onClick={()=>act("bannerRemove",{seriesId:id})}>Remove banner</button>}
      </div>}
      {(!me||s.uploaderId!==me.id)&&<button className="series-overflow-row"
       onClick={()=>{setSeriesOverflowOpen(false);openReport("series",id,"series “"+s.title+"”");}}>
       <Icon n="shield" size={19}/><span className="min-w-0 flex-1">Report issue</span><Icon n="chev" size={16}/></button>}
      {canManage&&<button className="series-overflow-row text-red-300"
       onClick={()=>{setSeriesOverflowOpen(false);
        askConfirm("Delete series?","“"+s.title+"” and all its chapters and comments will be deleted.",
         ()=>{act("deleteSeries",{id});go({name:"home"});});}}>
       <Icon n="trash" size={19}/><span className="min-w-0 flex-1">Delete series</span></button>}
     </div>
     {topPosters.length>0&&<section className="mt-5" aria-label="Top posters">
      <h3 className="mb-2 text-sm font-bold">Top posters</h3>
      <div className="space-y-2">
       {topPosters.map(({u,n}:D)=>(
        <div key={u.id} className="flex min-h-[44px] items-center gap-2.5">
         {userAvatarLink(u,34)}
         {userLink(u,{className:"min-w-0 flex-1 truncate text-sm font-bold"})}
         <span className="text-xs" style={{color:"var(--dim)"}}>{n} post{n===1?"":"s"}</span>
        </div>))}
      </div>
     </section>}
     <section className="mb-3 mt-5" aria-label="Integrations">
      <h3 className="mb-2 text-sm font-bold">Integrations</h3>
      <div className="grid grid-cols-5 gap-2">
       {LINK_PROVIDERS.map(([key,label])=>(
        <button key={key} className="panel flex aspect-square items-center justify-center"
         aria-label={`${label} integration`}
         onClick={()=>{setSeriesOverflowOpen(false);
          if(me)go({name:"profile",section:"Integrations"});else setAuthOpen(true);}}>
         <ProviderLogo provider={key} size={30}/></button>))}
      </div>
     </section>
    </div>
   </div>);

  const mobilePage=(<main className="relative pb-44">
   {(s.bannerUrl||coverSrc(s))&&<div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-64"
     style={{backgroundImage:`url(${s.bannerUrl||coverSrc(s)})`,backgroundSize:"cover",backgroundPosition:"center 22%",
      opacity:0.16,filter:s.bannerUrl?undefined:"blur(10px) saturate(1.25)",transform:s.bannerUrl?undefined:"scale(1.08)",
      maskImage:"linear-gradient(black,transparent)",
      WebkitMaskImage:"linear-gradient(black,transparent)"}}/>}
   <div className="relative mx-auto w-full max-w-[760px] px-4 pt-5">
    <section id="series-mobile-overview" className="series-mobile-section" aria-label="Series overview">
     <div className="flex items-center gap-4">
      {mobileCover}
      <h1 className="min-w-0 flex-1 text-[clamp(28px,8.6vw,34px)] font-extrabold leading-[1.08] tracking-[-0.02em] [overflow-wrap:anywhere]">
       {s.title}</h1>
     </div>

     <div className="mt-5 flex flex-wrap gap-2" aria-label="Genres">
      {(genresOpen?genres:genres.slice(0,7)).map((g:string)=>(
       <button key={g} className="series-genre-chip" onClick={()=>preset({genre:g})}>{g}</button>))}
      {s.adult===1&&<span className="series-genre-chip font-bold text-white" style={{background:"#dc2626"}}>18+</span>}
      {genres.length>7&&<button className="series-genre-chip" aria-expanded={genresOpen}
       onClick={()=>setGenresOpen(!genresOpen)}>
       {genresOpen?"Show less":"+"+(genres.length-7)}</button>}
     </div>
     {tags.length>0&&<div className="mt-2 flex flex-wrap gap-2" aria-label="Tags">
      {(tagsOpen?tags:tags.slice(0,7)).map((t:string)=>(
       <button key={t} className="series-tag-chip"
        onClick={()=>{setExTags([t]);preset({});setExTags([t]);}}>{t}</button>))}
      {tags.length>7&&<button className="series-tag-chip font-semibold" aria-expanded={tagsOpen}
       onClick={()=>setTagsOpen(!tagsOpen)}>
       {tagsOpen?"Show less":"All tags"}<Icon n="chev" size={14}/></button>}
     </div>}

     <div className="mt-5 flex flex-wrap items-center gap-x-2.5 gap-y-2 text-[15px]" style={{color:"var(--text-soft)"}}>
      <span className="inline-flex items-center gap-1.5">
       <Icon n="star" size={18}/><b style={{color:"var(--text)"}}>{s.rating?Number(s.rating).toFixed(1):"—"}</b>/10</span>
      <span aria-hidden="true" style={{color:"var(--faint)"}}>·</span>
      <span className="inline-flex items-center gap-1.5"><Icon n="eye" size={18}/>
       <b style={{color:"var(--text)"}}>{fmt(s.views)}</b> views</span>
      <span aria-hidden="true" style={{color:"var(--faint)"}}>·</span>
      <span className="inline-flex items-center gap-1.5"><Icon n="book" size={17}/>
       <b style={{color:"var(--text)"}}>{chs.length}</b> chapters</span>
      <span aria-hidden="true" className="hidden min-[430px]:inline" style={{color:"var(--faint)"}}>·</span>
      <span className="inline-flex items-center gap-1.5"><Icon n="clock" size={17}/>
       <b style={{color:"var(--text)"}}>{readTime.replace(" read time","")}</b> read time</span>
      <button className="chip inline-flex min-h-9 items-center gap-1.5 !px-3.5 font-medium"
       aria-expanded={statsOpen} onClick={()=>setStatsOpen(!statsOpen)}>
       <Icon n="chart" size={15}/>Your stats</button>
     </div>
     {statsOpen&&<div className="panel anim-fade mt-3 grid grid-cols-2 gap-3 p-4 text-sm">
      {[[`${readCount} / ${chs.length}`,"Chapters read"],
        [chs.length?Math.round((readCount/chs.length)*100)+"%":"—","Progress"],
        [myRating?myRating+" / 10":"Not rated","Your rating"],
        [bm?.status||"Not in library","Your status"],
        [fmt(s.follows),"Followers"],[fmt(s.views),"Views"],
        [String(comments.length+reviews.length),"Comments & reviews"],
        [ago(s.updatedAt),"Last updated"]].map(([v,l])=>(
       <div key={l}><div className="font-bold">{v}</div>
        <div className="text-xs" style={{color:"var(--dim)"}}>{l}</div></div>))}
     </div>}

     <dl className="mt-5 grid grid-cols-[0.82fr_1fr_0.68fr_1.5fr] gap-x-3 gap-y-3">
      {[["Type",s.type],["Status",s.status],["Year",String(s.year)],["Authors",s.author||"—"]].map(([k,v])=>(
       <div key={k} className="min-w-0">
        <dt className="text-xs font-bold uppercase tracking-[0.08em]" style={{color:"var(--dim)"}}>{k}</dt>
        <dd className="mt-1 text-[15px] font-medium leading-snug [overflow-wrap:anywhere]">{v}</dd>
       </div>))}
     </dl>

     <div className="mt-4">
      <div className="text-xs font-bold uppercase tracking-[0.08em]" style={{color:"var(--dim)"}}>
       {altNames.length?"Other names":"Artist"}</div>
      {altNames.length
       ?<button className="flex min-h-11 w-full items-center gap-3 text-left" aria-expanded={altOpen}
         onClick={()=>setAltOpen(!altOpen)}>
         <span className="min-w-0 flex-1 truncate text-[15px]">{altNames.join(", ")}</span>
         <span className="shrink-0 transition-transform" style={{transform:altOpen?"rotate(90deg)":"none"}}>
          <Icon n="chev" size={18}/></span>
        </button>
       :<p className="flex min-h-11 items-center truncate text-[15px]">{s.artist||"—"}</p>}
      {altOpen&&altNames.length>0&&<ul className="anim-fade space-y-1 pb-1 text-sm" style={{color:"var(--text-soft)"}}>
       {altNames.map((n:string)=><li key={n}>{n}</li>)}</ul>}
     </div>

     <div className="mt-2 flex flex-wrap items-center gap-3">
      <span className="inline-flex items-center gap-2 text-[15px]">
       <Icon n="star" size={18}/>Your rating</span>
      <button className="ghost min-h-11 rounded-lg !px-4 text-[15px]" aria-expanded={rateOpen}
       style={{color:myRating?"var(--text)":"var(--dim)"}}
       onClick={()=>setRateOpen(!rateOpen)}>
       {myRating?myRating+" / 10":"Rate 0-10"}</button>
     </div>
     {rateOpen&&<div className="panel anim-fade mt-3 p-3.5">{ratingStars}</div>}

     <div className="mt-4">
      <SynopsisText text={s.synopsis} lang={lang} enabled={expOn("expSynopsisTranslate")} expandable className="text-[15px] leading-relaxed"
       style={{color:"var(--text-soft)"}}/>
      <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>
       Source: {sourceLabel} · Updated {ago(s.updatedAt)}</p>
     </div>
     {s.approved===0&&<div className="mt-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-amber-200">
      Pending approval — only you and admins can see this series until an admin approves it.</div>}
    </section>

    <nav className="series-mobile-tabs sticky z-30 -mx-4 mt-7 border-y px-4"
     style={{background:"color-mix(in srgb,var(--bg) 97%,transparent)",borderColor:"var(--border)"}} aria-label="Series sections">
     <div className="flex overflow-x-auto no-scrollbar" role="tablist" aria-label="Series sections">
      {["Overview","Chapters","Similar","Comments"].map(name=>{
       const disabled=name==="Similar"&&similar.length===0&&relations.length===0;
       return <button key={name} role="tab" aria-selected={seriesSection===name} disabled={disabled}
        className="tab-btn min-h-12 flex-1 whitespace-nowrap px-2 text-sm font-semibold disabled:opacity-40"
        style={{color:seriesSection===name?"var(--text)":"var(--dim)"}}
        onClick={()=>scrollToSeriesSection(name)}>{name}</button>;})}
     </div>
    </nav>

    {chapterSection}
    {charactersSection}
    {reviewsSection}
    <section id="series-mobile-similar" className="series-mobile-section" aria-label="Similar series">
     {similarSection}
    </section>
    <section id="series-mobile-comments" className="series-mobile-section" aria-label="Series comments">
     {discussionSection}
    </section>
   </div>

   <div className="fixed inset-x-3 bottom-safe-offset-20 z-40 min-[400px]:inset-x-4">
    <div className="series-floating mx-auto flex max-w-[560px] items-stretch gap-2">
     <div className="select-up w-[33%] min-w-[108px] max-w-[168px] shrink-0 min-[400px]:min-w-[124px]">
      {statusSelect("read-status-mobile","Library",true)}
     </div>
     <button className="flex w-12 shrink-0 items-center justify-center rounded-xl border shadow-xl transition-transform active:scale-95 min-[400px]:w-[52px]"
      style={{background:"var(--surface-alt)",borderColor:"var(--border-strong)",color:"var(--text)"}}
      aria-label="More series actions" aria-expanded={seriesOverflowOpen}
      onClick={()=>setSeriesOverflowOpen(true)}>
      <Icon n="menu" size={21}/></button>
     <button className="btn inline-flex min-h-[52px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[15px]"
      disabled={!startChapter}
      aria-label={startChapter?(contChapter?`Continue reading chapter ${startChapter.number}`:`Start reading chapter ${startChapter.number}`):"No chapters yet"}
      onClick={()=>startChapter&&openChapter(id,startChapter.id)}>
      <Icon n="book" size={18}/>
      <span className="truncate">{startChapter?(contChapter?"Continue reading":"Start reading"):"No chapters yet"}</span>
     </button>
    </div>
   </div>
   {overflowSheet}
  </main>);

  return viewportW<768?mobilePage:desktopPage;
 };
 // ---------- Reader ----------
 const readerPage=(seriesId:number,chapterId:number)=>{
  const s=seriesById(seriesId); const chs=chaptersOf(seriesId); const idx=chs.findIndex((c:D)=>c.id===chapterId); const c=chs[idx];
  if(!s||!c)return notFoundPage("chapter");
  // Multi-source: prev/next move by chapter number and stay on the same
  // translation source when that source has the neighboring chapter.
  const curSource=sourceOf(c);
  const chapterNumbers:number[]=[...new Set<number>(chs.map((x:D)=>x.number))].sort((a,b)=>a-b);
  const numIdx=chapterNumbers.indexOf(c.number);
  const pickForNumber=(num:number)=>{const rows=chs.filter((x:D)=>x.number===num);
   return rows.find((x:D)=>sourceOf(x).key===curSource.key)||rows[0];};
  const prev=numIdx>0?pickForNumber(chapterNumbers[numIdx-1]!):undefined;
  const next=numIdx<chapterNumbers.length-1?pickForNumber(chapterNumbers[numIdx+1]!):undefined;
  const readerSources=sourcesOf(seriesId);
  const switchSource=(src:D)=>{
   const target=src.chapters.find((x:D)=>x.number===c.number)
    ||[...src.chapters].sort((a:D,b:D)=>Math.abs(a.number-c.number)-Math.abs(b.number-c.number)||a.number-b.number)[0];
   if(target&&target.id!==c.id)openChapter(seriesId,target.id);
   else setReaderDrawer("");};
  // Novel: blok HTML tersanitasi (teks polos lama jadi blok per baris).
  // Komik: baris dialog seperti sebelumnya.
  const novelBlockList=s.type==="Novel"?novelBlocks(c.content||"",{allowedImageSrc:isHttpsImageSrc}):[];
  const lines=s.type==="Novel"
   ?(novelBlockList.length?novelBlockList.map(b=>b.text):["The story continues."])
   :String(c.content||"The story continues.").split("\n").filter(Boolean);
  const chapterComments=data.comments.filter((x:D)=>x.chapterId===chapterId&&!x.parentId);
  const chapterCommentTotal=data.comments.filter((x:D)=>x.chapterId===chapterId).length;
  const isNovel=s.type==="Novel";
  // Buffer komik per gambar ada di panel(): tiap halaman di balik
  // placeholder sampai gambarnya sendiri termuat + ter-decode, halaman
  // yang sudah selesai langsung tampil tanpa menunggu yang lain.
  // Novel tidak ikut: teksnya langsung tampil seperti sebelumnya.
  const paged=!isNovel&&rp.direction!=="Vertical";
  const rtl=rp.direction==="RTL";
  const step=rp.pageSpan==="Spread"?2:1;
  const W=Math.max(280,viewportW);
  const maxPage=Math.max(0,c.pages-1);
  const curPage=Math.min(pageIdx,maxPage);
  const haptic=()=>{if(rp.ui.haptic)try{navigator.vibrate?.(10);}catch{/* unsupported */}};
  const flashIndicator=()=>{setIndicatorOn(true);window.clearTimeout(indicatorTimerRef.current);
   indicatorTimerRef.current=window.setTimeout(()=>setIndicatorOn(false),1400);};
  const saveProgress=(page:number)=>{if(!token)return;
   api.act({token,kind:"history",payload:JSON.stringify({seriesId,chapterId,progress:Math.round(((page+1)/c.pages)*100)})}).catch(()=>{});};
  const goPage=(n:number)=>{
   if(n>maxPage){if(next){haptic();openChapter(seriesId,next.id,0);}else{setTrackAnim(true);setDragX(0);showToast("Last page of this chapter.");}return;}
   if(n<0){if(prev){haptic();openChapter(seriesId,prev.id,Math.max(0,prev.pages-step));}else{setTrackAnim(true);setDragX(0);}return;}
   const target=Math.min(maxPage,Math.floor(n/step)*step);
   setTrackAnim(true);setDragX(0);setPageIdx(target);setZoom({scale:1,x:0,y:0});
   setReaderProgress(((target+1)/c.pages)*100);flashIndicator();haptic();saveProgress(target);};
  const pageStep=(dir:number)=>goPage(curPage+dir*step);
  const panel=(i:number,spread=false)=>{
   const pageUrl=(c.pageUrls||[])[i];
   if(pageUrl)return (
   <BufferedPageImage key={i} src={pageUrl} pageNumber={i+1} totalPages={c.pages}
    alt={`${s.title} chapter ${c.number}, page ${i+1}`}
    centerPlaceholder={paged}
    fetchPriority={i===0?"high":"auto"}
    boxClassName="relative select-none"
    boxStyle={paged?{width:spread?`min(49vw,72dvh)`:`min(100vw,75dvh)`,maxWidth:spread?560:820,height:"100dvh"}
     :{width:"100%"}}
    className={paged?"h-full w-full object-contain":"block h-auto w-full"}>
    <div className="absolute bottom-3 right-3 rounded bg-black/60 px-2 py-0.5 font-mono text-xs text-white">{i+1} / {c.pages}</div>
   </BufferedPageImage>);
   const art=coverSrc(s);
   const dummyBox={width:spread?`min(49vw,72dvh)`:`min(100vw,75dvh)`,maxWidth:spread?560:820,aspectRatio:"3/4",
     background:`linear-gradient(${150+i*35}deg,hsl(${(s.hue+i*28)%360} 55% ${26+(i%3)*7}%),hsl(${(s.hue+80+i*20)%360} 60% 12%))`};
   const dummyOverlay=<>
    <div className="absolute left-[17%] top-[10%] max-w-[68%] rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm font-medium text-black shadow sm:left-[8%] sm:max-w-[75%]">{lines[i%lines.length]}</div>
    <div className="absolute bottom-3 right-3 rounded bg-black/60 px-2 py-0.5 font-mono text-xs text-white">{i+1} / {c.pages}</div>
    <div className="absolute bottom-3 left-3 max-w-[60%] truncate text-xs font-bold uppercase tracking-widest text-white/60">{s.title}</div>
   </>;
   // Halaman dummy bersampul ikut buffer per gambar: panelnya di balik
   // placeholder sampai sampul halaman itu termuat + ter-decode. Tanpa
   // sampul tidak ada gambar yang ditunggu, panel langsung tampil.
   if(art)return (
   <BufferedPageImage key={i} src={art} pageNumber={i+1} totalPages={c.pages} alt=""
    centerPlaceholder={paged}
    fetchPriority={i===0?"high":"auto"}
    boxClassName="relative overflow-hidden rounded-md select-none" boxStyle={dummyBox}
    className="absolute inset-0 h-full w-full object-cover"
    style={{objectPosition:["50% 16%","26% 38%","74% 52%","50% 74%","20% 24%","80% 30%"][i%6],
     transform:`scale(${[1.12,1.45,1.4,1.3,1.55,1.5][i%6]})`}}>
    <div className="absolute inset-x-0 bottom-0 h-28" aria-hidden="true"
     style={{background:"linear-gradient(transparent,rgba(0,0,0,.55))"}}/>
    {dummyOverlay}
   </BufferedPageImage>);
   return (
   <div key={i} className="relative overflow-hidden rounded-md select-none" role="img" aria-label={`Page ${i+1} of ${c.pages}`}
    style={dummyBox}>
    <div className="absolute rounded-full opacity-40" style={{width:"70%",aspectRatio:"1",right:"-20%",top:"-15%",background:`radial-gradient(circle,hsl(${(s.hue+50)%360} 90% 78%),transparent 70%)`}}/>
    <div className="absolute rounded-full border border-white/20" style={{width:"55%",aspectRatio:"1",left:"-18%",bottom:"12%"}}/>
    {dummyOverlay}
   </div>);};
  const graphicsFilter=`brightness(${rp.brightness}%) contrast(${rp.contrast}%)${rp.grayscale?" grayscale(1)":""}`;
  // ----- gestures: swipe / pinch / double-tap / tap zones / long press -----
  const onPointerDown=(e:D)=>{
   if(readerDrawer)return;
   (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
   const g=gestureRef.current||{pointers:new Map()};
   g.pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
   if(g.pointers.size===2){const pts=[...g.pointers.values()];
    g.pinch={dist:Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y),scale:zoom.scale,cx:(pts[0].x+pts[1].x)/2,cy:(pts[0].y+pts[1].y)/2,zx:zoom.x,zy:zoom.y};
    g.moved=true;window.clearTimeout(longPressRef.current);}
   else{g.startX=e.clientX;g.startY=e.clientY;g.lastX=e.clientX;g.lastT=performance.now();g.vel=0;g.moved=false;g.pinch=null;
    if(rp.ui.longPress)longPressRef.current=window.setTimeout(()=>{if(gestureRef.current&&!gestureRef.current.moved){
     haptic();act("moment",{seriesId,chapterId,note:`Captured Ch. ${c.number} page ${curPage+1}`});}},650);}
   gestureRef.current=g;
   window.cancelAnimationFrame(momentumRef.current||0);};
  const onPointerMove=(e:D)=>{
   const g=gestureRef.current;if(!g||!g.pointers.has(e.pointerId))return;
   g.pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
   if(g.pinch&&g.pointers.size>=2){const pts=[...g.pointers.values()];
    const dist=Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y);
    const scale=Math.min(4,Math.max(1,g.pinch.scale*(dist/Math.max(1,g.pinch.dist))));
    setZoom({scale,x:g.pinch.zx+((pts[0].x+pts[1].x)/2-g.pinch.cx),y:g.pinch.zy+((pts[0].y+pts[1].y)/2-g.pinch.cy)});return;}
   const dx=e.clientX-g.startX,dy=e.clientY-g.startY;
   if(Math.abs(dx)>7||Math.abs(dy)>7){g.moved=true;window.clearTimeout(longPressRef.current);}
   const now=performance.now();const dt=Math.max(1,now-g.lastT);
   g.vel=0.75*g.vel+0.25*((e.clientX-g.lastX)/dt);g.lastX=e.clientX;g.lastT=now;
   if(!g.moved)return;
   if(zoom.scale>1){setZoom(z=>({...z,x:z.x+(e.movementX||0),y:z.y+(e.movementY||0)}));return;}
   if(paged){setReaderChrome(false);flashIndicator();setTrackAnim(false);setDragX(Math.max(-W,Math.min(W,dx)));}};
  const settleSwipe=(dx:number,vel:number)=>{
   const dirSign=rtl?1:-1; // LTR: swipe left (dx<0) = next. RTL: swipe right (dx>0) = next.
   if(rp.swipeMode==="Free"&&Math.abs(vel)>0.25){
    let offset=dx;let v=vel;
    const tick=()=>{offset+=v*16;v*=0.94;
     if(Math.abs(offset)>W*0.94||Math.abs(v)<0.04){
      const pagesFloat=(dirSign*offset)/W;
      const target=curPage+Math.round(pagesFloat)*step;
      if(Math.abs(pagesFloat)<0.18){setTrackAnim(true);setDragX(0);}
      else goPage(target);
      return;}
     setDragX(Math.max(-W,Math.min(W,offset)));
     momentumRef.current=window.requestAnimationFrame(tick);};
    momentumRef.current=window.requestAnimationFrame(tick);return;}
   const threshold=rp.swipeMode==="Snap"?56:84;
   if(dirSign*dx>threshold||dirSign*vel>0.45)pageStep(1);
   else if(dirSign*dx<-threshold||dirSign*vel<-0.45)pageStep(-1);
   else{setTrackAnim(true);setDragX(0);}};
  const tapAction=(clientX:number)=>{
   const ratio=clientX/Math.max(1,viewportW);
   if(!paged||zoom.scale>1){setReaderChrome(v=>!v);return;}
   if(ratio<0.3)pageStep(rtl?1:-1);
   else if(ratio>0.7)pageStep(rtl?-1:1);
   else setReaderChrome(v=>!v);};
  const onPointerUp=(e:D)=>{
   const g=gestureRef.current;window.clearTimeout(longPressRef.current);
   if(!g)return;
   g.pointers.delete(e.pointerId);
   if(g.pinch){if(g.pointers.size===0){gestureRef.current=null;
     if(zoom.scale<1.08)setZoom({scale:1,x:0,y:0});}return;}
   const dx=e.clientX-g.startX;
   gestureRef.current=null;
   if(g.moved){if(paged&&zoom.scale<=1)settleSwipe(dx,g.vel);return;}
   // tap (with double-tap zoom)
   const now=performance.now();
   if(rp.ui.doubleTap&&paged&&now-lastTapRef.current<300){
    window.clearTimeout(tapTimerRef.current);lastTapRef.current=0;haptic();
    setZoom(z=>z.scale>1?{scale:1,x:0,y:0}:{scale:2.2,x:(viewportW/2-e.clientX)*0.9,y:(window.innerHeight/2-e.clientY)*0.9});
    return;}
   lastTapRef.current=now;
   if(rp.ui.doubleTap&&paged){tapTimerRef.current=window.setTimeout(()=>tapAction(e.clientX),270);}
   else tapAction(e.clientX);};
  const onVerticalScroll=(e:D)=>{
   const el=e.currentTarget as HTMLElement;
   const max=el.scrollHeight-el.clientHeight;
   setReaderProgress(max>0?Math.min(100,(el.scrollTop/max)*100):0);
   if(!isNovel){const pageH=Math.min(el.clientWidth,820)*4/3+readerGap;
    const est=Math.max(0,Math.min(maxPage,Math.round(el.scrollTop/Math.max(1,pageH))));
    if(est!==pageIdx){setPageIdx(est);flashIndicator();}}
   if(el.scrollTop<80||el.scrollTop<lastScrollY.current-8)setReaderChrome(true);
   else if(el.scrollTop>lastScrollY.current+14&&el.scrollTop>240&&!readerDrawer)setReaderChrome(false);
   lastScrollY.current=el.scrollTop;};
  // ----- chrome pieces -----
  const squareBtn=(icon:string,label:string,onClick:()=>void,extra?:ReactNode,rotate=false)=>(
   <button key={label} className="relative flex h-11 w-11 items-center justify-center rounded-xl border text-white shadow-lg transition-transform active:scale-90"
    style={{background:"rgba(28,28,28,.88)",borderColor:"rgba(255,255,255,.09)",backdropFilter:"blur(8px)"}}
    aria-label={label} onClick={onClick}><span style={rotate?{transform:"rotate(180deg)",display:"inline-flex"}:undefined}><Icon n={icon} size={19}/></span>{extra}</button>);
  const toggleFullscreen=async()=>{
   try{if(document.fullscreenElement)await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();}
   catch{showToast("Fullscreen is not available here.");}};
  const capturePage=()=>{haptic();act("moment",{seriesId,chapterId,note:`Captured Ch. ${c.number} page ${curPage+1}`});};
  const chrome=(
   <>
    {rp.ui.progressBar&&<div className="fixed inset-x-0 top-0 z-[60] h-[3px]" style={{background:"rgba(255,255,255,.10)"}} aria-hidden="true">
     <div className="reader-progress h-full" style={{transform:`scaleX(${(paged?((curPage+1)/c.pages)*100:readerProgress)/100})`,background:"linear-gradient(90deg,var(--accent-deep),var(--accent2))",boxShadow:"0 0 12px color-mix(in srgb,var(--accent2) 80%,transparent)"}}/></div>}
    <div className={`reader-fade fixed inset-x-0 top-0 z-40 pt-safe ${readerChrome?"":"chrome-off"}`}>
     <div className="relative flex items-start px-3 pt-3">
      <div className="flex flex-col gap-2">
       {squareBtn("chev","Back to series",()=>openSeries(seriesId),undefined,true)}
       {rp.ui.home&&squareBtn("home","Home",()=>go({name:"home"}))}
       {rp.ui.notification&&squareBtn("bell","Notifications",()=>me?go({name:"profile",section:"Notifications"}):setAuthOpen(true),
        unread>0?<span className="absolute -right-1.5 -top-1.5 rounded-full bg-sky-500 px-1.5 py-px text-[10px] font-bold text-white">{unread>99?"99+":unread}</span>:undefined)}
       {rp.ui.commentsBtn&&squareBtn("msg",`Chapter comments (${chapterCommentTotal})`,()=>setReaderDrawer("comments"),
        chapterCommentTotal>0?<span className="absolute -right-1.5 -top-1.5 rounded-full bg-sky-500 px-1.5 py-px text-[10px] font-bold text-white" aria-hidden="true">{chapterCommentTotal>99?"99+":chapterCommentTotal}</span>:undefined)}
       {squareBtn("users",`Translation source: ${curSource.label}. Switch source`,()=>setReaderDrawer("source"))}
       {rp.ui.reload&&squareBtn("reload","Reload chapter",()=>{q.refetch();showToast("Chapter reloaded.");})}
       {rp.ui.fullscreen&&squareBtn("maximize","Toggle fullscreen",toggleFullscreen)}
      </div>
      <button className="absolute left-1/2 top-3 max-w-[58vw] -translate-x-1/2 truncate rounded-lg px-3 py-2.5 text-sm font-medium text-white shadow-lg sm:max-w-md sm:px-4"
       style={{background:"rgba(28,28,28,.88)",backdropFilter:"blur(8px)"}} onClick={()=>openSeries(seriesId)} aria-label={`Series: ${s.title}`}>{s.title}</button>
      {(rp.ui.clock||rp.ui.battery)&&<div className="ml-auto hidden items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white/90 sm:flex" style={{background:"rgba(28,28,28,.72)"}}>
       {rp.ui.clock&&clockNow&&<span>{clockNow}</span>}
       {rp.ui.battery&&batteryPct!==null&&<span className="inline-flex items-center gap-1"><Icon n="battery" size={15}/>{batteryPct}%</span>}
      </div>}
     </div>
    </div>
    <div className={`reader-fade-b fixed inset-x-0 bottom-0 z-40 pb-safe ${readerChrome?"":"chrome-off"}`}>
     <div className="flex items-center gap-1.5 px-2 pb-3 min-[400px]:gap-2 min-[400px]:px-3">
      {rp.ui.capture
       ?squareBtn("crop","Capture page",capturePage)
       :<span className="h-11 w-11 shrink-0" aria-hidden="true"/>}
      <div className="mx-auto flex min-w-0 items-center gap-1.5 min-[400px]:gap-2">
       <button className="flex h-11 w-11 items-center justify-center rounded-xl border text-white shadow-lg transition-transform active:scale-90 disabled:opacity-35"
        style={{background:"rgba(28,28,28,.88)",borderColor:"rgba(255,255,255,.09)"}} aria-label="Previous chapter" disabled={!prev}
        onClick={()=>prev&&openChapter(seriesId,prev.id)}><span style={{transform:"rotate(180deg)",display:"inline-flex"}}><Icon n="chev" size={19}/></span></button>
       {rp.ui.chapterProgress
        ?<button className="h-11 min-w-[104px] truncate rounded-xl border px-2 text-sm font-semibold text-white shadow-lg transition-transform active:scale-95 min-[400px]:min-w-[132px] min-[400px]:px-4"
          style={{background:"rgba(28,28,28,.88)",borderColor:"rgba(255,255,255,.09)"}} onClick={()=>setReaderDrawer("chapters")}
          aria-label={`Chapter ${c.number} of ${chapterNumbers[chapterNumbers.length-1]} from ${curSource.label}. Open chapter list`}>Chapter {c.number} / {chapterNumbers[chapterNumbers.length-1]}</button>
        :<span className="min-w-[104px] min-[400px]:min-w-[132px]" aria-hidden="true"/>}
       <button className="flex h-11 w-11 items-center justify-center rounded-xl border text-white shadow-lg transition-transform active:scale-90 disabled:opacity-35"
        style={{background:"rgba(28,28,28,.88)",borderColor:"rgba(255,255,255,.09)"}} aria-label="Next chapter" disabled={!next}
        onClick={()=>next&&openChapter(seriesId,next.id)}><Icon n="chev" size={19}/></button>
      </div>
      {squareBtn("sliders","Reader settings",()=>setReaderDrawer("settings"))}
     </div>
    </div>
    {rp.ui.pageProgress&&<div className="page-indicator pointer-events-none fixed bottom-20 left-1/2 z-40 -translate-x-1/2 rounded-md px-2.5 py-1 font-mono text-xs font-semibold text-white"
     style={{background:"rgba(28,28,28,.85)",opacity:indicatorOn?1:0}} aria-hidden={!indicatorOn}>
     {curPage+1} / {c.pages} · {c.number} / {chapterNumbers[chapterNumbers.length-1]} · {curSource.label}</div>}
   </>);
  // ----- settings sheets -----
  const segBtn=(active:boolean)=>({background:active?"color-mix(in srgb,var(--accent) 28%,transparent)":"var(--input)",borderColor:active?"var(--accent)":"transparent",color:"var(--on-raised)"});
  const directionRow=(
   <div>
    <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em]" style={{color:"var(--dim)"}}>Reading Direction</div>
    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Reading direction">
     {[["RTL","Right to left"],["Vertical","Vertical scroll"],["LTR","Left to right"]].map(([v,label])=>(
      <button key={v} role="radio" aria-checked={rp.direction===v} aria-label={label}
       className="flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-xs font-semibold trans-soft active:scale-95" style={segBtn(rp.direction===v)}
       onClick={()=>{setReaderPref({direction:v});setDragX(0);setZoom({scale:1,x:0,y:0});haptic();}}>
       <span className="flex items-end gap-1" aria-hidden="true">
        {[0,1,2].map(i=><span key={i} className="block w-2.5 rounded-sm border" style={{height:v==="Vertical"?10+i*5:16,borderColor:"currentColor",opacity:v==="RTL"?1-i*0.3:v==="LTR"?0.4+i*0.3:0.55+i*0.2}}/>)}
       </span>{v}</button>))}
    </div>
   </div>);
  const swipeRow=(
   <div>
    <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em]" style={{color:"var(--dim)"}}>Swipe Mode</div>
    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Swipe mode">
     {[["Snap","Pages snap into place"],["Free","Free swipe with momentum"]].map(([v,label])=>(
      <button key={v} role="radio" aria-checked={rp.swipeMode===v} aria-label={label}
       className="flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-semibold trans-soft active:scale-95" style={segBtn(rp.swipeMode===v)}
       onClick={()=>{setReaderPref({swipeMode:v});haptic();}}>
       <Icon n={v==="Snap"?"squareCheck":"share"} size={16}/>{v}</button>))}
    </div>
   </div>);
  const menuRow=(icon:string,label:string,sheet:string)=>(
   <button key={sheet} className="flex w-full items-center gap-3.5 border-b py-3.5 text-left text-[15px] font-medium transition-colors hover:text-sky-300" style={{borderColor:"var(--border-soft)"}}
    onClick={()=>setReaderDrawer(sheet)} aria-label={`Open ${label} settings`}>
    <span style={{color:"var(--text-soft)"}}><Icon n={icon} size={20}/></span><span className="flex-1">{label}</span>
    <span style={{color:"var(--faint)"}}><Icon n="chev" size={17}/></span></button>);
  const toggleRow=(icon:string,label:string,key:string)=>(
   <div key={key} className="flex items-center gap-3.5 border-b py-3" style={{borderColor:"var(--border-soft)"}}>
    <span style={{color:"var(--text-soft)"}}><Icon n={icon} size={20}/></span>
    <span className="flex-1 text-[15px] font-medium">{label}</span>
    <button role="switch" aria-checked={!!rp.ui[key]} aria-label={label} className="relative h-7 w-12 shrink-0 rounded-full transition-colors"
     style={{background:rp.ui[key]?"var(--accent)":"var(--border-strong)"}}
     onClick={()=>{setReaderPref({ui:{[key]:!rp.ui[key]}});haptic();}}>
     <span className="toggle-knob absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow" style={{transform:rp.ui[key]?"translateX(20px)":"translateX(0)"}}/></button>
   </div>);
  const sheetTitle=(title:string,back:boolean)=>(
   <div className="mb-2 flex items-center gap-2">
    {back&&<button className="flex h-9 w-9 items-center justify-center rounded-full transition-transform active:scale-90" style={{background:"var(--input)"}}
      aria-label="Back to settings" onClick={()=>setReaderDrawer("settings")}><span style={{transform:"rotate(180deg)",display:"inline-flex"}}><Icon n="chev" size={17}/></span></button>}
    <h2 className="flex-1 text-xl font-bold">{title}</h2>
    <button className="flex h-9 w-9 items-center justify-center rounded-full transition-transform active:scale-90" style={{background:"var(--input)"}}
     aria-label="Close settings" onClick={()=>setReaderDrawer("")}><Icon n="x" size={16}/></button>
   </div>);
  const sheetContent=()=>{
   switch(readerDrawer){
    case "settings":return <div>{sheetTitle("Settings",false)}
     <div className="space-y-5">{directionRow}{swipeRow}</div>
     <nav className="mt-2" aria-label="Reader settings sections">
      {menuRow("book","Reader","reader")}{menuRow("contrast","Graphics","graphics")}{menuRow("sliders","Interface","interface")}
      {menuRow("msg","Comments","comments")}{menuRow("gauge","Performance","performance")}{menuRow("list","Chapters","chapters")}
      {menuRow("users","Translation source — "+curSource.label,"source")}
     </nav></div>;
    case "reader":return <div>{sheetTitle("Reader",true)}
     <div className="space-y-5">{directionRow}{swipeRow}
      <div>
       <div className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em]" style={{color:"var(--dim)"}}>
        Tap Layout <span className="flex gap-1" aria-hidden="true">{[0,1,2,3,4,5].map(i=><span key={i} className="h-1.5 w-1.5 rounded-full" style={{background:i===0?"var(--accent2)":"var(--border-strong)"}}/>)}</span></div>
       <div className="flex overflow-hidden rounded-xl border text-sm font-semibold" style={{borderColor:"var(--border)",background:"var(--surface-alt)"}} aria-label="Tap zones: left previous, center menu, right next">
        <span className="flex-1 py-3 text-center">←&nbsp; PREV</span>
        <span className="flex-1 border-x py-3 text-center" style={{borderColor:"var(--border)"}}>▤&nbsp; MENU</span>
        <span className="flex-1 py-3 text-center">NEXT&nbsp; →</span>
       </div>
       <p className="mt-1.5 text-xs" style={{color:"var(--faint)"}}>{rtl?"Right-to-left: the left zone goes to the next page.":"Tap the sides to turn pages, the center to show or hide controls. Double-tap or pinch to zoom."}</p>
      </div>
      <div>
       <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em]" style={{color:"var(--dim)"}}>Page Span</div>
       <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Page span">
        {["Single","Spread"].map(v=>(
         <button key={v} role="radio" aria-checked={rp.pageSpan===v} className="flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-semibold trans-soft active:scale-95"
          style={segBtn(rp.pageSpan===v)} onClick={()=>{setReaderPref({pageSpan:v});setPageIdx(p=>Math.floor(p/(v==="Spread"?2:1))*(v==="Spread"?2:1));haptic();}}>
          <Icon n="book" size={16}/>{v}</button>))}
       </div>
      </div>
      <button className="flex w-full items-center gap-3.5 py-2 text-left text-[15px] font-medium hover:text-sky-300"
       onClick={async()=>{try{await navigator.clipboard.writeText(`${s.title} — Chapter ${c.number} (page ${curPage+1}/${c.pages}) on Suica\n${absoluteUrl({name:"reader",seriesId,chapterId})}`);showToast("Chapter link copied.");}catch{showToast("Could not copy on this device.");}}}>
       <Icon n="link" size={19}/>Copy permalink</button>
      <div className="border-t pt-3" style={{borderColor:"var(--border-soft)"}}>
       <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em]" style={{color:"var(--dim)"}}>Tools</div>
       <div className="flex flex-wrap gap-2">
        <button className="ghost inline-flex items-center gap-2 text-sm" onClick={()=>setReaderDrawer("find")}><Icon n="search" size={15}/>Find</button>
        <button className="ghost inline-flex items-center gap-2 text-sm" onClick={()=>setReaderDrawer("passages")}><Icon n="quote" size={15}/>Saved passages</button>
        <button className="ghost inline-flex items-center gap-2 text-sm" aria-pressed={data.likedChapterIds.includes(chapterId)} onClick={()=>act("likeChapter",{id:chapterId})}><Icon n="heart" size={15}/>{data.likedChapterIds.includes(chapterId)?"Liked":"Like chapter"}</button>
        <button className="ghost inline-flex items-center gap-2 text-sm" onClick={()=>act("bookmark",{seriesId,status:bookmarkOf(seriesId)?.status||"Reading"})}><Icon n="bookmark" size={15}/>Bookmark</button>
        <button className="ghost inline-flex items-center gap-2 text-sm" onClick={capturePage}><Icon n="star" size={15}/>Save moment</button>
        {isNovel&&expOn("expListenMode")&&<button className="ghost inline-flex items-center gap-2 text-sm" aria-pressed={ttsOn} onClick={()=>void speak(lines.join(". "),chapterId)}><Icon n={ttsOn?"pause":"headphones"} size={15}/>{ttsOn?"Stop listening":isPremium?"Listen":"Listen · Premium"}</button>}
        <button className="ghost inline-flex items-center gap-2 text-sm" disabled={offlineBusy===chapterId}
         aria-pressed={offlineChapters.some((x:D)=>x.chapterId===chapterId)}
         onClick={()=>void downloadOffline(chapterId)}><Icon n="download" size={15}/>{offlineBusy===chapterId?"Downloading…":offlineChapters.some((x:D)=>x.chapterId===chapterId)?"Downloaded offline":"Download offline"+(isPremium?"":" · Premium")}</button>
        {c.earlyAccess&&<span className="inline-flex items-center gap-1 rounded border border-sky-400/50 bg-sky-500/15 px-2 py-1 text-xs font-bold text-sky-200"><Icon n="zap" size={12}/>Early access{c.scheduledAt?" · publishes "+new Date(c.scheduledAt).toLocaleString():""}</span>}
       </div>
       {!paged&&<div className="mt-4"><div className="mb-1.5 text-sm">Auto-scroll</div>
        <div className="flex gap-1.5">{[[0,"Off"],[1,"Slow"],[2,"Medium"],[4,"Fast"]].map(([v,l]:D)=><button key={l} className={`chip ${autoScroll===v?"on":""}`} aria-pressed={autoScroll===v} onClick={()=>setAutoScroll(v)}>{l}</button>)}</div></div>}
       <button className="ghost mt-4 w-full" onClick={()=>act("pref",{key:"reader",value:JSON.stringify({direction:rp.direction,swipeMode:rp.swipeMode,pageSpan:rp.pageSpan,readerWidth,readerGap,novelTheme,novelFont,novelSize,novelLine})})}>Save reader settings to account</button>
      </div>
     </div></div>;
    case "graphics":return <div>{sheetTitle("Graphics",true)}
     <div className="space-y-5">
      <label className="block text-sm font-medium">Brightness — {rp.brightness}%
       <Slider min={40} max={130} step={5} className="range-pill mt-1 w-full" aria-label="Brightness" value={rp.brightness} onChange={e=>setReaderPref({brightness:Number(e.target.value)})}/></label>
      <label className="block text-sm font-medium">Contrast — {rp.contrast}%
       <Slider min={60} max={140} step={5} className="range-pill mt-1 w-full" aria-label="Contrast" value={rp.contrast} onChange={e=>setReaderPref({contrast:Number(e.target.value)})}/></label>
      <div className="flex items-center gap-3.5">
       <span style={{color:"var(--text-soft)"}}><Icon n="contrast" size={20}/></span>
       <span className="flex-1 text-[15px] font-medium">Grayscale pages</span>
       <button role="switch" aria-checked={!!rp.grayscale} aria-label="Grayscale pages" className="relative h-7 w-12 shrink-0 rounded-full transition-colors"
        style={{background:rp.grayscale?"var(--accent)":"var(--border-strong)"}} onClick={()=>setReaderPref({grayscale:!rp.grayscale})}>
        <span className="toggle-knob absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow" style={{transform:rp.grayscale?"translateX(20px)":"translateX(0)"}}/></button>
      </div>
      {!paged&&<>
       <label className="block text-sm font-medium">Page width — {readerWidth}px
        <Slider min={420} max={1100} step={20} className="range-pill mt-1 w-full" aria-label="Page width" value={readerWidth} onChange={e=>setReaderWidth(Number(e.target.value))}/></label>
       <label className="block text-sm font-medium">Page gap — {readerGap}px
        <Slider min={0} max={64} step={4} className="range-pill mt-1 w-full" aria-label="Page gap" value={readerGap} onChange={e=>setReaderGap(Number(e.target.value))}/></label>
      </>}
      {isNovel&&<>
       <div><div className="mb-2 text-sm font-medium">Theme</div>
        <div className="flex flex-wrap gap-2">{[["Midnight","#111418"],["Black","#000"],["Sepia","#f3e9d2"],["Paper","#fafafa"],["Velvet","#2a1030"],["Ocean","#06283d"],["Forest","#0e2a1a"],["Rose","#3d1220"]].map(([name,bg])=>{const locked=PREMIUM_NOVEL_THEMES.includes(name||"")&&!isPremium;return(
         <button key={name} aria-label={`${name} theme${locked?" (Premium)":""}`} aria-pressed={novelTheme===name} data-tip={locked?name+" · Premium":name} data-tip-pos="bottom"
          className="relative h-10 w-10 rounded-full border-2 transition-transform hover:scale-110" style={{background:bg,borderColor:novelTheme===name?"var(--accent2)":"var(--border-strong)",opacity:locked?.55:1}}
          onClick={()=>locked?showToast("The "+name+" reader theme is Premium-only."):setNovelTheme(name||"Midnight")}>
          {locked&&<span className="absolute inset-0 flex items-center justify-center text-white"><Icon n="lock" size={13}/></span>}</button>);})}</div>
        <div className="mt-1 text-xs" style={{color:"var(--dim)"}}>{novelTheme}{PREMIUM_NOVEL_THEMES.includes(novelTheme)?" · Premium theme":""}{!isPremium?" · Velvet, Ocean, Forest & Rose are Premium":""}</div></div>
       <div><div className="mb-1.5 text-sm font-medium">Font</div>
        <div className="flex flex-wrap gap-1.5">{["Serif","Sans","Mono","Rounded","Elegant","Book","Humanist"].map(f=>{const locked=PREMIUM_NOVEL_FONTS.includes(f)&&!isPremium;return(
         <button key={f} className={`chip ${novelFont===f?"on":""}`} aria-pressed={novelFont===f}
          aria-label={`${f} font${locked?" (Premium)":""}`}
          style={{fontFamily:f==="Serif"||f==="Book"?"Georgia,serif":f==="Elegant"?"Palatino,serif":f==="Mono"?"ui-monospace,monospace":"inherit",opacity:locked?.6:1}}
          onClick={()=>locked?showToast("The "+f+" font is Premium-only."):setNovelFont(f)}>{f}{locked?" · Premium":""}</button>);})}</div></div>
       <label className="block text-sm font-medium">Text size — {novelSize}px
        <Slider min={14} max={26} step={1} className="range-pill mt-1 w-full" aria-label="Text size" value={novelSize} onChange={e=>setNovelSize(Number(e.target.value))}/></label>
       <label className="block text-sm font-medium">Line height — {novelLine.toFixed(1)}
        <Slider min={1.4} max={2.4} step={0.1} className="range-pill mt-1 w-full" aria-label="Line height" value={novelLine} onChange={e=>setNovelLine(Number(e.target.value))}/></label>
      </>}
     </div></div>;
    case "interface":return <div>{sheetTitle("Interface",true)}
     <div>
      {toggleRow("clock","Clock","clock")}{toggleRow("battery","Battery","battery")}{toggleRow("scrollbar","Scrollbar","scrollbar")}
      {toggleRow("sparkle","UI Animation","uiAnimation")}{toggleRow("vibrate","Haptic feedback","haptic")}{toggleRow("tap","Double tap","doubleTap")}
      {toggleRow("image","Image long press","longPress")}{toggleRow("crop","Capture button","capture")}{toggleRow("maximize","Fullscreen","fullscreen")}
      {toggleRow("home","Home Button","home")}{toggleRow("bell","Notification button","notification")}{toggleRow("reload","Reload button","reload")}
      {toggleRow("msg","Comments button","commentsBtn")}{toggleRow("gauge","Progress bar","progressBar")}{toggleRow("hash","Page progress","pageProgress")}
      {toggleRow("book","Chapter progress","chapterProgress")}
     </div></div>;
    case "performance":return <div>{sheetTitle("Performance",true)}
     <div className="mb-1 text-[11px] font-bold uppercase tracking-[0.14em]" style={{color:"var(--dim)"}}>Chapter buffering</div>
     <p className="text-sm leading-relaxed" style={{color:"var(--dim)"}}>Each page image loads on its own: a page stays behind a placeholder until its image is ready, while pages that finished show right away. Novel chapters open right away.</p>
    </div>;
    case "source":return <div>{sheetTitle("Translation source",true)}
     <p className="mb-3 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
      You are reading <b style={{color:"var(--text)"}}>{curSource.label}</b> ({SOURCE_TYPE_LABEL[curSource.type]||curSource.type}).
      Switching keeps you on chapter {c.number} when that source has it.</p>
     <div className="space-y-2">
      {readerSources.map((src:D)=>{
       const active=src.key===curSource.key;
       const hasThis=src.nums.includes(c.number);
       const pct=src.totalVotes?Math.round(src.votes/src.totalVotes*100):0;
       return <div key={src.key} className="rounded-2xl border p-3.5"
        style={{borderColor:active?"var(--accent)":"var(--border-soft)",
         background:active?"color-mix(in srgb,var(--accent) 12%,transparent)":"transparent"}}>
        <div className="flex items-center gap-2">
         <b className="min-w-0 flex-1 truncate">{src.label}</b>
         <span className="shrink-0 rounded px-1.5 py-px text-[10px] font-bold uppercase tracking-wide"
          style={{background:"color-mix(in srgb,var(--accent) 18%,transparent)",color:"var(--accent-soft)"}}>
          {SOURCE_TYPE_LABEL[src.type]||src.type}</span>
         {active&&<span className="shrink-0 text-xs font-bold text-sky-300">Reading</span>}
        </div>
        <p className="mt-1 text-[13px]" style={{color:"var(--dim)"}}>
         {src.range} · covers {src.nums.length} of {src.totalNumbers} chapter numbers ({src.coverage}%)
         {hasThis?" · has Ch. "+c.number:" · no Ch. "+c.number+" yet"}</p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full" style={{background:"var(--border)"}}
         role="progressbar" aria-label={`Coverage of ${src.label}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={src.coverage}>
         <div className="progress-fill h-full rounded-full" style={{transform:`scaleX(${Math.min(100,Math.max(0,src.coverage))/100})`,
          background:"linear-gradient(90deg,var(--accent-deep),var(--accent2))"}}/>
        </div>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
         {!active&&<button className="btn !py-1.5 text-sm" onClick={()=>switchSource(src)}>
          Switch to {src.label}</button>}
         <button className={(src.voted?"btn":"ghost")+" inline-flex items-center gap-1.5 !py-1.5 text-sm"}
          aria-pressed={src.voted} aria-label={`Vote for ${src.label} translation`}
          onClick={()=>me?act("sourceVote",{seriesId,sourceKey:src.key}):setAuthOpen(true)}>
          <Icon n="thumb" size={14}/>{src.voted?"Voted":"Vote"} · {fmt(src.votes)}{src.totalVotes?" ("+pct+"%)":""}
         </button>
        </div>
       </div>;})}
     </div>
     <p className="mt-3 text-xs leading-relaxed" style={{color:"var(--dim)"}}>
      One vote per reader per series. Prev/next chapter stays on your source when it has that chapter.</p>
    </div>;
    case "chapters":{const groups:D[]=[];
     for(let i=0;i<chs.length;i+=10)groups.push(chs.slice(i,i+10));
     const toggleRead=(id:number)=>{const next=readChapters.includes(id)?readChapters.filter(x=>x!==id):[...readChapters,id];
      setReadChapters(next);localStorage.setItem("suica-read-chapters",JSON.stringify(next));};
     return <div>{sheetTitle("Chapters",true)}
      {groups.map((grp:D,gi:number)=>(
       <div key={gi} className="mb-3">
        <div className="sticky top-0 z-10 py-1.5 text-[11px] font-bold uppercase tracking-[0.14em]" style={{color:"var(--dim)",background:"var(--surface-deep)"}}>
         Chapters {grp[0].number} – {grp[grp.length-1].number}</div>
        {[...grp].reverse().map((x:D)=>{const active=x.id===chapterId;const read=readChapters.includes(x.id)||data.history.some((h:D)=>h.chapterId===x.id);return(
         <div key={x.id} className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 transition-colors" style={active?{background:"color-mix(in srgb,var(--accent) 18%,transparent)",boxShadow:"inset 3px 0 0 var(--accent2)"}:{}}>
          <button role="checkbox" aria-checked={read} aria-label={`Mark chapter ${x.number} as ${read?"unread":"read"}`}
           className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 trans-soft active:scale-90"
           style={{borderColor:read?"var(--accent)":"var(--muted)",background:read?"var(--accent)":"transparent",color:read?"var(--on-accent)":"var(--dim)"}} onClick={()=>toggleRead(x.id)}>
           {read&&<Icon n="check" size={14}/>}</button>
          <button className="min-w-0 flex-1 text-left" onClick={()=>openChapter(seriesId,x.id)} aria-current={active?"true":undefined}>
           <span className="block truncate text-[15px] font-medium" style={{color:active?"var(--accent-soft)":read?"var(--dim)":"#fff"}}>
            Chapter {x.number}{x.title?" — "+x.title:""}</span>
           <span className="block text-xs" style={{color:"var(--faint)"}}>{x.pages} pages · {sourceOf(x).label}</span>
          </button>
          <span className="shrink-0 text-xs" style={{color:"var(--faint)"}}>{ago(x.createdAt)}</span>
         </div>);})}
       </div>))}
     </div>;}
    case "comments":return <div>{sheetTitle(`Chapter comments (${chapterCommentTotal})`,true)}
     <div className="space-y-3">{commentForm(seriesId,chapterId)}
      {chapterComments.length?chapterComments.map((x:D)=>commentBlock(x)):emptyState(3,"msg","No comments yet","Be the first to say what you thought of this chapter.")}</div></div>;
    case "find":return <div>{sheetTitle("Find in chapter",true)}
     <div className="space-y-3">
      <label className="block text-sm font-medium">Find in this chapter
       <input autoFocus className="inp mt-1" placeholder="Search text…" aria-label="Find in chapter" value={findQ} onChange={e=>setFindQ(e.target.value)}/></label>
      {findQ.trim()&&<p className="text-sm" style={{color:"var(--dim)"}}>
       {lines.join(" ").toLowerCase().split(findQ.trim().toLowerCase()).length-1} match(es) highlighted in the text.</p>}
      {findQ.trim()&&<button className="ghost w-full" onClick={()=>setFindQ("")}>Clear search</button>}
      <p className="text-xs leading-relaxed" style={{color:"var(--faint)"}}>Matches light up blue in the chapter. Works best in the novel reader; panel dialogue is searched too.</p>
     </div></div>;
    case "passages":return <div>{sheetTitle("Saved passages",true)}
     <div className="space-y-3">
      {data.moments.filter((m:D)=>m.seriesId===seriesId).length
       ?data.moments.filter((m:D)=>m.seriesId===seriesId).map((m:D)=>(
        <figure key={m.id} className="panel p-3">
         <blockquote className="border-l-2 pl-3 font-serif text-sm leading-relaxed" style={{borderColor:"var(--accent)"}}>“{m.note}”</blockquote>
         <figcaption className="mt-1.5 text-xs" style={{color:"var(--dim)"}}>{ago(m.createdAt)}</figcaption></figure>))
       :emptyState(3,"quote","No passages saved","Long-press a page, or hover a paragraph in the novel reader, to keep a passage here.")}
     </div></div>;
    case "paragraph":return <div>{sheetTitle(`Paragraph ${paraIdx+1}`,false)}
     <div className="space-y-3">
      <p className="rounded-xl border p-3 font-serif text-sm leading-relaxed" style={{borderColor:"var(--border)",background:"var(--surface)"}}>
       <span className="mr-1.5 rounded bg-sky-500/20 px-1.5 py-0.5 font-sans text-[11px] font-bold text-sky-200">¶{paraIdx+1}</span>
       {lines[paraIdx]||"Paragraph"}</p>
      {me?<form className="panel p-3" onSubmit={e=>{e.preventDefault();if(paraBody.trim()){act("comment",{seriesId,chapterId,kind:"comment",body:"¶"+(paraIdx+1)+" "+paraBody.trim()});setParaBody("");}}}>
        <label className="sr-only" htmlFor="para-comment">Comment on paragraph {paraIdx+1}</label>
        <textarea id="para-comment" className="inp" rows={3} placeholder={`Comment on paragraph ${paraIdx+1}…`} value={paraBody} onChange={e=>setParaBody(e.target.value)}/>
        <div className="mt-2 text-right"><button className="btn" disabled={!paraBody.trim()}>Post</button></div></form>
       :needLogin("comment on paragraphs")}
      {data.comments.filter((x:D)=>x.chapterId===chapterId&&String(x.body).startsWith("¶"+(paraIdx+1)+" ")).length
       ?data.comments.filter((x:D)=>x.chapterId===chapterId&&String(x.body).startsWith("¶"+(paraIdx+1)+" ")).map((x:D)=>commentBlock(x))
       :emptyState(3,"msg","No paragraph comments","Got something to say about this exact paragraph? Start it here.")}
     </div></div>;
    default:return null;
   }};
  const novelArticle=()=>{
   const themes:Record<string,{bg:string;fg:string;dim:string}>={Midnight:{bg:"#111418",fg:"#e8e8e8",dim:"#9aa3ad"},Black:{bg:"#000",fg:"#f5f5f5",dim:"#a3a3a3"},Sepia:{bg:"#f3e9d2",fg:"#3d2f1e",dim:"#7a6a52"},Paper:{bg:"#fafafa",fg:"#1a1a1a",dim:"#666"},Velvet:{bg:"#2a1030",fg:"#f3e8ff",dim:"#c4a6d9"},Ocean:{bg:"#06283d",fg:"#e0f2fe",dim:"#8fc3dd"},Forest:{bg:"#0e2a1a",fg:"#e6f4ea",dim:"#9fc7ab"},Rose:{bg:"#3d1220",fg:"#ffe4ec",dim:"#e0a6b8"}};
   const th=(PREMIUM_NOVEL_THEMES.includes(novelTheme)&&!isPremium?themes.Midnight:themes[novelTheme])||themes.Midnight!;
   const fonts:Record<string,string>={Serif:"Georgia,'Times New Roman',serif",Sans:"Inter,system-ui,sans-serif",Mono:"ui-monospace,Menlo,monospace",Rounded:"'Segoe UI',system-ui,sans-serif",Elegant:"Palatino,'Palatino Linotype','Book Antiqua',serif",Book:"'Book Antiqua',Palatino,Georgia,serif",Humanist:"'Segoe UI',Verdana,Geneva,sans-serif"};
   const fontFamily=PREMIUM_NOVEL_FONTS.includes(novelFont)&&!isPremium?fonts.Serif:fonts[novelFont];
   const blocks=novelBlockList.length?novelBlockList:[{html:"<p>The story continues.</p>",text:"The story continues."}];
   const paraComments=(i:number)=>data.comments.filter((x:D)=>x.chapterId===chapterId&&String(x.body).startsWith("¶"+(i+1)+" "));
   // Sorot hasil pencarian di dalam HTML tersanitasi tanpa merusak format:
   // hanya node teks yang dibungkus <mark>.
   const highlightHtml=(html:string)=>{
    const q=findQ.trim();if(!q)return html;
    try{
     const doc=new DOMParser().parseFromString(html,"text/html");
     const walker=doc.createTreeWalker(doc.body,NodeFilter.SHOW_TEXT);
     const nodes:Text[]=[];let node:Node|null;
     while((node=walker.nextNode()))nodes.push(node as Text);
     const re=new RegExp("("+q.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+")","ig");
     for(const textNode of nodes){
      const parts=textNode.data.split(re);
      if(parts.length<2)continue;
      const frag=doc.createDocumentFragment();
      for(const part of parts){
       if(part.toLowerCase()===q.toLowerCase()){
        const mark=doc.createElement("mark");mark.className="find-hit";mark.textContent=part;frag.append(mark);
       }else frag.append(doc.createTextNode(part));}
      textNode.replaceWith(frag);}
     return doc.body.innerHTML;
    }catch{return html;}};
   const adEveryPara=Math.min(50,Math.max(1,Number(data.site?.adReaderEveryParagraphs)||8));
   return <article className="novel-article mx-auto rounded-2xl px-5 py-8 transition-colors duration-300 sm:px-10" style={{maxWidth:Math.min(readerWidth,720),background:th.bg,color:th.fg,fontFamily,fontSize:novelSize,lineHeight:novelLine}}>
    <p className="mb-1 text-center text-xs font-bold uppercase tracking-[0.25em]" style={{color:th.dim}}>{s.title}</p>
    <h1 className="mb-8 text-center text-2xl font-black">Chapter {c.number}{c.title?" — "+c.title:""}</h1>
    {blocks.map((block,i:number)=>{const pc=paraComments(i);const l=block.text;return(
     <div key={i}>
     <div className="group relative">
      <div className="novel-reader-block mb-6 cursor-pointer rounded-lg px-2 py-1 transition-colors hover:bg-sky-500/10"
       onClick={e=>{if(!(e.target as HTMLElement).closest("a"))setParaIdx(i);}}>
       <div data-no-i18n className="novel-rich" dangerouslySetInnerHTML={{__html:highlightHtml(block.html)}}/>
      </div>
      <div className={`para-actions absolute -right-1 top-0 flex gap-1 sm:-right-3 ${paraIdx===i?"show":""}`}>
       <button className="ghost !p-1.5" data-tip="Listen" aria-label={`Listen to paragraph ${i+1}`} disabled={!l} onClick={()=>void speak(l,chapterId)}><Icon n="headphones" size={15}/></button>
       <button className="ghost !p-1.5" data-tip="Save passage" aria-label={`Save paragraph ${i+1} as a passage`} disabled={!l} onClick={()=>act("moment",{seriesId,chapterId,note:l.slice(0,280)})}><Icon n="bookmark" size={15}/></button>
       <button className="ghost relative !p-1.5" data-tip="Paragraph comments" aria-label={`Comments on paragraph ${i+1}`} onClick={()=>{setParaIdx(i);setReaderDrawer("paragraph");}}>
        <Icon n="msg" size={15}/>{pc.length>0&&<span className="absolute -right-1.5 -top-1.5 rounded-full bg-sky-500 px-1 text-[9px] font-bold text-white">{pc.length}</span>}</button>
      </div></div>
     {/* Iklan sela paragraf: tiap N paragraf, tidak setelah paragraf terakhir.
         Indeks paragraf (komentar ¶) tidak berubah. */}
     {(i+1)%adEveryPara===0&&i+1<blocks.length&&adSlot("in reader","reader")}
     </div>);})}
    <p className="mt-2 text-center text-sm" style={{color:th.dim}}>— End of chapter {c.number} —</p>
   </article>;};
  const screens=Array.from({length:Math.ceil(c.pages/step)},(_,i)=>i*step);
  const baseX=rtl?(curPage/step)*W:-(curPage/step)*W;
  readerKeyRef.current=(e:KeyboardEvent)=>{if(readerDrawer){if(e.key==="Escape")setReaderDrawer("");return;}
   if(e.key==="ArrowRight")paged?pageStep(rtl?-1:1):next&&openChapter(seriesId,next.id);
   else if(e.key==="ArrowLeft")paged?pageStep(rtl?1:-1):prev&&openChapter(seriesId,prev.id);
   else if(e.key==="Escape")setReaderChrome(v=>!v);};
  // Badan reader (paged + vertikal, termasuk slot iklan sela halaman dan
  // sesudah bab): halaman komik tampil per gambar begitu siap (panel()),
  // novel langsung tampil. Iklan sela tetap di posisinya selagi halaman
  // di sekitarnya masih placeholder.
  const readerBody=paged
    ?<div ref={viewportRef} className="absolute inset-0 overflow-hidden" style={{touchAction:"none"}}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
      <div className="absolute inset-0" style={{transform:`scale(${zoom.scale}) translate(${zoom.x/Math.max(1,zoom.scale)}px,${zoom.y/Math.max(1,zoom.scale)}px)`,transition:gestureRef.current?"none":"transform .38s cubic-bezier(.22,1,.36,1)",filter:graphicsFilter}}>
       <div className={`page-track absolute top-0 flex h-full ${rtl?"right-0 flex-row-reverse":"left-0"}`}
        style={{transform:`translateX(${baseX+dragX}px)`,transition:trackAnim?"transform .48s cubic-bezier(.22,1,.36,1)":"none"}}
        onTransitionEnd={()=>setTrackAnim(false)}>
        {screens.map(first=>(
         <div key={first} className="flex h-full shrink-0 items-center justify-center gap-1" style={{width:W}}>
          {panel(first,step===2)}
          {step===2&&first+1<c.pages&&panel(first+1,true)}
         </div>))}
       </div>
      </div>
     </div>
    :<div ref={scrollRef} className={`reader-scroll absolute inset-0 overflow-y-auto px-2 pb-28 pt-24 ${rp.ui.scrollbar?"":"hide-scrollbar"}`}
      onScroll={onVerticalScroll}
      onClick={e=>{if(!(e.target as HTMLElement).closest("button,a,input,select,textarea,label"))setReaderChrome(v=>!v);}}>
      <div style={{filter:isNovel?"none":graphicsFilter}}>
       {isNovel?novelArticle()
        :<div>{Array.from({length:c.pages},(_,i)=>{const adEvery=Math.min(50,Math.max(1,Number(data.site?.adReaderEveryPages)||5));
          return <div key={i}>
           <div className="mx-auto w-full" style={{maxWidth:readerWidth,marginBottom:readerGap}}>{panel(i)}</div>
           {/* Iklan sela halaman: tiap N halaman, tidak setelah halaman
               terakhir; nomor/progres halaman tidak ikut bergeser. */}
           {(i+1)%adEvery===0&&i+1<c.pages
            &&<div className="mx-auto w-full px-1" style={{maxWidth:readerWidth}}>{adSlot("in reader","reader")}</div>}
          </div>;})}</div>}
      </div>
      <div className="mx-auto mt-6 flex max-w-xl flex-col gap-2 px-2">
       {next?<button className="btn py-3" onClick={()=>openChapter(seriesId,next.id)}>Next chapter — Ch. {next.number}</button>
        :<button className="btn py-3" onClick={()=>openSeries(seriesId)}>You are all caught up — back to series</button>}
       <button className="ghost py-2.5" onClick={()=>setReaderDrawer("comments")}>Chapter comments ({chapterCommentTotal})</button>
       {adSlot("after chapter")}
      </div>
     </div>;
  return <main className={`fixed inset-0 overflow-hidden ${rp.ui.uiAnimation?"":"no-anim"}`} style={{background:"#000"}}
   aria-label={`Reading ${s.title} chapter ${c.number}`}>
   {readerBody}
   {chrome}
   {readerDrawer&&<>
    <div className="modal-backdrop fixed inset-0 z-50 bg-black/55" onClick={()=>setReaderDrawer("")}/>
    <div className="sheet-pop fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] w-full max-w-[560px] flex-col rounded-t-[28px] border-t shadow-2xl pb-safe"
     style={{background:"var(--surface-deep)",borderColor:"var(--border)"}} role="dialog" aria-modal="true" aria-label={`Reader ${readerDrawer}`}>
     <div className="flex justify-center pb-1 pt-2.5" aria-hidden="true"><span className="h-1.5 w-11 rounded-full" style={{background:"var(--border-strong)"}}/></div>
     <div key={readerDrawer} className={`${readerDrawer==="settings"?"":"subsheet-pop"} min-h-0 overflow-y-auto px-5 pb-6 pt-1`}>
      {sheetContent()}
     </div>
    </div>
   </>}
  </main>;
 };
 // ---------- Community: chat rooms + forum + DM ----------
 // Desktop: sidebar kiri bersama (Chats / Forums / Active groups / DM),
 // chat dua panel, forum tiga kolom (sidebar | feed | rail ringkasan).
 // Mobile (<760px): Community membuka daftar full-screen (Direct
 // messages / Chats / Forums / Active groups); room, DM, forum Home,
 // kategori, dan search adalah layar sendiri dengan tombol back.
 // Pola layout saja dari referensi; tanpa branding/konten referensi.
 const communityPage=(detailId?:number)=>{
  const rooms:[string,string,string,string][]=[
   ["general","General","hash","Everyday chat about what you're reading."],
   ["recommendations","Recommendations","star","Ask for your next read, or share a hidden gem."],
   ["manga","Manga","book","Manga talk, new chapters, and favorites."],
   ["manhwa","Manhwa","book","Manhwa talk, new chapters, and favorites."],
   ["novels","Novels","book","Light novels and web novels, chapter by chapter."],
   ["spoilers","Spoilers","eye","Big reveals live here. Enter at your own risk."],
   ["art","Art","image","Fan art, covers, and illustration talk."],
   ["off-topic","Off-topic","coffee","Anything that is not about series."],
   ["announcements","Announcements","megaphone","Site news from the admins."]];
  const cats=["Reviews","General","Off-topic","Recommendations","Theories","New Series","Content Requests","Help","Feedback"];
  const isMobile=viewportW<760;
  const mode=detailId?"forums":commMode;
  const blockedNames:string[]=me?(data.blocked||[]):[];
  const isBlocked=(uid:number)=>blockedNames.includes(userById(uid)?.username);
  const roomMsgs=(id:string)=>data.posts.filter((p:D)=>p.channel===id&&!isBlocked(p.userId));
  const room=rooms.find(r=>r[0]===channel)||rooms[0]!;
  const feedAll=[...roomMsgs(channel)].reverse();
  const feed=commChatQ.trim()
   ?feedAll.filter((p:D)=>((p.body||"")+" "+dname(userById(p.userId))).toLowerCase().includes(commChatQ.trim().toLowerCase()))
   :feedAll;
  const pinnedMsgs=feedAll.filter((p:D)=>p.pinned);
  const mutedRooms:string[]=(data.prefs.commMutedRooms||"").split(",").filter(Boolean);
  const dmChannelFor=(name:string)=>{const u=data.users.find((x:D)=>x.username===name);
   return me&&u?"dm:"+Math.min(me.id,u.id)+":"+Math.max(me.id,u.id):"";};
  const dmPosts=dmUser?data.posts.filter((p:D)=>p.channel===dmChannelFor(dmUser)):[]; 
  const acceptedDms=(data.prefs.dmAccepted||"").split(",").filter(Boolean);
  const dmRequests=me?[...new Set(data.posts.filter((p:D)=>/^dm:\d+:\d+$/.test(p.channel)&&p.channel.split(":").slice(1).map(Number).includes(me.id)&&p.userId!==me.id)
   .map((p:D)=>userById(p.userId)?.username).filter((n:D)=>n&&!acceptedDms.includes(n)&&!data.blocked.includes(n)))] as string[]:[];
  const dmPartners=me?[...new Set(data.posts
   .filter((p:D)=>/^dm:\d+:\d+$/.test(p.channel)&&p.channel.split(":").slice(1).map(Number).includes(me.id))
   .map((p:D)=>{const pair=p.channel.split(":").slice(1).map(Number);
    return userById(pair[0]===me.id?pair[1]:pair[0])?.username;})
   .filter((n:D)=>n&&!data.blocked.includes(n)
    &&(acceptedDms.includes(n)||data.posts.some((p:D)=>p.channel===dmChannelFor(n)&&p.userId===me.id))))] as string[]:[];
  const openDm=(name:string)=>{if(!me){setAuthOpen(true);return;}
   if(data.prefs.dmAttested!=="1"){setAttestFor(name);setAttestChecked(false);return;}
   setDmUser(name);setDmTab("Chats");setCommMode("dm");setCommDmPicker(false);
   if(isMobile)setCommMobileView("dm");if(detailId)go({name:"community"});};
  const activeGroups=[...data.groups]
   .sort((a:D,b:D)=>(b.rep||0)-(a.rep||0)||(b.members||0)-(a.members||0)).slice(0,6);
  const likedIds=(data.prefs.likedCommunityPosts||"").split(",").filter(Boolean);
  const dislikedIds=(data.prefs.dislikedCommunityPosts||"").split(",").filter(Boolean);
  const savedIds=(data.prefs.savedCommunityPosts||"").split(",").filter(Boolean);
  const followingIds:number[]=data.followingUserIds||[];
  const adultHiddenLocal=(x:D)=>!!x.adult&&safeMode&&me?.role!=="admin"&&x.userId!==me?.id;
  const allForum=(data.communityPosts||[]).filter((x:D)=>!isBlocked(x.userId)&&!adultHiddenLocal(x));
  const scoreOf=(x:D)=>x.score??((x.likes||0)-(x.dislikes||0));
  const tagsOf=(x:D):string[]=>Array.isArray(x.tags)?x.tags:String(x.tags||"").split(",").filter(Boolean);
  const bodyText=(x:D)=>novelContentToText(x.body||"");
  const bodyHtml=(x:D)=>sanitizeNovelHtml(
   normalizeNovelContent(x.body||"",{allowedImageSrc:isHttpsImageSrc}),
   {allowedImageSrc:isHttpsImageSrc});
  const hotScore=(x:D)=>(scoreOf(x)*3+(x.commentCount||0)*2+(x.views||0)*0.1
   +(followingIds.includes(x.userId)?6:0))
   /Math.pow(Math.max(1,(Date.now()-new Date(x.createdAt).getTime())/3600000)+2,1.2);
  const sortPosts=(rows:D[],sort:string)=>[...rows].sort((a:D,b:D)=>
   (b.pinned?1:0)-(a.pinned?1:0)||(sort==="Top"?scoreOf(b)-scoreOf(a)||(b.views||0)-(a.views||0)
   :sort==="New"||sort==="Latest"?new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()
   :sort==="Old"?new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime()
   :hotScore(b)-hotScore(a)));
  const feedPosts=(opts:{tab?:string;cat?:string;tag?:string;q?:string;sort?:string})=>{
   let rows=allForum;
   if(opts.cat&&opts.cat!=="All")rows=rows.filter((x:D)=>x.category===opts.cat);
   if(opts.tab==="Following")rows=rows.filter((x:D)=>followingIds.includes(x.userId)||x.userId===me?.id);
   if(opts.tag&&opts.tag!=="All")rows=rows.filter((x:D)=>tagsOf(x).some(t=>t.toLowerCase()===opts.tag!.toLowerCase()));
   const q=(opts.q||"").trim().toLowerCase();
   if(q)rows=rows.filter((x:D)=>(x.title+" "+bodyText(x)+" "+tagsOf(x).join(" ")+" "
    +dname(userById(x.userId))+" "+x.category).toLowerCase().includes(q));
   return sortPosts(rows,opts.sort||(opts.tab==="Latest"?"Latest":"Hot"));};
  const detailRaw=detailId?(data.communityPosts||[]).find((x:D)=>x.id===detailId):null;
  const detail=detailRaw&&!(detailRaw.adult&&safeMode&&me?.role!=="admin"&&detailRaw.userId!==me?.id)?detailRaw:null;
  const markSeen=(key:string)=>{const next={...commSeen,[key]:Date.now()};
   setCommSeen(next);try{localStorage.setItem("suica-comm-seen",JSON.stringify(next));}catch{/* abaikan */}};
  const roomUnread=(id:string)=>{const last=roomMsgs(id)[0];
   return !!last&&last.userId!==me?.id&&new Date(last.createdAt).getTime()>(commSeen["room:"+id]||0);};
  const forumUnread=(cat?:string)=>allForum.filter((x:D)=>(!cat||x.category===cat)
   &&x.userId!==me?.id&&new Date(x.createdAt).getTime()>(commSeen[cat?"forum:"+cat:"forum:Home"]||0)).length;
  const purpleBadge=(n:number)=>n>0?<span className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-black leading-none text-white"
   style={{background:"#7c3aed"}} aria-label={n+" unread"}>{n>99?"99+":n}</span>:null;
  const unreadDot=<span className="h-2 w-2 shrink-0 rounded-full" style={{background:"#7c3aed"}} aria-label="Unread messages"/>;
  const pickImage=async(file:File|undefined,set:(v:D)=>void,setBusy:(v:boolean)=>void,setErr:(v:string)=>void)=>{
   if(!file)return;setErr("");
   if(!["image/jpeg","image/png","image/webp","image/gif"].includes(file.type)){
    setErr("Images must be JPG, PNG, WebP, or GIF.");return;}
   if(file.size>25*1024*1024){setErr("That image is over 25 MB. Pick a smaller one.");return;}
   setBusy(true);
   try{const prepared=await (await loadLazyTools()).compressPageImage(file);
    if(prepared.blob.size>2500000)throw new Error("That image is still too big after compression (max 2.5 MB).");
    set({name:file.name,url:URL.createObjectURL(prepared.blob),
     dataBase64:await blobToBase64(prepared.blob),mimeType:prepared.mime});
   }catch(e){setErr(e instanceof Error?e.message:"We couldn't read that image. Try a different file.");}
   setBusy(false);};
  const imgPayload=(img:D)=>img?{imageBase64:img.dataBase64,imageMimeType:img.mimeType}:{};
  const uploadForumImage=async(file:File):Promise<string>=>{
   if(!token)throw new Error("Sign in to upload images.");
   if(file.size>25*1024*1024)throw new Error("That image is over 25 MB. Pick a smaller one.");
   const prepared=await (await loadLazyTools()).compressPageImage(file);
   if(prepared.blob.size>2500000)throw new Error("That image is still too big after compression (max 2.5 MB).");
   const r=await api.act({token,kind:"communityImageUpload",payload:JSON.stringify(
    {imageBase64:await blobToBase64(prepared.blob),imageMimeType:prepared.mime})});
   if(!r.ok||!r.data)throw new Error(r.message||"Image upload failed. Try again.");
   return r.data;};
  const copyPostLink=async(x:D)=>{
   try{await navigator.clipboard.writeText(absoluteUrl({name:"communityPost",id:x.id}));
    showToast("Link copied — paste it anywhere to share.");}
   catch{void shareLink({name:"communityPost",id:x.id},x.title);}};
  const chip=(label:string,adult=false)=>(<span className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold"
   style={adult?{background:"#dc2626",color:"#fff"}:{background:"var(--input)",color:"var(--dim)"}}>{label}</span>);
  const openRoom=(id:string)=>{setChannel(id);setCommMode("chats");setCommReplyTo(null);
   setCommChatSearchOpen(false);setCommChatQ("");setCommChatPinOpen(false);markSeen("room:"+id);
   if(isMobile)setCommMobileView("chat");if(detailId)go({name:"community"});};
  const openForumHome=()=>{setCommCat("All");setCommMode("forums");setCommTagFilter("All");
   markSeen("forum:Home");if(isMobile)setCommMobileView("forumHome");
   if(detailId)go({name:"community"});};
  const openCategory=(c:string)=>{setCommCat(c);setCommMode("forums");setCommTagFilter("All");
   setCommSort("Hot");markSeen("forum:"+c);
   if(isMobile)setCommMobileView("forumCategory");if(detailId)go({name:"community"});};
  const openForumSearch=()=>{setCommMode("forums");
   if(isMobile)setCommMobileView("forumSearch");
   else window.setTimeout(()=>document.getElementById("comm-forum-search")?.focus(),60);
   if(detailId)go({name:"community"});};
  const startNewPost=(category?:string)=>{
   if(!me){setAuthOpen(true);return;}
   if(!site.communityPostingEnabled&&me.role!=="admin"){
    showToast("Community posting is off for now.");return;}
   const cat=category&&cats.includes(category)?category
    :commCat!=="All"?commCat:"General";
   setCommForm(f=>({...f,category:cat}));setCommFormOpen(true);
   if(isMobile)setCommMobileView(cat===commCat&&commCat!=="All"?"forumCategory":"forumHome");};
  // ----- Sidebar desktop -----
  const sideHead=(label:string)=>(<h3 className="px-2 pb-1 pt-3 text-[11px] font-black uppercase tracking-wider first:pt-1"
   style={{color:"var(--dim)"}}>{label}</h3>);
  const sideBtn=(active:boolean)=>({background:active?"color-mix(in srgb,var(--accent) 20%,transparent)":"transparent",
   color:active?"var(--text)":"var(--dim)"});
  const sideRow=(key:string,icon:string,label:string,sub:string,active:boolean,
   onClick:()=>void,trailing?:D)=>(
   <button key={key} className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition hover:bg-white/5"
    style={sideBtn(active)} aria-current={active?"page":undefined} onClick={onClick}>
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{background:"var(--input)",color:"var(--accent-soft)"}}><Icon n={icon} size={16}/></span>
    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold" style={{color:"var(--text)"}}>{label}</span>
     {sub&&<span className="block truncate text-xs">{sub}</span>}</span>{trailing}</button>);
  const sidebar=<nav className="panel h-fit p-2 lg:sticky lg:top-20" aria-label="Community">
   {sideHead("Chats")}
   {rooms.map(([id,label,icon])=>{const msgs=roomMsgs(id);const last=msgs[0];
    return sideRow(id,icon,label,last?ago(last.createdAt)+" · "+msgs.length+" messages":"No messages yet",
     mode==="chats"&&channel===id,()=>openRoom(id),roomUnread(id)?unreadDot:null);})}
   {sideHead("Forums")}
   {sideRow("home","home","Home","For you, latest, and following",
     mode==="forums"&&commCat==="All"&&!detailId,openForumHome,purpleBadge(forumUnread()))}
   {sideRow("search","search","Search","Find threads, tags, and readers",false,openForumSearch)}
   {cats.map(c=>sideRow(c,c==="Reviews"?"star":"hash",c==="Reviews"?"Reviews":"#"+c,"",
     mode==="forums"&&commCat===c,()=>openCategory(c),purpleBadge(forumUnread(c))))}
   {sideHead("Active groups")}
   {activeGroups.length?activeGroups.map((g:D)=>(
    <button key={g.id} className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition hover:bg-white/5"
     onClick={()=>openGroup(g.id)}>
     <GroupIcon g={g} size={30} round/>
     <span className="min-w-0 flex-1"><span data-no-i18n className="block truncate text-sm font-semibold">{g.name}</span>
      <span className="block truncate text-xs" style={{color:"var(--dim)"}}>{fmt(g.members||0)} members · {fmt(g.rep||0)} rep</span></span>
    </button>)):<p className="px-2 py-1 text-sm" style={{color:"var(--dim)"}}>No groups yet.</p>}
   <div className="mt-2 border-t pt-2" style={{borderColor:"var(--border)"}}>
    {sideRow("dm","msg","Direct messages","",mode==="dm",
     ()=>{setCommMode("dm");if(detailId)go({name:"community"});},
     dmRequests.length?purpleBadge(dmRequests.length):null)}
   </div>
  </nav>;
  // ----- Chat room -----
  const REACTIONS=["❤️","👍","😂","😮","😢","🔥","👏","🎉"];
  const timeOf=(d:D)=>new Date(d).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});
  const dayLabel=(d:D)=>{const dt=new Date(d);const today=new Date();
   const yest=new Date(today.getTime()-86400000);
   return dt.toDateString()===today.toDateString()?"Today"
    :dt.toDateString()===yest.toDateString()?"Yesterday"
    :dt.toLocaleDateString([],{day:"numeric",month:"short",year:"numeric"});};
  const jumpToPresent=()=>{const el=commChatScrollRef.current;
   if(el)el.scrollTo({top:el.scrollHeight,behavior:"smooth"});
   commChatAtBottomRef.current=true;setCommChatAtBottom(true);};
  const chatPane=(mobile:boolean)=>{
   const muted=mutedRooms.includes(channel);
   const headBtn=(icon:string,label:string,active:boolean,onClick:()=>void)=>(
    <button className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition hover:bg-white/5"
     aria-label={label} title={label} aria-pressed={active}
     style={{color:active?"var(--accent-soft)":"var(--dim)"}} onClick={onClick}>
     <Icon n={icon} size={18}/></button>);
   return <section className={mobile
     ?"relative flex min-h-0 flex-1 flex-col overflow-hidden"
     :"panel relative flex h-[calc(100dvh-175px)] min-h-[430px] min-w-0 flex-col overflow-hidden"}
    aria-label={room[1]+" chat"}>
   <header className="flex items-center gap-1 border-b px-2 py-2 sm:px-3" style={{borderColor:"var(--border)"}}>
    {mobile&&<button className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-white/5"
      aria-label="Back to Community" onClick={()=>setCommMobileView("list")}>
      <span className="inline-flex" style={{transform:"rotate(180deg)"}}><Icon n="chev" size={18}/></span></button>}
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{background:"var(--input)",color:"var(--accent-soft)"}}>
     <Icon n={room[2]} size={17}/></span>
    <span className="min-w-0 flex-1">
     <h2 className="truncate text-[16px] font-black leading-tight">{channel==="announcements"?room[1]:"#"+room[1]}</h2>
     <span className="block truncate text-xs" style={{color:"var(--dim)"}}>{room[3]}</span></span>
    {headBtn("bell",muted?"Unmute room notifications":"Mute room notifications",muted,()=>{
      if(!me){setAuthOpen(true);return;}
      const next=muted?mutedRooms.filter(x=>x!==channel):[...mutedRooms,channel];
      act("pref",{key:"commMutedRooms",value:next.join(",")});
      showToast(muted?"Room notifications on.":"Room muted.");})}
    {headBtn("thumbtack","Pinned messages",commChatPinOpen,()=>setCommChatPinOpen(!commChatPinOpen))}
    {headBtn("search","Search in room",commChatSearchOpen,()=>{
      setCommChatSearchOpen(!commChatSearchOpen);if(commChatSearchOpen)setCommChatQ("");})}
   </header>
   {commChatPinOpen&&<div className="border-b px-3 py-2" style={{borderColor:"var(--border-soft)",background:"var(--surface-alt)"}}>
    <p className="mb-1 flex items-center gap-1.5 text-xs font-black uppercase tracking-wider" style={{color:"var(--dim)"}}>
     <Icon n="thumbtack" size={12}/>Pinned</p>
    {pinnedMsgs.length?pinnedMsgs.slice(-3).map((p:D)=>(
     <p key={p.id} className="truncate py-0.5 text-sm"><b>{dname(userById(p.userId))}</b>
      <span style={{color:"var(--dim)"}}> · {p.body||"📷 Image"}</span></p>))
     :<p className="py-0.5 text-sm" style={{color:"var(--dim)"}}>No pinned messages in this room yet.</p>}
   </div>}
   {commChatSearchOpen&&<div className="border-b px-3 py-2" style={{borderColor:"var(--border-soft)"}}>
    <input className="inp !rounded-xl" placeholder={"Search #"+room[1]+"…"} aria-label="Search messages in this room"
     autoFocus value={commChatQ} onChange={e=>setCommChatQ(e.target.value)}/></div>}
   <div ref={commChatScrollRef} className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-3 sm:px-4" aria-live="polite"
    onScroll={e=>{const el=e.currentTarget;
     const at=el.scrollHeight-el.scrollTop-el.clientHeight<60;
     commChatAtBottomRef.current=at;setCommChatAtBottom(at);}}>
    {feed.length?feed.map((p:D,i:number)=>{const u=userById(p.userId);
     const prev=feed[i-1];
     const newDay=!prev||new Date(prev.createdAt).toDateString()!==new Date(p.createdAt).toDateString();
     const grouped=!newDay&&prev.userId===p.userId&&!p.parentId
      &&new Date(p.createdAt).getTime()-new Date(prev.createdAt).getTime()<5*60000;
     const parent=p.parentId?feedAll.find((x:D)=>x.id===p.parentId):null;
     const reacts=Object.entries(p.reactions||{}).filter(([,ids]:D)=>Array.isArray(ids)&&ids.length);
     return <div key={p.id}>
      {newDay&&<div className="flex items-center gap-3 py-3" aria-hidden="true">
       <span className="h-px flex-1" style={{background:"var(--border)"}}/>
       <span className="rounded-full px-2.5 py-0.5 text-[11px] font-bold" style={{background:"var(--input)",color:"var(--dim)"}}>{dayLabel(p.createdAt)}</span>
       <span className="h-px flex-1" style={{background:"var(--border)"}}/></div>}
      <article className={`group rounded-xl px-1 py-1 hover:bg-white/[.03] ${grouped?"":"mt-2.5"}`}>
       {!grouped&&<div className="flex items-center gap-2.5">{userAvatarLink(u,34)}
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
         {authorName(u)}
         <span className="text-xs" style={{color:"var(--dim)"}}>{timeOf(p.createdAt)}</span>
         {!!p.pinned&&chip("📌 Pinned")}{!!p.hidden&&chip("HIDDEN")}</span></div>}
       <div style={{marginLeft:44}} className="min-w-0">
        {parent&&<div className="mb-1 max-w-full truncate rounded-lg border-l-2 px-2 py-1 text-xs"
         style={{borderColor:"#7c3aed",background:"var(--input)",color:"var(--dim)"}}>
         Replying to <b>{dname(userById(parent.userId))}</b>: {parent.body||"📷 Image"}</div>}
        {p.body&&<p data-no-i18n className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{richText(p.body)}</p>}
        {p.imageUrl&&<img src={p.imageUrl} alt="Chat attachment" loading="lazy"
         className="mt-1.5 max-h-72 w-auto max-w-full rounded-xl border object-contain" style={{borderColor:"var(--border)"}}/>}
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
         {reacts.map(([emoji,ids]:D)=><button key={emoji}
          className="flex h-6 items-center rounded-full border px-2 text-xs transition hover:bg-white/5"
          style={me&&ids.includes(me.id)?{borderColor:"var(--accent)",background:"color-mix(in srgb,var(--accent) 18%,transparent)"}:{borderColor:"var(--border)"}}
          aria-pressed={!!me&&ids.includes(me.id)} aria-label={`React ${emoji}, ${ids.length}`}
          onClick={()=>me?act("postReact",{id:p.id,emoji}):setAuthOpen(true)}>{emoji} {ids.length}</button>)}
         {me&&<button className="flex h-6 w-6 items-center justify-center rounded-full border text-xs" style={{borderColor:"var(--border)",color:"var(--dim)",minHeight:0}}
          aria-expanded={reactFor===p.id} aria-label="Add reaction"
          onClick={()=>setReactFor(reactFor===p.id?null:p.id)}>＋</button>}
         {me&&<button className="px-1 text-xs font-medium hover:text-sky-300" style={{color:"var(--dim)"}}
          onClick={()=>setCommReplyTo(p)}>Reply</button>}
         {me?.role==="admin"&&<button className="px-1 text-xs font-medium hover:text-sky-300" style={{color:"var(--dim)"}}
          onClick={()=>act("postPin",{id:p.id})}>{p.pinned?"Unpin":"Pin"}</button>}
         {me&&(p.userId===me.id||me.role==="admin")&&<button className="px-1 text-xs text-red-300"
          onClick={()=>askConfirm("Delete message?","This message will be deleted from this room.",()=>act("postDeleteOwn",{id:p.id}))}>Delete</button>}
         {me&&p.userId!==me.id&&<button className="px-1 text-xs hover:text-red-300" style={{color:"var(--dim)"}}
          onClick={()=>openReport("post",p.id,"message by "+dname(u))}>Report</button>}
        </div>
        {reactFor===p.id&&<div className="mt-1 flex flex-wrap gap-1" role="group" aria-label="Choose reaction">
         {REACTIONS.map(e=><button key={e} className="flex h-9 w-9 items-center justify-center rounded-lg text-lg transition hover:bg-white/10"
          aria-label={`React ${e}`} onClick={()=>{act("postReact",{id:p.id,emoji:e});setReactFor(null);}}>{e}</button>)}</div>}
       </div></article></div>;})
     :<div className="py-14 text-center"><p className="font-bold">{commChatQ?"No messages match that search":"No messages yet"}</p>
       <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>{commChatQ?"Try a different word.":"Start the conversation in #"+room[1]+"."}</p></div>}
   </div>
   {!commChatAtBottom&&<button className="absolute bottom-24 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-sm font-bold text-white shadow-xl"
     style={{background:"#7c3aed"}} onClick={jumpToPresent}>
     Jump to present <Icon n="arrowDown" size={15}/></button>}
   <div className="border-t p-3 pb-safe" style={{borderColor:"var(--border)"}}>
    {!me?needLogin("chat in #"+room[1])
     :channel==="announcements"&&me.role!=="admin"
      ?<p className="flex items-center gap-2 text-sm" style={{color:"var(--dim)"}}><Icon n="lock" size={15}/>Only admins can post in Announcements.</p>
     :!site.communityPostingEnabled&&me.role!=="admin"
      ?<p className="flex items-center gap-2 text-sm" style={{color:"var(--dim)"}}><Icon n="lock" size={15}/>Community posting is off for now. You can still read everything.</p>
     :<form onSubmit={e=>{e.preventDefault();
        if(!postBody.trim()&&!chatImage)return;
        act("post",{channel,body:postBody.trim(),parentId:commReplyTo?.id,...imgPayload(chatImage)});
        setPostBody("");setChatImage(null);setCommReplyTo(null);setEmojiBarFor("");
        commChatAtBottomRef.current=true;}}>
       {commReplyTo&&<div className="mb-2 flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs"
        style={{background:"var(--input)",color:"var(--dim)"}}>
        <span className="min-w-0 flex-1 truncate">Replying to <b>{dname(userById(commReplyTo.userId))}</b>: {commReplyTo.body||"📷 Image"}</span>
        <button type="button" aria-label="Cancel reply" onClick={()=>setCommReplyTo(null)}><Icon n="x" size={14}/></button></div>}
       {chatImage&&<div className="relative mb-2 w-fit max-w-full">
        <img src={chatImage.url} alt={`Attached image ${chatImage.name}`}
         className="block max-h-40 w-auto max-w-full rounded-xl border object-contain" style={{borderColor:"var(--border)"}}/>
        <button type="button" className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full text-white shadow"
         style={{background:"var(--accent)"}} aria-label="Remove attached image" onClick={()=>setChatImage(null)}><Icon n="x" size={14}/></button></div>}
       {chatImageError&&<p className="mb-2 text-sm text-red-300" role="alert">{chatImageError}</p>}
       {emojiBarFor==="comm-chat"&&emojiPicker((txt:string)=>setPostBody(postBody+txt))}
       <div className="flex items-end gap-1.5">
        <label className="ghost flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center !rounded-xl !px-0" title="Attach image">
         {chatImageBusy?<span className="spinner" style={{width:15,height:15,borderWidth:2}}/>:<Icon n="paperclip" size={18}/>}
         <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" aria-label="Attach image file"
          onChange={e=>{void pickImage(e.target.files?.[0],setChatImage,setChatImageBusy,setChatImageError);e.target.value="";}}/></label>
        <input className="inp min-w-0 flex-1 !rounded-xl" placeholder={`Message #${room[1]}…`}
         aria-label={`Message ${room[1]}`} maxLength={1000} value={postBody}
         onChange={e=>setPostBody(e.target.value)}/>
        <button type="button" className="ghost flex h-10 w-10 shrink-0 items-center justify-center !rounded-xl !px-0"
         aria-label="Emoji" aria-expanded={emojiBarFor==="comm-chat"}
         style={emojiBarFor==="comm-chat"?{color:"var(--accent2)",borderColor:"var(--accent)"}:{}}
         onClick={()=>setEmojiBarFor(emojiBarFor==="comm-chat"?"":"comm-chat")}><Icon n="smile" size={18}/></button>
        <button className="btn flex h-10 shrink-0 items-center gap-1.5 !rounded-xl" aria-label="Send message"
         disabled={(!postBody.trim()&&!chatImage)||chatImageBusy}>
         <Icon n="send" size={16}/><span className="hidden sm:inline">Send</span></button>
       </div></form>}
   </div>
  </section>;};
  // ----- Forum: kartu post, vote, menu, composer rich text -----
  const votePill=(x:D)=>{const up=likedIds.includes(String(x.id));
   const down=dislikedIds.includes(String(x.id));
   const btn=(dir:number,icon:string,label:string,on:boolean,color:string)=>(
    <button className="flex h-8 w-8 items-center justify-center rounded-full transition hover:bg-white/10"
     aria-label={label} aria-pressed={on} style={on?{color}:{color:"var(--dim)"}}
     onClick={e=>{e.stopPropagation();if(me)act("communityPostVote",{id:x.id,dir});else setAuthOpen(true);}}>
     <Icon n={icon} size={16}/></button>);
   return <span className="inline-flex items-center rounded-full border" style={{borderColor:"var(--border)",background:"var(--input)"}}>
    {btn(1,"arrowUp","Upvote",up,"var(--accent-soft)")}
    <span className="min-w-6 text-center text-sm font-black" aria-label={"Score "+scoreOf(x)}>{fmt(scoreOf(x))}</span>
    {btn(-1,"arrowDown","Downvote",down,"#f87171")}</span>;};
  const postMenuItems=(x:D)=>{
   const following=followingIds.includes(x.userId);
   const item=(label:string,icon:string,onClick:()=>void,danger=false)=>(
    <button key={label} role="menuitem" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5"
     style={danger?{color:"#fca5a5"}:{color:"var(--text)"}}
     onClick={e=>{e.stopPropagation();setCommMenuId(null);onClick();}}>
     <Icon n={icon} size={15}/>{label}</button>);
   return <>
    {item("Share","share",()=>void copyPostLink(x))}
    {me&&x.userId!==me.id&&item(following?"Unfollow author":"Follow author","user",
      ()=>act("followUser",{id:x.userId}))}
    {me?.role==="admin"&&item(x.pinned?"Unpin":"Pin","thumbtack",()=>act("communityPostPin",{id:x.id}))}
    {me?.role==="admin"&&item(x.closed?"Reopen":"Close","lock",()=>act("communityPostClose",{id:x.id}))}
    {me&&x.userId!==me.id&&item("Report","shield",
      ()=>openReport("communityPost",x.id,"forum post “"+x.title+"”"))}
    {me&&(x.userId===me.id||me.role==="admin")&&item("Delete","trash",
      ()=>askConfirm("Delete post?","This forum post and its comments will be deleted.",
       ()=>{act("communityPostDelete",{id:x.id});if(detailId)go({name:"community"});}),true)}
   </>;};
  const postCard=(x:D,compact=false)=>{const u=userById(x.userId);
   const saved=savedIds.includes(String(x.id));
   const preview=bodyText(x).replace(/\s+/g," ").trim();
   return <article key={x.id} className={`panel relative cursor-pointer transition hover:border-[var(--border-strong)] ${compact?"p-3":"p-4"}`}
    onClick={()=>{setCommMenuId(null);go({name:"communityPost",id:x.id});}}>
    <div className="flex items-start gap-2.5">{userAvatarLink(u,compact?32:38)}
     <span className="min-w-0 flex-1">
      <h3 data-no-i18n className={`break-words font-bold leading-snug ${compact?"text-[15px]":"text-[17px]"}`}>{x.title}</h3>
      <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs" style={{color:"var(--dim)"}}>
       {authorName(u)}
       <span aria-label={fmt(x.views||0)+" views"}>· {fmt(x.views||0)} views</span>
       <button className="font-semibold hover:underline" style={{color:"var(--accent-soft)"}}
        onClick={e=>{e.stopPropagation();openCategory(x.category);}}>#{x.category}</button>
       <span>· {ago(x.createdAt)}</span>
       {x.adult?chip("18+",true):null}{x.pinned&&chip("📌 Pinned")}
       {x.closed&&chip("🔒 Closed")}{x.hidden&&chip("HIDDEN")}</span>
     </span>
     <span className="relative shrink-0" onClick={e=>e.stopPropagation()}>
      <button className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/5"
       aria-label={`More actions for ${x.title}`} aria-haspopup="menu" aria-expanded={commMenuId===x.id}
       style={{color:"var(--dim)"}} onClick={()=>setCommMenuId(commMenuId===x.id?null:x.id)}>
       <Icon n="dots" size={18}/></button>
      {commMenuId===x.id&&<span className="panel dropdown-pop absolute right-0 top-9 z-40 block w-52 max-w-[calc(100vw-2rem)] p-1.5 shadow-2xl" role="menu">
       {postMenuItems(x)}</span>}
     </span></div>
    {preview&&<p className={`mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed ${compact?"line-clamp-2":"line-clamp-3"}`}
     style={{color:"var(--dim)"}}>{preview}</p>}
    {tagsOf(x).length>0&&<div className="mt-2 flex flex-wrap gap-1.5">
     {tagsOf(x).map(t=><button key={t} className="rounded-full border px-2 py-0.5 text-xs font-semibold hover:bg-white/5" style={{borderColor:"var(--border)",color:"var(--dim)",minHeight:0}}
       onClick={e=>{e.stopPropagation();setCommCat(x.category);setCommTagFilter(t);
        if(isMobile)setCommMobileView("forumCategory");}}>#{t}</button>)}</div>}
    {x.imageUrl&&<img src={x.imageUrl} alt="" loading="lazy"
     className={`mt-3 w-full rounded-xl border object-cover ${compact?"max-h-44":"max-h-80"}`} style={{borderColor:"var(--border)"}}/>}
    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-sm" style={{color:"var(--dim)"}}
     onClick={e=>e.stopPropagation()}>
     {votePill(x)}
     <button className="inline-flex h-8 items-center gap-1.5 rounded-full border px-3 hover:bg-white/5"
      style={{borderColor:"var(--border)"}} aria-label={fmt(x.commentCount||0)+" comments"}
      onClick={()=>go({name:"communityPost",id:x.id})}>
      <Icon n="msg" size={15}/>{fmt(x.commentCount||0)}</button>
     <button className="inline-flex h-8 items-center gap-1.5 rounded-full border px-3 hover:bg-white/5"
      style={{borderColor:"var(--border)",...(saved?{color:"var(--accent-soft)"}:{})}}
      aria-pressed={saved}
      onClick={()=>me?act("communityPostSave",{id:x.id}):setAuthOpen(true)}>
      <Icon n="bookmark" size={15}/>{saved?"Saved":"Save"}</button>
    </div></article>;};
  const addTag=(raw:string)=>{
   const tag=raw.replace(/^#+/,"").replace(/[^\p{L}\p{N} _-]/gu," ").replace(/\s+/g," ").trim().slice(0,24).trim();
   if(!tag)return;
   setCommForm(f=>f.tags.length>=3||f.tags.some(t=>t.toLowerCase()===tag.toLowerCase())
    ?f:{...f,tags:[...f.tags,tag]});
   setCommTagInput("");};
  const tagSuggestions=(()=>{const counts=new Map<string,number>();
   for(const x of allForum)for(const t of tagsOf(x))counts.set(t,(counts.get(t)||0)+1);
   return [...counts.entries()].sort((a,b)=>b[1]-a[1]).map(([t])=>t)
    .filter(t=>!commForm.tags.some(s=>s.toLowerCase()===t.toLowerCase())).slice(0,8);})();
  const submitPost=()=>{
   const tags=[...commForm.tags];
   const pending=commTagInput.trim();
   if(pending&&tags.length<3&&!tags.some(t=>t.toLowerCase()===pending.replace(/^#+/,"").toLowerCase()))
    tags.push(pending.replace(/^#+/,"").slice(0,24));
   act("communityPost",{category:commForm.category,title:commForm.title.trim(),
    body:commForm.body,adult:commForm.adult,tags:tags.slice(0,3),...imgPayload(commImage)});
   setCommForm({category:commForm.category,title:"",body:"",adult:false,tags:[]});
   setCommTagInput("");setCommImage(null);setCommFormOpen(false);};
  const newPostForm=(variant:"home"|"category"|"desktop")=>
   <form className="panel space-y-3 p-3.5 sm:p-4" aria-label="New post"
    onSubmit={e=>{e.preventDefault();submitPost();}}>
   <div className="flex flex-wrap items-center gap-2">
    <h3 className="text-[15px] font-black">New post</h3>
    {variant!=="category"&&<Select className="inp !w-auto !rounded-xl !py-1.5 text-sm" aria-label="Post category" value={commForm.category}
     onChange={e=>setCommForm({...commForm,category:e.target.value})}>
     {cats.map(c=><option key={c} value={c}>{c}</option>)}</Select>}
    <div className="ml-auto flex rounded-xl p-1" style={{background:"var(--input)"}} role="tablist" aria-label="Content rating">
     {([["Safe",false],["18+",true]] as [string,boolean][]).map(([label,v])=><button key={label} type="button" role="tab"
      aria-selected={commForm.adult===v} className="rounded-lg px-3 py-1 text-sm font-semibold"
      style={commForm.adult===v?{background:v?"#dc2626":"var(--accent)",color:"#fff"}:{color:"var(--dim)"}}
      onClick={()=>setCommForm({...commForm,adult:v})}>{label}</button>)}
    </div></div>
   {commForm.adult&&me?.role!=="admin"&&data.prefs.adultOptIn!=="1"&&
    <p className="text-sm" style={{color:"var(--dim)"}}>18+ threads need age confirmation first.{" "}
     <button type="button" className="font-semibold text-sky-300 hover:underline"
      onClick={()=>requestSafe(false)}>Switch to 18+ mode</button></p>}
   <input className="inp !rounded-xl" placeholder="Title" aria-label="Post title" maxLength={140}
    value={commForm.title} onChange={e=>setCommForm({...commForm,title:e.target.value})}/>
   <div>
    <div className="flex flex-wrap items-center gap-1.5">
     <span className="text-xs font-bold" style={{color:"var(--dim)"}}>Tags {commForm.tags.length}/3</span>
     {commForm.tags.map(t=><span key={t} className="inline-flex items-center gap-1 rounded-full py-0.5 pl-2.5 pr-1 text-xs font-bold text-white"
       style={{background:"#7c3aed"}}>#{t}
       <button type="button" className="flex h-4 w-4 items-center justify-center rounded-full hover:bg-white/25"
        aria-label={"Remove tag "+t}
        onClick={()=>setCommForm(f=>({...f,tags:f.tags.filter(x=>x!==t)}))}>
        <Icon n="x" size={10}/></button></span>)}
     {commForm.tags.length<3&&<input className="inp !w-36 !rounded-full !px-3 !py-1 text-sm"
       placeholder="Add a tag…" aria-label="Add a tag" maxLength={24}
       value={commTagInput} onChange={e=>setCommTagInput(e.target.value)}
       onKeyDown={e=>{if(e.key==="Enter"||e.key===","){e.preventDefault();addTag(commTagInput);}}}/>}
    </div>
    {tagSuggestions.length>0&&commForm.tags.length<3&&<div className="mt-1.5 flex flex-wrap gap-1.5">
     {tagSuggestions.map(t=><button key={t} type="button"
       className="rounded-full border px-2 py-0.5 text-xs hover:bg-white/5"
       style={{borderColor:"var(--border)",color:"var(--dim)"}}
       onClick={()=>addTag(t)}>#{t}</button>)}</div>}
   </div>
   <NovelRichTextEditor compact value={commForm.body} ariaLabel="Post content"
    placeholder="Write your post…" onUploadImage={uploadForumImage}
    onChange={html=>setCommForm(f=>({...f,body:html}))}/>
   {commImage&&<div className="relative w-fit max-w-full">
    <img src={commImage.url} alt={`Attached image ${commImage.name}`}
     className="block max-h-52 w-auto max-w-full rounded-xl border object-contain" style={{borderColor:"var(--border)"}}/>
    <button type="button" className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full text-white shadow"
     style={{background:"var(--accent)"}} aria-label="Remove attached image" onClick={()=>setCommImage(null)}><Icon n="x" size={14}/></button></div>}
   {commImageError&&<p className="text-sm text-red-300" role="alert">{commImageError}</p>}
   <div className="flex flex-wrap items-center gap-2">
    <label className="ghost flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center !p-0"
     aria-label={commImage?"Replace image":"Add image"} title={commImage?"Replace image":"Add image"}>
     {commImageBusy?<span className="spinner" style={{width:16,height:16,borderWidth:2}}/>:<Icon n="image" size={19}/>}
     <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" aria-label="Attach image file"
      onChange={e=>{void pickImage(e.target.files?.[0],setCommImage,setCommImageBusy,setCommImageError);e.target.value="";}}/></label>
    <span className="flex-1"/>
    <button type="button" className="ghost text-sm" onClick={()=>setCommFormOpen(false)}>Cancel</button>
    <button className="btn inline-flex items-center gap-1.5 text-sm"
     disabled={commForm.title.trim().length<3
      ||(!novelContentToText(commForm.body)&&!/<img[\s>]/.test(commForm.body)&&!commImage)
      ||commImageBusy}>
     <Icon n="send" size={15}/>Post</button>
   </div></form>;
  const categoryChips=<div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar" role="tablist" aria-label="Forum categories">
   {cats.map(c=><button key={c} role="tab" aria-selected={commCat===c}
    className="chip inline-flex shrink-0 items-center gap-1.5"
    style={commCat===c?{background:"var(--accent)",color:"var(--on-accent)",borderColor:"var(--accent)"}:{}}
    onClick={()=>openCategory(c)}>{c==="Reviews"?"Reviews":"#"+c}{purpleBadge(forumUnread(c))}</button>)}
  </div>;
  const forumEmpty=(tab:string)=>tab==="Following"
   ?emptyState(2,"users","Nothing from people you follow yet",
     me?"Follow an author from a post's … menu and their threads will collect here.":"Sign in and follow authors to build your Following feed.",
     me?undefined:"Sign in",me?undefined:()=>setAuthOpen(true))
   :emptyState(2,"msg","No posts here yet",
     "Start the first thread and get things going.",
     me?"New post":undefined,me?()=>startNewPost():undefined);
  // ----- Forum desktop (3 kolom: sidebar | feed ini | rail) -----
  const desktopPosts=commCat==="All"
   ?feedPosts({tab:commFeedTab,q:commSearchQ})
   :feedPosts({cat:commCat,tag:commTagFilter,q:commSearchQ,sort:commSort});
  const forumPane=<section className="min-w-0 space-y-3" aria-label="Forums">
   <div className="flex flex-wrap items-center gap-2">
    <h2 className="min-w-0 flex-1 truncate text-lg font-black">
     {commCat==="All"?"Home":commCat==="Reviews"?"Reviews":"#"+commCat}</h2>
    <span className="relative block w-52 max-w-full">
     <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{color:"var(--dim)"}}><Icon n="search" size={15}/></span>
     <input id="comm-forum-search" className="inp !rounded-xl !py-2 !pl-9 text-sm" placeholder="Search forums…"
      aria-label="Search forums" value={commSearchQ} onChange={e=>setCommSearchQ(e.target.value)}/></span>
    {me&&!commFormOpen&&<button className="btn inline-flex items-center gap-1.5 !rounded-xl text-sm"
     onClick={()=>startNewPost()}><Icon n="plus" size={15}/>New post</button>}
   </div>
   {commCat==="All"
    ?<Segmented className="max-w-md" ariaLabel="Forum feed"
      options={["For you","Latest","Following"]} value={commFeedTab} onChange={setCommFeedTab}/>
    :<div className="flex w-fit rounded-xl p-1" style={{background:"var(--input)"}} role="tablist" aria-label="Sort forum posts">
     {["Hot","Top","New","Old"].map(s=><button key={s} role="tab" aria-selected={commSort===s}
      className="rounded-lg px-3 py-1 text-sm font-medium"
      style={commSort===s?{background:"var(--raised)",color:"var(--on-raised)"}:{color:"var(--dim)"}}
      onClick={()=>setCommSort(s)}>{s}</button>)}</div>}
   {categoryChips}
   {!me&&needLogin("post in the forums — reading is open to everyone")}
   {me&&commFormOpen&&newPostForm("desktop")}
   {desktopPosts.length?desktopPosts.map((x:D)=>postCard(x))
    :commSearchQ?emptyState(2,"search","No threads match that search","Try a different word, tag, or reader.")
    :forumEmpty(commCat==="All"?commFeedTab:"")}
  </section>;
  const rightRail=<aside className="h-fit min-w-0 space-y-3 lg:sticky lg:top-20" aria-label="Chats summary">
   <div className="panel p-3">
    <h3 className="mb-1 flex items-center gap-2 font-bold"><span style={{color:"var(--accent-soft)"}}><Icon n="msg" size={16}/></span>Chats</h3>
    {rooms.slice(0,6).map(([id,label,icon])=>{const msgs=roomMsgs(id);const last=msgs[0];
     return <button key={id} className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition hover:bg-white/5"
      onClick={()=>openRoom(id)}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{background:"var(--input)",color:"var(--accent-soft)"}}><Icon n={icon} size={15}/></span>
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">#{label}</span>
       <span className="block truncate text-xs" style={{color:"var(--dim)"}}>
        {last?dname(userById(last.userId))+": "+(last.body||"📷 Image"):"No messages yet"}</span></span>
      {roomUnread(id)?unreadDot:last&&<span className="shrink-0 text-[11px]" style={{color:"var(--dim)"}}>{ago(last.createdAt)}</span>}
     </button>;})}
   </div>
   <div className="panel p-3">
    <h3 className="mb-1 font-bold">Direct messages</h3>
    <p className="text-sm" style={{color:"var(--dim)"}}>
     {dmRequests.length?dmRequests.length+" message request"+(dmRequests.length===1?"":"s")+" waiting."
      :"Private chats with other readers."}</p>
    <button className="ghost mt-2 w-full text-sm" onClick={()=>setCommMode("dm")}>Open messages</button>
   </div>
  </aside>;
  // ----- DM (attest flow tidak berubah) -----
  const dmRequestsList=<div className="space-y-2">
   {dmRequests.length?dmRequests.map((name:string)=>{const u=data.users.find((x:D)=>x.username===name);const first=data.posts.filter((x:D)=>x.channel===dmChannelFor(name)&&x.userId!==me.id).slice(-1)[0];return(
    <div key={name} className="rounded-xl border p-3" style={{borderColor:"var(--border)"}}>
     <div className="flex items-center gap-2">{userAvatarLink(u,32)}{userLink(u,{fallback:name,className:"min-w-0 flex-1 truncate text-sm font-bold"})}</div>
     {first&&<p className="mt-1.5 line-clamp-2 text-sm" style={{color:"var(--dim)"}}>“{first.body}”</p>}
     <div className="mt-2 flex gap-2">
      <button className="btn flex-1 !py-1.5 text-sm" onClick={()=>{act("pref",{key:"dmAccepted",value:[...acceptedDms,name].join(",")});openDm(name);}}>Accept</button>
      <button className="ghost flex-1 text-sm" onClick={()=>act("block",{name})}>Block</button></div></div>);})
    :emptyState(3,"msg","No message requests","When someone messages you for the first time, it'll wait for you here as a request.")}
  </div>;
  const dmThread=<div className="min-w-0">
   {dmUser?<>
    <div className="mb-2 flex items-center gap-2">
     {userAvatarLink(dmUser,30)}
     <span className="min-w-0 flex-1 truncate text-sm font-semibold">Chat with {userLink(dmUser,{className:"font-semibold"})}</span>
     {isMobile&&<button className="ghost !px-2.5 !py-1 text-xs" onClick={()=>setCommDmPicker(true)}>Change</button>}
    </div>
    <div className="max-h-[46dvh] space-y-2 overflow-y-auto pr-1">
     {dmPosts.length?[...dmPosts].reverse().map((p:D)=>(<div data-no-i18n key={p.id} className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${p.userId===me.id?"ml-auto text-white":""}`} style={{background:p.userId===me.id?"var(--accent)":"var(--input)"}}>{richText(p.body)}</div>))
      :<p className="text-sm" style={{color:"var(--dim)"}}>No messages yet. Say hello and break the ice.</p>}</div>
    <form className="mt-2 flex gap-1.5" onSubmit={e=>{e.preventDefault();if(dmBody.trim()){act("post",{channel:dmChannelFor(dmUser),body:dmBody.trim()});setDmBody("");}}}>
     <input className="inp min-w-0 flex-1 !rounded-xl" placeholder="Message…" aria-label={`Message ${dmUser}`} value={dmBody} onChange={e=>setDmBody(e.target.value)}/>
     <button className="btn shrink-0 !rounded-xl !px-3" disabled={!dmBody.trim()}>Send</button></form>
   </>:<p className="text-sm" style={{color:"var(--dim)"}}>Pick a reader to start chatting.</p>}
  </div>;
  const dmPicker=<div>
   <input className="inp mb-2 !rounded-xl" placeholder="Search readers…" aria-label="Search readers to message"
    autoFocus={isMobile} value={commDmQ} onChange={e=>setCommDmQ(e.target.value)}/>
   <div className="space-y-1">
    {data.users.filter((u:D)=>u.id!==me?.id&&!data.blocked.includes(u.username)
      &&(dname(u)+" "+u.username).toLowerCase().includes(commDmQ.trim().toLowerCase()))
     .slice(0,20).map((u:D)=>(
     <button key={u.id} className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left text-sm hover:bg-white/5"
      style={dmUser===u.username?{background:"color-mix(in srgb,var(--accent) 18%,transparent)"}:{}}
      onClick={()=>openDm(u.username)}>
      <Avatar u={u} size={32}/>
      <span className="min-w-0 flex-1"><span data-no-i18n className="block truncate font-semibold">{dname(u)}</span>
       <span className="block truncate text-xs" style={{color:"var(--dim)"}}>@{u.username} · Level {level(u.exp)}</span></span>
      {dmRequests.includes(u.username)&&purpleBadge(1)}</button>))}
   </div></div>;
  const dmBody2=!me?needLogin("use direct messages")
   :!site.dmEnabled&&me.role!=="admin"
    ?<p className="flex items-center gap-2.5 text-sm" style={{color:"var(--dim)"}}><Icon n="lock" size={16}/>Direct messages are off for now.</p>
   :<>
     <Segmented className="mb-3 max-w-xs" ariaLabel="Message folders" options={["Chats","Requests"]} value={dmTab} onChange={setDmTab}/>
     {dmTab==="Requests"?dmRequestsList
      :isMobile?(commDmPicker||!dmUser?dmPicker:dmThread)
      :<div className="grid gap-4 sm:grid-cols-[220px_minmax(0,1fr)]">
        <div className="space-y-1">{data.users.filter((u:D)=>u.id!==me.id&&!data.blocked.includes(u.username)).slice(0,12).map((u:D)=>(
         <button key={u.id} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-white/5"
          style={dmUser===u.username?{background:"color-mix(in srgb,var(--accent) 18%,transparent)"}:{}} onClick={()=>openDm(u.username)}>
          <Avatar u={u} size={28}/><span data-no-i18n className="min-w-0 flex-1 truncate">{dname(u)}</span>
          {dmRequests.includes(u.username)&&purpleBadge(1)}</button>))}</div>
        {dmThread}</div>}
    </>;
  const dmPane=<section className="panel min-w-0 p-4" aria-label="Direct messages">
   <h2 className="mb-3 flex items-center gap-2 text-lg font-black"><span style={{color:"var(--accent-soft)"}}><Icon n="msg" size={18}/></span>Direct messages</h2>
   {dmBody2}
  </section>;
  // ----- Detail post forum + komentar -----
  const detailPane=detail?(()=>{const u=userById(detail.userId);
   const comments=data.comments.filter((c:D)=>c.communityPostId===detail.id&&!c.parentId&&!isBlocked(c.userId))
    .sort((a:D,b:D)=>new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime());
   const saved=savedIds.includes(String(detail.id));
   const commentRow=(c:D,depth:number)=>{const cu=userById(c.userId);
    const replies=data.comments.filter((x:D)=>x.parentId===c.id)
     .sort((a:D,b:D)=>new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime());
    return <div key={c.id} className={depth?"ml-6 mt-3 border-l pl-3 sm:ml-10":"mt-4"}
     style={depth?{borderColor:"var(--border)"}:{}}>
     <div className="flex items-center gap-2.5">{userAvatarLink(cu,depth?28:34)}
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">{authorName(cu)}
       <span className="text-xs" style={{color:"var(--dim)"}}>{ago(c.createdAt)}</span>
       {!!c.hidden&&chip("HIDDEN")}</span></div>
     <div className="min-w-0" style={{marginLeft:depth?38:44}}>
      {c.body&&<p data-no-i18n className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{richText(c.body)}</p>}
      {c.imageUrl&&<img src={c.imageUrl} alt="Comment attachment" loading="lazy"
       className="mt-2 max-h-72 w-auto max-w-full rounded-xl border object-contain" style={{borderColor:"var(--border)"}}/>}
      <div className="mt-1 flex flex-wrap gap-3 text-[13px]" style={{color:"var(--dim)"}}>
       <button aria-pressed={likedCommentIds.includes(String(c.id))}
        style={likedCommentIds.includes(String(c.id))?{color:"var(--accent-soft)"}:{}}
        onClick={()=>me?act("likeComment",{id:c.id}):setAuthOpen(true)}>▲ {fmt(c.likes||0)}</button>
       {me&&(!detail.closed||me.role==="admin")&&<button className="font-medium hover:text-sky-300"
        onClick={()=>{setCommCommentReplyTo(commCommentReplyTo===c.id?null:c.id);setCommCommentReplyBody("");}}>Reply</button>}
       {me&&(c.userId===me.id||me.role==="admin")&&<button className="text-red-300"
        onClick={()=>askConfirm("Delete comment?","This comment will be deleted.",()=>act("deleteComment",{id:c.id}))}>Delete</button>}
       {me&&c.userId!==me.id&&<button className="hover:text-red-300"
        onClick={()=>openReport("comment",c.id,"comment by "+dname(cu))}>Report</button>}
      </div>
      {commCommentReplyTo===c.id&&<form className="mt-2 flex gap-1.5" onSubmit={e=>{e.preventDefault();
        if(!commCommentReplyBody.trim())return;
        act("comment",{communityPostId:detail.id,parentId:c.id,body:commCommentReplyBody.trim()});
        setCommCommentReplyBody("");setCommCommentReplyTo(null);}}>
       <input className="inp min-w-0 flex-1 !rounded-xl" placeholder={`Reply to ${dname(cu)}…`}
        aria-label="Reply" value={commCommentReplyBody} autoFocus
        onChange={e=>setCommCommentReplyBody(e.target.value)}/>
       <button className="btn shrink-0 !rounded-xl !px-3" disabled={!commCommentReplyBody.trim()}>Reply</button></form>}
      {replies.map((r:D)=>commentRow(r,depth+1))}
     </div></div>;};
   return <section className="min-w-0" aria-label="Forum post">
    <article className="panel p-4 sm:p-5">
     <div className="flex items-start gap-2.5">{userAvatarLink(u,40)}
      <span className="min-w-0 flex-1">
       <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">{authorName(u)}
        {detail.adult?chip("18+",true):chip("Safe")}
        {detail.pinned&&chip("📌 Pinned")}{detail.closed&&chip("🔒 Closed")}{detail.hidden&&chip("HIDDEN")}</span>
       <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs" style={{color:"var(--dim)"}}>
        <span>{fmt(detail.views||0)} views</span>
        <button className="font-semibold hover:underline" style={{color:"var(--accent-soft)"}}
         onClick={()=>openCategory(detail.category)}>#{detail.category}</button>
        <span>· {ago(detail.createdAt)}</span></span>
      </span>
      <span className="relative shrink-0">
       <button className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/5"
        aria-label="More actions for this post" aria-haspopup="menu" aria-expanded={commMenuId===detail.id}
        style={{color:"var(--dim)"}} onClick={()=>setCommMenuId(commMenuId===detail.id?null:detail.id)}>
        <Icon n="dots" size={18}/></button>
       {commMenuId===detail.id&&<span className="panel dropdown-pop absolute right-0 top-9 z-40 block w-52 max-w-[calc(100vw-2rem)] p-1.5 shadow-2xl" role="menu">
        {postMenuItems(detail)}</span>}
      </span></div>
     <h1 className="mt-3 break-words text-xl font-black leading-tight sm:text-2xl">{detail.title}</h1>
     {tagsOf(detail).length>0&&<div className="mt-2 flex flex-wrap gap-1.5">
      {tagsOf(detail).map(t=><button key={t} className="rounded-full border px-2 py-0.5 text-xs font-semibold hover:bg-white/5" style={{borderColor:"var(--border)",color:"var(--dim)",minHeight:0}}
        onClick={()=>{setCommCat(detail.category);setCommTagFilter(t);
         if(isMobile)setCommMobileView("forumCategory");go({name:"community"});}}>#{t}</button>)}</div>}
     {detail.body&&<div data-no-i18n className="novel-rich mt-3 break-words text-[15px] leading-relaxed"
       dangerouslySetInnerHTML={{__html:bodyHtml(detail)}}/>}
     {detail.imageUrl&&<img src={detail.imageUrl} alt="" className="mt-3 max-h-[480px] w-full rounded-xl border object-contain" style={{borderColor:"var(--border)"}}/>}
     <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t pt-3 text-sm" style={{borderColor:"var(--border)",color:"var(--dim)"}}>
      {votePill(detail)}
      <span className="inline-flex h-8 items-center gap-1.5 rounded-full border px-3" style={{borderColor:"var(--border)"}}>
       <Icon n="msg" size={15}/>{fmt(detail.commentCount||0)}</span>
      <button className="inline-flex h-8 items-center gap-1.5 rounded-full border px-3 hover:bg-white/5"
       style={{borderColor:"var(--border)",...(saved?{color:"var(--accent-soft)"}:{})}} aria-pressed={saved}
       onClick={()=>me?act("communityPostSave",{id:detail.id}):setAuthOpen(true)}>
       <Icon n="bookmark" size={15}/>{saved?"Saved":"Save"}</button>
      <button className="inline-flex h-8 items-center gap-1.5 rounded-full border px-3 hover:bg-white/5"
       style={{borderColor:"var(--border)"}} onClick={()=>void copyPostLink(detail)}>
       <Icon n="share" size={15}/>Share</button>
     </div></article>
    <h2 className="mb-1 mt-5 text-base font-black">Comments ({fmt(detail.commentCount||0)})</h2>
    <div className="panel px-4 pb-4 pt-1">
     {comments.length?comments.map((c:D)=>commentRow(c,0))
      :<p className="py-6 text-center text-sm" style={{color:"var(--dim)"}}>No comments yet. Be the first to reply.</p>}
    </div>
    <div className="mt-3">
     {!me?needLogin("comment on this post")
      :detail.closed&&me.role!=="admin"
       ?<p className="panel flex items-center gap-2 p-3.5 text-sm" style={{color:"var(--dim)"}}><Icon n="lock" size={15}/>This thread is closed by the moderators.</p>
      :composer({id:"comm-comment",value:commComment,set:setCommComment,
        placeholder:"Write a comment…",allowImage:true,
        onSubmit:()=>{if(!commComment.trim()&&!commentImage)return;
         act("comment",{communityPostId:detail.id,body:commComment.trim(),
          ...((site.commentImageAttachmentsEnabled||me.role==="admin")&&commentImage
           ?{imageBase64:commentImage.dataBase64,imageMimeType:commentImage.mimeType}:{})});
         setCommComment("");clearCommentImage();setEmojiBarFor("");}})}
    </div>
   </section>;})()
  :<section className="min-w-0">{emptyState(2,"msg","Post not found",
     "This post might have been deleted or hidden — or it's 18+ and your current mode can't show it.",
     "Back to Community",()=>go({name:"community"}))}</section>;
  // ----- Mobile: daftar full-screen + layar turunan -----
  const mobileHead=(label:string,plusLabel:string|null,onPlus:(()=>void)|null)=>(
   <div className="flex items-center gap-2 px-1 pb-1 pt-5">
    <h2 className="min-w-0 flex-1 truncate text-[17px] font-black">{label}</h2>
    {plusLabel&&onPlus&&<button className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/5"
      aria-label={plusLabel} style={{color:"var(--dim)"}} onClick={onPlus}><Icon n="plus" size={19}/></button>}
   </div>);
  const listRow=(key:string,iconNode:D,label:string,sub:string,onClick:()=>void,trailing?:D)=>(
   <button key={key} className="flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left transition hover:bg-white/5 active:bg-white/10"
    onClick={onClick}>{iconNode}
    <span className="min-w-0 flex-1">
     <span className="block truncate text-[15px] font-semibold">{label}</span>
     {sub&&<span className="block truncate text-[13px]" style={{color:"var(--dim)"}}>{sub}</span>}</span>
    {trailing}
    <span className="shrink-0" style={{color:"var(--faint)"}}><Icon n="chev" size={16}/></span></button>);
  const listIcon=(icon:string)=>(
   <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
    style={{background:"var(--input)",color:"var(--accent-soft)"}}><Icon n={icon} size={18}/></span>);
  const mobileList=<main className="mx-auto min-h-[calc(100dvh-9rem)] w-full max-w-[760px] px-3 pb-4" aria-label="Community">
   <div className="flex items-center gap-2 px-1 pt-4">
    <h1 className="flex min-w-0 flex-1 items-center gap-2 text-2xl font-black">
     <span style={{color:"var(--accent-soft)"}}><Icon n="msg"/></span>Community</h1>
    <button className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/5"
     aria-label="Search forums" style={{color:"var(--dim)"}} onClick={openForumSearch}>
     <Icon n="search" size={19}/></button>
   </div>
   {mobileHead("Direct messages","New direct message",()=>{
     if(!me){setAuthOpen(true);return;}
     setCommMode("dm");setDmTab("Chats");setCommDmPicker(true);setCommMobileView("dm");})}
   {listRow("requests",listIcon("mail"),"Requests",
     dmRequests.length?dmRequests.length+" waiting for your reply":"Message requests from new readers",
     ()=>{if(!me){setAuthOpen(true);return;}
       setCommMode("dm");setDmTab("Requests");setCommMobileView("dm");},
     purpleBadge(dmRequests.length))}
   {dmPartners.slice(0,3).map(name=>{const u=data.users.find((x:D)=>x.username===name);
     const last=data.posts.find((p:D)=>p.channel===dmChannelFor(name));
     return listRow("dm-"+name,<Avatar u={u} size={40}/>,dname(u),
      last?(last.userId===me?.id?"You: ":"")+(last.body||"📷 Image"):"",
      ()=>openDm(name),
      last&&<span className="shrink-0 text-[11px]" style={{color:"var(--dim)"}}>{ago(last.createdAt)}</span>);})}
   {mobileHead("Chats",null,null)}
   {(commChatsExpanded?rooms:rooms.slice(0,6)).map(([id,label,icon])=>{
     const msgs=roomMsgs(id);const last=msgs[0];
     return listRow(id,listIcon(icon),"#"+label,
      last?dname(userById(last.userId))+": "+(last.body||"📷 Image"):"No messages yet",
      ()=>openRoom(id),
      <span className="flex shrink-0 items-center gap-2">
       {last&&<span className="text-[11px]" style={{color:"var(--dim)"}}>{ago(last.createdAt)}</span>}
       {roomUnread(id)&&unreadDot}</span>);})}
   {rooms.length>6&&<button className="w-full rounded-2xl px-2 py-2 text-left text-sm font-bold hover:bg-white/5"
     style={{color:"var(--accent-soft)"}} aria-expanded={commChatsExpanded}
     onClick={()=>setCommChatsExpanded(!commChatsExpanded)}>
     {commChatsExpanded?"Show less":"Show more"}</button>}
   {mobileHead("Forums","New forum post",()=>startNewPost())}
   {listRow("f-home",listIcon("home"),"Home","For you, latest, and following",
     openForumHome,purpleBadge(forumUnread()))}
   {listRow("f-search",listIcon("search"),"Search","Find threads, tags, and readers",openForumSearch)}
   {cats.map(c=>listRow("f-"+c,listIcon(c==="Reviews"?"star":"hash"),
     c==="Reviews"?"Reviews":"#"+c,
     allForum.filter((x:D)=>x.category===c).length+" threads",
     ()=>openCategory(c),purpleBadge(forumUnread(c))))}
   {mobileHead("Active groups",null,null)}
   {activeGroups.length?activeGroups.map((g:D)=>listRow("g-"+g.id,
     <GroupIcon g={g} size={40} round/>,g.name,
     fmt(g.members||0)+" members · "+fmt(g.rep||0)+" rep",
     ()=>openGroup(g.id)))
    :<p className="px-2 py-2 text-sm" style={{color:"var(--dim)"}}>No groups yet.</p>}
  </main>;
  const overlay=(label:string,back:()=>void,trailing:D,body:D,ariaLabel:string)=>(
   <div className="fixed inset-0 z-50 flex flex-col" style={{background:"var(--bg)"}} role="dialog" aria-label={ariaLabel}>
    <header className="flex shrink-0 items-center gap-1 border-b px-2 pb-2 pt-safe" style={{borderColor:"var(--border)"}}>
     <button className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg hover:bg-white/5"
      aria-label="Back" onClick={back}>
      <span className="inline-flex" style={{transform:"rotate(180deg)"}}><Icon n="chev" size={19}/></span></button>
     <h2 className="min-w-0 flex-1 truncate text-[17px] font-black">{label}</h2>
     {trailing}
    </header>
    {body}
   </div>);
  const postBtn=(onClick:()=>void)=>(
   <button className="btn inline-flex shrink-0 items-center gap-1 !rounded-full !px-3.5 !py-1.5 text-sm"
    onClick={onClick}><Icon n="plus" size={15}/>Post</button>);
  const homePosts=feedPosts({tab:commFeedTab});
  const mobileForumHome=overlay("Home",()=>setCommMobileView("list"),
   postBtn(()=>{if(commFormOpen)setCommFormOpen(false);else startNewPost();}),
   <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3 pb-safe">
    <Segmented ariaLabel="Forum feed" options={["For you","Latest","Following"]}
     value={commFeedTab} onChange={setCommFeedTab}/>
    {categoryChips}
    {!me&&needLogin("post in the forums — reading is open to everyone")}
    {me&&commFormOpen&&newPostForm("home")}
    {homePosts.length?homePosts.map((x:D)=>postCard(x)):forumEmpty(commFeedTab)}
   </div>,"Forum home");
  const catTags:string[]=[...new Set<string>(allForum.filter((x:D)=>x.category===commCat)
   .flatMap((x:D)=>tagsOf(x)))].slice(0,12);
  const catPosts=feedPosts({cat:commCat,tag:commTagFilter,sort:commSort});
  const mobileCategory=overlay(commCat==="Reviews"?"Reviews":"#"+commCat,
   ()=>setCommMobileView("list"),
   postBtn(()=>{if(commFormOpen)setCommFormOpen(false);else startNewPost(commCat);}),
   <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3 pb-safe">
    <div className="flex rounded-xl p-1" style={{background:"var(--input)"}} role="tablist" aria-label="Sort forum posts">
     {["Hot","Top","New","Old"].map(s=><button key={s} role="tab" aria-selected={commSort===s}
      className="flex-1 rounded-lg px-2 py-1.5 text-sm font-semibold"
      style={commSort===s?{background:"var(--raised)",color:"var(--on-raised)"}:{color:"var(--dim)"}}
      onClick={()=>setCommSort(s)}>{s}</button>)}</div>
    <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar" role="tablist" aria-label="Filter by tag">
     {["All",...catTags].map(t=><button key={t} role="tab" aria-selected={commTagFilter===t}
      className="chip shrink-0"
      style={commTagFilter===t?{background:"#7c3aed",color:"#fff",borderColor:"#7c3aed"}:{}}
      onClick={()=>setCommTagFilter(t)}>{t==="All"?"All":"#"+t}</button>)}
    </div>
    {!me&&needLogin("post in the forums — reading is open to everyone")}
    {me&&commFormOpen&&newPostForm("category")}
    {catPosts.length?catPosts.map((x:D)=>postCard(x,true))
     :emptyState(2,"msg","No posts here yet",
       commTagFilter!=="All"?"No #"+commTagFilter+" threads in "+commCat+" yet."
        :"Start the first "+commCat+" thread.",
       me?"New post":undefined,me?()=>startNewPost(commCat):undefined)}
   </div>,"Forum category "+commCat);
  const searchPosts=commSearchQ.trim()?feedPosts({q:commSearchQ,sort:"New"}):[];
  const mobileSearch=overlay("Search",()=>setCommMobileView("list"),null,
   <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3 pb-safe">
    <span className="relative block">
     <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{color:"var(--dim)"}}><Icon n="search" size={16}/></span>
     <input className="inp !rounded-xl !pl-9" placeholder="Search threads, tags, readers…"
      aria-label="Search forums" autoFocus value={commSearchQ}
      onChange={e=>setCommSearchQ(e.target.value)}/></span>
    {categoryChips}
    {commSearchQ.trim()
     ?(searchPosts.length?searchPosts.map((x:D)=>postCard(x,true))
       :emptyState(2,"search","No threads match that search","Try a different word, tag, or reader."))
     :<p className="px-1 text-sm" style={{color:"var(--dim)"}}>
       Search across every forum category, or pick a category above.</p>}
   </div>,"Forum search");
  const mobileDm=overlay("Direct messages",()=>setCommMobileView("list"),
   <button className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-white/5"
    aria-label="New direct message" style={{color:"var(--dim)"}}
    onClick={()=>{setDmTab("Chats");setCommDmPicker(true);}}><Icon n="plus" size={19}/></button>,
   <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 pb-safe">{dmBody2}</div>,
   "Direct messages");
  const mobileChat=<div className="fixed inset-0 z-50 flex flex-col pt-safe"
   style={{background:"var(--bg)"}} role="dialog" aria-label={room[1]+" chat"}>
   {chatPane(true)}</div>;
  // ----- Return: detail / mobile / desktop -----
  if(detailId){
   if(isMobile)return <main className="mx-auto w-full max-w-[760px] px-3 pb-6">
    <div className="flex items-center gap-1 py-3">
     <button className="inline-flex items-center gap-1 text-sm font-bold hover:underline"
      onClick={()=>go({name:"community"})}>
      <span className="inline-flex" style={{transform:"rotate(180deg)"}}><Icon n="chev" size={16}/></span>Back</button>
     {detail&&<span className="ml-2 truncate text-sm font-semibold" style={{color:"var(--dim)"}}>
      #{detail.category}</span>}
    </div>
    {detailPane}</main>;
   return <main className="mx-auto max-w-[1240px] px-3 pb-6 sm:px-4">
    <div className="mt-5 flex flex-wrap items-center gap-3">
     <h1 className="flex min-w-0 flex-1 items-center gap-2 text-2xl font-black">
      <span style={{color:"var(--accent-soft)"}}><Icon n="msg"/></span>Community</h1>
    </div>
    <div className="mt-4 grid grid-cols-[260px_minmax(0,1fr)] items-start gap-4">
     {sidebar}
     <div>
      <button className="mb-3 inline-flex items-center gap-1 text-sm font-semibold hover:underline"
       onClick={()=>go({name:"community"})}>
       <span className="inline-flex" style={{transform:"rotate(180deg)"}}><Icon n="chev" size={16}/></span>Back to Community</button>
      {detailPane}
     </div>
    </div></main>;
  }
  if(isMobile){
   const inner=commMobileView==="chat"?mobileChat
    :commMobileView==="dm"?mobileDm
    :commMobileView==="forumHome"?mobileForumHome
    :commMobileView==="forumCategory"?mobileCategory
    :commMobileView==="forumSearch"?mobileSearch
    :mobileList;
   return <div key={commMobileView+"-"+(detailId??"")} data-anim="community-content" className="anim-content">{inner}</div>;
  }
  return <main className="mx-auto max-w-[1240px] px-3 pb-6 sm:px-4">
   <div className="mt-5 flex flex-wrap items-center gap-3">
    <h1 className="flex min-w-0 flex-1 items-center gap-2 text-2xl font-black">
     <span style={{color:"var(--accent-soft)"}}><Icon n="msg"/></span>Community</h1>
   </div>
   <div className={`mt-4 grid items-start gap-4 ${mode==="forums"
     ?"grid-cols-[260px_minmax(0,1fr)_300px]":"grid-cols-[260px_minmax(0,1fr)]"}`}>
    {sidebar}
    {mode==="chats"?<div key={mode} data-anim="community-content" className="anim-content min-w-0">{chatPane(false)}</div>:mode==="dm"?<div key={mode} data-anim="community-content" className="anim-content min-w-0">{dmPane}</div>:<>{forumPane}{rightRail}</>}
   </div></main>;
 };
 // ---------- Edit Series ----------
 // Halaman edit satu seri untuk pengelolanya (admin / anggota uploader
 // grup pengelola / pengupload seri; server mengecek ulang di setiap
 // aksi): metadata seri + daftar karakter (tambah/ubah/hapus + gambar).
 // Seri yang baru dibuat mendarat di sini, bukan di upload chapter.
 const editSeriesPage=(id:number)=>{
  const s=seriesById(id);
  if(!s)return editLoadingId===id
   ?<main className="mx-auto max-w-[900px] px-4 pb-4 pt-6" aria-busy="true">
     <h1 className="text-2xl font-black">Edit series</h1>
     <div className="skeleton mt-4 h-64 w-full"/>
     <p className="mt-3 text-sm" style={{color:"var(--dim)"}}>Loading your new series…</p></main>
   :notFoundPage("series");
  const canManage=!!me&&(me.role==="admin"
   ||(canUploadNow()&&(s.uploaderId===me.id||myUploadGroups().some((g:D)=>g.id===s.groupId))));
  const chars=data.characters.filter((c:D)=>c.seriesId===id);
  const field=(label:string,node:ReactNode)=>(
   <label className="block text-sm"><span className="mb-1 block font-medium">{label}</span>{node}</label>);
  const charThumb=(c:D,size=52)=>{
   const art=charPortrait(c,s.title);
   return <span className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl"
    style={{width:size,height:size,
     background:`linear-gradient(165deg,hsl(${c.hue} 62% 44%),hsl(${(c.hue+70)%360} 68% 18%) 72%)`}}
    role="img" aria-label={c.name}>
    {art?<img src={art} alt="" loading="lazy" decoding="async"
      className="absolute inset-0 h-full w-full object-cover"/>
     :<span className="relative text-base font-black tracking-wide text-white drop-shadow">
       {initials(c.name)}</span>}
   </span>;};
  const editingChar=chars.find((c:D)=>c.id===charForm.id);
  const charPreview=charForm.image?.url
   ||(!charForm.removeImage&&editingChar?charPortrait(editingChar,s.title):undefined);
  return <main className="mx-auto max-w-[900px] px-4 pb-10 pt-6">
   <button className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-sky-300"
    onClick={()=>openSeries(id)}>
    <span className="inline-flex" style={{transform:"rotate(180deg)"}}><Icon n="chev" size={16}/></span>
    Back to series</button>
   <div className="flex items-start gap-4">
    <div className="w-16 shrink-0 sm:w-20"><Cover s={s} small/></div>
    <div className="min-w-0 flex-1">
     <h1 className="text-2xl font-black tracking-tight">Edit series</h1>
     <p className="mt-0.5 truncate text-sm" style={{color:"var(--dim)"}}>{s.title}</p>
     {s.approved===0&&<span className="mt-1.5 inline-block rounded bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold text-black">
      Pending approval</span>}
     <div className="mt-3 flex flex-wrap gap-1.5">
      <button className="ghost !py-1.5 text-sm" onClick={()=>openSeries(id)}>View series</button>
      {canManage&&<button className="btn !py-1.5 text-sm" onClick={()=>openChapterUpload(id)}>
       Upload chapters</button>}
      {canManage&&<button className="ghost !py-1.5 text-sm" onClick={()=>pickArt(id,"cover")}>Cover</button>}
      {canManage&&<button className="ghost !py-1.5 text-sm" onClick={()=>pickArt(id,"banner")}>Banner</button>}
     </div>
    </div>
   </div>
   {!me?<div className="mt-5">{needLogin("edit this series")}</div>
   :!canManage?<div className="mt-5">{empty(
     "Only an uploader-group member who manages this series, or an admin, can edit it.")}</div>
   :<>
   <form className="panel mt-5 grid gap-3 p-4 sm:grid-cols-2 sm:p-5"
    onSubmit={e=>{e.preventDefault();void submitEditSeries(id);}}>
    <h2 className="text-lg font-bold sm:col-span-2">Series details</h2>
    {editForm?<>
    {field("Title",<input className="inp" aria-label="Series title" maxLength={120}
      value={editForm.title} onChange={e=>setEditForm({...editForm,title:e.target.value})} required/>)}
    {field("Other names (comma separated)",<input className="inp" aria-label="Other names" maxLength={300}
      value={editForm.altTitles} onChange={e=>setEditForm({...editForm,altTitles:e.target.value})}/>)}
    {field("Type",<Select className="inp" aria-label="Series type" value={editForm.type}
      onChange={e=>setEditForm({...editForm,type:e.target.value})}>
      {TYPES.map(t2=><option key={t2}>{t2}</option>)}</Select>)}
    {field("Status",<Select className="inp" aria-label="Series status" value={editForm.status}
      onChange={e=>setEditForm({...editForm,status:e.target.value})}>
      {STATUSES.map(t2=><option key={t2}>{t2}</option>)}</Select>)}
    {field("Author",<input className="inp" aria-label="Author" maxLength={80}
      value={editForm.author} onChange={e=>setEditForm({...editForm,author:e.target.value})}/>)}
    {field("Artist",<input className="inp" aria-label="Artist" maxLength={80}
      value={editForm.artist} onChange={e=>setEditForm({...editForm,artist:e.target.value})}/>)}
    {field("Genres (comma separated)",<input className="inp" aria-label="Genres" maxLength={300}
      value={editForm.genres} onChange={e=>setEditForm({...editForm,genres:e.target.value})}/>)}
    {field("Tags (comma separated)",<input className="inp" aria-label="Tags" maxLength={300}
      value={editForm.tags} onChange={e=>setEditForm({...editForm,tags:e.target.value})}/>)}
    {field("Year",<input type="number" className="inp" aria-label="Year" min={1900} max={2100}
      value={editForm.year} onChange={e=>setEditForm({...editForm,year:e.target.value})}/>)}
    {field("Source",<><input className="inp" aria-label="Source" maxLength={40}
      list="series-source-options" placeholder="Manual"
      value={editForm.externalSource??"Manual"}
      onChange={e=>setEditForm({...editForm,externalSource:e.target.value})}/>
     <datalist id="series-source-options">
      {["Manual","MangaDex","Naver","Open Library"].map(o=><option key={o} value={o}/>)}
     </datalist></>)}
    <label className="flex items-center gap-2 self-end pb-2 text-sm">
     <Checkbox aria-label="18+ adult content" checked={!!editForm.adult}
      onChange={e=>setEditForm({...editForm,adult:e.target.checked})}/>18+ adult content</label>
    <div className="sm:col-span-2">{field("Synopsis",
     <textarea className="inp" rows={4} aria-label="Synopsis" maxLength={2000}
      value={editForm.synopsis} onChange={e=>setEditForm({...editForm,synopsis:e.target.value})}/>)}</div>
    {editError&&<p className="rounded-xl border border-red-500/50 bg-red-500/10 px-3 py-2.5 text-sm text-red-200 sm:col-span-2"
     role="alert">{editError}</p>}
    <div className="flex flex-wrap gap-2 sm:col-span-2">
     <button className="btn" disabled={editBusy}>{editBusy?"Saving…":"Save series"}</button>
     <button type="button" className="ghost" onClick={()=>openSeries(id)}>Done</button>
    </div>
    </>:<div className="skeleton h-64 sm:col-span-2" aria-busy="true"/>}
   </form>

   <section className="panel mt-4 p-4 sm:p-5" aria-label="Series characters">
    <h2 className="text-lg font-bold">Characters</h2>
    <p className="mt-0.5 text-sm" style={{color:"var(--dim)"}}>
     Add the characters readers will see on the series page. A name is
     enough; an image is optional. With no characters, the section stays
     hidden on the series page.</p>
    {chars.length?<div className="mt-3 space-y-2">
     {chars.map((c:D)=>(
      <div key={c.id} className="flex items-center gap-3 rounded-xl border p-2.5"
       style={{borderColor:"var(--border-soft)",
        background:charForm.id===c.id?"color-mix(in srgb,var(--accent) 12%,transparent)":undefined}}>
       {charThumb(c)}
       <span className="min-w-0 flex-1">
        <b className="block text-sm leading-snug line-clamp-2 [overflow-wrap:anywhere]">{c.name}</b>
        <span className="block text-xs" style={{color:"var(--dim)"}}>{c.role}</span>
       </span>
       <button type="button" className="ghost shrink-0 !px-3 !py-1.5 text-sm" disabled={charBusy}
        aria-label={`Edit character ${c.name}`}
        onClick={()=>{setCharError("");
         setCharForm((f:D)=>{if(f.image?.url)URL.revokeObjectURL(f.image.url);
          return{id:c.id,name:c.name,role:c.role,image:null,removeImage:false};});}}>Edit</button>
       <button type="button" className="ghost shrink-0 !px-3 !py-1.5 text-sm text-red-300" disabled={charBusy}
        aria-label={`Remove character ${c.name}`}
        onClick={()=>askConfirm("Remove character?",
         "“"+c.name+"” will be removed from this series, along with readers' favorites of them.",
         ()=>void deleteCharacter(id,c))}>Remove</button>
      </div>))}
    </div>
    :<p className="mt-3 rounded-xl border border-dashed p-4 text-center text-sm"
      style={{borderColor:"var(--border)",color:"var(--dim)"}}>
      No characters yet — add the first one below.</p>}
    <form className="mt-4 grid gap-3 border-t pt-4 sm:grid-cols-[minmax(0,1fr)_180px]"
     style={{borderColor:"var(--border-soft)"}}
     onSubmit={e=>{e.preventDefault();void submitCharacter(id);}}>
     <h3 className="font-bold sm:col-span-2">
      {charForm.id?"Edit character":"Add a character"}</h3>
     {field("Character name",<input className="inp" aria-label="Character name" maxLength={80}
       placeholder="e.g. Aria Thornvale" value={charForm.name}
       onChange={e=>setCharForm({...charForm,name:e.target.value})} required/>)}
     {field("Role",<Select className="inp" aria-label="Character role" value={charForm.role}
       onChange={e=>setCharForm({...charForm,role:e.target.value})}>
       {["Protagonist","Deuteragonist","Supporting"].map(r=><option key={r}>{r}</option>)}</Select>)}
     <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
      <span className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl"
       style={{background:"var(--surface-alt)"}} role="img"
       aria-label={charForm.name?`Image of ${charForm.name}`:"Character image preview"}>
       {charPreview
        ?<img src={charPreview} alt="" className="absolute inset-0 h-full w-full object-cover"/>
        :<span style={{color:"var(--dim)"}}><Icon n="image" size={22}/></span>}
      </span>
      <span className="flex flex-wrap gap-1.5">
       <button type="button" className="ghost !py-1.5 text-sm" disabled={charBusy}
        onClick={()=>charFileRef.current?.click()}>
        {charPreview?"Replace image":"Add image (optional)"}</button>
       {charPreview&&<button type="button" className="ghost !py-1.5 text-sm text-red-300"
        disabled={charBusy} onClick={clearCharacterImage}>Remove image</button>}
      </span>
      <input ref={charFileRef} type="file" accept="image/jpeg,image/png,image/webp"
       className="sr-only" aria-label="Character image"
       onChange={e=>{void pickCharacterImage(e.target.files?.[0]);e.target.value="";}}/>
     </div>
     {charError&&<p className="rounded-xl border border-red-500/50 bg-red-500/10 px-3 py-2.5 text-sm text-red-200 sm:col-span-2"
      role="alert">{charError}</p>}
     <div className="flex flex-wrap gap-2 sm:col-span-2">
      <button className="btn" disabled={charBusy||!charForm.name.trim()}>
       {charBusy?"Saving…":charForm.id?"Save character":"Add character"}</button>
      {charForm.id!==0&&<button type="button" className="ghost" disabled={charBusy}
       onClick={resetCharacterForm}>Cancel edit</button>}
     </div>
    </form>
   </section>
   </>}
  </main>;};
 const uploadPage=()=>{
  const uploadGroups=myUploadGroups();
  const canUpload=!!me&&(me.role==="admin"||uploadGroups.length>0);
  const mySeries=me?data.series.filter((s:D)=>me.role==="admin"||s.uploaderId===me.id
   ||uploadGroups.some((g:D)=>g.id===s.groupId)):[];
  const myQueue=me?data.chapters.filter((c:D)=>c.status&&c.status!=="published"
   &&(me.role==="admin"||c.uploaderId===me.id||uploadGroups.some((g:D)=>g.id===c.groupId)))
   .sort((a:D,b:D)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()):[];
  const readyCount=myQueue.filter((c:D)=>c.status==="ready"&&c.uploaderId===me?.id).length;
  const stats=data.uploadStats||{trusted:false,submittedToday:0,cap:5};
  const latestApplication=(data.uploaderApplications||[])[0];
  // Source picker: publish under one of your uploader groups (Uploader
  // role+; first group is the default), or — admins only — as Official or
  // with a translator credit. No "publish as myself". The same chapter
  // number can exist once per source; readers switch and vote per source.
  const sourceSelect=(form:D,setForm:(f:D)=>void,label:string,disabled=false)=>{
   const eff=effectiveUploadSource(form);
   return <div className="text-sm"><span className="font-medium">{label}</span>
    <Select className="inp mt-1" aria-label={label} disabled={disabled}
     value={eff.sourceType==="group"?"group:"+eff.groupId:eff.sourceType}
     onChange={e=>{const v=e.target.value;
      if(v.startsWith("group:"))setForm({...form,sourceType:"group",groupId:Number(v.slice(6))});
      else setForm({...form,sourceType:v,groupId:0});}}>
     {uploadGroups.map((g:D)=><option key={g.id} value={"group:"+g.id}>
      {g.name} ({g.type} group · {myGroupRole(g)})</option>)}
     {me?.role==="admin"&&<option value="official">Official</option>}
     {me?.role==="admin"&&<option value="credit">Translator credit…</option>}
    </Select>
    {eff.sourceType==="credit"&&<input className="inp mt-2" aria-label="Translator credit name"
     placeholder="Translator / team name, e.g. Moonlight Scans" maxLength={60} disabled={disabled}
     value={form.sourceName} onChange={e=>setForm({...form,sourceName:e.target.value})}/>}
    <span className="mt-1 block text-xs leading-relaxed" style={{color:"var(--dim)"}}>
     {eff.sourceType==="group"?"It goes out under the group's name, and their Releases tab and points grow as readers finish chapters."
      :eff.sourceType==="official"?"It'll be marked as the Official release on the series page."
      :"It gets credited to that translator or team as a source of its own."}
     {" "}The same chapter number can exist once per source.</span>
   </div>;};
  const pendingApplication=(data.uploaderApplications||[]).find((a:D)=>a.status==="pending");
  const startGroupSheet=startGroupOpen&&(
   <div className="modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
    onClick={()=>{if(!startGroupBusy)setStartGroupOpen(false);}}>
    <form className="sheet-pop panel w-full max-w-xl rounded-b-none rounded-t-3xl p-5 pb-safe shadow-2xl sm:rounded-3xl"
     role="dialog" aria-modal="true" aria-label="Start an uploader group"
     onClick={e=>e.stopPropagation()}
     onSubmit={e=>{e.preventDefault();void submitStartGroup();}}>
     <div className="mx-auto mb-3 h-1.5 w-12 rounded-full sm:hidden" style={{background:"var(--border-strong)"}} aria-hidden="true"/>
     <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="text-lg font-bold">Start an uploader group</h2>
      <button type="button" className="ghost !rounded-full !p-1.5" aria-label="Close"
       disabled={startGroupBusy} onClick={()=>setStartGroupOpen(false)}><Icon n="x" size={16}/></button>
     </div>
     <div className="grid gap-2.5">
      <label className="sr-only" htmlFor="start-group-name">Group name</label>
      <input id="start-group-name" className="inp !rounded-lg" placeholder="Group name" autoFocus
       value={startGroupForm.name} disabled={startGroupBusy} maxLength={80}
       onChange={e=>{setStartGroupForm({...startGroupForm,name:e.target.value});setStartGroupError("");}} required/>
      <label className="sr-only" htmlFor="start-group-link">Your group's site, Discord or X</label>
      <input id="start-group-link" className="inp !rounded-lg" placeholder="Your group's site, Discord or X"
       value={startGroupForm.link} disabled={startGroupBusy} maxLength={300}
       onChange={e=>{setStartGroupForm({...startGroupForm,link:e.target.value});setStartGroupError("");}}/>
      <label className="sr-only" htmlFor="start-group-desc">What your group translates or uploads</label>
      <textarea id="start-group-desc" className="inp !rounded-lg" rows={3}
       placeholder="What your group translates or uploads"
       value={startGroupForm.description} disabled={startGroupBusy} maxLength={1000}
       onChange={e=>{setStartGroupForm({...startGroupForm,description:e.target.value});setStartGroupError("");}} required/>
     </div>
     {startGroupError&&<p className="mt-3 rounded-xl border border-red-500/50 bg-red-500/10 px-3 py-2.5 text-sm text-red-200" role="alert">{startGroupError}</p>}
     <p className="mt-3 text-xs leading-relaxed" style={{color:"var(--dim)"}}>
      This sends an application to the admin. If it's approved, your group becomes a verified scanlator/uploader team and you're its Leader. Members join by invite only, and only people with the Uploader role or higher can publish under the group.</p>
     <button className="btn mt-4 !rounded-lg !px-4 !py-2 text-sm" disabled={startGroupBusy}>
      {startGroupBusy?"Sending…":"Send"}</button>
    </form>
   </div>);
  const backBtn=(label:string,onClick:()=>void)=>(
   <button className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-sky-300" onClick={onClick}>
    <span className="inline-flex" style={{transform:"rotate(180deg)"}}><Icon n="chev" size={16}/></span>{label}</button>);
  const statusPill=(status:string)=>(
   <span className="shrink-0 rounded-full px-2.5 py-1 text-xs font-bold"
    style={status==="published"||status==="Added"
     ?{background:"rgba(52,211,153,.16)",color:"#6ee7b7"}
     :status==="rejected"||status==="Can't add"||status==="Duplicate"
      ?{background:"rgba(248,113,113,.14)",color:"#fca5a5"}
      :{background:"color-mix(in srgb,var(--accent) 20%,transparent)",color:"var(--accent-soft)"}}>
    {UPLOAD_STATUS_LABEL[status]||status}</span>);
  const queueSection=myQueue.length>0&&(
   <section className="panel mt-4 p-4" aria-label="Your upload queue">
    <div className="flex flex-wrap items-center justify-between gap-2">
     <h2 className="font-bold">Your upload queue</h2>
     {readyCount>0&&<button className="btn !py-2 text-sm" disabled={chapterBusy}
      onClick={()=>act("publishReady",{groupId:selectedUploadGroupId(chapterForm.groupId)})}>
      Publish {readyCount} ready chapter{readyCount>1?"s":""}</button>}
    </div>
    <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>
     Drafts and ready chapters stay private. {stats.trusted
      ?"You're a trusted uploader, so publishing skips admin review."
      :"Publishing sends chapters to an admin for review first (new uploader cap: "+stats.submittedToday+"/"+stats.cap+" submitted today)."}</p>
    <div className="mt-3 space-y-2">{myQueue.slice(0,30).map((c:D)=>{
     const ser=data.series.find((s:D)=>s.id===c.seriesId);
     return <div key={c.id} className="rounded-xl border p-3" style={{borderColor:"var(--border-soft)"}}>
      <div className="flex flex-wrap items-center gap-2">
       <span className="min-w-0 flex-1">
        <b className="block truncate text-sm">{ser?.title||"Series"} — Ch. {c.number}{c.title?" · "+c.title:""}</b>
        <span className="block text-xs" style={{color:"var(--dim)"}}>
         {c.edition||"Standard"}{c.volume!=null?" · Vol. "+c.volume:""} · {c.pages} {ser?.type==="Novel"?"paragraphs":"pages"}
         {c.scheduledAt?" · releases "+new Date(c.scheduledAt).toLocaleString():""}
         {c.reviewNote?" · reviewer: "+c.reviewNote:""}</span>
       </span>
       {statusPill(c.status)}
      </div>
      {c.status!=="review"&&<div className="mt-2 flex flex-wrap gap-1.5">
       <button className="ghost !py-1.5 text-sm" aria-expanded={queueEdit?.id===c.id}
        onClick={()=>setQueueEdit(queueEdit?.id===c.id?null:{id:c.id})}>
        {queueEdit?.id===c.id?"Close editor":"Edit chapter"}</button>
       {c.status!=="ready"&&<button className="ghost !py-1.5 text-sm"
        onClick={()=>act("updateUploadChapter",{id:c.id,intent:"ready",groupId:selectedUploadGroupId(chapterForm.groupId)})}>Move to Ready</button>}
       {c.status==="ready"&&<button className="ghost !py-1.5 text-sm"
        onClick={()=>act("updateUploadChapter",{id:c.id,intent:"draft",groupId:selectedUploadGroupId(chapterForm.groupId)})}>Back to Draft</button>}
       <button className="btn !py-1.5 text-sm"
        onClick={()=>act("updateUploadChapter",{id:c.id,intent:"publish",groupId:selectedUploadGroupId(chapterForm.groupId)})}>
        {stats.trusted?"Publish now":"Submit for review"}</button>
       <button className="ghost !py-1.5 text-sm text-red-300"
        onClick={()=>askConfirm("Delete this upload?","This queued chapter and its pages will be deleted.",
         ()=>act("deleteUploadChapter",{id:c.id}))}>Delete</button>
      </div>}
      {queueEdit?.id===c.id&&
       <ChapterEditForm key={c.id} chapter={c} isNovel={ser?.type==="Novel"}
        maxPages={chapterMaxPages} pageMaxMb={chapterPageMaxMb} maxTotalMb={chapterMaxTotalMb}
        onUploadPage={uploadChapterEditPage(c.id)}
        onUploadNovelImage={file=>uploadNovelImage(file,
         c.groupId||selectedUploadGroupId(chapterForm.groupId),c.id)}
        onCancel={()=>setQueueEdit(null)}
        onSave={async payload=>{
         const err=await saveChapterEdit("act",{id:c.id,intent:"keep",
          groupId:c.groupId||selectedUploadGroupId(chapterForm.groupId),...payload});
         if(!err)setQueueEdit(null);
         return err;}}/>}
     </div>;})}
    </div>
   </section>);
  if(!me)return <main className="mx-auto max-w-[900px] px-4 pb-4 pt-6">
   <h1 className="flex items-center gap-2 text-2xl font-black"><span className="text-sky-400"><Icon n="upload"/></span>Upload</h1>
   <div className="mt-4">{needLogin("upload series and chapters")}</div></main>;
  // ---- Non-uploader hub: request a series or start a group ----
  if(!canUpload)return <main className="mx-auto max-w-[900px] px-4 pb-4 pt-6">
   <div className="flex flex-col items-start gap-2.5">
    <button className="btn !rounded-lg !px-3 !py-2 text-sm font-semibold"
     onClick={()=>{setSeriesRequestError("");go({name:"seriesRequest"});}}>＋ New series</button>
    <button className="ghost !rounded-lg !px-3 !py-2 text-sm font-medium"
     disabled={!!pendingApplication}
     onClick={()=>{setStartGroupError("");setStartGroupOpen(true);}}>Start an uploader group</button>
    {pendingApplication
     ?<p className="mt-2 max-w-md text-sm leading-relaxed" style={{color:"var(--dim)"}} role="status">
       Your application for <b style={{color:"var(--text)"}}>{pendingApplication.name}</b> is still waiting on admin approval.
       Once it's approved, you'll be its leader and can start uploading series and chapters.</p>
     :latestApplication?.status==="rejected"
      ?<p className="mt-2 max-w-md text-sm leading-relaxed" style={{color:"var(--dim)"}} role="status">
        Your last uploader group application ({latestApplication.name}) didn't get approved.
        You're welcome to send a new one — a bit more detail about your group helps.</p>
      :<p className="mt-2 max-w-md text-sm leading-relaxed" style={{color:"var(--dim)"}}>
        Publishing is for uploaders: you'll need the Uploader role (or higher) in a scanlator/uploader group.
        In the meantime, you can request a series, ask a group leader for an invite, or apply to start your own uploader group.</p>}
   </div>
   {(data.seriesRequests||[]).length>0&&<section className="mt-6" aria-label="Your series requests">
    <h2 className="mb-2 font-bold">Your series requests</h2>
    <div className="space-y-2">{(data.seriesRequests||[]).map((r:D)=>(
     <div key={r.id} className="panel flex flex-wrap items-center gap-3 p-3.5">
      <span className="min-w-0 flex-1"><b className="block truncate text-sm">{r.title}</b>
       <span className="block text-xs" style={{color:"var(--dim)"}}>{r.type} · requested {ago(r.createdAt)}
        {r.adminNote?" · "+r.adminNote:""}</span></span>
      {statusPill(r.status)}
     </div>))}</div>
   </section>}
   {startGroupSheet}
  </main>;
  // ---- Step: duplicate-check search before creating a series ----
  if(uploadStep==="search"){
   const q=dupQ.trim().toLowerCase();
   const onSuica=q.length>=2?data.series.filter((s:D)=>
    (s.title+" "+(s.altTitles||"")+" "+s.author).toLowerCase().includes(q)
    ||q.split(/\s+/).filter(w=>w.length>2).every(w=>(s.title+" "+(s.altTitles||"")).toLowerCase().includes(w))).slice(0,10):[];
   const fresh=candidates.filter((c:D)=>!data.series.some((s:D)=>s.title.toLowerCase()===String(c.title).toLowerCase()));
   return <main className="mx-auto max-w-[760px] px-4 pb-4 pt-6">
    {backBtn("Uploads",()=>setUploadStep("hub"))}
    <h1 className="text-xl font-black">New series</h1>
    <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
     Have a quick search first so the same series doesn't end up here twice. If it's already on Suica,
     add your chapters to that series instead.</p>
    <div className="panel mt-4 p-4">
     {sourceSelect(uploadForm,setUploadForm,"Publish as")}
    </div>
    <form className="mt-4 flex gap-2" onSubmit={e=>{e.preventDefault();void searchDuplicates();}}>
     <label className="sr-only" htmlFor="dup-search">Search for a series</label>
     <input id="dup-search" className="inp !rounded-lg" placeholder="Search for a series" autoFocus
      value={dupQ} maxLength={160} disabled={dupBusy}
      onChange={e=>{setDupQ(e.target.value);setDupError("");}}/>
     <button className="btn shrink-0 !rounded-lg" disabled={dupBusy||dupQ.trim().length<2}>
      {dupBusy?"Searching…":"Search"}</button>
    </form>
    {dupError&&<p className="mt-3 rounded-xl border border-red-500/50 bg-red-500/10 px-3 py-2.5 text-sm text-red-200" role="alert">{dupError}</p>}
    {q.length>=2&&onSuica.length>0&&<section className="panel mt-4 overflow-hidden" aria-label="Already on Suica">
     <h2 className="border-b px-4 py-3 text-sm font-bold" style={{borderColor:"var(--border-soft)"}}>Already on Suica</h2>
     <div>{onSuica.map((s:D)=>(
      <div key={s.id} className="flex items-center gap-3 px-4 py-2.5">
       <button className="w-9 shrink-0" onClick={()=>openSeries(s.id)} aria-label={`Open ${s.title}`}><Cover s={s} small/></button>
       <span className="min-w-0 flex-1">
        <b data-no-i18n className="block truncate text-sm">{s.title}</b>
        <span className="block truncate text-xs" style={{color:"var(--dim)"}}>
         {s.type} · {chaptersOf(s.id).length} chapters · {s.status}{!s.approved?" · in review":""}</span>
       </span>
       <button className="btn shrink-0 !py-1.5 text-sm" onClick={()=>openChapterUpload(s.id)}>Upload chapter</button>
      </div>))}</div>
    </section>}
    {dupSearchedFor&&dupSearchedFor===dupQ.trim()&&fresh.length>0&&
     <section className="panel mt-4 overflow-hidden" aria-label="New on Suica candidates">
      <h2 className="border-b px-4 py-3 text-sm font-bold" style={{borderColor:"var(--border-soft)"}}>
       New on Suica <span className="font-normal" style={{color:"var(--dim)"}}>— found in external catalogs</span></h2>
      <div>{fresh.map((c:D,i:number)=>(
       <div key={c.source+"-"+c.externalId+"-"+i} className="flex items-center gap-3 px-4 py-2.5">
        <span className="flex h-12 w-9 shrink-0 items-center justify-center rounded-md text-sky-300"
         style={{background:"color-mix(in srgb,var(--accent) 16%,transparent)"}}><Icon n="book" size={18}/></span>
        <span className="min-w-0 flex-1">
         <b className="block truncate text-sm">{c.title}</b>
         <span className="block truncate text-xs" style={{color:"var(--dim)"}}>
          {c.type} · {c.year}{c.author?" · "+c.author:""} · via {c.source}</span>
        </span>
        <span className="hidden shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold sm:block"
         style={{background:"color-mix(in srgb,var(--accent) 20%,transparent)",color:"var(--accent-soft)"}}>New on Suica</span>
        <button className="btn shrink-0 !py-1.5 text-sm" disabled={!!candidateBusy}
        onClick={()=>void useCandidate(c)}>{candidateBusy===c.source+"-"+c.externalId?"Creating…":"Use this"}</button>
       </div>))}</div>
     </section>}
    {dupSearchedFor&&dupSearchedFor===dupQ.trim()&&!dupBusy&&
     <div className="panel mt-4 p-4">
      <p className="text-sm leading-relaxed" style={{color:"var(--dim)"}}>
       {onSuica.length||fresh.length
        ?"Not the series you're looking for?"
        :"Nothing on Suica or in the external catalogs matches “"+dupQ.trim()+"”."}</p>
      <button className="btn mt-3 !rounded-lg" onClick={cantFindIt}>Can't find it — add manually</button>
     </div>}
    {!dupSearchedFor&&<p className="mt-4 text-sm" style={{color:"var(--dim)"}}>
     Search looks through the Suica catalog, plus MangaDex for comics, Naver for manhwa, and Open Library for novels.</p>}
    {startGroupSheet}
   </main>;
  }
  // ---- Step: manual new-series form ----
  if(uploadStep==="manual"){
   const genreList=uploadForm.genres.split(",").map(g=>g.trim()).filter(Boolean);
   const toggleGenre=(g:string)=>{
    const next=genreList.includes(g)?genreList.filter(x=>x!==g):[...genreList,g];
    setUploadForm({...uploadForm,genres:next.join(",")});};
   return <main className="mx-auto max-w-[760px] px-4 pb-4 pt-6">
    {backBtn("Back to search",()=>setUploadStep("search"))}
    <h1 className="text-xl font-black">New series</h1>
    {uploadForm.externalSource&&uploadForm.externalSource!=="Manual"&&<p className="mt-1 text-sm" style={{color:"var(--dim)"}}>
     These details came from {uploadForm.externalSource} — give them a once-over, then create the series on Suica.
     {uploadForm.candidateCoverUrl&&!newCover?" The cover we found will be saved with the series.":""}</p>}
    <form className="panel mt-4 p-4 sm:p-5" onSubmit={e=>{e.preventDefault();void submitNewSeries();}}>
     <div className="flex items-start gap-4">
      <div className="w-24 shrink-0 sm:w-28">
       {newCover
        ?<button type="button" className="block w-full text-left" aria-label="Change cover image" onClick={pickNewCover}>
          <Cover s={{...uploadForm,coverUrl:newCover.url,title:uploadForm.title||"Your Title",author:uploadForm.author||"Author",adult:uploadForm.adult?1:0}}/></button>
        :<button type="button" aria-label="Upload cover image" onClick={pickNewCover}
          className="flex w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-2 text-center transition-colors hover:border-sky-400"
          style={{aspectRatio:"2/3",borderColor:"var(--border-strong)",background:"var(--surface-alt)",color:"var(--dim)"}}>
          <span className="text-sky-400"><Icon n="image" size={26}/></span>
          <span className="text-xs font-semibold leading-tight">{uploadForm.candidateCoverUrl?"Candidate cover":"Upload cover"}</span>
          <span className="text-[10px] leading-tight" style={{color:"var(--faint)"}}>2:3 portrait</span>
         </button>}
       <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" className="ghost !px-2 !py-1 text-xs" onClick={pickNewCover}>{newCover?"Change":"Upload"}</button>
        {newCover&&<button type="button" className="ghost !px-2 !py-1 text-xs text-red-300" onClick={clearNewCover}>Remove</button>}
       </div>
      </div>
      <div className="min-w-0 flex-1">
       <label className="block text-sm">Title<input className="inp mt-1" aria-label="Series title"
        value={uploadForm.title} maxLength={120} required minLength={2}
        onChange={e=>setUploadForm({...uploadForm,title:e.target.value})}/></label>
       <label className="mt-3 block text-sm">Other names (comma separated)
        <input className="inp mt-1" aria-label="Other names" placeholder="Alternative titles, original title…"
         value={uploadForm.altTitles} maxLength={300}
         onChange={e=>setUploadForm({...uploadForm,altTitles:e.target.value})}/></label>
       <div className="mt-3">
        <span className="block text-sm">Format</span>
        <div className="mt-1"><Segmented ariaLabel="Series format" options={["Comic","Novel"]}
         value={uploadForm.format}
         onChange={v=>setUploadForm({...uploadForm,format:v,type:v==="Novel"?"Novel":(uploadForm.type==="Novel"?"Manga":uploadForm.type)})}/></div>
       </div>
      </div>
     </div>
     <div className="mt-4 grid gap-3 sm:grid-cols-2">
      {uploadForm.format==="Comic"&&<label className="text-sm">Comic type
       <Select className="inp mt-1" aria-label="Comic type" value={uploadForm.type}
        onChange={e=>setUploadForm({...uploadForm,type:e.target.value})}>
        {["Manga","Manhwa","Manhua"].map(t=><option key={t}>{t}</option>)}</Select></label>}
      <label className="text-sm">Status<Select className="inp mt-1" aria-label="Series status"
       value={uploadForm.status} onChange={e=>setUploadForm({...uploadForm,status:e.target.value})}>
       {STATUSES.map(t=><option key={t}>{t}</option>)}</Select></label>
      <label className="text-sm">Author<input className="inp mt-1" aria-label="Author" maxLength={80}
       value={uploadForm.author} onChange={e=>setUploadForm({...uploadForm,author:e.target.value})}/></label>
      {uploadForm.format==="Comic"&&<label className="text-sm">Artist<input className="inp mt-1" aria-label="Artist" maxLength={80}
       value={uploadForm.artist} onChange={e=>setUploadForm({...uploadForm,artist:e.target.value})}/></label>}
      <label className="text-sm">Year<input type="number" className="inp mt-1" aria-label="Year"
       min={1900} max={2100} value={uploadForm.year}
       onChange={e=>setUploadForm({...uploadForm,year:Number(e.target.value)})}/></label>
      {sourceSelect(uploadForm,setUploadForm,"Publish as")}
      <label className="text-sm">Source<input className="inp mt-1" aria-label="Source"
       maxLength={40} list="series-source-options" placeholder="Manual"
       value={uploadForm.externalSource}
       onChange={e=>setUploadForm({...uploadForm,externalSource:e.target.value})}/>
       <datalist id="series-source-options">
        {["Manual","MangaDex","Naver","Open Library"].map(o=><option key={o} value={o}/>)}
       </datalist></label>
      {uploadForm.format==="Novel"&&<label className="text-sm">AI assistance
       <Select className="inp mt-1" aria-label="AI assistance" value={uploadForm.aiAssistance}
        onChange={e=>setUploadForm({...uploadForm,aiAssistance:e.target.value})}>
        <option value="">None</option>
        {["AI-assisted translation","AI-assisted editing","Fully AI-generated"].map(t=><option key={t}>{t}</option>)}
       </Select></label>}
      <label className="flex items-end pb-1 text-sm"><span className="flex items-center gap-2">
       <Checkbox aria-label="18+ adult content" checked={uploadForm.adult}
        onChange={e=>setUploadForm({...uploadForm,adult:e.target.checked})}/>18+ adult content</span></label>
     </div>
     <div className="mt-4">
      <span className="block text-sm font-medium">Genres</span>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
       {allGenres.map(g=>(
        <button type="button" key={g} aria-pressed={genreList.includes(g)}
         className={"chip"+(genreList.includes(g)?" on":"")} onClick={()=>toggleGenre(g)}>{g}</button>))}
      </div>
     </div>
     <label className="mt-3 block text-sm">Tags (comma separated)
      <input className="inp mt-1" aria-label="Tags" value={uploadForm.tags} maxLength={200}
       onChange={e=>setUploadForm({...uploadForm,tags:e.target.value})}/></label>
     <label className="mt-3 block text-sm">Synopsis
      <textarea className="inp mt-1" rows={4} aria-label="Synopsis" value={uploadForm.synopsis} maxLength={2000}
       onChange={e=>setUploadForm({...uploadForm,synopsis:e.target.value})}/></label>
     {newSeriesError&&<p className="mt-3 rounded-xl border border-red-500/50 bg-red-500/10 px-3 py-2.5 text-sm text-red-200" role="alert">{newSeriesError}</p>}
     <p className="mt-3 text-xs leading-relaxed" style={{color:"var(--dim)"}}>
      {stats.trusted?"You're trusted, so this series goes live right away."
       :"You're new here, so an admin reviews this series first. You can still add draft chapters in the meantime."}</p>
     <button className="btn mt-3 w-full !rounded-lg" disabled={newSeriesBusy}>
      {newSeriesBusy?"Creating…":stats.trusted?"Publish series":"Submit series for review"}</button>
    </form>
    {startGroupSheet}
   </main>;
  }
  // ---- Step: chapter upload for one series ----
  if(uploadStep==="chapter"){
   const ser=data.series.find((s:D)=>s.id===chapterForm.seriesId);
   if(!ser)return <main className="mx-auto max-w-[900px] px-4 pb-4 pt-6">
    {backBtn("Uploads",()=>setUploadStep("hub"))}
    <p className="text-sm" style={{color:"var(--dim)"}}>That series no longer exists.</p></main>;
   const isNovel=ser.type==="Novel";
   const editionChapters=data.chapters.filter((c:D)=>c.seriesId===ser.id
    &&(c.edition||"Standard")===chapterForm.edition&&(!c.status||c.status==="published"));
   const present=new Set(editionChapters.map((c:D)=>c.number));
   const maxNum=editionChapters.length?Math.max(...editionChapters.map((c:D)=>c.number)):0;
   const missing:number[]=[];
   for(let n=1;n<=Math.floor(maxNum);n++)if(!present.has(n))missing.push(n);
   const coverage=maxNum>0?Math.round(present.size/Math.max(1,Math.floor(maxNum))*100):0;
   const dupWarning=(b:D)=>data.chapters.some((c:D)=>c.seriesId===ser.id&&c.number===Number(b.number)
    &&(c.edition||"Standard")===b.edition&&(!c.status||c.status==="published"))
    ||chapterBatches.some((x:D)=>x.id!==b.id&&Number(x.number)===Number(b.number)&&x.edition===b.edition);
   return <main className="mx-auto max-w-[900px] px-4 pb-4 pt-6">
    {backBtn("Uploads",()=>setUploadStep("hub"))}
    <div className="flex items-center gap-3">
     <span className="w-12 shrink-0"><Cover s={ser} small/></span>
     <div className="min-w-0 flex-1">
      <h1 className="truncate text-xl font-black">{ser.title}</h1>
      <p className="text-sm" style={{color:"var(--dim)"}}>{ser.type} · {chaptersOf(ser.id).length} chapters on Suica
       {!ser.approved?" · series in admin review":""}</p>
     </div>
     {!ser.approved&&statusPill("review")}
    </div>
    <div className="mt-4">
     <Segmented ariaLabel="Chapter edition" options={EDITIONS} value={chapterForm.edition}
      onChange={v=>setChapterForm(f=>({...f,edition:v}))}/>
    </div>
    <div className="panel mt-3 p-4" aria-label="Edition coverage">
     <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
      <b>{chapterForm.edition} edition</b>
      <span style={{color:"var(--dim)"}}>{present.size} on Suica{maxNum?" · up to Ch. "+maxNum:""}
       {missing.length?" · "+missing.length+" missing":""}</span>
     </div>
     <div className="mt-2 h-2.5 overflow-hidden rounded-full" style={{background:"var(--input)"}}
      role="progressbar" aria-label="Chapters on Suica" aria-valuemin={0} aria-valuemax={100} aria-valuenow={coverage}>
      <div className="progress-fill h-full rounded-full" style={{transform:`scaleX(${Math.min(100,Math.max(0,coverage))/100})`,
       background:"linear-gradient(90deg,var(--accent-deep),var(--accent2))"}}/></div>
     <p className="mt-2 text-xs leading-relaxed" style={{color:"var(--dim)"}}>
      {maxNum===0?"No "+chapterForm.edition+" chapters yet — yours would be the first."
       :missing.length?"Missing: "+missing.slice(0,30).map(n=>"Ch. "+n).join(", ")+(missing.length>30?"…":"")
       :"Every chapter in this edition is here — no gaps."}</p>
    </div>
    <div className="panel mt-4 p-4">
     <div className="grid gap-3 sm:grid-cols-2">
      {sourceSelect(chapterForm,setChapterForm,"Chapter source",chapterBusy)}
      <label className="text-sm">Scheduled release (optional)
       <input type="datetime-local" className="inp mt-1" aria-label="Scheduled release time"
        value={chapterForm.scheduledAt} disabled={chapterBusy||!site.scheduledReleasesEnabled}
        onChange={e=>setChapterForm({...chapterForm,scheduledAt:e.target.value})}/>
       {!site.scheduledReleasesEnabled&&<span className="mt-1 block text-xs text-amber-200">Scheduled releases are off for now.</span>}</label>
     </div>
     <p className="mt-2 text-xs" style={{color:"var(--dim)"}} aria-live="polite">
      {draftSavedAt?"Your draft was autosaved on this device at "+draftSavedAt+". ":"Drafts save themselves on this device as you type. "}
      {stats.trusted?"You're trusted, so publishing skips review."
       :"You're new, so publishing goes to admin review (cap "+stats.submittedToday+"/"+stats.cap+" today."}</p>
     {isNovel?<>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
       <label className="text-sm">Chapter number<input type="number" step="0.5" min={0} className="inp mt-1"
        aria-label="Chapter number" value={chapterForm.number} disabled={chapterBusy}
        onChange={e=>setChapterForm({...chapterForm,number:Number(e.target.value)})}/></label>
       <label className="text-sm">Volume<input type="number" step="0.5" min={0} className="inp mt-1"
        aria-label="Volume" value={chapterForm.volume} disabled={chapterBusy} placeholder="—"
        onChange={e=>setChapterForm({...chapterForm,volume:e.target.value})}/></label>
       <label className="text-sm">Chapter title<input className="inp mt-1" aria-label="Chapter title"
        value={chapterForm.title} disabled={chapterBusy} placeholder="e.g. The Turning Point"
        onChange={e=>setChapterForm({...chapterForm,title:e.target.value})}/></label>
      </div>
      <div className="mt-3">
       <span className="mb-1 block text-sm">Chapter text</span>
       <NovelRichTextEditor value={chapterForm.content} disabled={chapterBusy}
        ariaLabel="Chapter content"
        onChange={html=>setChapterForm(f=>({...f,content:html}))}
        onUploadImage={file=>uploadNovelImage(file,effectiveUploadSource(chapterForm).groupId)}/>
      </div>
     </>:<>
      <input ref={chapterFileRef} type="file" className="hidden" aria-label="Choose .cbz, .zip, or page images"
       accept="image/jpeg,image/png,image/webp,image/gif,.zip,.cbz,application/zip" multiple
       onChange={e=>{if(e.target.files)void addChapterFiles(e.target.files);e.target.value="";}}/>
      <input ref={chapterFolderRef} type="file" className="hidden" aria-label="Choose a folder of page images"
       // @ts-expect-error webkitdirectory is supported in Chromium/WebKit browsers
       webkitdirectory="" multiple
       onChange={e=>{if(e.target.files)void addChapterFiles(e.target.files);e.target.value="";}}/>
      <div role="button" tabIndex={0} aria-label="Drop .cbz, .zip, folders, or page images here, or press Enter to choose files"
       className="mt-3 rounded-2xl border-2 border-dashed p-5 text-center transition-colors"
       style={{borderColor:chapterDrag?"var(--accent)":"var(--border-strong)",
        background:chapterDrag?"color-mix(in srgb,var(--accent) 12%,transparent)":"var(--surface-deep)"}}
       onClick={()=>{if(!chapterBusy)chapterFileRef.current?.click();}}
       onKeyDown={e=>{if((e.key==="Enter"||e.key===" ")&&!chapterBusy){e.preventDefault();chapterFileRef.current?.click();}}}
       onDragOver={e=>{e.preventDefault();if(!chapterBusy)setChapterDrag(true);}}
       onDragLeave={()=>setChapterDrag(false)}
       onDrop={e=>{e.preventDefault();setChapterDrag(false);if(!chapterBusy)void addChapterFiles(e.dataTransfer.files);}}>
       <span className="mx-auto mb-1.5 flex h-11 w-11 items-center justify-center rounded-full text-sky-400"
        style={{background:"color-mix(in srgb,var(--accent) 16%,transparent)"}}><Icon n="upload" size={22}/></span>
       <p className="text-sm font-semibold">{chapterExtracting||(chapterDrag?"Drop to add these chapters":"Drop .cbz / .zip archives, folders, or images")}</p>
       <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed" style={{color:"var(--dim)"}}>
        Each archive or folder becomes one chapter in the queue. We read chapter and volume numbers
        from file names like “Vol 3 Ch 042.cbz” — check them below and fix anything before you publish.
        Up to {chapterMaxPages} pages per chapter, {chapterPageMaxMb} MB per page after compression, {chapterMaxTotalMb} MB per chapter in all.</p>
       <span className="mt-3 flex flex-wrap justify-center gap-2">
        <button type="button" className="btn !py-2 text-sm" disabled={chapterBusy||!!chapterExtracting}
         onClick={e=>{e.stopPropagation();chapterFileRef.current?.click();}}>Choose archives / images</button>
        <button type="button" className="ghost !py-2 text-sm" disabled={chapterBusy||!!chapterExtracting}
         onClick={e=>{e.stopPropagation();chapterFolderRef.current?.click();}}>Choose folder</button>
       </span>
      </div>
      {chapterBatches.length>0&&<div className="mt-4 space-y-3" aria-label="Chapters ready to check">
       {chapterBatches.map((b:D)=>(
        <div key={b.id} className="rounded-xl border p-3" style={{borderColor:"var(--border-soft)"}}>
         <div className="flex flex-wrap items-center gap-2">
          <b className="min-w-0 flex-1 truncate text-sm" title={b.name}>{b.name}</b>
          <span className="text-xs" style={{color:"var(--dim)"}}>{b.pages.length} pages · {fmtBytes(b.pages.reduce((a:number,x:D)=>a+x.size,0))}</span>
          <button type="button" className="ghost !px-2 !py-1 text-xs" aria-expanded={!!b.expanded}
           onClick={()=>updateBatch(b.id,{expanded:!b.expanded})}>{b.expanded?"Hide pages":"Pages"}</button>
          <button type="button" className="ghost !px-2 !py-1 text-xs text-red-300" disabled={chapterBusy}
           aria-label={"Remove "+b.name+" from queue"} onClick={()=>removeBatch(b.id)}>Remove</button>
         </div>
         <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <label className="text-xs">Chapter<input type="number" step="0.5" min={0} className="inp mt-1 !py-1.5"
           aria-label={"Chapter number for "+b.name} value={b.number} disabled={chapterBusy}
           onChange={e=>updateBatch(b.id,{number:Number(e.target.value)})}/></label>
          <label className="text-xs">Volume<input type="number" step="0.5" min={0} className="inp mt-1 !py-1.5"
           aria-label={"Volume for "+b.name} value={b.volume} disabled={chapterBusy} placeholder="—"
           onChange={e=>updateBatch(b.id,{volume:e.target.value})}/></label>
          <label className="text-xs">Edition<Select className="inp mt-1 !py-1.5" aria-label={"Edition for "+b.name}
           value={b.edition} disabled={chapterBusy} onChange={e=>updateBatch(b.id,{edition:e.target.value})}>
           {EDITIONS.map(x=><option key={x}>{x}</option>)}</Select></label>
          <label className="text-xs">Title<input className="inp mt-1 !py-1.5" aria-label={"Title for "+b.name}
           value={b.title} disabled={chapterBusy} placeholder="Optional"
           onChange={e=>updateBatch(b.id,{title:e.target.value})}/></label>
         </div>
         {dupWarning(b)&&<p className="mt-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-200" role="alert">
          Heads up: {b.edition} Ch. {b.number} is already on this series or in this queue.
          If yours is a different release, change the number or the edition.</p>}
         {b.expanded&&<ol className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5" aria-label={"Pages of "+b.name}>
          {b.pages.map((pg:D,i:number)=>(
           <li key={pg.id} className="relative overflow-hidden rounded-xl border"
            style={{borderColor:pg.status==="error"?"#f87171":"var(--border)",background:"var(--surface-deep)"}}>
            <img src={pg.url} alt={"Page "+(i+1)+" — "+pg.name} className="h-24 w-full object-cover" draggable={false}/>
            <span className="absolute left-1.5 top-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-bold text-white">{i+1}</span>
            <button type="button" aria-label={"Remove page "+(i+1)+" ("+pg.name+")"} disabled={chapterBusy}
             className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white disabled:opacity-40"
             onClick={()=>removeBatchPage(b.id,pg.id)}><Icon n="x" size={14}/></button>
            <div className="p-1.5">
             <p className="truncate text-[11px]" title={pg.name}>{pg.name}</p>
             <p className="text-[11px]" style={{color:pg.status==="error"?"#f87171":"var(--dim)"}}>
              {fmtBytes(pg.size)}{pg.status==="compressing"?" · preparing…":pg.status==="uploading"?" · uploading…"
               :pg.status==="done"?" · uploaded ✓":pg.status==="error"?" · failed":""}</p>
             <div className="mt-1 flex gap-1">
              <button type="button" className="ghost flex-1 !px-1 !py-0.5 text-[11px]" disabled={chapterBusy||i===0}
               aria-label={"Move page "+(i+1)+" earlier"} onClick={()=>moveBatchPage(b.id,pg.id,-1)}>◀</button>
              <button type="button" className="ghost flex-1 !px-1 !py-0.5 text-[11px]" disabled={chapterBusy||i===b.pages.length-1}
               aria-label={"Move page "+(i+1)+" later"} onClick={()=>moveBatchPage(b.id,pg.id,1)}>▶</button>
             </div>
            </div>
           </li>))}
         </ol>}
        </div>))}
      </div>}
     </>}
     {chapterError&&<p role="alert" className="mt-3 rounded-xl border border-red-500/50 bg-red-500/10 p-3 text-sm text-red-200">{chapterError}</p>}
     {chapterProgress&&<div className="mt-3" aria-live="polite">
       <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate">{chapterProgress.status}</span>
        <b className="shrink-0 tabular-nums">{chapterProgress.percent}%</b></div>
       <div role="progressbar" aria-label="Chapter upload progress" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={chapterProgress.percent} className="h-2.5 overflow-hidden rounded-full" style={{background:"var(--input)"}}>
        <div className="progress-fill h-full rounded-full" style={{transform:`scaleX(${Math.min(100,Math.max(0,chapterProgress.percent))/100})`,
         background:"linear-gradient(90deg,var(--accent-deep),var(--accent2))"}}/></div>
      </div>}
     <div className="mt-4 flex flex-wrap gap-2">
      <button className="ghost" disabled={chapterBusy||!!chapterExtracting}
       onClick={()=>void submitBatches("draft")}>Save draft</button>
      <button className="ghost" disabled={chapterBusy||!!chapterExtracting}
       onClick={()=>void submitBatches("ready")}>Add to Ready queue</button>
      <button className="btn" disabled={chapterBusy||!!chapterExtracting}
       onClick={()=>void submitBatches("publish")}>
       {chapterBusy?"Working…":chapterExtracting?"Extracting…"
        :chapterForm.scheduledAt?"Schedule release"
        :stats.trusted?"Publish":"Submit for review"}</button>
     </div>
     <p className="mt-2 text-xs" style={{color:"var(--dim)"}}>
      Anyone who bookmarked this series gets a New Chapters notification when your chapter goes live.</p>
    </div>
    {queueSection}
    {startGroupSheet}
   </main>;
  }
  // ---- Hub ----
  return <main className="mx-auto max-w-[900px] px-4 pb-4 pt-6">
   <div className="flex flex-col items-start gap-2.5">
    <button className="btn !rounded-lg !px-3 !py-2 text-sm font-semibold"
     onClick={()=>{setDupError("");setUploadStep("search");}}>＋ New series</button>
    <button className="ghost !rounded-lg !px-3 !py-2 text-sm font-medium"
     onClick={()=>showToast("You already belong to "+(uploadGroups[0]?.name||"an uploader group")+", so you can upload. Ask its leader to add more members from the group page.")}>
     Start an uploader group</button>
    <p className="mt-1 max-w-md text-sm leading-relaxed" style={{color:"var(--dim)"}}>
     Uploading as {uploadGroups.length?uploadGroups.map((g:D)=>g.name).join(", "):"Admin"}.<br/>
     cap {stats.submittedToday}/{stats.cap} chapters today.</p>
   </div>
   <section className="mt-6" aria-label="Your uploads">
    <h2 className="mb-2 font-bold">Your uploads</h2>
    {mySeries.length?<div className="space-y-1">{mySeries.slice(0,30).map((s:D)=>(
      <div key={s.id} className="rounded-lg p-1.5 hover:bg-white/5 sm:flex sm:items-center sm:gap-3">
       <div className="flex min-w-0 items-center gap-3 sm:flex-1">
        <button className="w-9 shrink-0" onClick={()=>openSeries(s.id)} aria-label={`Open ${s.title}`}><Cover s={s} small/></button>
        <button className="min-w-0 flex-1 text-left" onClick={()=>openSeries(s.id)}>
         <b data-no-i18n className="block truncate text-sm">{s.title}</b>
         <span className="block truncate text-xs" style={{color:"var(--dim)"}}>
          {s.type} · {chaptersOf(s.id).length} chapters · {fmt(s.views)} views
          {data.groups.find((g:D)=>g.id===s.groupId)?" · "+data.groups.find((g:D)=>g.id===s.groupId).name:""}
          {!s.approved?" · in admin review":""}</span></button>
       </div>
       <div className="mt-2 flex flex-wrap gap-1.5 pl-12 sm:mt-0 sm:shrink-0 sm:flex-nowrap sm:pl-0">
        <button className="ghost shrink-0 !py-1.5 text-sm" onClick={()=>openEditSeries(s.id)}>Edit series</button>
        <button className="ghost shrink-0 !py-1.5 text-sm" onClick={()=>pickArt(s.id,"cover")}>Cover</button>
        <button className="ghost shrink-0 !py-1.5 text-sm" onClick={()=>pickArt(s.id,"banner")}>Banner</button>
        <button className="btn shrink-0 !py-1.5 text-sm" onClick={()=>openChapterUpload(s.id)}>Upload chapter</button>
       </div>
      </div>))}</div>
     :<p className="text-sm" style={{color:"var(--dim)"}}>Nothing uploaded yet. Start with New series — and search first, so you don't create a duplicate.</p>}
   </section>
   {queueSection}
   {startGroupSheet}
  </main>;
 };

 const seriesRequestPage=()=>{
  const q=seriesRequestQ.trim().toLowerCase();
  const results=q?data.series.filter((s:D)=>
   (s.title+" "+(s.altTitles||"")+" "+s.author+" "+s.type).toLowerCase().includes(q)).slice(0,12):[];
  const exact=data.series.find((s:D)=>s.title.toLowerCase()===q
   ||String(s.altTitles||"").split(",").some((a:string)=>a.trim().toLowerCase()===q));
  const myRequests=data.seriesRequests||[];
  const reqPill=(status:string)=>(
   <span className="shrink-0 rounded-full px-2.5 py-1 text-xs font-bold"
    style={status==="Added"?{background:"rgba(52,211,153,.16)",color:"#6ee7b7"}
     :status==="Can't add"||status==="Duplicate"?{background:"rgba(248,113,113,.14)",color:"#fca5a5"}
     :{background:"color-mix(in srgb,var(--accent) 20%,transparent)",color:"var(--accent-soft)"}}>{status}</span>);
  return <main className="mx-auto max-w-[760px] px-4 pb-4 pt-6 sm:px-4">
   <button className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-sky-300"
    onClick={()=>go({name:"upload"})}>
    <span className="inline-flex" style={{transform:"rotate(180deg)"}}><Icon n="chev" size={16}/></span>Uploads</button>
   <h1 className="text-xl font-black">Request a series</h1>
   {!site.seriesRequestsEnabled&&me?.role!=="admin"&&<p className="mt-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3.5 text-sm text-amber-200" role="status">
    The admin has series requests switched off for now. Your existing requests below still show where they stand.</p>}
   <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
    Have a quick search first to make sure it isn't already on Suica. Requests move through
    Open → Looking into it → Queued → Added (or Can't add / Duplicate).</p>
   <label className="sr-only" htmlFor="series-request-search">Search for a series</label>
   <input id="series-request-search" className="inp mt-4 !rounded-lg" placeholder="Search for a series" autoFocus
    value={seriesRequestQ} maxLength={160}
    onChange={e=>{setSeriesRequestQ(e.target.value);setSeriesRequestError("");}}/>
   {!me&&<div className="mt-4">{needLogin("request a series")}</div>}
   {me&&q.length>=2&&results.length>0&&<section className="panel mt-4 overflow-hidden" aria-label="Series already on Suica">
    <h2 className="border-b px-4 py-3 text-sm font-bold" style={{borderColor:"var(--border-soft)"}}>
     Already on Suica</h2>
    <div>{results.map((s:D)=>(
     <button key={s.id} className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-white/5"
      onClick={()=>openSeries(s.id)} aria-label={`Open ${s.title}`}>
      <span className="w-9 shrink-0"><Cover s={s} small/></span>
      <span className="min-w-0 flex-1">
       <b data-no-i18n className="block truncate text-sm">{s.title}</b>
       <span className="block truncate text-xs" style={{color:"var(--dim)"}}>
        {s.type} · {chaptersOf(s.id).length} chapters · {s.status}</span>
      </span>
      <Icon n="chev" size={16}/>
     </button>))}</div>
   </section>}
   {me&&q.length>=2&&exact&&<p className="mt-4 rounded-xl border px-4 py-3 text-sm leading-relaxed"
    style={{borderColor:"color-mix(in srgb,var(--accent2) 45%,transparent)",color:"var(--text-soft)"}} role="status">
    “{exact.title}” is already on Suica, so there's no need to request it. Open it above to read or follow it.</p>}
   {me&&q.length>=2&&!exact&&<form className="panel mt-4 p-4"
    onSubmit={e=>{e.preventDefault();void submitSeriesRequest();}}>
    <h2 className="font-bold">Request “{seriesRequestQ.trim()}”</h2>
    <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
     Add whatever you know — it helps an admin or uploader group track down the right series.
     Uploading itself is still for uploader group members.</p>
    <div className="mt-3">
     <span className="block text-sm">Format</span>
     <div className="mt-1"><Segmented ariaLabel="Requested format" options={["Comic","Novel"]}
      value={seriesRequestForm.format}
      onChange={v=>setSeriesRequestForm({...seriesRequestForm,format:v})}/></div>
    </div>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
     {seriesRequestForm.format==="Comic"&&<label className="text-sm">Comic type
      <Select className="inp mt-1" aria-label="Requested comic type"
       value={seriesRequestForm.type} disabled={seriesRequestBusy}
       onChange={e=>setSeriesRequestForm({...seriesRequestForm,type:e.target.value})}>
       {["Manga","Manhwa","Manhua"].map(x=><option key={x} value={x}>{x}</option>)}</Select></label>}
     <label className="text-sm">Author (optional)<input className="inp mt-1" aria-label="Requested series author"
      value={seriesRequestForm.author} disabled={seriesRequestBusy} maxLength={80}
      onChange={e=>setSeriesRequestForm({...seriesRequestForm,author:e.target.value})}/></label>
     <label className="text-sm">Other names (optional)<input className="inp mt-1" aria-label="Requested series other names"
      placeholder="Original title, alternate romanization…"
      value={seriesRequestForm.altTitles} disabled={seriesRequestBusy} maxLength={300}
      onChange={e=>setSeriesRequestForm({...seriesRequestForm,altTitles:e.target.value})}/></label>
     <label className="text-sm">Year (optional)<input type="number" className="inp mt-1" aria-label="Requested series year"
      min={1900} max={2100} value={seriesRequestForm.year} disabled={seriesRequestBusy}
      onChange={e=>setSeriesRequestForm({...seriesRequestForm,year:e.target.value})}/></label>
     <label className="text-sm">Genres (optional)<input className="inp mt-1" aria-label="Requested series genres"
      placeholder="Action, Fantasy" value={seriesRequestForm.genres} disabled={seriesRequestBusy} maxLength={200}
      onChange={e=>setSeriesRequestForm({...seriesRequestForm,genres:e.target.value})}/></label>
     <label className="text-sm">Source link (optional)<input className="inp mt-1" aria-label="Requested series link"
      placeholder="https://…" value={seriesRequestForm.link} disabled={seriesRequestBusy} maxLength={500}
      onChange={e=>{setSeriesRequestForm({...seriesRequestForm,link:e.target.value});setSeriesRequestError("");}}/></label>
    </div>
    <label className="mt-3 block text-sm">Note (optional)
     <textarea className="inp mt-1" rows={3} aria-label="Series request note"
      placeholder="Why you want this series, where chapters are available…"
      value={seriesRequestForm.note} disabled={seriesRequestBusy} maxLength={1000}
      onChange={e=>setSeriesRequestForm({...seriesRequestForm,note:e.target.value})}/></label>
    {seriesRequestError&&<p className="mt-3 rounded-xl border border-red-500/50 bg-red-500/10 px-3 py-2.5 text-sm text-red-200" role="alert">{seriesRequestError}</p>}
    <button className="btn mt-4 !rounded-lg" disabled={seriesRequestBusy}>
     {seriesRequestBusy?"Sending…":"Send request"}</button>
   </form>}
   {me&&q.length<2&&<p className="mt-4 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
    Search first to make sure the series isn't already here. If it's missing, you can request it.</p>}
   {me&&myRequests.length>0&&<section className="mt-6" aria-label="Your series requests">
    <h2 className="mb-2 font-bold">Your requests</h2>
    <div className="space-y-2">{myRequests.map((r:D)=>(
     <div key={r.id} className="panel flex flex-wrap items-center gap-3 p-3.5">
      <span className="min-w-0 flex-1">
       <b className="block truncate text-sm">{r.title}</b>
       <span className="block text-xs" style={{color:"var(--dim)"}}>
        {r.type}{r.author?" · "+r.author:""}{r.year?" · "+r.year:""} · requested {ago(r.createdAt)}
        {r.adminNote?" · admin: "+r.adminNote:""}</span>
      </span>
      {reqPill(r.status)}
     </div>))}</div>
   </section>}
  </main>;
 };

 const premiumPage=()=>{
  if(!site.premiumPageEnabled)return <main className="mx-auto max-w-[720px] px-4 py-14 text-center">
   <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full text-sky-300" style={{background:"color-mix(in srgb,var(--accent) 16%,transparent)"}}><Icon n="crown" size={30}/></span>
   <h1 className="mt-4 text-2xl font-black">Premium is off</h1>
   <p className="mx-auto mt-2 max-w-md text-sm" style={{color:"var(--dim)"}}>Premium is off for now, but if you already have it, your perks are still yours.</p>
   <button className="btn mt-6" onClick={()=>go({name:"home"})}>Back home</button></main>;
  const customPerks=String(site.premiumPerksText||"").split("\n").map((x:string)=>x.trim()).filter(Boolean)
   .map((line:string)=>{const [title,...rest]=line.split("|").map((y:string)=>y.trim());
    return["sparkle",title||line,rest.join(" | ")] as [string,string,string];});
  const perks:[string,string,string][]=customPerks.length?customPerks:[["ban","No ads, ever","Just you and the story, from the first panel to the last — no ads in between."],["zap","Early chapters","New chapters land for you before they open up to everyone else."],["crown","Premium badge","A little badge next to your name in comments and on the leaderboard."],["download","Offline library","Take chapters with you and read wherever, connection or not."],["sparkle","Priority requests","Ask for a series and your request goes to the front of the line."],["moon","Exclusive reader themes","Extra novel themes and fonts you won't find on the free side."],["image","Saved media vault","More room for the moments and passages you want to keep."],["headphones","Listen mode","Listen to novel chapters read aloud, hands-free."]];
  const faqs:[string,string][]=[["Can I cancel anytime?","Yep, whenever you like. Premium runs until the end of the period you've paid for, and your library stays yours either way."],["Does Premium unlock 18+ content?","No — that's separate. Adult content is handled by the Safe / 18+ toggle in the menu."],["Is my library kept if I cancel?","Of course. Your bookmarks, lists, history, moments, and ratings all stay on your account."],["Can I gift Premium?","Not yet — checkout and gifting open once a payment gateway is connected. Until then only an admin can grant Premium."],["Which devices are supported?","Wherever you read. Premium follows your account across phone, tablet, and desktop, including the installed app (PWA)."]];
  return <main className="min-h-screen" style={{background:"radial-gradient(1000px 560px at 50% -12%,color-mix(in srgb,var(--accent2) 40%,transparent),transparent),radial-gradient(700px 420px at 85% 30%,color-mix(in srgb,var(--accent-deep) 18%,transparent),transparent),#101418"}}>
   <div className="mx-auto max-w-[900px] px-4 pb-16 pt-safe">
    <button className="ghost mt-4 text-sm" onClick={()=>go({name:"home"})}>← Back to Suica</button>
    <div className="py-14 text-center">
     <span className="chip on font-bold">{siteName.toUpperCase()} PREMIUM</span>
     <h1 className="mx-auto mt-5 max-w-2xl text-4xl font-black leading-[1.08] sm:text-6xl">Read without limits.<br/><span style={{background:"linear-gradient(90deg,var(--accent2),var(--accent))",WebkitBackgroundClip:"text",color:"transparent"}}>Support the stories you love.</span></h1>
     <p className="mx-auto mt-4 max-w-xl" style={{color:"var(--dim)"}}>No ads, chapters a little early, downloads for offline reading, and listen mode — with your library following you from device to device.</p>
     {site.premiumPriceText?.trim()&&<p className="mx-auto mt-4 w-fit max-w-full whitespace-pre-wrap rounded-full border border-sky-400/60 bg-sky-500/10 px-4 py-1.5 text-sm font-semibold text-sky-200">{site.premiumPriceText}</p>}
     {data.prefs.premium&&<p className="mt-5 inline-block rounded-full border border-sky-400 px-4 py-1.5 text-sm text-sky-200">Premium ({data.prefs.premium}) is active on your account</p>}
    <p className="mx-auto mt-4 max-w-md rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200">
     Checkout isn't available yet — no payment gateway is connected, so plans can't be bought or gifted here. An admin can grant Premium from the dashboard in the meantime.</p>
    </div>
    <div className="grid gap-4 sm:grid-cols-3">
     {[["Monthly","Pay as you go, month by month"],["Yearly","The best deal if you read most days"],["Lifetime","Pay once and Premium is yours for good"]].map(([plan,note],i)=>(
      <div key={plan} className="panel p-5 text-center" style={i===1?{borderColor:"var(--accent2)",boxShadow:"0 0 44px color-mix(in srgb,var(--accent2) 28%,transparent)"}:{}}>
       {i===1&&<span className="chip on text-xs font-bold">Most popular</span>}
       <h3 className="mt-2 text-lg font-black">{plan}</h3>
       <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>{note}</p>
       <button className={i===1?"btn mt-4 w-full":"ghost mt-4 w-full"} disabled aria-disabled="true">Checkout unavailable</button></div>))}
    </div>
    <h2 className="mb-3 mt-12 text-xl font-bold">Everything Premium unlocks</h2>
    <ul className="grid gap-3 sm:grid-cols-2">
     {perks.map(([icon,t,d])=>(
      <li key={t} className="panel flex gap-3 p-4">
       <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sky-300" style={{background:"color-mix(in srgb,var(--accent) 16%,transparent)"}}><Icon n={icon}/></span>
       <span><b>{t}</b><span className="block text-sm" style={{color:"var(--dim)"}}>{d}</span></span></li>))}
    </ul>
    <section className="panel mt-10 p-5" aria-label="Gift Premium">
     <h2 className="flex items-center gap-2 text-lg font-bold"><span className="text-sky-300"><Icon n="gift"/></span>Gift Premium to a reader</h2>
     <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>Gifting opens once checkout is connected. Until then, an admin can grant Premium from the dashboard.</p>
     <button className="btn mt-3" disabled aria-disabled="true">Gifting unavailable</button>
    </section>
    <h2 className="mb-3 mt-12 text-xl font-bold">Questions</h2>
    <div className="space-y-2">{faqs.map(([q,a],i)=>(
     <div key={q} className="panel overflow-hidden">
      <button className="flex w-full items-center justify-between gap-3 p-4 text-left font-semibold" aria-expanded={faqOpen===i} onClick={()=>setFaqOpen(faqOpen===i?-1:i)}>
       {q}<span className={`acc-chev shrink-0 text-sky-300 ${faqOpen===i?"open":""}`}><Icon n="chev" size={18}/></span></button>
      <div className={`acc ${faqOpen===i?"open":""}`}><div><p className="px-4 pb-4 text-sm leading-relaxed" style={{color:"var(--dim)"}}>{a}</p></div></div>
     </div>))}</div>
   </div></main>;};


 const DOCS:Record<string,[string,string][]>={
  Rules:[["Be kind","Be decent to each other — readers, uploaders, and translators alike. Harassment, hate speech, and picking on someone gets removed, and repeat offenders can be banned."],["No spam","Posting the same thing over and over, dropping scam links, or promoting yourself outside the places meant for it gets removed."],["Spoilers","Keep big reveals in the #spoilers channel, or mark them clearly. Unmarked major spoilers in general areas will be taken down."],["Uploads","Uploading is only for admins and for members with the Uploader role or higher in a verified uploader/scanlator group. Only share series and chapters you actually have the right to share. And before you publish, check the duplicate warning — duplicate series should be merged into one."],["Adult content","If a series is 18+, tag it that way. Unmarked adult content gets hidden, and doing it repeatedly costs you your upload access."],["Enforcement","Depending on how serious it is and whether it's happened before, that can mean a warning, having content removed, a temporary restriction, or a permanent ban. You can check where you stand under Account standing in your profile."]],
  Guide:[["Finding something to read","Head to Explore to filter by genre, type, tag, and status, or hit Ctrl+K and search across series, users, groups, lists, and characters."],["Tracking your library","On any series page, set where you are with it — Reading, Plan to Read, Completed, On Hold, Dropped, or Favorite — and it'll show up under Your Bookmarks."],["The reader","Open a chapter and the floating toolbar has the rest: settings for width, gap, mode, and auto-scroll, plus the chapter list, comments, likes, bookmarks, and your saved moments."],["Lists and groups","Make public or private lists from any series page, browse what other readers have put together, and join a group to find people with taste like yours."],["Uploading","Uploading is for admins and for members with the Uploader role or higher in a verified uploader or scanlator group. Every chapter is tied to a translation source — your uploader group, or Official / a translator credit if you're an admin — and the same chapter number can exist once per source. Adding a new series starts with a duplicate check (the Suica catalog, plus outside candidates); if it's already here, add your chapters to the existing series instead. A new series opens in Edit Series first, where you can finish its details and add its characters (name, role, and an optional image) before uploading chapters; characters show on the series page, and the section stays hidden while there are none. Chapters can be dropped in as .cbz/.zip archives or folders, with numbers picked up from the file names, then saved as drafts, queued as Ready, scheduled, or published with one button. New uploaders go through admin review and have a daily cap; trusted uploaders publish straight away. Not in a group yet? You can request a series or start an uploader group from Upload."],["Scanlator groups & sources","Scanlator groups are verified teams an admin has approved, based on their name, external link, and what they translate. Inside a group the roles are Leader, Administrator, Uploader, and Member, and only Uploader and above can publish under the group's name. Follow a group to hear about new releases; joining is by invite, and you can switch invites off in Profile → Preferences. On a series page you can filter chapters by source, see how complete each source is in the Uploaders tab, vote for the translation you prefer, and switch source mid-read without losing your chapter. Uploader points grow as readers finish chapters."],["Leveling up","Reading, rating, commenting, and uploading all earn EXP, and your level and rank show up on the Leaderboard."]],
  Privacy:[["What we store","The basics the site needs to work: your username, email, profile, bookmarks, ratings, lists, comments, posts, reading history, and preferences."],["What we never do","We don't sell your data, and your email is never shown to other readers."],["Safe mode","Safe mode only shows series that aren't 18+. 18+ mode only shows series tagged 18+, and only after you've confirmed your age. Your choice is saved on your account and your device."],["Direct messages","Only you and the person you're talking to can see your messages."],["Deleting data","You can delete your own comments, lists, and bookmarks from your profile whenever you like. To remove your account altogether, ask an admin."]],
  Changelog:[["December 18, 2026 — Scanlator groups & translation sources","Verified scanlator/uploader groups with Leader, Administrator, Uploader, and Member roles; invite-only membership with an Allow group invites toggle and a 50-group cap; per-chapter sources (group, individual, Official, translator credit) with multi-source chapter numbers, source filtering, coverage, translation votes, and a reader source switcher; group Releases tabs, leader pings, thread pin/tag/close moderation, role-labeled profile chips, and uploader points from finished reads."],["December 18, 2026 — Reader & home refresh","The novel reader gained serif columns, themes, font choices, paragraph comments, listen mode, find-in-chapter, and saved passages. Home became customizable: reorder or hide any rail, and dismiss the announcement banner for good. Premium was rebuilt with gifting, and direct messages gained requests with a safety attestation."],["December 17, 2026 — Blue tone & motion","Suica's accent moved to blue across sliders, toggles, progress bars, and charts. Rails gained hover arrows, the hero became a swipeable carousel, modals and drawers animate in, and the reader chrome auto-hides while you scroll."],["December 16, 2026 — Community update","Browse Lists arrived with cover collages, alongside Groups, the Leaderboard, and a three-column Community with channels and direct messages. Uploads gained duplicate detection and follower notifications."],["December 15, 2026 — Account update","The full profile shell landed: statistics with charts and a reading heatmap, a notification preferences matrix, badges, moments, history, liked chapters, favorite characters, and blocked users."],["December 13, 2026 — Suica 1.0 launch","Home with Continue Reading, bookmarks, and trending; Explore with full filters and 18 sort orders; series pages with chapters, reviews, characters, and similar titles; and a black reader with settings, chapters, and comments drawers."]],
  Install:[["Add to home screen","Open Suica in your phone's browser, open the browser menu, and choose Add to Home Screen / Install app. After that it opens full-screen, like any other app."],["Desktop","In Chrome or Edge, click the install icon in the address bar, or use menu → Install Suica."],["Offline reading","Premium members can download chapters from the reader toolbar and read them offline."],["Trouble installing?","Make sure your browser is up to date and JavaScript is on, then reload the page and give it another go."]]};
 const docPage=(id:string)=>{
  if(!DOCS[id])return notFoundPage("page");
  if(id==="Rules"&&site.rulesText?.trim())return <main className="mx-auto max-w-[720px] px-4 pb-4">
   <p className="mt-8 text-xs font-bold uppercase tracking-[0.2em] text-sky-300">{siteName}</p>
   <h1 className="mt-1 text-4xl font-black">Rules</h1>
   <article className="panel mt-6 p-5">
    {site.rulesText.trim().split(/\n\s*\n/).map((para:string,i:number)=>(
     <p key={i} className="whitespace-pre-wrap leading-7" style={{color:"var(--text-soft)",marginTop:i?14:0}}>{para}</p>))}
   </article>
   <button className="ghost mt-4" onClick={()=>go({name:"home"})}>← Back home</button></main>;
  const sections=DOCS[id]!;
  if(id==="Privacy")return <main className="mx-auto max-w-[720px] px-4 pb-4">
   <p className="mt-8 text-xs font-bold uppercase tracking-[0.2em] text-sky-300">Suica</p>
   <h1 className="mt-1 text-4xl font-black">Privacy Policy</h1>
   <p className="mt-2 text-sm" style={{color:"var(--dim)"}}>Last updated December 18, 2026. Written plainly, because privacy policies should be readable.</p>
   <article className="mt-6">{sections.map(([h,body])=>(
    <section key={h} className="border-t py-5" style={{borderColor:"var(--border-soft)"}}>
     <h2 className="mb-1.5 text-lg font-bold">{h}</h2>
     <p className="leading-7" style={{color:"var(--text-soft)"}}>{body}</p></section>))}</article>
   <button className="ghost mt-2" onClick={()=>go({name:"home"})}>← Back home</button></main>;
  if(id==="Install"){
   const steps:Record<string,string[]>={
    Android:["Open Suica in Chrome on your phone.","Tap the ⋮ menu in the top-right corner.","Choose “Install app” or “Add to Home screen”.","Confirm — Suica now opens full-screen from your home screen."],
    iOS:["Open Suica in Safari.","Tap the Share button in the toolbar.","Choose “Add to Home Screen”.","Tap Add — Suica appears alongside your other apps."],
    Desktop:["Open Suica in Chrome or Edge.","Click the install icon in the address bar.","Confirm “Install”.","Suica opens in its own window, pinned like a native app."]};
   return <main className="mx-auto max-w-[900px] px-4 pb-4 sm:px-4">
    <h1 className="mt-6 flex items-center gap-2 text-3xl font-black"><span className="text-sky-400"><Icon n="download"/></span>Install Suica</h1>
    <p className="mt-2 max-w-xl text-sm leading-relaxed" style={{color:"var(--dim)"}}>Install Suica as an app (PWA) and you get full-screen reading, an icon on your home screen, and quicker launches — no app store involved.</p>
    <div className="panel mt-5 flex flex-wrap items-center gap-4 p-5">
     <span className="flex h-16 w-16 items-center justify-center rounded-2xl text-xl font-black tracking-widest text-white" style={{background:"linear-gradient(135deg,var(--accent-deep),var(--accent2))"}}>S</span>
     <div className="min-w-0 flex-1"><b className="text-lg">Suica</b>
      <p className="text-sm" style={{color:"var(--dim)"}}>{installEvt?"Your browser is ready — you can install Suica right now.":"If there's no install button here, just follow the steps for your device below."}</p></div>
     <button className="btn shrink-0" disabled={!installEvt} style={{opacity:installEvt?1:.5}}
      onClick={async()=>{if(!installEvt)return;installEvt.prompt();const r=await installEvt.userChoice;showToast(r?.outcome==="accepted"?"Suica installed. Happy reading!":"Install dismissed — you can try again any time.");setInstallEvt(null);}}>
      {installEvt?"Install Suica":"Install unavailable here"}</button></div>
    <div className="mt-5"><Segmented ariaLabel="Install platform" options={["Android","iOS","Desktop"]} value={installTab} onChange={setInstallTab}/></div>
    <ol className="mt-4 space-y-2">{(steps[installTab]||[]).map((step,i)=>(
     <li key={step} className="panel flex items-start gap-3 p-4">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-black text-white" style={{background:"var(--accent)"}}>{i+1}</span>
      <span className="text-sm leading-relaxed">{step}</span></li>))}</ol>
    {sections.map(([h,body])=>(<section key={h} className="panel mt-3 p-5"><h2 className="mb-1.5 font-bold">{h}</h2><p className="text-sm leading-relaxed" style={{color:"var(--text-soft)"}}>{body}</p></section>))}
   </main>;}
  if(id==="Guide"&&site.guideText?.trim())return <main className="mx-auto max-w-[720px] px-4 pb-4">
   <p className="mt-8 text-xs font-bold uppercase tracking-[0.2em] text-sky-300">{siteName}</p>
   <h1 className="mt-1 text-4xl font-black">Guide</h1>
   <article className="panel mt-6 p-5">
    {site.guideText.trim().split(/\n\s*\n/).map((para:string,i:number)=>(
     <p key={i} className="whitespace-pre-wrap leading-7" style={{color:"var(--text-soft)",marginTop:i?14:0}}>{para}</p>))}
   </article>
   <button className="ghost mt-4" onClick={()=>go({name:"home"})}>← Back home</button></main>;
  if(id==="Guide"){
   const dir=data.prefs.readingDirection||"LTR";
   return <main className="mx-auto max-w-[1170px] px-4 pb-4 sm:px-4">
    <h1 className="mt-6 text-3xl font-black">Guide</h1>
    <div className="mt-4 grid gap-6 md:grid-cols-[240px_1fr]">
     <nav className="panel h-fit p-2 md:sticky md:top-20" aria-label="Guide articles">
      <h2 className="px-3 pb-1 pt-2 text-xs font-bold uppercase tracking-wider" style={{color:"var(--dim)"}}>Articles</h2>
      {sections.map(([h])=><a key={h} href={`#doc-${h.replace(/\W+/g,"-")}`} className="nav-btn block rounded-lg px-3 py-2 text-sm font-medium" style={{color:"var(--text-soft)"}}>{h}</a>)}
      <div className="mt-2 border-t p-3" style={{borderColor:"var(--border)"}}>
       <h3 className="text-xs font-bold uppercase tracking-wider" style={{color:"var(--dim)"}}>Reading direction</h3>
       <p className="mb-2 mt-1 text-xs" style={{color:"var(--dim)"}}>Manga usually reads right to left; manhwa and novels go left to right.</p>
       <Segmented ariaLabel="Reading direction" options={["LTR","RTL"]} value={dir}
        onChange={v=>{if(me)act("pref",{key:"readingDirection",value:v});else showToast("Sign in to save your reading direction.");}}/>
       <div className="mt-3 flex gap-1.5" aria-hidden="true">
        {(dir==="RTL"?[3,2,1]:[1,2,3]).map(n=>(
         <span key={n} className="flex h-14 flex-1 items-center justify-center rounded-lg font-black" style={{background:"linear-gradient(160deg,color-mix(in srgb,var(--accent2) 35%,transparent),color-mix(in srgb,var(--accent-deep) 12%,transparent))",border:"1px solid color-mix(in srgb,var(--accent2) 40%,transparent)"}}>{n}</span>))}
       </div>
       <p className="mt-1.5 text-center text-[11px]" style={{color:"var(--faint)"}}>Panels read {dir==="RTL"?"right to left":"left to right"}</p>
      </div>
      <div className="border-t pt-2" style={{borderColor:"var(--border)"}}>
       {Object.keys(DOCS).filter(d=>d!=="Guide").map(d=><button key={d} className="block w-full rounded-lg px-3 py-1.5 text-left text-sm hover:bg-white/5" style={{color:"var(--dim)"}} onClick={()=>go({name:"doc",id:d})}>{d}</button>)}
      </div></nav>
     <article className="min-w-0">{sections.map(([h,body])=>(
      <section key={h} id={`doc-${h.replace(/\W+/g,"-")}`} className="panel mb-3 scroll-mt-20 p-5">
       <h2 className="mb-2 text-lg font-bold">{h}</h2><p className="leading-relaxed" style={{color:"var(--text-soft)"}}>{body}</p></section>))}
     </article></div></main>;}
  return <main className="mx-auto max-w-[1170px] px-4 pb-4 sm:px-4">
   <h1 className="mt-6 text-3xl font-black">{id}</h1>
   <div className="mt-4 grid gap-6 md:grid-cols-[220px_1fr]">
    <nav className="panel h-fit p-2 md:sticky md:top-20" aria-label={`${id} contents`}>
     {Object.keys(DOCS).map(d=><button key={d} className="nav-btn block w-full rounded-lg px-3 py-2 text-left text-sm font-semibold" style={d===id?{background:"var(--accent)",color:"var(--on-accent)"}:{color:"var(--dim)"}} onClick={()=>go({name:"doc",id:d})}>{d}</button>)}
     <div className="mt-2 border-t pt-2" style={{borderColor:"var(--border)"}}>
      {sections.map(([h])=><a key={h} href={`#doc-${h.replace(/\W+/g,"-")}`} className="block rounded-lg px-3 py-1.5 text-sm hover:bg-white/5" style={{color:"var(--dim)"}}>{h}</a>)}</div>
    </nav>
    <article className="min-w-0">{sections.map(([h,body])=>(
     <section key={h} id={`doc-${h.replace(/\W+/g,"-")}`} className="panel mb-3 scroll-mt-20 p-5">
      <h2 className="mb-2 text-lg font-bold">{h}</h2><p className="leading-relaxed" style={{color:"var(--text-soft)"}}>{body}</p></section>))}
    </article></div></main>;
 };

 // ---------- Profile shell ----------
 const PROFILE_SECTIONS:[string,string][]=[["Overview","user"],["Statistics","chart"],["Public profile","idcard"],["Settings","settings"],["Integrations","link"],["Developers","code"],["Account standing","shield"],["Premium","crown"],["Preferences","sliders"],["Experiments","sparkle"],["Badges","trophy"],["Bookmarks","bookmark"],["My lists","list"],["My groups","users"],["Saved lists","heart"],["Saved","bookmark"],["Moments","camera"],["Saved media","star"],["Offline library","download"],["History","clock"],["Liked chapters","arrowUp"],["Favorite characters","users"],["Notifications","bell"],["My comments","msg"],["My posts","msg"],["Blocked users","ban"],["Sign out","logout"]];
 const GENRE_COLORS=["#e5484d","var(--accent)","#a3d635","#e93d82","#f59e0b","#14b8a6","#8b7cf6","var(--accent2)","#fb7185","#84cc16","#f97316","#06b6d4","#c084fc","#facc15","#34d399","#f472b6"];
 const prefBool=(key:string,def=false)=>data.prefs[key]!==undefined?data.prefs[key]==="1":def;
 // Eksperimen Profil: toggle-nya benar-benar men-gate fitur terkait.
 // Fitur yang sudah jadi bawaan default-nya menyala.
 const expOn=(key:string)=>prefBool(key,true);
 const switchBtn=(on:boolean,label:string,onClick:()=>void)=>(
  <button role="switch" aria-checked={on} aria-label={label} onClick={onClick}
   className="relative h-6 w-11 shrink-0 rounded-full transition-colors" style={{background:on?"var(--accent)":"var(--raised)",minHeight:24}}>
   <span className="toggle-knob absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow" style={{transform:on?"translateX(20px)":"translateX(0)"}}/></button>);
 const prefToggle=(key:string,label:string,desc:string,def=false)=>{
  const on=prefBool(key,def);
  return <div key={key} className="flex items-center justify-between gap-3 border-b py-3" style={{borderColor:"var(--border-soft)"}}>
   <span><b className="text-sm">{label}</b><span className="block text-xs" style={{color:"var(--dim)"}}>{desc}</span></span>
   {switchBtn(on,label,()=>act("pref",{key,value:on?"0":"1"}))}</div>;
 };
 // ---------- Admin Dashboard ----------
 const adminPage=()=>{
  if(!me)return <main className="mx-auto max-w-[1170px] px-4 py-10 sm:px-4">{needLogin("open the Admin Dashboard")}</main>;
  if(me.role!=="admin")return <main className="mx-auto max-w-[1170px] px-4 py-14 text-center sm:px-4">
   <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full text-red-300" style={{background:"rgba(248,113,113,.14)"}}><Icon n="lock" size={30}/></span>
   <h1 className="mt-4 text-2xl font-black">Admin access only</h1>
   <p className="mx-auto mt-2 max-w-md text-sm" style={{color:"var(--dim)"}}>This dashboard is for site admins. The server rejects admin actions from regular accounts, so there's nothing to unlock here.</p>
   <button className="btn mt-6" onClick={()=>go({name:"home"})}>Back home</button></main>;
  if(site.adminTwoFactorRequired&&!me.totpEnabled)return <main className="mx-auto max-w-[720px] px-4 py-14 text-center">
   <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full text-sky-300" style={{background:"color-mix(in srgb,var(--accent) 16%,transparent)"}}><Icon n="shield" size={30}/></span>
   <h1 className="mt-4 text-2xl font-black">Two-factor authentication required</h1>
   <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed" style={{color:"var(--dim)"}}>This site requires 2FA for admins. Turn it on in Profile → Settings, then reopen the Admin Dashboard. The server blocks admin actions until then.</p>
   <button className="btn mt-6" onClick={()=>go({name:"profile",section:"Settings"})}>Set up 2FA in Settings</button></main>;
  const tabs:[string,string][]=[["Overview","chart"],["Site settings","settings"],["Storage","cloud"],["Series","book"],["Chapters","list"],
   ["Users","users"],["Moderation","shield"],["Uploader groups","upload"],["Groups","users"],["Genres & tags","hash"],["Premium","crown"],["Ads","megaphone"],
   ["Email & payment","mail"],["Audit log","history"]];
  const badge=(n:number)=>n>0?<span className="ml-1.5 rounded-full bg-sky-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{n}</span>:null;
  const toggle=(label:string,desc:string,on:boolean,fn:(v:boolean)=>void)=>(
   <div className="flex items-center gap-3 py-3">
    <span className="min-w-0 flex-1"><b className="block text-sm">{label}</b>
     <span className="block text-xs leading-relaxed" style={{color:"var(--dim)"}}>{desc}</span></span>
    <button role="switch" aria-checked={on} aria-label={label} className="relative h-7 w-12 shrink-0 rounded-full transition-colors"
     style={{background:on?"var(--accent)":"var(--border-strong)"}} onClick={()=>fn(!on)}>
     <span className="toggle-knob absolute left-1 top-1 h-5 w-5 rounded-full bg-white" style={{transform:on?"translateX(20px)":"translateX(0)"}}/></button>
   </div>);
  const field=(label:string,node:ReactNode)=>(<label className="block text-sm"><span className="mb-1 block font-medium">{label}</span>{node}</label>);
  const statCard=(label:string,value:string,sub?:string)=>(
   <div className="panel p-4"><div className="text-2xl font-black">{value}</div>
    <div className="mt-0.5 text-sm font-medium">{label}</div>
    {sub&&<div className="text-xs" style={{color:"var(--dim)"}}>{sub}</div>}</div>);
  let content:ReactNode=null;
  if(adminQy.isPending)content=<div className="space-y-3" aria-busy="true" aria-label="Loading admin data">
   <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[0,1,2,3].map(i=><div key={i} className="skeleton h-24"/>)}</div>
   <div className="skeleton h-64"/></div>;
  else if(!adminData)content=empty("Could not load admin data.","Retry",()=>adminQy.refetch());
  else{
   const st=adminData.stats;const set=adminData.settings;
   if(adminTab==="Overview"){
    content=<div className="space-y-5">
     {(st.pendingSeries>0||st.openReports>0||st.pendingUploaderGroups>0||st.pendingSeriesRequests>0||st.pendingChapterReviews>0)&&<div className="flex flex-wrap gap-2">
      {st.pendingSeries>0&&<button className="rounded-xl border border-amber-500/50 bg-amber-500/10 px-3.5 py-2.5 text-sm font-semibold text-amber-200" onClick={()=>setAdminTab("Series")}>
       {st.pendingSeries} series waiting for approval →</button>}
      {st.openReports>0&&<button className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-sm font-semibold text-red-200" onClick={()=>setAdminTab("Moderation")}>
       {st.openReports} open reports →</button>}
      {st.pendingUploaderGroups>0&&<button className="rounded-xl border px-3.5 py-2.5 text-sm font-semibold text-sky-200"
       style={{borderColor:"color-mix(in srgb,var(--accent2) 55%,transparent)",background:"color-mix(in srgb,var(--accent) 14%,transparent)"}}
       onClick={()=>setAdminTab("Uploader groups")}>
       {st.pendingUploaderGroups} uploader group application{st.pendingUploaderGroups===1?"":"s"} →</button>}
      {st.pendingSeriesRequests>0&&<button className="rounded-xl border px-3.5 py-2.5 text-sm font-semibold text-sky-200"
       style={{borderColor:"color-mix(in srgb,var(--accent2) 55%,transparent)",background:"color-mix(in srgb,var(--accent) 14%,transparent)"}}
       onClick={()=>setAdminTab("Uploader groups")}>
       {st.pendingSeriesRequests} series request{st.pendingSeriesRequests===1?"":"s"} →</button>}
      {st.pendingChapterReviews>0&&<button className="rounded-xl border px-3.5 py-2.5 text-sm font-semibold text-sky-200"
       style={{borderColor:"color-mix(in srgb,var(--accent2) 50%,transparent)",background:"color-mix(in srgb,var(--accent) 14%,transparent)"}}
       onClick={()=>setAdminTab("Uploader groups")}>
       {st.pendingChapterReviews} chapter upload{st.pendingChapterReviews===1?"":"s"} in review →</button>}
     </div>}
     <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {statCard("Users",fmt(st.users),st.realUsers+" registered · "+st.admins+" admin"+(st.banned?" · "+st.banned+" banned":""))}
      {statCard("Series",fmt(st.series),st.pendingSeries+" pending approval")}
      {statCard("Chapters",fmt(st.chapters),st.newChapters7d+" new this week")}
      {statCard("Comments",fmt(st.comments),"latest 150 shown in Moderation")}
      {statCard("Community posts",fmt(st.posts))}
      {statCard("Lists",fmt(st.lists))}
      {statCard("Groups",fmt(st.groups),(st.pendingUploaderGroups||0)+" uploader applications pending")}
      {statCard("Premium members",fmt(st.premium))}
      {statCard("Total series views",fmt(st.totalViews))}
      {statCard("New users (7d)",fmt(st.newUsers7d))}
      {statCard("Open reports",fmt(st.openReports))}
      {statCard("Site status",set.maintenance?"Maintenance":"Live",
        (set.registrationOpen?"Registration open":"Registration closed")+" · "+(set.commentsOpen?"Comments on":"Comments off"))}
     </div>
     <div className="grid gap-4 lg:grid-cols-2">
      <section className="panel p-4"><h3 className="mb-2 font-bold">Top series by views</h3>
       {st.topSeries.map((x:D,i:number)=>(<button key={x.id} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-white/5" onClick={()=>openSeries(x.id)}>
        <span className="w-6 shrink-0 text-center font-black text-sky-300">{i+1}</span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{x.title}</span>
        <span className="text-xs" style={{color:"var(--dim)"}}>★ {Number(x.rating||0).toFixed(1)} · {fmt(x.views)} views</span></button>))}
      </section>
      <section className="panel p-4"><h3 className="mb-3 font-bold">Catalog by type</h3>
       {st.byType.map((x:D)=>{const pct=st.series?Math.round(x.count/st.series*100):0;return(
        <div key={x.type} className="mb-2.5">
         <div className="mb-1 flex justify-between text-sm"><span>{x.type}</span><span style={{color:"var(--dim)"}}>{x.count} · {pct}%</span></div>
         <div className="h-2 overflow-hidden rounded-full" style={{background:"var(--border)"}}>
          <div className="progress-fill h-full rounded-full" style={{transform:`scaleX(${Math.min(100,Math.max(0,pct))/100})`,background:"linear-gradient(90deg,var(--accent-deep),var(--accent2))"}}/></div>
        </div>);})}
       <div className="mt-4 flex flex-wrap gap-2">
        <button className="ghost text-sm" onClick={()=>setAdminTab("Site settings")}>Site settings</button>
        <button className="ghost text-sm" onClick={()=>setAdminTab("Users")}>Manage users</button>
        <button className="ghost text-sm" onClick={()=>setAdminTab("Moderation")}>Moderation queue</button>
        <button className="ghost text-sm" onClick={()=>go({name:"upload"})}>Upload</button>
       </div>
      </section>
     </div>
    </div>;
   }
   else if(adminTab==="Site settings"&&siteForm){
    const f=siteForm;const upd=(patch:D)=>setSiteForm({...f,...patch});
    const numField=(label:string,key:string,def:number,min:number,max:number,hint:string)=>(
     <label className="block text-sm"><span className="mb-1 block font-medium">{label}</span>
      <input type="number" inputMode="numeric" min={min} max={max} step={1} className="inp" aria-label={label}
       value={f[key]??def} onChange={e=>upd({[key]:e.target.value===""?"":Number(e.target.value)})}/>
      <span className="mt-1 block text-xs leading-relaxed" style={{color:"var(--dim)"}}>{hint} ({min}–{max}, clamped on save.)</span></label>);
    const railsDefault:{id:string;on:boolean}[]=(()=>{const saved=Array.isArray(f.homeRailsDefault)?f.homeRailsDefault:[];
     const known=new Set(HOME_SECTIONS.map(([id])=>id));
     const ordered=saved.filter((x:D)=>known.has(x.id)).map((x:D)=>({id:x.id,on:x.on!==false}))
      .filter((x:D,i:number,a:D[])=>a.findIndex(y=>y.id===x.id)===i);
     for(const [id] of HOME_SECTIONS)if(!ordered.some((x:D)=>x.id===id))ordered.push({id,on:true});
     return ordered;})();
    content=<form className="space-y-4" onSubmit={e=>{e.preventDefault();
      adminAct("saveSettings",{patch:{siteName:f.siteName,tagline:f.tagline,announcement:f.announcement,
       announcementOn:f.announcementOn,maintenance:f.maintenance,maintenanceMessage:f.maintenanceMessage,
       registrationOpen:f.registrationOpen,uploadApproval:f.uploadApproval,commentsOpen:f.commentsOpen,
       defaultContent:f.defaultContent,
       logoUrl:f.logoUrl??"",faviconUrl:f.faviconUrl??"",
       seoDescription:f.seoDescription??"",seoKeywords:f.seoKeywords??"",
       footerText:f.footerText??"",footerLinks:f.footerLinks??"",
       rulesText:f.rulesText??"",guideText:f.guideText??"",
       defaultTheme:f.defaultTheme??"Classic",homeRailsDefault:railsDefault,
       chapterMaxPages:f.chapterMaxPages??200,chapterPageMaxMb:f.chapterPageMaxMb??4,
       chapterMaxTotalMb:f.chapterMaxTotalMb??300,newUploaderDailyCap:f.newUploaderDailyCap??5,
       trustedAutoApprovedChapters:f.trustedAutoApprovedChapters??10,
       scheduledReleasesEnabled:f.scheduledReleasesEnabled!==false,
       seriesRequestsEnabled:f.seriesRequestsEnabled!==false,
       groupCreationEnabled:f.groupCreationEnabled!==false,
       groupCapPerUser:f.groupCapPerUser??50,groupChatReputationGate:f.groupChatReputationGate??10,
       dmEnabled:f.dmEnabled!==false,communityPostingEnabled:f.communityPostingEnabled!==false,
       leaderboardEnabled:f.leaderboardEnabled!==false,
       commentMaxLength:f.commentMaxLength??2000,
       autoHideReportThreshold:f.autoHideReportThreshold??0,
       notificationsEnabled:f.notificationsEnabled!==false,
       notifNewChaptersEnabled:f.notifNewChaptersEnabled!==false,
       notifUploadReviewsEnabled:f.notifUploadReviewsEnabled!==false,
       notifGroupsEnabled:f.notifGroupsEnabled!==false,
       notifSocialEnabled:f.notifSocialEnabled!==false,
       notifAccountEnabled:f.notifAccountEnabled!==false,
       publicApiKeysEnabled:f.publicApiKeysEnabled!==false,
       premiumPageEnabled:f.premiumPageEnabled!==false,premiumPriceText:f.premiumPriceText??"",
       premiumPerksText:f.premiumPerksText??"",
       savedMediaQuota:f.savedMediaQuota??2000,
       commentImageAttachmentsEnabled:f.commentImageAttachmentsEnabled!==false,
       adminTwoFactorRequired:!!f.adminTwoFactorRequired,
       emailVerificationRequired:!!f.emailVerificationRequired,
       turnstileSiteKey:f.turnstileSiteKey??"",turnstileSecretKey:f.turnstileSecretKey??"",
       sessionLifetimeDays:f.sessionLifetimeDays??30}});}}>
     <section className="panel p-4"><h3 className="mb-3 font-bold">Identity &amp; SEO</h3>
      <div className="grid gap-3 sm:grid-cols-2">
       {field("Site name",<input className="inp" aria-label="Site name" value={f.siteName} onChange={e=>upd({siteName:e.target.value})} required/>)}
       {field("Default content for new visitors",<Select className="inp" aria-label="Default content" value={f.defaultContent} onChange={e=>upd({defaultContent:e.target.value})}>
        <option value="safe">Safe (only non-18+)</option><option value="adult">18+ (only 18+ series)</option></Select>)}
       {field("Logo URL (https, empty = text only)",<input className="inp" aria-label="Logo URL" placeholder="https://example.com/logo.png" value={f.logoUrl??""} onChange={e=>upd({logoUrl:e.target.value})}/>)}
       {field("Favicon URL (https, empty = default)",<input className="inp" aria-label="Favicon URL" placeholder="https://example.com/favicon.png" value={f.faviconUrl??""} onChange={e=>upd({faviconUrl:e.target.value})}/>)}
      </div>
      {f.logoUrl&&<p className="mt-2 flex items-center gap-2 text-xs" style={{color:"var(--dim)"}}>Logo preview: <img src={f.logoUrl} alt="Logo preview" className="h-8 w-auto max-w-[140px] object-contain"/></p>}
      <div className="mt-3">{field("Tagline (footer)",<input className="inp" aria-label="Tagline" value={f.tagline} onChange={e=>upd({tagline:e.target.value})}/>)}</div>
      <div className="mt-3 grid gap-3">
       {field("Meta description",<textarea className="inp" rows={2} aria-label="SEO meta description" maxLength={300} placeholder="Read manga, manhwa, manhua, and novels…" value={f.seoDescription??""} onChange={e=>upd({seoDescription:e.target.value})}/>)}
       {field("Meta keywords (comma separated)",<input className="inp" aria-label="SEO meta keywords" maxLength={300} placeholder="manga, manhwa, manhua, novel" value={f.seoKeywords??""} onChange={e=>upd({seoKeywords:e.target.value})}/>)}
      </div>
      <p className="mt-2 text-xs" style={{color:"var(--faint)"}}>Name, logo, and tagline apply to the header, footer, menus, and emails immediately after saving. SEO fields apply to the page title, description, keywords, and Open Graph tags when the site loads.</p>
     </section>
     <section className="panel p-4"><h3 className="mb-3 font-bold">Footer &amp; pages</h3>
      {field("Footer text (bottom line; empty = default)",<textarea className="inp" rows={2} aria-label="Footer text" placeholder="© 2026 Suica — read more, one chapter at a time." value={f.footerText??""} onChange={e=>upd({footerText:e.target.value})}/>)}
      <div className="mt-3">{field("Footer links (one per line: Label | https://example.com, max 8)",
       <textarea className="inp" rows={3} aria-label="Footer links" placeholder={"Discord | https://discord.gg/example\nBlog | https://blog.example.com"}
        value={f.footerLinks??""} onChange={e=>upd({footerLinks:e.target.value})}/>)}</div>
      <div className="mt-3">{field("Custom rules text (empty = built-in rules; blank line = new paragraph)",
       <textarea className="inp" rows={5} aria-label="Rules text" maxLength={8000}
        placeholder={"Be kind to other readers.\n\nNo spam or scam links."}
        value={f.rulesText??""} onChange={e=>upd({rulesText:e.target.value})}/>)}</div>
      <div className="mt-3">{field("Custom guide text (empty = built-in guide; blank line = new paragraph)",
       <textarea className="inp" rows={5} aria-label="Guide text" maxLength={8000}
        placeholder={"Welcome! Start with Explore to find a series.\n\nBookmark it to track your progress."}
        value={f.guideText??""} onChange={e=>upd({guideText:e.target.value})}/>)}</div>
     </section>
     <section className="panel p-4"><h3 className="font-bold">Announcement banner</h3>
      {toggle("Show announcement","A banner on the home page. Readers can dismiss it; editing the text shows it again.",f.announcementOn,v=>upd({announcementOn:v}))}
      {field("Announcement text",<textarea className="inp" rows={2} aria-label="Announcement text" placeholder="New chapters every Friday…" value={f.announcement} onChange={e=>upd({announcement:e.target.value})}/>)}
     </section>
     <section className="panel p-4"><h3 className="mb-3 font-bold">Appearance &amp; home</h3>
      {field("Default theme for new visitors",<Select className="inp" aria-label="Default theme" value={f.defaultTheme??"Classic"} onChange={e=>upd({defaultTheme:e.target.value})}>
       {THEMES.map(th=><option key={th.name} value={th.name}>{th.name}</option>)}</Select>)}
      <p className="mb-2 mt-3 text-sm font-medium">Home rails default (order &amp; visibility)</p>
      <p className="mb-2 text-xs leading-relaxed" style={{color:"var(--dim)"}}>Applies to visitors and readers who never customized their home. A reader's own Customize home choice always wins.</p>
      <div className="space-y-1.5">{railsDefault.map((item:{id:string;on:boolean},i:number)=>{const label=HOME_SECTIONS.find(([id])=>id===item.id)?.[1]||item.id;return(
       <div key={item.id} className="flex items-center gap-2 rounded-xl border px-3 py-2" style={{borderColor:"var(--border)",background:"var(--surface-alt)",opacity:item.on?1:.55}}>
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{label}</span>
        <button type="button" className="ghost !px-2 !py-1 text-xs" aria-label={`Move ${label} up`} disabled={i===0} style={{opacity:i===0?.35:1}}
         onClick={()=>{const next=[...railsDefault];const tmp=next[i-1]!;next[i-1]=next[i]!;next[i]=tmp;upd({homeRailsDefault:next});}}>↑</button>
        <button type="button" className="ghost !px-2 !py-1 text-xs" aria-label={`Move ${label} down`} disabled={i===railsDefault.length-1} style={{opacity:i===railsDefault.length-1?.35:1}}
         onClick={()=>{const next=[...railsDefault];const tmp=next[i+1]!;next[i+1]=next[i]!;next[i]=tmp;upd({homeRailsDefault:next});}}>↓</button>
        <button type="button" role="switch" aria-checked={item.on} aria-label={`Show ${label} by default`} className="relative h-6 w-11 shrink-0 rounded-full" style={{background:item.on?"var(--accent)":"var(--border-strong)"}}
         onClick={()=>upd({homeRailsDefault:railsDefault.map((x:{id:string;on:boolean})=>x.id===item.id?{...x,on:!x.on}:x)})}>
         <span className="toggle-knob absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white" style={{transform:item.on?"translateX(20px)":"translateX(0)"}}/></button>
       </div>);})}</div>
      <button type="button" className="ghost mt-3 text-sm" onClick={()=>upd({homeRailsDefault:[]})}>Reset rails to built-in default</button>
     </section>
     <section className="panel p-4"><h3 className="font-bold">Access</h3>
      <div className="divide-y" style={{borderColor:"var(--border-soft)"}}>
       {toggle("Maintenance mode","Readers see a maintenance screen and cannot interact. Admins keep full access.",f.maintenance,v=>upd({maintenance:v}))}
       {toggle("Registration open","Turn off to stop new accounts. Existing readers can still sign in.",f.registrationOpen,v=>upd({registrationOpen:v}))}
       {toggle("Upload approval","New series from non-admins stay hidden until you approve them in Series.",f.uploadApproval,v=>upd({uploadApproval:v}))}
       {toggle("Comments open","Turn off to pause comments and reviews everywhere (admins can still post).",f.commentsOpen,v=>upd({commentsOpen:v}))}
      </div>
      <div className="mt-2">{field("Maintenance message",<textarea className="inp" rows={2} aria-label="Maintenance message" value={f.maintenanceMessage} onChange={e=>upd({maintenanceMessage:e.target.value})}/>)}</div>
     </section>
     <section className="panel p-4"><h3 className="mb-3 font-bold">Uploads</h3>
      <div className="grid gap-3 sm:grid-cols-2">
       {numField("Chapter max pages","chapterMaxPages",200,1,1000,"Most page images one chapter upload may contain.")}
       {numField("Page image max size (MB)","chapterPageMaxMb",4,1,25,"Largest page image after browser compression; the server rejects bigger pages.")}
       {numField("Chapter total max size (MB)","chapterMaxTotalMb",300,1,2000,"Largest total of a chapter's uploaded pages; enforced by the server when the chapter is created.")}
       {numField("New-uploader daily cap","newUploaderDailyCap",5,0,100,"Chapters a non-trusted uploader may submit per day. 0 pauses new-uploader submissions.")}
       {numField("Auto-trusted after published chapters","trustedAutoApprovedChapters",10,0,1000,"Uploaders become trusted automatically at this many published chapters. 0 = manual only. Lowering it promotes existing uploaders on save.")}
      </div>
      <div className="divide-y" style={{borderColor:"var(--border-soft)"}}>
       {toggle("Scheduled releases","Allow choosing a future release time for chapters. Turning this off rejects new schedules; already-scheduled chapters still publish when due, and approving a scheduled chapter publishes it immediately.",f.scheduledReleasesEnabled!==false,v=>upd({scheduledReleasesEnabled:v}))}
       {toggle("Series requests","Allow readers to request series that are not on the site yet (admins can still send requests).",f.seriesRequestsEnabled!==false,v=>upd({seriesRequestsEnabled:v}))}
       {toggle("Group creation","Allow creating friends groups and applying to start an uploader/scanlator group (admins can still create groups). Joining and following stay open.",f.groupCreationEnabled!==false,v=>upd({groupCreationEnabled:v}))}
      </div>
     </section>
     <section className="panel p-4"><h3 className="mb-3 font-bold">Community</h3>
      <div className="grid gap-3 sm:grid-cols-2">
       {numField("Group cap per user","groupCapPerUser",50,1,500,"Most groups one account may join, create, or accept invites into.")}
       {numField("Group chat reputation gate","groupChatReputationGate",10,0,100000,"Readers need more than this reputation (EXP) to chat in a group.")}
       {numField("Comment max length (characters)","commentMaxLength",2000,50,10000,"Longest comment, review, wall post, or forum reply. Longer posts are rejected, not trimmed.")}
       {numField("Saved media quota","savedMediaQuota",2000,1,100000,"Moments/passages kept per free reader (Premium gets 5x); saving past it drops the oldest.")}
      </div>
      <div className="divide-y" style={{borderColor:"var(--border-soft)"}}>
       {toggle("Direct messages","Allow readers to send DMs from Community (admins can always message).",f.dmEnabled!==false,v=>upd({dmEnabled:v}))}
       {toggle("Community posting","Allow posting in Community channels like #general (admins can always post). Group chat and forums are separate.",f.communityPostingEnabled!==false,v=>upd({communityPostingEnabled:v}))}
       {toggle("Leaderboard","Show the Leaderboard page and its menu links.",f.leaderboardEnabled!==false,v=>upd({leaderboardEnabled:v}))}
       {toggle("Comment image attachments","Allow readers to attach an image to comments, group wall posts, and forum replies (admins can always attach).",f.commentImageAttachmentsEnabled!==false,v=>upd({commentImageAttachmentsEnabled:v}))}
      </div>
     </section>
     <section className="panel p-4"><h3 className="mb-3 font-bold">Moderation</h3>
      <div className="grid gap-3 sm:grid-cols-2">
       {numField("Auto-hide after open reports","autoHideReportThreshold",0,0,100,"A comment, community post, or series is hidden from the public once this many open reports pile up. 0 = off. Admins unhide from the Moderation tab; lowering this applies to existing reports on save.")}
      </div>
     </section>
     <section className="panel p-4"><h3 className="font-bold">Notifications</h3>
      <div className="divide-y" style={{borderColor:"var(--border-soft)"}}>
       {toggle("Notifications (master)","Turn off to stop all in-app notifications below. Email verification and password-reset codes are always delivered so nobody gets locked out.",f.notificationsEnabled!==false,v=>upd({notificationsEnabled:v}))}
       {toggle("New chapters","Notify bookmarkers when a chapter of a series they follow publishes.",f.notifNewChaptersEnabled!==false,v=>upd({notifNewChaptersEnabled:v}))}
       {toggle("Upload reviews","Upload approvals/rejections, series request updates, trusted-uploader changes, and admin review alerts.",f.notifUploadReviewsEnabled!==false,v=>upd({notifUploadReviewsEnabled:v}))}
       {toggle("Groups","Group invites, joins, pings, role changes, and uploader group applications.",f.notifGroupsEnabled!==false,v=>upd({notifGroupsEnabled:v}))}
       {toggle("Social","Comment replies, list comments, and list forks.",f.notifSocialEnabled!==false,v=>upd({notifSocialEnabled:v}))}
       {toggle("Account & moderation","Welcome, Premium, 2FA, role changes, and auto-hide notices. Codes are emailed only, never shown in notifications.",f.notifAccountEnabled!==false,v=>upd({notifAccountEnabled:v}))}
      </div>
     </section>
     <section className="panel p-4"><h3 className="mb-3 font-bold">Security</h3>
      <div className="divide-y" style={{borderColor:"var(--border-soft)"}}>
       {toggle("Require email verification","While Brevo email is connected, unverified readers cannot post, comment, create groups, request series, or upload until they verify (Profile → Developers). Reading and bookmarking stay open. Does nothing until Brevo is connected in Email & payment.",!!f.emailVerificationRequired,v=>upd({emailVerificationRequired:v}))}
       {toggle("Require 2FA for admins","Admins without two-factor authentication cannot open this dashboard or run admin actions, cannot turn 2FA off, and new admins must enable 2FA before promotion. You must enable 2FA on your own account first (Profile → Settings).",!!f.adminTwoFactorRequired,v=>upd({adminTwoFactorRequired:v}))}
      </div>
      {f.emailVerificationRequired&&!site.emailConfigured&&<p className="mt-2 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-amber-200">Brevo email is not connected yet, so required verification is not enforced. Connect Brevo in Email &amp; payment to activate it.</p>}
      {f.adminTwoFactorRequired&&!me.totpEnabled&&<p className="mt-2 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-amber-200">Your account has no 2FA yet, so saving with this on will be rejected. Enable it in Profile → Settings first.</p>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
       {numField("Session lifetime (days)","sessionLifetimeDays",30,0,365,"Sign-ins expire this many days after login, including existing sessions. 0 = never expires.")}
      </div>
      <h4 className="mb-1 mt-5 text-sm font-bold">Captcha (sign in &amp; register)</h4>
      <p className="text-sm leading-relaxed" style={{color:"var(--dim)"}}>
       Status: {set.captchaMode==="turnstile"
        ?<b className="text-emerald-300">Cloudflare Turnstile active</b>
        :<b className="text-amber-300">Slider verification fallback</b>}
       {" "}— add both Turnstile keys to use Cloudflare Turnstile on sign-in and register.
       Without both keys, readers slide / press-and-hold to verify instead.
       The secret key is stored on the server only and shown masked.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
       {field("Turnstile site key",<input className="inp font-mono text-sm" aria-label="Turnstile site key"
         placeholder="0x4AAAAAAA…" value={f.turnstileSiteKey??""}
         onChange={e=>upd({turnstileSiteKey:e.target.value})}/>)}
       {field("Turnstile secret key",<div className="flex gap-2">
         <input className="inp flex-1 font-mono text-sm" type="password" autoComplete="off" aria-label="Turnstile secret key"
          placeholder={set.turnstileSecretKey?.has?"Saved ••••"+set.turnstileSecretKey.last4+" — type to replace":"Not set"}
          value={f.turnstileSecretKey||""} onChange={e=>upd({turnstileSecretKey:e.target.value})}/>
         {set.turnstileSecretKey?.has&&<button type="button" className="ghost shrink-0 text-sm text-red-300"
          onClick={()=>askConfirm("Clear Turnstile secret key?","The saved secret will be removed and the slider fallback will take over.",
           ()=>adminAct("saveSettings",{patch:{turnstileSecretKeyClear:true}}))}>Clear</button>}
        </div>)}
      </div>
     </section>
     <section className="panel p-4"><h3 className="font-bold">Premium &amp; API</h3>
      <div className="divide-y" style={{borderColor:"var(--border-soft)"}}>
       {toggle("Premium page","Show the Premium page and plan links. Checkout and gifting stay disabled until a payment gateway is connected; admin grants from this dashboard still work when off.",f.premiumPageEnabled!==false,v=>upd({premiumPageEnabled:v}))}
       {toggle("Public API keys","Allow creating API keys in Profile → Developers and calling the read-only public API. Turning this off stops existing keys too.",f.publicApiKeysEnabled!==false,v=>upd({publicApiKeysEnabled:v}))}
      </div>
      {field("Premium price text (shown on the Premium page; empty = hidden)",
       <input className="inp" aria-label="Premium price text" maxLength={200} placeholder="Rp15.000/month · Rp120.000/year" value={f.premiumPriceText??""} onChange={e=>upd({premiumPriceText:e.target.value})}/>)}
      <div className="mt-3">{field("Premium perks (one per line: Title | description; empty = built-in perks)",
       <textarea className="inp" rows={4} aria-label="Premium perks" maxLength={2000}
        placeholder={"No ads, ever | Just you and the story, from the first panel to the last — no ads in between.\nEarly chapters | New chapters land for you before they open up to everyone else."}
        value={f.premiumPerksText??""} onChange={e=>upd({premiumPerksText:e.target.value})}/>)}</div>
     </section>
     <button className="btn !px-6" disabled={adminMut.isPending}>Save site settings</button>
    </form>;
   }
   // Menu Ads sendiri: toggle slot iklan + teks + link tujuan,
   // tidak lagi terkubur di Site settings > Premium & API.
   else if(adminTab==="Ads"&&siteForm){
    const f=siteForm;const upd=(patch:D)=>setSiteForm({...f,...patch});
    const adMode=["image","code","js"].includes(f.adMode)?f.adMode:"text";
    const jsNeedsOptIn=adMode==="js"&&!f.adJsEnabled;
    const numField=(label:string,key:string,def:number,min=1,max=50)=>field(label,
     <input className="inp" type="number" min={min} max={max} aria-label={label}
      value={f[key]??def}
      onChange={e=>{const v=Math.floor(Number(e.target.value));
       upd({[key]:Number.isFinite(v)?Math.min(max,Math.max(min,v)):def});}}/>);
    content=<form className="space-y-4" onSubmit={e=>{e.preventDefault();
      adminAct("saveSettings",{patch:{adsEnabled:!!f.adsEnabled,adMode,
       adText:f.adText??"",adLink:(f.adLink??"").trim(),
       adImageUrl:(f.adImageUrl??"").trim(),adCode:f.adCode??"",
       adJsEnabled:!!f.adJsEnabled,adJsCode:f.adJsCode??"",
       adsReaderEnabled:f.adsReaderEnabled!==false,
       adsBelowEnabled:f.adsBelowEnabled!==false,
       adReaderEveryPages:f.adReaderEveryPages??5,
       adReaderEveryParagraphs:f.adReaderEveryParagraphs??8,
       adReaderCloseSeconds:f.adReaderCloseSeconds??5}});}}>
     <section className="panel p-4"><h3 className="font-bold">Ads</h3>
      <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
       {"Ads show for free and guest readers, below the content and between reader pages. Premium members and admins never see ads."}</p>
      <div className="divide-y" style={{borderColor:"var(--border-soft)"}}>
       {toggle("Show ads","Turn ad slots on or off site-wide. Default off.",!!f.adsEnabled,v=>upd({adsEnabled:v}))}
       {toggle("Ads between reader pages","Insert an ad between comic pages and novel paragraphs while reading. Readers can close each reader ad after the countdown below.",f.adsReaderEnabled!==false,v=>upd({adsReaderEnabled:v}))}
       {toggle("Ads below content","Show the ad slot below the content and at the end of a chapter.",f.adsBelowEnabled!==false,v=>upd({adsBelowEnabled:v}))}
      </div>
      <div className="grid gap-3">
       {field("Ad mode",<Select className="inp" aria-label="Ad mode" value={adMode}
         onChange={e=>upd({adMode:e.target.value})}>
         <option value="text">Text + link</option>
         <option value="image">Image + link (safest)</option>
         <option value="code">Custom code (safe HTML)</option>
         <option value="js">JavaScript ad tag (sandboxed)</option>
        </Select>)}
       {adMode!=="code"&&adMode!=="js"&&field(adMode==="image"
         ?"Ad text (image alt text; empty = Advertisement)"
         :"Ad text (shown in ad slots; empty = default)",
        <input className="inp" aria-label="Ad text" maxLength={300} placeholder="Your ad here"
         value={f.adText??""} onChange={e=>upd({adText:e.target.value})}/>)}
       {adMode==="image"&&field("Ad image URL (https)",
        <input className="inp" aria-label="Ad image URL" maxLength={500} inputMode="url"
         placeholder="https://example.com/banner.png"
         value={f.adImageUrl??""} onChange={e=>upd({adImageUrl:e.target.value})}/>)}
       {adMode!=="code"&&adMode!=="js"&&field("Ad link (https; empty = not clickable)",
        <input className="inp" aria-label="Ad link" maxLength={500} inputMode="url"
         placeholder="https://example.com/landing"
         value={f.adLink??""} onChange={e=>upd({adLink:e.target.value})}/>)}
       {adMode==="code"&&field("Custom ad code (safe HTML)",
        <textarea className="inp font-mono text-sm" rows={6} aria-label="Custom ad code"
         maxLength={8000} spellCheck={false}
         placeholder={'<a href="https://example.com/landing"><img src="https://example.com/banner.png" alt="Sponsor"></a>'}
         value={f.adCode??""} onChange={e=>upd({adCode:e.target.value})}/>)}
       {adMode==="code"&&<p className="text-xs leading-relaxed" style={{color:"var(--faint)"}}>
        {"Links, https images, and simple formatting only. Scripts, iframes, and forms are removed when saving, so ad-network tags will not run in this mode."}</p>}
       {adMode==="js"&&<div className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-3">
        <p className="text-sm font-bold text-amber-200">JavaScript ads run third-party code</p>
        <p className="mt-1 text-sm leading-relaxed text-amber-100/90">
         {"The tag runs inside a sandboxed iframe with an opaque origin, so it cannot read this page, Suica cookies, or reader accounts, and clicks open a new tab instead of hijacking the reader. It can still load https scripts and iframes from the ad network, track readers on the network's own domains, show misleading or heavy creatives, and slow the page down. Only paste tags from an ad network you trust, never code someone sent you unsolicited. Some networks that need top-level access or third-party cookies may not fill inside the sandbox."}</p>
        <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-sm font-medium text-amber-100">
         <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={!!f.adJsEnabled}
          aria-label="Enable sandboxed JavaScript ads"
          onChange={e=>upd({adJsEnabled:e.target.checked})}/>
         <span>I understand the risks — enable sandboxed JavaScript ads</span>
        </label>
       </div>}
       {adMode==="js"&&field("JavaScript ad tag",
        <textarea className="inp font-mono text-sm" rows={8} aria-label="JavaScript ad tag"
         maxLength={20000} spellCheck={false}
         placeholder={'<script async src="https://ads.example.com/tag.js"></script>'}
         value={f.adJsCode??""} onChange={e=>upd({adJsCode:e.target.value})}/>)}
       {jsNeedsOptIn&&<p className="text-xs font-semibold text-amber-300">
        {"Turn on the opt-in above to save JavaScript mode. Until then the tag is not shown to readers."}</p>}
       <div className="grid gap-3 sm:grid-cols-2">
        {numField("Comic reader: ad every N pages","adReaderEveryPages",5)}
        {numField("Novel reader: ad every N paragraphs","adReaderEveryParagraphs",8)}
        {numField("Reader ad close countdown (seconds)","adReaderCloseSeconds",5,0,60)}
       </div>
       <p className="-mt-1 text-xs leading-relaxed" style={{color:"var(--faint)"}}>
        {"The countdown starts when a reader ad scrolls into view; the close button unlocks when it ends. 0 lets readers close reader ads instantly."}</p>
      </div>
      <div className="mt-5 rounded-xl border p-3" style={{borderColor:"var(--border-soft)",background:"var(--surface-alt)"}}>
       <p className="text-sm font-bold">Which ad type should I use?</p>
       <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
        <li>{"Image + link is the safest: a direct banner image and landing link, no code runs at all. Best for sponsors and house ads."}</li>
        <li>{"Text + link is the simplest fallback when you have no banner yet."}</li>
        <li>{"Custom code (safe HTML) fits hand-made banners with links and https images; scripts are stripped, so it cannot run ad networks."}</li>
        <li>{"JavaScript ad tag is for ad networks (for example AdSense-style tags). It is sandboxed away from Suica accounts and cookies, but the network still controls what creative shows, so use only networks you trust."}</li>
       </ul>
      </div>
      {/* Pratinjau slot persis seperti yang dilihat pembaca gratis.
          Mode JS dipratinjau di sandbox yang sama, dan hanya setelah
          opt-in menyala. */}
      <p className="mb-2 mt-5 text-sm font-medium">Preview</p>
      <aside aria-label="Advertisement preview" className="mx-auto w-full max-w-[720px] rounded-xl border border-dashed px-4 py-5 text-center"
       style={{borderColor:"var(--border-strong)",background:"var(--surface-alt)",opacity:f.adsEnabled?1:.55}}>
       <span className="block text-[10px] font-bold uppercase tracking-[0.2em]" style={{color:"var(--faint)"}}>Ad</span>
       {adBody({...f,adMode})}
      </aside>
      {!f.adsEnabled&&<p className="mt-2 text-xs" style={{color:"var(--faint)"}}>Ads are off, so readers do not see this slot yet.</p>}
     </section>
     <button className="btn !px-6" disabled={adminMut.isPending||jsNeedsOptIn}>Save ad settings</button>
    </form>;
   }
   else if(adminTab==="Series"){
    const q=adminQ.trim().toLowerCase();
    const rows=adminData.series.filter((x:D)=>!q||(x.title+" "+x.author+" "+x.uploader+" "+x.type+" "+x.status).toLowerCase().includes(q));
    content=<div>
     <input className="inp mb-3" placeholder="Search series, author, uploader…" aria-label="Search series" value={adminQ} onChange={e=>setAdminQ(e.target.value)}/>
     <p className="mb-3 text-sm" style={{color:"var(--dim)"}}>{rows.length} series · ★ featured and 📌 pinned appear first in the home hero; pinned also leads Popular.</p>
     <div className="space-y-2">{rows.map((x:D)=>{const ser=seriesById(x.id);return(
      <div key={x.id} className="panel p-3">
       <div className="flex items-center gap-3">
        <button className="w-11 shrink-0" onClick={()=>openSeries(x.id)} aria-label={`Open ${x.title}`}>{ser?<Cover s={ser} small/>:<span className="block rounded-lg" style={{aspectRatio:"2/3",background:"var(--border)"}}/>}</button>
        <div className="min-w-0 flex-1">
         <b data-no-i18n className="block truncate text-sm">{x.title}</b>
         <span className="block truncate text-xs" style={{color:"var(--dim)"}}>{x.type} · {x.status} · {x.chapterCount} ch · {fmt(x.views)} views · by {userLink(x.uploader)}
          {!x.approved&&<span className="ml-1.5 rounded bg-amber-500 px-1.5 py-0.5 font-bold text-black">Pending</span>}
          {x.hidden===1&&<span className="ml-1.5 rounded bg-red-500/20 px-1.5 py-0.5 font-bold text-red-300">Hidden (reports)</span>}
          {x.featured===1&&<span className="ml-1.5 text-sky-300">★ Featured</span>}
          {x.trendingPin===1&&<span className="ml-1.5 text-sky-300">📌 Pinned</span>}</span>
        </div>
       </div>
       <div className="relative mt-2.5 flex justify-end">
        <button className="flex h-10 w-10 items-center justify-center rounded-lg transition hover:bg-white/5" aria-label={`Series actions for ${x.title}`} aria-haspopup="menu" aria-expanded={adminSeriesMenuId===x.id} onClick={()=>setAdminSeriesMenuId(adminSeriesMenuId===x.id?null:x.id)}><Icon n="dots" size={19}/></button>
        {adminSeriesMenuId===x.id&&<div className="panel dropdown-pop absolute right-0 top-11 z-40 w-60 max-w-[calc(100vw-2rem)] p-1.5 shadow-2xl" role="menu">
         {!x.approved&&<button className="flex w-full rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5" role="menuitem" onClick={()=>{setAdminSeriesMenuId(null);adminAct("seriesUpdate",{id:x.id,fields:{approved:true}});}}>Approve</button>}
         {x.approved===1&&<button className="flex w-full rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5" role="menuitem" onClick={()=>{setAdminSeriesMenuId(null);adminAct("seriesUpdate",{id:x.id,fields:{approved:false}});}}>Hide (unapprove)</button>}
         {x.hidden===1&&<button className="flex w-full rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5" role="menuitem" onClick={()=>{setAdminSeriesMenuId(null);adminAct("seriesUpdate",{id:x.id,fields:{hidden:false}});}}>Unhide series</button>}
         <button className="flex w-full rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5" role="menuitem" aria-pressed={x.featured===1} onClick={()=>{setAdminSeriesMenuId(null);adminAct("seriesUpdate",{id:x.id,fields:{featured:x.featured!==1}});}}>{x.featured?"★ Featured":"☆ Feature"}</button>
         <button className="flex w-full rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5" role="menuitem" aria-pressed={x.trendingPin===1} onClick={()=>{setAdminSeriesMenuId(null);adminAct("seriesUpdate",{id:x.id,fields:{trendingPin:x.trendingPin!==1}});}}>{x.trendingPin?"📌 Pinned":"Pin trending"}</button>
         <label className="block px-2.5 py-1.5 text-sm">Status<Select className="inp mt-1 !py-1.5 text-sm" aria-label={`Status of ${x.title}`} value={x.status} onChange={e=>{setAdminSeriesMenuId(null);adminAct("seriesUpdate",{id:x.id,fields:{status:e.target.value}});}}>{STATUSES.map(s2=><option key={s2}>{s2}</option>)}</Select></label>
         <button className="flex w-full rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5" role="menuitem" onClick={()=>{setAdminSeriesMenuId(null);pickArt(x.id,"cover");}}>Cover</button>
         <button className="flex w-full rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5" role="menuitem" onClick={()=>{setAdminSeriesMenuId(null);pickArt(x.id,"banner");}}>Banner</button>
         <button className="flex w-full rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5" role="menuitem" onClick={()=>{setAdminSeriesMenuId(null);setSeriesEdit(seriesEdit?.id===x.id?null:{...x});}}>{seriesEdit?.id===x.id?"Close edit":"Edit"}</button>
         <button className="flex w-full rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5" role="menuitem" onClick={()=>{setAdminSeriesMenuId(null);openEditSeries(x.id);}}>Edit series &amp; characters</button>
         <button className="flex w-full rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5" role="menuitem" onClick={()=>{setAdminSeriesMenuId(null);setChapterSeriesId(x.id);setChapterSeriesQ(x.title);setAdminTab("Chapters");}}>Chapters</button>
         <button className="flex w-full rounded-lg px-2.5 py-2 text-left text-sm text-red-300 hover:bg-white/5" role="menuitem" onClick={()=>{setAdminSeriesMenuId(null);askConfirm("Delete series?","“"+x.title+"” and all its chapters, comments, and bookmarks will be deleted.",()=>adminAct("seriesDelete",{id:x.id}));}}>Delete</button>
        </div>}
       </div>
       {seriesEdit?.id===x.id&&<form className="mt-3 grid gap-3 border-t pt-3 sm:grid-cols-2" style={{borderColor:"var(--border-soft)"}}
        onSubmit={e=>{e.preventDefault();adminAct("seriesUpdate",{id:x.id,fields:{title:seriesEdit.title,type:seriesEdit.type,
         status:seriesEdit.status,genres:seriesEdit.genres,tags:seriesEdit.tags,synopsis:seriesEdit.synopsis,altTitles:seriesEdit.altTitles||"",
         author:seriesEdit.author,artist:seriesEdit.artist,year:seriesEdit.year,adult:!!seriesEdit.adult}});setSeriesEdit(null);}}>
        {field("Title",<input className="inp" aria-label="Series title" value={seriesEdit.title} onChange={e=>setSeriesEdit({...seriesEdit,title:e.target.value})} required/>)}
        {field("Other names (comma separated)",<input className="inp" aria-label="Other names" value={seriesEdit.altTitles||""} onChange={e=>setSeriesEdit({...seriesEdit,altTitles:e.target.value})}/>)}
        {field("Type",<Select className="inp" aria-label="Series type" value={seriesEdit.type} onChange={e=>setSeriesEdit({...seriesEdit,type:e.target.value})}>{TYPES.map(t2=><option key={t2}>{t2}</option>)}</Select>)}
        {field("Author",<input className="inp" aria-label="Author" value={seriesEdit.author} onChange={e=>setSeriesEdit({...seriesEdit,author:e.target.value})}/>)}
        {field("Artist",<input className="inp" aria-label="Artist" value={seriesEdit.artist} onChange={e=>setSeriesEdit({...seriesEdit,artist:e.target.value})}/>)}
        {field("Genres (comma separated)",<input className="inp" aria-label="Genres" value={seriesEdit.genres} onChange={e=>setSeriesEdit({...seriesEdit,genres:e.target.value})}/>)}
        {field("Tags (comma separated)",<input className="inp" aria-label="Tags" value={seriesEdit.tags} onChange={e=>setSeriesEdit({...seriesEdit,tags:e.target.value})}/>)}
        {field("Year",<input type="number" className="inp" aria-label="Year" value={seriesEdit.year} onChange={e=>setSeriesEdit({...seriesEdit,year:Number(e.target.value)})}/>)}
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
         <Checkbox aria-label="18+ adult content" checked={!!seriesEdit.adult} onChange={e=>setSeriesEdit({...seriesEdit,adult:e.target.checked?1:0})}/>18+ adult content</label>
        <div className="sm:col-span-2">{field("Synopsis",<textarea className="inp" rows={3} aria-label="Synopsis" value={seriesEdit.synopsis} onChange={e=>setSeriesEdit({...seriesEdit,synopsis:e.target.value})}/>)}</div>
        <div className="flex gap-2 sm:col-span-2">
         <button className="btn">Save series</button>
         <button type="button" className="ghost" onClick={()=>setSeriesEdit(null)}>Cancel</button></div>
       </form>}
      </div>);})}
      {rows.length===0&&empty("No series match that search.")}
     </div>
    </div>;
   }
   else if(adminTab==="Chapters"){
    const chs=chapterSeriesId?chaptersOf(chapterSeriesId):[];
    const chapterSeriesIsNovel=adminData.series.find((x:D)=>x.id===chapterSeriesId)?.type==="Novel";
    content=<div>
     <div className="mb-3 text-sm"><span className="mb-1 block font-medium">Series</span>
      <span className="relative block"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{color:"var(--dim)"}}><Icon n="search" size={16}/></span>
      <input className="inp !pl-9" placeholder="Search series…" aria-label="Search chapter series" value={chapterSeriesQ} onChange={e=>setChapterSeriesQ(e.target.value)}/></span>
      {(()=>{const cq=chapterSeriesQ.trim().toLowerCase();const matches=adminData.series.filter((x:D)=>!cq||(x.title+" "+x.author+" "+x.type).toLowerCase().includes(cq)).slice(0,20);return <div className="mt-2 space-y-1.5" role="listbox" aria-label="Series results">
       {matches.map((x:D)=><button key={x.id} role="option" aria-selected={chapterSeriesId===x.id} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-white/5" style={chapterSeriesId===x.id?{background:"color-mix(in srgb,var(--accent) 18%,transparent)"}:undefined} onClick={()=>{setChapterSeriesId(x.id);setChapterSeriesQ(x.title);setChapterEdit(null);}}><span className="min-w-0 flex-1 truncate font-medium">{x.title}</span><span className="shrink-0 text-xs" style={{color:"var(--dim)"}}>{x.type} · {x.chapterCount} ch</span></button>)}
       {matches.length===0&&<p className="py-2 text-sm" style={{color:"var(--dim)"}}>No series match that search.</p>}
      </div>;})()}
     </div>
     {!chapterSeriesId?empty("Pick a series above to manage its chapters.")
      :<div className="space-y-2">{chs.map((c:D)=>(
       <div key={c.id} className="panel p-3">
        <div className="flex flex-wrap items-center gap-2">
         <b className="text-sm">Ch. {c.number}</b>
         <span className="min-w-0 flex-1 truncate text-sm">{c.title}</span>
         <span className="text-xs" style={{color:"var(--dim)"}}>{c.pages} pages · {fmt(c.views)} views · {ago(c.createdAt)}</span>
         <button className="ghost !py-1.5 text-sm" onClick={()=>openChapter(chapterSeriesId,c.id)}>Read</button>
         <button className="ghost !py-1.5 text-sm" onClick={()=>setChapterEdit(chapterEdit?.id===c.id?null:{id:c.id})}>{chapterEdit?.id===c.id?"Close":"Edit"}</button>
         <button className="ghost !py-1.5 text-sm text-red-300" onClick={()=>askConfirm("Delete chapter?","Chapter "+c.number+" “"+c.title+"” will be deleted.",()=>adminAct("chapterDelete",{id:c.id}))}>Delete</button>
        </div>
        {chapterEdit?.id===c.id&&
         <ChapterEditForm key={c.id} chapter={c} isNovel={chapterSeriesIsNovel}
          maxPages={chapterMaxPages} pageMaxMb={chapterPageMaxMb} maxTotalMb={chapterMaxTotalMb}
          onUploadPage={uploadChapterEditPage(c.id)}
          onUploadNovelImage={file=>uploadNovelImage(file,0,c.id)}
          onCancel={()=>setChapterEdit(null)}
          onSave={async payload=>{
           const err=await saveChapterEdit("admin",{id:c.id,fields:payload});
           if(!err)setChapterEdit(null);
           return err;}}/>}
       </div>))}
       {chs.length===0&&empty("This series doesn't have any chapters yet.")}
      </div>}
    </div>;
   }
   else if(adminTab==="Users"||adminTab==="Premium"){
    const q=adminQ.trim().toLowerCase();
    let rows=adminData.users.filter((u:D)=>!q||(u.username+" "+(u.profileName||"")+" "+u.email).toLowerCase().includes(q));
    if(adminTab==="Premium")rows=rows.filter((u:D)=>u.premium);
    content=<div>
     {adminTab==="Premium"&&<div className="panel mb-4 p-4">
      <h3 className="flex items-center gap-2 font-bold"><span className="text-sky-300"><Icon n="crown" size={18}/></span>Premium</h3>
      <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
       {st.premium} premium member{st.premium===1?"":"s"}. Grant or revoke below, or from the Users tab.
       Payment gateway: {set.paymentProvider==="none"?"not connected — checkout is manual/admin grant only.":set.paymentProvider+" keys saved, but live charging is not connected in this hosted runtime."}
       {" "}<button className="font-semibold text-sky-300 hover:underline" onClick={()=>setAdminTab("Email & payment")}>Payment settings</button></p>
     </div>}
     <input className="inp mb-3" placeholder="Search profile name, username, or email…" aria-label="Search users" value={adminQ} onChange={e=>setAdminQ(e.target.value)}/>
     <div className="space-y-2">{rows.map((u:D)=>{const pub=userById(u.id);const open=!!adminUserOpen[u.id];return(
      <div key={u.id} className="panel">
       <div className="row-hover flex w-full cursor-pointer items-center gap-3 rounded-[13px] p-3 text-left"
        onClick={()=>setAdminUserOpen(o=>({...o,[u.id]:!o[u.id]}))}>
        {pub?userAvatarLink(pub,38):<Avatar u={{username:u.username,profileName:u.profileName,hue:212}} size={38}/>}
        <span className="min-w-0 flex-1">
         <span className="flex min-w-0 items-center">{userLink(pub,{fallback:u.profileName||u.username,className:"truncate text-sm font-bold"})}<span className="ml-1.5 shrink-0 text-xs" style={{color:"var(--dim)"}}>@{u.username}</span>
          {u.role==="admin"&&<span className="ml-1.5 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">ADMIN</span>}
          {u.banned===1&&<span className="ml-1.5 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">BANNED</span>}
          {u.premium&&<span className="ml-1.5 rounded bg-sky-500/25 px-1.5 py-0.5 text-[10px] font-bold text-sky-200">PREMIUM</span>}
          {u.seeded&&<span className="ml-1.5 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold" style={{color:"var(--dim)"}}>SEEDED</span>}</span>
         <span className="block truncate text-xs" style={{color:"var(--dim)"}}>{u.email} · Lv. {level(u.exp)} · {u.seriesCount} series · {u.commentCount} comments
          {u.totpEnabled?" · 2FA on":""}{u.premium?" · "+u.premium:""} · joined {new Date(u.createdAt).toLocaleDateString()}</span>
        </span>
        <button type="button" className="shrink-0 rounded-lg p-1" aria-expanded={open}
         aria-label={`${open?"Collapse":"Expand"} options for ${u.profileName||u.username}`}
         onClick={e=>{e.stopPropagation();setAdminUserOpen(o=>({...o,[u.id]:!o[u.id]}));}}>
         <span className={`acc-chev block ${open?"open":""}`} style={{color:"var(--dim)"}} aria-hidden="true"><Icon n="chev" size={18}/></span></button>
       </div>
       {open&&<div className="anim-fade mx-3 mb-3 flex flex-wrap items-center gap-1.5 border-t pt-2.5" style={{borderColor:"var(--border-soft)"}}>
        <label className="flex items-center gap-1.5 text-xs font-medium" style={{color:"var(--dim)"}}>Role
         <Select className="inp inp-role !w-auto !py-1.5 text-sm" aria-label={`Role of ${u.profileName||u.username}`} value={u.role} disabled={u.id===me.id}
          onChange={e=>adminAct("userRole",{id:u.id,role:e.target.value})}>
          <option value="user">User</option><option value="admin">Admin</option></Select></label>
        {u.id!==me.id&&(u.banned
         ?<button className="ghost btn-unban !py-1.5 text-sm" onClick={()=>adminAct("userBan",{id:u.id,banned:false})}>Unban</button>
         :<button className="ghost btn-danger !py-1.5 text-sm" onClick={()=>askConfirm("Ban "+(u.profileName||u.username)+" (@" +u.username+")?","They will be signed out everywhere, cannot sign in, and their comments and posts are hidden.",()=>adminAct("userBan",{id:u.id,banned:true}))}>Ban</button>)}
        <label className="flex items-center gap-1.5 text-xs font-medium" style={{color:"var(--dim)"}}>Plan
         <Select className="inp inp-plan !w-auto !py-1.5 text-sm" aria-label={`Premium plan for ${u.profileName||u.username}`} value={premiumPlan[u.id]||"Monthly"}
          onChange={e=>setPremiumPlan({...premiumPlan,[u.id]:e.target.value})}>
          {["Monthly","Yearly","Lifetime"].map(pl=><option key={pl}>{pl}</option>)}</Select></label>
        <button className="ghost btn-grant !py-1.5 text-sm" onClick={()=>adminAct("premiumGrant",{id:u.id,plan:premiumPlan[u.id]||"Monthly"})}>Grant Premium</button>
        {u.premium&&<button className="ghost btn-revoke !py-1.5 text-sm" onClick={()=>adminAct("premiumRevoke",{id:u.id})}>Revoke Premium</button>}
        {u.id!==me.id&&<button className="ghost btn-danger !py-1.5 text-sm" onClick={()=>askConfirm("Delete "+(u.profileName||u.username)+" (@" +u.username+")?","Their account, comments, posts, lists, and library are deleted. Their series stay, without an uploader.",()=>adminAct("userDelete",{id:u.id}))}>Delete user</button>}
       </div>}
      </div>);})}
      {rows.length===0&&empty(adminTab==="Premium"?"No Premium members yet. You can grant Premium from the Users tab.":"No users match that search.")}
     </div>
    </div>;
   }
   else if(adminTab==="Moderation"){
    const open=adminData.reports.filter((r:D)=>r.status==="open");
    const closed=adminData.reports.filter((r:D)=>r.status!=="open");
    content=<div className="space-y-6">
     <section><h3 className="mb-2 font-bold">Reports {badge(open.length)}</h3>
      {open.length?<div className="space-y-2">{open.map((r:D)=>(
       <div key={r.id} className="panel p-3">
        <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
         <b className="capitalize">{r.targetType} #{r.targetId}</b>
         {r.targetHidden&&<span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">AUTO-HIDDEN</span>}
         <span style={{color:"var(--dim)"}}>reported by {userLink(r.reporter)} · {ago(r.createdAt)}</span></div>
        {r.preview&&<p className="mt-1.5 rounded-lg p-2.5 text-sm" style={{background:"var(--surface-alt)",color:"var(--text-soft)"}}>{r.preview}</p>}
        {r.reason&&<p className="mt-1.5 text-sm"><span style={{color:"var(--dim)"}}>Reason:</span> {r.reason}</p>}
        <div className="mt-2.5 flex flex-wrap gap-1.5">
         <button className="ghost !py-1.5 text-sm text-red-300" onClick={()=>askConfirm("Act on this report?",
          r.targetType==="user"?"The reported user will be banned and the report resolved.":"The reported content will be deleted and the report resolved.",
          ()=>adminAct("reportAction",{id:r.id,action:"deleteContent"}))}>
          {r.targetType==="user"?"Ban user & resolve":"Delete content & resolve"}</button>
         {r.targetHidden&&<button className="btn !px-3 !py-1.5 text-sm" onClick={()=>adminAct("reportAction",{id:r.id,action:"unhide"})}>Unhide &amp; dismiss reports</button>}
         <button className="ghost !py-1.5 text-sm" onClick={()=>adminAct("reportAction",{id:r.id,action:"resolve"})}>Resolve</button>
         <button className="ghost !py-1.5 text-sm" onClick={()=>adminAct("reportAction",{id:r.id,action:"dismiss"})}>Dismiss</button>
        </div>
       </div>))}</div>
       :emptyState(3,"shield","No open reports","Reports from readers will wait here for you to look at.")}
      {closed.length>0&&<div className="mt-3">
       <button type="button" className="flex items-center gap-1.5 text-sm font-semibold" style={{color:"var(--dim)"}}
        aria-expanded={closedReportsOpen} onClick={()=>setClosedReportsOpen(o=>!o)}>
        <span className={`acc-chev ${closedReportsOpen?"open":""}`} aria-hidden="true"><Icon n="chev" size={14}/></span>
        Closed reports ({closed.length})</button>
       <div className={`acc ${closedReportsOpen?"open":""}`}><div>
       <div className="mt-2 space-y-1.5">{closed.slice(0,20).map((r:D)=>(
        <div key={r.id} className="flex flex-wrap gap-x-2 rounded-lg border px-3 py-2 text-sm" style={{borderColor:"var(--border-soft)",color:"var(--dim)"}}>
         <span className="capitalize">{r.targetType} #{r.targetId}</span><span>by {userLink(r.reporter)}</span>
         <span className="ml-auto font-semibold">{r.status}</span></div>))}</div></div></div></div>}
     </section>
     <section><h3 className="mb-2 font-bold">Recent comments</h3>
      <div className="space-y-2">{adminData.comments.slice(0,30).map((c:D)=>(
       <div key={c.id} className="panel flex items-start gap-3 p-3">
        <div className="min-w-0 flex-1">
         {userLink(c.username,{className:"text-sm font-bold"})}
         <span className="text-xs" style={{color:"var(--dim)"}}> · {c.kind}{c.seriesTitle?" · "+c.seriesTitle:""} · {ago(c.createdAt)} · ♥ {c.likes}</span>
         {c.hidden?<span className="ml-1.5 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">HIDDEN</span>:null}
         <p className="mt-1 line-clamp-3 text-sm">{c.body}</p></div>
        <button className="ghost shrink-0 !py-1.5 text-sm text-red-300" onClick={()=>askConfirm("Delete comment?","This comment and its replies will be deleted.",()=>adminAct("commentDelete",{id:c.id}))}>Delete</button>
       </div>))}
       {adminData.comments.length===0&&empty("No comments yet.")}
      </div></section>
     <section><h3 className="mb-2 font-bold">Recent community posts</h3>
      <div className="space-y-2">{adminData.posts.slice(0,30).map((post:D)=>(
       <div key={post.id} className="panel flex items-start gap-3 p-3">
        <div className="min-w-0 flex-1">
         {userLink(post.username,{className:"text-sm font-bold"})}
         <span className="text-xs" style={{color:"var(--dim)"}}> · #{post.channel} · {ago(post.createdAt)} · ♥ {post.likes}</span>
         {post.hidden?<span className="ml-1.5 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">HIDDEN</span>:null}
         <p className="mt-1 line-clamp-3 text-sm">{post.body}</p></div>
        <button className="ghost shrink-0 !py-1.5 text-sm text-red-300" onClick={()=>askConfirm("Delete post?","This community post will be deleted.",()=>adminAct("postDelete",{id:post.id}))}>Delete</button>
       </div>))}
       {adminData.posts.length===0&&empty("No community posts yet.")}
      </div></section>
    </div>;
   }
   else if(adminTab==="Uploader groups"){
    const apps=adminData.uploaderApplications||[];
    const reqs=adminData.seriesRequests||[];
    const reviews=adminData.uploadReviews||[];
    const pendingSeries=(adminData.series||[]).filter((x:D)=>!x.approved);
    const uploaders=(adminData.users||[]).filter((u:D)=>!u.seeded&&(u.seriesCount>0||u.chapterCount>0||u.trustedUploader));
    const pendingApps=apps.filter((a:D)=>a.status==="pending");
    const closedApps=apps.filter((a:D)=>a.status!=="pending");
    const openReqs=reqs.filter((r:D)=>["Open","Looking into it","Queued"].includes(r.status));
    const closedReqs=reqs.filter((r:D)=>!["Open","Looking into it","Queued"].includes(r.status));
    const statusPill=(status:string)=>(<span className="shrink-0 rounded-full px-2.5 py-1 text-xs font-bold"
     style={status==="approved"||status==="Added"
      ?{background:"rgba(52,211,153,.16)",color:"#6ee7b7"}
      :status==="rejected"||status==="Can't add"||status==="Duplicate"
       ?{background:"rgba(248,113,113,.14)",color:"#fca5a5"}
       :{background:"color-mix(in srgb,var(--accent) 20%,transparent)",color:"var(--accent-soft)"}}>
     {status==="pending"?"Waiting for review":status}</span>);
    const reqRow=(r:D)=>(
     <div key={r.id} className="panel p-4">
      <div className="flex flex-wrap items-start gap-3">
       <div className="min-w-0 flex-1">
        <b className="block truncate">{r.title}{r.premium&&<span className="ml-2 rounded border border-sky-400/50 bg-sky-500/15 px-1.5 py-0.5 align-middle text-[10px] font-bold text-sky-200">PREMIUM PRIORITY</span>}</b>
        <span className="block text-xs" style={{color:"var(--dim)"}}>
         {r.type}{r.author?" · "+r.author:""}{r.year?" · "+r.year:""} · requested by {userLink(r.username)} · {ago(r.createdAt)}</span>
       </div>
       {statusPill(r.status)}
      </div>
      {r.altTitles&&<p className="mt-2 text-sm"><span style={{color:"var(--dim)"}}>Other names:</span> {r.altTitles}</p>}
      {r.genres&&<p className="mt-1 text-sm"><span style={{color:"var(--dim)"}}>Genres:</span> {r.genres}</p>}
      {r.link&&<p className="mt-2 break-all text-sm">
       <a className="font-medium text-sky-300 hover:underline" href={r.link} target="_blank" rel="noreferrer">{r.link}</a></p>}
      {r.note&&<p className="mt-2 whitespace-pre-wrap rounded-xl p-3 text-sm leading-relaxed"
       style={{background:"var(--surface-alt)",color:"var(--text-soft)"}}>{r.note}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
       <label className="sr-only" htmlFor={"req-status-"+r.id}>Request status for {r.title}</label>
       <Select id={"req-status-"+r.id} className="inp !w-auto !py-1.5 text-sm" value={r.status}
        onChange={e=>adminAct("seriesRequestReview",{id:r.id,status:e.target.value})}>
        {REQUEST_STATUSES.map(x=><option key={x}>{x}</option>)}</Select>
       <span className="text-xs" style={{color:"var(--dim)"}}>Changing status notifies {r.profileName||r.username}.</span>
      </div>
     </div>);
    content=<div className="space-y-7">
     <section aria-label="Upload reviews">
      <h3 className="mb-1 font-bold">Upload reviews {badge(reviews.length+pendingSeries.length)}</h3>
      <p className="mb-3 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
       New uploaders' series and chapters land here. Trusted uploaders skip review
       and the daily cap ({site.newUploaderDailyCap} chapters/day for new uploaders).</p>
      {pendingSeries.length>0&&<div className="mb-3 space-y-2">{pendingSeries.map((x:D)=>(
       <div key={"s"+x.id} className="panel flex flex-wrap items-center gap-3 p-3.5">
        <span className="min-w-0 flex-1">
         <b className="block truncate text-sm">{x.title} <span className="font-normal" style={{color:"var(--dim)"}}>(new series)</span></b>
         <span className="block text-xs" style={{color:"var(--dim)"}}>
          {x.type} · by {userLink(x.uploader)}{x.group?" · "+x.group:""} · {x.chapterCount} chapters</span>
        </span>
        <button className="btn !py-1.5 text-sm" disabled={adminMut.isPending}
         onClick={()=>adminAct("seriesUpdate",{id:x.id,fields:{approved:true}})}>Approve series</button>
        <button className="ghost !py-1.5 text-sm text-red-300" disabled={adminMut.isPending}
         onClick={()=>askConfirm("Delete this series?","“"+x.title+"” and its chapters will be deleted.",
          ()=>adminAct("seriesDelete",{id:x.id}))}>Delete</button>
       </div>))}</div>}
      {reviews.length?<div className="space-y-2">{reviews.map((c:D)=>(
       <div key={c.id} className="panel p-4">
        <div className="flex flex-wrap items-start gap-3">
         <div className="min-w-0 flex-1">
          <b className="block truncate text-sm">{c.seriesTitle} — Ch. {c.number}{c.title?" · "+c.title:""}</b>
          <span className="block text-xs" style={{color:"var(--dim)"}}>
           {c.edition}{c.volume!=null?" · Vol. "+c.volume:""} · {c.pages} pages · by {userLink(c.uploader)}
           {c.group?" · "+c.group:""} · {ago(c.createdAt)}
           {c.scheduledAt?" · scheduled "+new Date(c.scheduledAt).toLocaleString():""}
           {!c.seriesApproved?" · series not approved yet":""}</span>
         </div>
         {statusPill("In review")}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
         <button className="btn !py-2 text-sm" disabled={adminMut.isPending||!c.seriesApproved}
          onClick={()=>adminAct("chapterReview",{id:c.id,decision:"approve"})}>
          {c.scheduledAt?"Approve & schedule":"Approve & publish"}</button>
         <button className="ghost !py-2 text-sm text-red-300" disabled={adminMut.isPending}
          onClick={()=>askConfirm("Reject this chapter?",
           c.seriesTitle+" Ch. "+c.number+" will be marked not approved and "+c.uploader+" notified.",
           ()=>adminAct("chapterReview",{id:c.id,decision:"reject"}))}>Reject</button>
        </div>
       </div>))}</div>
       :pendingSeries.length===0&&emptyState(3,"check","No uploads in review","When new uploaders submit a series or chapter, it'll wait here for approval.")}
      {uploaders.length>0&&<div className="mt-4">
       <h4 className="mb-2 text-sm font-bold">Trusted uploaders</h4>
       <div className="space-y-1.5">{uploaders.map((u:D)=>(
        <div key={u.id} className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-sm"
         style={{borderColor:"var(--border-soft)"}}>
         {userLink(u,{className:"min-w-0 flex-1 truncate font-bold"})}
         <span style={{color:"var(--dim)"}}>{u.seriesCount} series · {u.chapterCount} chapters</span>
         {u.trustedUploader&&statusPill("Added")}
         <button className="ghost !py-1 text-xs" disabled={adminMut.isPending}
          aria-label={(u.trustedUploader?"Remove trusted status from ":"Make ")+(u.profileName||u.username)+(u.trustedUploader?"":" a trusted uploader")}
          onClick={()=>adminAct("trustedUploader",{id:u.id,trusted:!u.trustedUploader})}>
          {u.trustedUploader?"Remove trusted":"Make trusted"}</button>
        </div>))}</div>
      </div>}
     </section>
     <section aria-label="Uploader group applications">
      <h3 className="mb-1 font-bold">Uploader group applications {badge(pendingApps.length)}</h3>
      <p className="mb-3 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
       Approving creates the uploader group and makes the applicant its leader.
       Only members with the Uploader role or higher in a verified uploader/scanlator group, and admins, can upload series and chapters.</p>
      {pendingApps.length?<div className="space-y-2">{pendingApps.map((a:D)=>(
       <div key={a.id} className="panel p-4">
        <div className="flex flex-wrap items-start gap-3">
         <Avatar u={{username:a.name,hue:212}} img={groupArt({name:a.name})?.icon} size={42}/>
         <div className="min-w-0 flex-1">
          <b className="block truncate">{a.name}</b>
          <span className="block text-xs" style={{color:"var(--dim)"}}>
           Applied by {userLink(a.username)} · {ago(a.createdAt)}</span>
         </div>
         {statusPill(a.status)}
        </div>
        {a.link&&<p className="mt-3 break-all text-sm">
         <span style={{color:"var(--dim)"}}>Site / Discord / X:</span>{" "}
         {/^https:\/\//.test(a.link)
          ?<a className="font-medium text-sky-300 hover:underline" href={a.link} target="_blank" rel="noreferrer">{a.link}</a>
          :<span className="font-medium">{a.link}</span>}</p>}
        <p className="mt-2 whitespace-pre-wrap rounded-xl p-3 text-sm leading-relaxed"
         style={{background:"var(--surface-alt)",color:"var(--text-soft)"}}><b>Translates / uploads:</b> {a.description}</p>
        <div className="mt-3 flex flex-wrap gap-2">
         <button className="btn !py-2 text-sm" disabled={adminMut.isPending}
          onClick={()=>adminAct("uploaderGroupReview",{id:a.id,decision:"approve"})}>
          Approve & create group</button>
         <button className="ghost !py-2 text-sm text-red-300" disabled={adminMut.isPending}
          onClick={()=>askConfirm("Reject application?",
           (a.profileName||a.username)+"'s group “"+a.name+"” will not be created. They can apply again later.",
           ()=>adminAct("uploaderGroupReview",{id:a.id,decision:"reject"}))}>Reject</button>
        </div>
       </div>))}</div>
       :emptyState(3,"upload","No pending applications","When a reader applies to start an uploader group from Upload, their application waits here.")}
      {closedApps.length>0&&<div className="mt-3 space-y-1.5">
       {closedApps.slice(0,20).map((a:D)=>(
        <div key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-sm"
         style={{borderColor:"var(--border-soft)",color:"var(--dim)"}}>
         <b className="min-w-0 flex-1 truncate" style={{color:"var(--text)"}}>{a.name}</b>
         <span>by {userLink(a.username)}</span>
         {a.group&&<span>group: {a.group}</span>}
         {statusPill(a.status)}
        </div>))}
      </div>}
     </section>
     <section aria-label="Series requests">
      <h3 className="mb-1 font-bold">Series requests {badge(openReqs.length)}</h3>
      <p className="mb-3 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
       Premium requests are flagged and sorted first. Reader requests move Open → Looking into it → Queued → Added, or Can't add / Duplicate.
       Marking Added does not create the series by itself — an uploader group still uploads it.</p>
      {openReqs.length?<div className="space-y-2">{openReqs.map(reqRow)}</div>
       :emptyState(3,"book","No open series requests","Series requests readers send from Upload → New series wait here.")}
      {closedReqs.length>0&&<div className="mt-3 space-y-2">{closedReqs.slice(0,20).map(reqRow)}</div>}
     </section>
    </div>;
   }
   else if(adminTab==="Groups"){
    content=<div className="space-y-2">{adminData.groups.map((g:D)=>(
     <div key={g.id} className="panel p-3">
      <div className="flex flex-wrap items-center gap-3">
       <GroupIcon g={g} size={38}/>
       <div className="min-w-0 flex-1"><b data-no-i18n className="block truncate text-sm">{g.name}</b>
        <span className="block truncate text-xs" style={{color:"var(--dim)"}}>{g.type||"Friends"} · {fmt(g.members)} members · owner {g.owner}</span></div>
       <button className="ghost shrink-0 !py-1.5 text-sm" onClick={()=>setGroupEdit(groupEdit?.id===g.id?null:{...g})}>{groupEdit?.id===g.id?"Close":"Edit"}</button>
       <button className="ghost shrink-0 !py-1.5 text-sm text-red-300" onClick={()=>askConfirm("Delete group?","“"+g.name+"” and its memberships will be deleted.",()=>adminAct("groupDelete",{id:g.id}))}>Delete</button>
      </div>
      <p data-no-i18n className="mt-1.5 text-sm" style={{color:"var(--dim)"}}>{g.description}</p>
      {groupEdit?.id===g.id&&<form className="mt-3 grid gap-3 border-t pt-3" style={{borderColor:"var(--border-soft)"}}
       onSubmit={e=>{e.preventDefault();adminAct("groupUpdate",{id:g.id,name:groupEdit.name,description:groupEdit.description,link:groupEdit.link||""});setGroupEdit(null);}}>
       {field("Group name",<input className="inp" aria-label="Group name" value={groupEdit.name} onChange={e=>setGroupEdit({...groupEdit,name:e.target.value})} required/>)}
       {field("Description",<textarea className="inp" rows={2} aria-label="Group description" value={groupEdit.description} onChange={e=>setGroupEdit({...groupEdit,description:e.target.value})}/>)}
       {field("External link",<input className="inp" aria-label="Group external link" placeholder="https://discord.gg/…" value={groupEdit.link||""} onChange={e=>setGroupEdit({...groupEdit,link:e.target.value})}/>)}
       <div className="flex gap-2"><button className="btn">Save group</button>
        <button type="button" className="ghost" onClick={()=>setGroupEdit(null)}>Cancel</button></div>
      </form>}
     </div>))}
     {adminData.groups.length===0&&empty("No groups yet.")}
    </div>;
   }
   else if(adminTab==="Genres & tags"){
    const taxSection=(kind:"genres"|"tags",title:string,rows:D[],custom:string[])=>(
     <section className="panel p-4"><h3 className="mb-1 font-bold">{title}</h3>
      <p className="mb-3 text-xs leading-relaxed" style={{color:"var(--dim)"}}>Renaming or deleting updates every series. Added {kind} appear in Explore filters, content preferences, and upload even before a series uses them.</p>
      <form className="mb-3 flex gap-2" onSubmit={e=>{e.preventDefault();if(taxAdd[kind].trim()){adminAct("taxonomy",{taxKind:kind,op:"add",name:taxAdd[kind].trim()});setTaxAdd({...taxAdd,[kind]:""});}}}>
       <input className="inp flex-1" placeholder={"New "+kind.slice(0,-1)+"…"} aria-label={"New "+kind} value={taxAdd[kind]} onChange={e=>setTaxAdd({...taxAdd,[kind]:e.target.value})}/>
       <button className="btn shrink-0">Add</button></form>
      <div className="space-y-1">
       {[...rows,...custom.filter(c=>!rows.some((r:D)=>r.name.toLowerCase()===c.toLowerCase())).map(c=>({name:c,count:0}))].map((r:D)=>(
        <div key={r.name} className="flex flex-wrap items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5">
         <span className="min-w-0 flex-1 truncate text-sm font-medium">{r.name}</span>
         <span className="shrink-0 text-xs" style={{color:"var(--dim)"}}>{r.count} series</span>
         {taxRename?.kind===kind&&taxRename?.from===r.name
          ?<><input className="inp min-w-0 flex-1 !py-1 text-sm sm:!w-36 sm:flex-none" aria-label={`Rename ${r.name} to`} value={taxRename.to} autoFocus
             onChange={e=>setTaxRename({...taxRename,to:e.target.value})}/>
            <button className="ghost !py-1 text-sm" onClick={()=>{if(taxRename.to.trim()){adminAct("taxonomy",{taxKind:kind,op:"rename",name:r.name,to:taxRename.to.trim()});setTaxRename(null);}}}>Save</button>
            <button className="ghost !py-1 text-sm" onClick={()=>setTaxRename(null)}>Cancel</button></>
          :<><button className="ghost !py-1 text-sm" onClick={()=>setTaxRename({kind,from:r.name,to:r.name})}>Rename</button>
            <button className="ghost !py-1 text-sm text-red-300" onClick={()=>askConfirm("Delete "+r.name+"?","It will be removed from "+r.count+" series and from filters.",()=>adminAct("taxonomy",{taxKind:kind,op:"delete",name:r.name}))}>Delete</button></>}
        </div>))}
      </div>
     </section>);
    content=<div className="grid items-start gap-4 lg:grid-cols-2">
     {taxSection("genres","Genres",adminData.genres,set.customGenres||[])}
     {taxSection("tags","Tags",adminData.tags,set.customTags||[])}
    </div>;
   }
   else if(adminTab==="Email & payment"&&siteForm){
    const f=siteForm;const upd=(patch:D)=>setSiteForm({...f,...patch});
    const secretField=(label:string,key:string,masked:D)=>field(label,
     <div className="flex gap-2">
      <input className="inp flex-1 font-mono text-sm" type="password" autoComplete="off" aria-label={label}
       placeholder={masked?.has?"Saved ••••"+masked.last4+" — type to replace":"Not set"}
       value={f[key]||""} onChange={e=>upd({[key]:e.target.value})}/>
      {masked?.has&&<button type="button" className="ghost shrink-0 text-sm text-red-300"
       onClick={()=>askConfirm("Clear "+label+"?","The saved secret will be removed.",()=>adminAct("saveSettings",{patch:{[key+"Clear"]:true}}))}>Clear</button>}
     </div>);
    content=<div className="space-y-4">
     <section className="panel p-4">
      <h3 className="flex items-center gap-2 font-bold"><span className="text-sky-300"><Icon n="mail" size={18}/></span>Email</h3>
      <p className="mt-1.5 rounded-xl border p-3 text-sm leading-relaxed" style={{borderColor:"var(--border-soft)",color:"var(--dim)"}}>
       Status: {set.emailProvider==="brevo"&&set.emailApiKey?.has&&set.emailSenderEmail
        ?<b className="text-emerald-300">Brevo connected</b>
        :set.emailProvider==="smtp"
         ?<><b className="text-amber-300">SMTP saved, not connected.</b> This hosted runtime cannot open SMTP connections, so codes still land in in-app notifications. Use Brevo for real email.</>
         :<><b className="text-amber-300">Not connected.</b> Verification and reset codes land in in-app notifications until you add a Brevo API key and sender.</>}
      </p>
      <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();
        adminAct("saveSettings",{patch:{emailProvider:f.emailProvider,emailSenderName:f.emailSenderName,
         emailSenderEmail:f.emailSenderEmail,emailApiKey:f.emailApiKey,smtpHost:f.smtpHost,smtpPort:f.smtpPort,
         smtpUser:f.smtpUser,smtpPass:f.smtpPass}});}}>
       {field("Provider",<Select className="inp" aria-label="Email provider" value={f.emailProvider} onChange={e=>upd({emailProvider:e.target.value})}>
        <option value="none">None (in-app codes only)</option>
        <option value="brevo">Brevo (real sending)</option>
        <option value="smtp">SMTP (stored only)</option></Select>)}
       {field("Sender name",<input className="inp" aria-label="Sender name" value={f.emailSenderName} onChange={e=>upd({emailSenderName:e.target.value})}/>)}
       {field("Sender email",<input className="inp" type="email" aria-label="Sender email" placeholder="noreply@yourdomain.com" value={f.emailSenderEmail} onChange={e=>upd({emailSenderEmail:e.target.value})}/>)}
       {secretField("Brevo API key","emailApiKey",set.emailApiKey)}
       {field("SMTP host",<input className="inp" aria-label="SMTP host" placeholder="smtp.example.com" value={f.smtpHost} onChange={e=>upd({smtpHost:e.target.value})}/>)}
       {field("SMTP port",<input type="number" className="inp" aria-label="SMTP port" value={f.smtpPort} onChange={e=>upd({smtpPort:Number(e.target.value)})}/>)}
       {field("SMTP username",<input className="inp" aria-label="SMTP username" value={f.smtpUser} onChange={e=>upd({smtpUser:e.target.value})}/>)}
       {secretField("SMTP password","smtpPass",set.smtpPass)}
       <div className="sm:col-span-2"><button className="btn !px-6" disabled={adminMut.isPending}>Save email settings</button></div>
      </form>
      <form className="mt-4 flex flex-col gap-2 border-t pt-4 sm:flex-row" style={{borderColor:"var(--border-soft)"}}
       onSubmit={e=>{e.preventDefault();adminAct("emailTest",{to:emailTestTo.trim()||me.email});}}>
       <input className="inp flex-1" type="email" aria-label="Test email recipient" placeholder={"Test recipient (default "+me.email+")"} value={emailTestTo} onChange={e=>setEmailTestTo(e.target.value)}/>
       <button className="ghost shrink-0" disabled={adminMut.isPending}>Send test email</button>
      </form>
     </section>
     <section className="panel p-4">
      <h3 className="flex items-center gap-2 font-bold"><span className="text-sky-300"><Icon n="crown" size={18}/></span>Payment</h3>
      <p className="mt-1.5 rounded-xl border p-3 text-sm leading-relaxed" style={{borderColor:"var(--border-soft)",color:"var(--dim)"}}>
       Status: <b className="text-amber-300">not connected.</b> Keys are stored masked for when this site moves to a self-hosted server with webhooks; live charging cannot run in this hosted runtime. Premium is granted manually by an admin (Users / Premium tab) meanwhile; reader checkout and gifting stay disabled.
      </p>
      <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();
        adminAct("saveSettings",{patch:{paymentProvider:f.paymentProvider,paymentPublicKey:f.paymentPublicKey,paymentSecretKey:f.paymentSecretKey}});}}>
       {field("Provider",<Select className="inp" aria-label="Payment provider" value={f.paymentProvider} onChange={e=>upd({paymentProvider:e.target.value})}>
        <option value="none">None</option><option value="midtrans">Midtrans</option>
        <option value="xendit">Xendit</option><option value="stripe">Stripe</option>
        <option value="manual">Manual transfer</option></Select>)}
       {field("Public / client key",<input className="inp font-mono text-sm" aria-label="Payment public key" value={f.paymentPublicKey} onChange={e=>upd({paymentPublicKey:e.target.value})}/>)}
       {secretField("Secret / server key","paymentSecretKey",set.paymentSecretKey)}
       <div className="flex items-end"><button className="btn !px-6" disabled={adminMut.isPending}>Save payment settings</button></div>
      </form>
     </section>
    </div>;
   }
   else if(adminTab==="Storage"&&siteForm){
    const f=siteForm;const upd=(patch:D)=>setSiteForm({...f,...patch});
    const sto=adminData.storage||{provider:"local",counts:{local:0,cloud:0,total:0,byCategory:{}}};
    const counts=sto.counts||{local:0,cloud:0,total:0,byCategory:{}};
    const secretField=(label:string,key:string,masked:D)=>field(label,
     <div className="flex gap-2">
      <input className="inp flex-1 font-mono text-sm" type="password" autoComplete="off" aria-label={label}
       placeholder={masked?.has?"Saved ••••"+masked.last4+" — type to replace":"Not set"}
       value={f[key]||""} onChange={e=>upd({[key]:e.target.value})}/>
      {masked?.has&&<button type="button" className="ghost shrink-0 text-sm text-red-300"
       onClick={()=>askConfirm("Clear "+label+"?","The saved secret will be removed. Uploads to that provider will stop until you save a new one.",
        ()=>adminAct("saveSettings",{patch:{[key+"Clear"]:true}}))}>Clear</button>}
     </div>);
    const storagePatch=()=>({storageProvider:f.storageProvider||"local",
     storageS3Endpoint:f.storageS3Endpoint||"",storageS3Region:f.storageS3Region||"",
     storageS3Bucket:f.storageS3Bucket||"",storageS3AccessKey:f.storageS3AccessKey||"",
     storageS3SecretKey:f.storageS3SecretKey||"",
     storageS3PublicBaseUrl:f.storageS3PublicBaseUrl||"",storageS3PathPrefix:f.storageS3PathPrefix||"",
     storageBunnyZoneName:f.storageBunnyZoneName||"",storageBunnyZonePassword:f.storageBunnyZonePassword||"",
     storageBunnyRegionEndpoint:f.storageBunnyRegionEndpoint||"",
     storageBunnyCdnHostname:f.storageBunnyCdnHostname||"",storageBunnyPathPrefix:f.storageBunnyPathPrefix||""});
    const lastTestLine=(label:string,lt:D)=>lt
     ?<span>{label} last test: <b className={lt.ok?"text-emerald-300":"text-red-300"}>{lt.ok?"passed":"failed"}</b>
       {" · "+new Date(lt.at).toLocaleString()}</span>
     :<span>{label} not tested yet.</span>;
    const runMigrate=async()=>{
     const total=counts.local;let done=0;let report:D[]=[];let summary="";
     setStorageMigrate({busy:true,done:0,total,report:[],summary:"Starting…"});
     try{
      for(let guard=0;guard<10000;guard++){
       const r=await api.admin({token,kind:"storageMigrate",payload:JSON.stringify({limit:20})});
       let d:D=null;try{d=r.data?JSON.parse(r.data):null;}catch{/* ignore */}
       if(!d){summary=r.message;break;}
       done+=d.migrated||0;report=[...report,...(d.report||[])].slice(-50);
       summary=r.message;
       setStorageMigrate({busy:true,done,total,report,summary});
       if(!d.remaining||!(d.migrated>0))break;}
     }catch(e){summary=String(e);}
     setStorageMigrate({busy:false,done,total,report,summary});
     showToast(summary||"Migration finished.");
     qc.invalidateQueries({queryKey:["suica"]});qc.invalidateQueries({queryKey:["suica-admin"]});};
    content=<div className="space-y-4">
     <section className="panel p-4">
      <h3 className="flex items-center gap-2 font-bold"><span className="text-sky-300"><Icon n="cloud" size={18}/></span>Cloud storage for uploads</h3>
      <p className="mt-1.5 rounded-xl border p-3 text-sm leading-relaxed" style={{borderColor:"var(--border-soft)",color:"var(--dim)"}}>
       Status: {sto.provider==="s3"
        ?(sto.s3Configured?<><b className="text-emerald-300">S3-compatible storage active.</b> New uploads (series cover/banner, chapter pages, avatar, profile banner, group icon/banner and emojis, character images, comment images, saved media) go to your bucket and the database stores the public URL.</>
          :<><b className="text-amber-300">S3 selected but incomplete.</b> Uploads fall back to local storage with a note until bucket, keys, and endpoint/region are saved.</>)
        :sto.provider==="bunny"
        ?(sto.bunnyConfigured?<><b className="text-emerald-300">Bunny Storage active.</b> New uploads go to your Bunny zone and are served from the CDN pull zone hostname.</>
          :<><b className="text-amber-300">Bunny selected but incomplete.</b> Uploads fall back to local storage with a note until zone name, zone password, and CDN hostname are saved.</>)
        :<><b>Local storage.</b> Uploads are stored on this server in <code>data/blobs</code>. Choose a cloud provider below to move new uploads to S3-compatible storage or Bunny Storage.</>}
       <span className="mt-1 block">{lastTestLine("S3",sto.lastTestS3)} {lastTestLine("Bunny",sto.lastTestBunny)}</span>
       <span className="mt-1 block">If a cloud upload fails, the file is saved locally instead and the uploader sees a note — nothing is lost. Existing local files keep working; use Migrate below to move them.</span>
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
       {statCard("Files on cloud",fmt(counts.cloud))}
       {statCard("Files local",fmt(counts.local))}
       {statCard("Uploaded files total",fmt(counts.total))}
      </div>
      {Object.keys(counts.byCategory||{}).length>0&&<div className="mt-3 overflow-x-auto">
       <table className="w-full text-left text-sm">
        <thead><tr style={{color:"var(--dim)"}}><th className="py-1 pr-3 font-medium">Category</th>
         <th className="py-1 pr-3 font-medium">Local</th><th className="py-1 font-medium">Cloud</th></tr></thead>
        <tbody>{Object.entries(counts.byCategory).map(([cat,c]:D)=>(
         <tr key={cat} className="border-t" style={{borderColor:"var(--border-soft)"}}>
          <td className="py-1.5 pr-3">{cat}</td><td className="py-1.5 pr-3">{c.local}</td><td className="py-1.5">{c.cloud}</td></tr>))}</tbody>
       </table></div>}
     </section>
     <form className="space-y-4" onSubmit={e=>{e.preventDefault();adminAct("saveSettings",{patch:storagePatch()});}}>
      <section className="panel p-4">
       <h3 className="mb-3 font-bold">Active provider</h3>
       {field("New uploads go to",<Select className="inp" aria-label="Storage provider" value={f.storageProvider||"local"}
         onChange={e=>upd({storageProvider:e.target.value})}>
        <option value="local">Local (this server, data/blobs)</option>
        <option value="s3">S3-compatible (AWS S3, Cloudflare R2, Backblaze B2, MinIO…)</option>
        <option value="bunny">Bunny Storage</option></Select>)}
       <p className="mt-2 text-xs leading-relaxed" style={{color:"var(--dim)"}}>
        Switching providers only affects new uploads and migration. Files already on the other provider keep their public URLs and can still be deleted from here as long as that provider's settings stay saved.</p>
      </section>
      <section className="panel p-4">
       <h3 className="mb-3 font-bold">S3-compatible</h3>
       <div className="grid gap-3 sm:grid-cols-2">
        {field("Endpoint (empty = AWS S3)",<input className="inp font-mono text-sm" aria-label="S3 endpoint"
          placeholder="https://<account>.r2.cloudflarestorage.com" value={f.storageS3Endpoint||""}
          onChange={e=>upd({storageS3Endpoint:e.target.value})}/>)}
        {field("Region",<input className="inp font-mono text-sm" aria-label="S3 region"
          placeholder="auto (R2) · us-east-1 (AWS) · us-west-004 (B2)" value={f.storageS3Region||""}
          onChange={e=>upd({storageS3Region:e.target.value})}/>)}
        {field("Bucket",<input className="inp font-mono text-sm" aria-label="S3 bucket"
          placeholder="suica-uploads" value={f.storageS3Bucket||""}
          onChange={e=>upd({storageS3Bucket:e.target.value})}/>)}
        {field("Path prefix (optional)",<input className="inp font-mono text-sm" aria-label="S3 path prefix"
          placeholder="suica" value={f.storageS3PathPrefix||""}
          onChange={e=>upd({storageS3PathPrefix:e.target.value})}/>)}
        {secretField("Access key ID","storageS3AccessKey",set.storageS3AccessKey)}
        {secretField("Secret access key","storageS3SecretKey",set.storageS3SecretKey)}
        <div className="sm:col-span-2">{field("Public base URL / CDN (root that serves the bucket; empty = endpoint/bucket)",
          <input className="inp font-mono text-sm" aria-label="S3 public base URL"
           placeholder="https://cdn.example.com or https://pub-xxxx.r2.dev" value={f.storageS3PublicBaseUrl||""}
           onChange={e=>upd({storageS3PublicBaseUrl:e.target.value})}/>)}</div>
       </div>
       <details className="mt-3 rounded-xl border p-3 text-sm leading-relaxed" style={{borderColor:"var(--border-soft)",color:"var(--dim)"}}>
        <summary className="cursor-pointer font-semibold" style={{color:"var(--text)"}}>Guide: S3, R2, B2, MinIO</summary>
        <div className="mt-2 space-y-2">
         <p><b>Cloudflare R2:</b> create a bucket, then R2 → Manage API Tokens → create a token with Object Read &amp; Write for that bucket. Endpoint is <code>https://&lt;account-id&gt;.r2.cloudflarestorage.com</code>, region <code>auto</code>. The endpoint itself is private, so set Public base URL to the bucket's public r2.dev subdomain (bucket → Settings → Public access) or a custom domain connected to the bucket.</p>
         <p><b>Backblaze B2:</b> create a public bucket and an application key limited to it. Endpoint is the S3 endpoint shown on the bucket page (e.g. <code>https://s3.us-west-004.backblazeb2.com</code>), region is the part after <code>s3.</code> (e.g. <code>us-west-004</code>). Public base URL can stay empty for a public bucket.</p>
         <p><b>AWS S3:</b> leave Endpoint empty, set Region (e.g. <code>us-east-1</code>) and Bucket, and use an IAM access key allowed to PutObject/DeleteObject/HeadObject on the bucket. The bucket (or a CloudFront distribution in front of it, set as Public base URL) must allow public reads, or images will not load.</p>
         <p><b>MinIO:</b> Endpoint is your MinIO server (e.g. <code>https://minio.example.com</code>), region is usually <code>us-east-1</code>. Make the bucket public-read or set a Public base URL that serves it.</p>
         <p>Path prefix is optional and is prepended to every object key, handy when sharing one bucket between sites.</p>
        </div>
       </details>
       <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="ghost" disabled={adminMut.isPending}
         onClick={()=>{setStorageTestResult(null);
          adminAct("storageTest",{provider:"s3",patch:storagePatch()});}}>Test Connection (S3)</button>
       </div>
      </section>
      <section className="panel p-4">
       <h3 className="mb-3 font-bold">Bunny Storage</h3>
       <div className="grid gap-3 sm:grid-cols-2">
        {field("Storage zone name",<input className="inp font-mono text-sm" aria-label="Bunny storage zone name"
          placeholder="suica-uploads" value={f.storageBunnyZoneName||""}
          onChange={e=>upd({storageBunnyZoneName:e.target.value})}/>)}
        {field("Region endpoint (empty = storage.bunnycdn.com)",<input className="inp font-mono text-sm" aria-label="Bunny region endpoint"
          placeholder="https://sg.storage.bunnycdn.com" value={f.storageBunnyRegionEndpoint||""}
          onChange={e=>upd({storageBunnyRegionEndpoint:e.target.value})}/>)}
        {secretField("Zone password (FTP & API access)","storageBunnyZonePassword",set.storageBunnyZonePassword)}
        {field("Path prefix (optional)",<input className="inp font-mono text-sm" aria-label="Bunny path prefix"
          placeholder="suica" value={f.storageBunnyPathPrefix||""}
          onChange={e=>upd({storageBunnyPathPrefix:e.target.value})}/>)}
        <div className="sm:col-span-2">{field("CDN pull zone hostname (public URL root)",
          <input className="inp font-mono text-sm" aria-label="Bunny CDN pull zone hostname"
           placeholder="suica-uploads.b-cdn.net" value={f.storageBunnyCdnHostname||""}
           onChange={e=>upd({storageBunnyCdnHostname:e.target.value})}/>)}</div>
       </div>
       <details className="mt-3 rounded-xl border p-3 text-sm leading-relaxed" style={{borderColor:"var(--border-soft)",color:"var(--dim)"}}>
        <summary className="cursor-pointer font-semibold" style={{color:"var(--text)"}}>Guide: Bunny Storage</summary>
        <div className="mt-2 space-y-2">
         <p>In the Bunny dashboard: Storage → Add Storage Zone, pick a main region, and connect a pull zone (CDN) to it. The zone name is the storage zone's name; the zone password is under the zone's FTP &amp; API Access tab (it is not your Bunny account password).</p>
         <p>Region endpoint must match the zone's main region: Falkenstein/default <code>storage.bunnycdn.com</code>, Singapore <code>sg.storage.bunnycdn.com</code>, Sydney <code>syd.storage.bunnycdn.com</code>, New York <code>ny.storage.bunnycdn.com</code>, Los Angeles <code>la.storage.bunnycdn.com</code>, London <code>uk.storage.bunnycdn.com</code>, Stockholm <code>se.storage.bunnycdn.com</code>, São Paulo <code>br.storage.bunnycdn.com</code>, Johannesburg <code>jh.storage.bunnycdn.com</code>.</p>
         <p>CDN pull zone hostname is the pull zone's hostname, e.g. <code>suica-uploads.b-cdn.net</code> — uploaded files are served from there, so it must point at this storage zone.</p>
        </div>
       </details>
       <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="ghost" disabled={adminMut.isPending}
         onClick={()=>{setStorageTestResult(null);
          adminAct("storageTest",{provider:"bunny",patch:storagePatch()});}}>Test Connection (Bunny)</button>
       </div>
      </section>
      <button className="btn !px-6" disabled={adminMut.isPending}>Save storage settings</button>
      <p className="text-xs leading-relaxed" style={{color:"var(--dim)"}}>
       Secrets are stored on the server only and shown masked (last 4). Test Connection uses the values in this form, including a newly typed secret, and uploads + deletes a small probe file. Save before migrating.</p>
     </form>
     {storageTestResult&&<section className="panel p-4" aria-label="Storage test result">
      <h3 className="font-bold">Test result — {storageTestResult.provider==="s3"?"S3":"Bunny"}:
       {" "}<span className={storageTestResult.ok?"text-emerald-300":"text-red-300"}>{storageTestResult.ok?"passed":"failed"}</span></h3>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm" style={{color:"var(--dim)"}}>
       {(storageTestResult.steps||[]).map((s:string,i:number)=><li key={i}>{s}</li>)}
      </ul></section>}
     <section className="panel p-4">
      <h3 className="font-bold">Migrate local files to cloud</h3>
      <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
       Moves every local uploaded file to the active provider in batches of 20, verifies each public URL,
       updates the database to the public URL, then removes the local copy. Files whose public URL does not
       verify stay local and are reported. {counts.local} local file(s) right now.</p>
      <button className="btn mt-3" disabled={!!storageMigrate?.busy||!counts.local||sto.provider==="local"}
       onClick={()=>askConfirm("Migrate local files to cloud?",
        counts.local+" local file(s) will be uploaded to "+(sto.provider==="s3"?"S3":"Bunny")+
        ", verified, and the local copies removed. This can take a while for large libraries; keep this tab open.",
        ()=>void runMigrate())}>
       {storageMigrate?.busy?"Migrating…":"Migrate "+counts.local+" local file(s) to "+(sto.provider==="s3"?"S3":sto.provider==="bunny"?"Bunny":"cloud")}</button>
      {sto.provider==="local"&&<p className="mt-2 text-sm text-amber-300">Choose and save an active cloud provider first, then run Test Connection.</p>}
      {storageMigrate&&<div className="mt-3">
       <div className="h-2 overflow-hidden rounded-full" style={{background:"var(--input)"}} role="progressbar"
        aria-label="Migration progress" aria-valuemin={0} aria-valuemax={storageMigrate.total||1} aria-valuenow={storageMigrate.done}>
        <div className="progress-fill h-full rounded-full" style={{background:"var(--accent)",
         transform:`scaleX(${(storageMigrate.total?Math.min(1,storageMigrate.done/storageMigrate.total):1)})`}}/></div>
       <p className="mt-1.5 text-sm" style={{color:"var(--dim)"}}>
        {storageMigrate.done}/{storageMigrate.total} migrated{storageMigrate.summary?" · "+storageMigrate.summary:""}</p>
       {storageMigrate.report?.length>0&&<ul className="mt-2 max-h-56 space-y-1 overflow-y-auto text-xs" style={{color:"var(--dim)"}}>
        {storageMigrate.report.map((r:D,i:number)=><li key={i} className="break-all">
         <b className={r.ok?"text-emerald-300":"text-red-300"}>{r.ok?"✓":"✗"}</b> {r.category}: {r.from}
         {r.to?" → "+r.to:""}{r.error?" — "+r.error:""}</li>)}
       </ul>}
      </div>}
     </section>
    </div>;
   }
   else if(adminTab==="Audit log"){
    content=<div className="panel divide-y" style={{borderColor:"var(--border-soft)"}}>
     {adminData.audit.length?adminData.audit.map((a:D)=>(
      <div key={a.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-3">
       <code className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-xs font-bold text-sky-200">{a.action}</code>
       <span className="min-w-0 flex-1 text-sm">{a.detail}</span>
       <span className="text-xs" style={{color:"var(--dim)"}}>{a.admin} · {ago(a.createdAt)}</span>
      </div>))
      :<p className="p-6 text-center text-sm" style={{color:"var(--dim)"}}>No admin actions yet. Settings changes, bans, approvals, and moderation will be logged here as they happen.</p>}
    </div>;
   }
  }
  return <main className="mx-auto max-w-[1170px] px-4 pb-28 sm:px-4 lg:pb-6">
   <div className="mt-6 flex flex-wrap items-center gap-3">
    <h1 className="flex items-center gap-2 text-2xl font-black"><span className="text-sky-400"><Icon n="shield"/></span>Admin Dashboard</h1>
    <span className="rounded-full bg-sky-500/15 px-2.5 py-1 text-xs font-bold text-sky-200">{siteName} · {dname(me)}</span>
    {site.maintenance&&<span className="rounded-full bg-amber-500/20 px-2.5 py-1 text-xs font-bold text-amber-200">Maintenance ON</span>}
    <button className="ghost ml-auto inline-flex items-center gap-1.5 text-sm" onClick={()=>{adminQy.refetch();q.refetch();}}>
     <Icon n="reload" size={15}/>Refresh</button>
   </div>
   <div className="mt-5 grid items-start gap-5 lg:grid-cols-[210px_1fr]">
    <nav className="mobile-sticky-nav panel flex snap-x gap-1 overflow-x-auto p-1.5 no-scrollbar lg:sticky lg:top-20 lg:flex-col lg:p-2" aria-label="Admin sections">
     {tabs.map(([label,icon])=>(
      <button key={label} aria-current={adminTab===label?"page":undefined}
       ref={adminTab===label?(el:HTMLButtonElement|null)=>{el?.scrollIntoView({block:"nearest",inline:"center"});}:undefined}
       className="nav-btn flex shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium lg:gap-2 lg:px-3 lg:py-2 lg:text-sm"
       style={adminTab===label?{background:"linear-gradient(135deg,var(--accent-deep),var(--accent2))",color:"var(--on-accent)"}:{color:"var(--dim)"}}
       onClick={()=>{setAdminTab(label);setAdminQ("");}}>
       <Icon n={icon} size={16}/>{label}
       {label==="Moderation"&&adminData?badge(adminData.stats.openReports):null}
       {label==="Series"&&adminData?badge(adminData.stats.pendingSeries):null}
       {label==="Uploader groups"&&adminData?badge((adminData.stats.pendingUploaderGroups||0)+(adminData.stats.pendingSeriesRequests||0)+(adminData.stats.pendingChapterReviews||0)):null}
      </button>))}
    </nav>
    <section key={adminTab} className="anim-tab min-w-0" aria-label={adminTab}>{content}</section>
   </div>
  </main>;
 };

 // Profil publik user lain: hanya data bootstrap pub() (tanpa email).
 const userProfilePage=(id:number)=>{
  const u=userById(id);
  if(!u)return notFoundPage("profile");
  const isSelf=!!me&&me.id===id;
  const visibleSeries=data.series.filter((x:D)=>isAdultSeries(x)!==safeMode);
  const visibleIds=new Set(visibleSeries.map((x:D)=>x.id));
  const uploadedSeries=visibleSeries.filter((x:D)=>x.uploaderId===id)
   .sort((a:D,b:D)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime());
  const uploadedChapters=data.chapters.filter((c:D)=>c.uploaderId===id
   &&(!c.status||c.status==="published")&&visibleIds.has(c.seriesId));
  const userComments=data.comments.filter((c:D)=>c.userId===id
   &&(!c.seriesId||visibleIds.has(c.seriesId)));
  const recentComments=[...userComments]
   .sort((a:D,b:D)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()).slice(0,5);
  const publicLists=data.lists.filter((l:D)=>l.userId===id&&!!l.isPublic);
  const links=(u.links||{}) as Record<string,string>;
  const linkEntries=LINK_PROVIDERS.filter(([key])=>links[key]);
  const memberSince=u.createdAt?new Date(u.createdAt).toLocaleDateString("en-US",
   {month:"long",day:"numeric",year:"numeric"}):"";
  const blocked=!!me&&data.blocked.includes(u.username);
  return <main className="mx-auto w-full max-w-[900px] px-4 pb-10 sm:px-4">
   <div className="relative mt-4 overflow-hidden rounded-2xl border"
    style={{borderColor:"var(--border)",height:120,
     ...(u.bannerUrl?{backgroundImage:`url(${u.bannerUrl})`,backgroundSize:"cover",backgroundPosition:"center"}
      :{background:`linear-gradient(110deg,hsl(${u.hue??212} 65% 34%),hsl(${((u.hue??212)+70)%360} 70% 16%))`})}}
    role="img" aria-label={`${dname(u)} profile banner`}>
    {!u.bannerUrl&&<span className="absolute rounded-full opacity-30"
     style={{width:240,height:240,right:-60,top:-120,
      background:"radial-gradient(circle,var(--accent-soft),transparent 70%)"}}/>}
   </div>
   <div className="mt-4 flex flex-wrap items-start gap-3.5">
    <span className="relative z-10 -mt-12 shrink-0 rounded-full"
     style={{boxShadow:"0 0 0 4px var(--bg)"}}><Avatar u={u} size={84}/></span>
    <div className="min-w-0 flex-1">
     <h1 className="flex flex-wrap items-center gap-2 break-words text-2xl font-black leading-tight">
      <span data-no-i18n className="min-w-0 break-words">{dname(u)}</span>{userBadges(u)}{repPill(u)}
      {u.role==="admin"&&<span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">ADMIN</span>}
     </h1>
     <p className="mt-0.5 text-sm" style={{color:"var(--dim)"}}>@{u.username}</p>
     <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>
      Level {level(u.exp)} · {fmt(u.exp||0)} EXP
      {(u.uploaderPoints||0)>0?` · ${fmt(u.uploaderPoints)} uploader pts`:""}
      {memberSince?` · Member since ${memberSince}`:""}</p>
    </div>
    <div className="flex w-full shrink-0 sm:w-auto flex-wrap gap-1.5">
     <button className="ghost inline-flex items-center gap-1.5 !rounded-full text-sm"
      onClick={()=>void shareLink({name:"userProfile",id},dname(u))}>
      <Icon n="share" size={14}/>Share</button>
     {isSelf
      ?<button className="ghost inline-flex items-center gap-1.5 !rounded-full text-sm"
        onClick={()=>{setPubMode("Edit");go({name:"profile",section:"Public profile"});}}>
        <Icon n="pencil" size={14}/>Edit profile</button>
      :me?<>
        {(site.dmEnabled||me.role==="admin")&&<button className="btn inline-flex items-center gap-1.5 !rounded-full text-sm"
         onClick={()=>startDm(u.username)}><Icon n="msg" size={15}/>Message</button>}
        <button className="ghost !rounded-full text-sm text-red-300"
         onClick={()=>act("block",{name:u.username})}>{blocked?"Unblock":"Block"}</button></>
      :<button className="btn !rounded-full text-sm" onClick={()=>setAuthOpen(true)}>Sign in to message</button>}
    </div>
   </div>
   <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed"
    style={{color:u.bio?"var(--text-soft)":"var(--dim)"}}>
    {u.bio||"This reader hasn't written a bio yet."}</p>
   {linkEntries.length>0&&<div className="mt-3 flex flex-wrap gap-1.5">
    {linkEntries.map(([key,label])=>{const url=linkUrl(key,links[key]!);return url
     ?<a key={key} className="chip inline-flex max-w-full items-center gap-1.5 hover:border-sky-400"
       href={url} target="_blank" rel="noreferrer">
       <ProviderLogo provider={key} size={16}/><span className="truncate">{label}: {links[key]}</span></a>
     :<span key={key} className="chip inline-flex max-w-full items-center gap-1.5">
       <ProviderLogo provider={key} size={16}/><span className="truncate">{label}: {links[key]}</span></span>;})}
   </div>}
   <div className="panel mt-5 grid grid-cols-2 gap-2 p-4 text-center sm:grid-cols-4">
    {[[fmt(uploadedSeries.length),"Series uploaded"],[fmt(uploadedChapters.length),"Chapters uploaded"],
      [fmt(userComments.length),"Comments"],[fmt(publicLists.length),"Public lists"]]
     .map(([v,label])=><div key={label} className="min-w-0 px-1 py-1">
      <div className="text-xl font-black leading-tight">{v}</div>
      <div className="mt-0.5 text-xs" style={{color:"var(--dim)"}}>{label}</div></div>)}
   </div>
   <section className="mt-6" aria-label="Groups">
    <h2 className="mb-2 text-lg font-bold">Groups</h2>
    {userGroupChips(id)||<p className="text-sm" style={{color:"var(--dim)"}}>
     {dname(u)} hasn't joined any groups yet.</p>}
   </section>
   <section className="mt-6" aria-label="Uploaded series">
    <h2 className="mb-3 text-lg font-bold">Uploaded series</h2>
    {uploadedSeries.length?grid(uploadedSeries.slice(0,12))
     :<p className="panel p-5 text-center text-sm" style={{color:"var(--dim)"}}>
       No series uploaded yet{safeMode?" in Safe mode":" in 18+ mode"}.</p>}
   </section>
   <section className="mt-6" aria-label="Public lists">
    <h2 className="mb-3 text-lg font-bold">Public lists</h2>
    {publicLists.length
     ?<div className="grid gap-4 md:grid-cols-2">{publicLists.map((l:D,i:number)=>listCard(l,i))}</div>
     :<p className="panel p-5 text-center text-sm" style={{color:"var(--dim)"}}>
       No public lists yet.</p>}
   </section>
   <section className="mt-6" aria-label="Recent comments">
    <h2 className="mb-3 text-lg font-bold">Recent comments</h2>
    {recentComments.length?<div className="space-y-3">{recentComments.map((c:D)=>{
      const ser=c.seriesId?seriesById(c.seriesId):null;
      return <article key={c.id} className="panel p-4">
       <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
        {richText(String(c.body||"").replace(/^¶\d+ /,""),c.groupId||undefined)}</p>
       <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
        style={{color:"var(--dim)"}}>
        <span>{ago(c.createdAt)} · ♥ {c.likes||0}{c.kind==="review"?" · Review":""}</span>
        {ser&&<button className="min-w-0 truncate font-semibold text-sky-300 hover:underline"
         onClick={()=>openSeries(ser.id)}>{ser.title}</button>}
       </p></article>;})}</div>
     :<p className="panel p-5 text-center text-sm" style={{color:"var(--dim)"}}>
       No comments yet.</p>}
   </section>
  </main>;};
 const profilePage=(section:string)=>{
  if(!me)return <main className="mx-auto max-w-[1170px] px-4 py-10 sm:px-4">{needLogin("view your profile")}</main>;
  const DAY0=86400000;
  const verified=data.prefs.emailVerified==="1";
  const premium=!!data.prefs.premium;
  const myBookmarks=data.bookmarks.map((b:D)=>({...b,s:seriesById(b.seriesId)})).filter((b:D)=>b.s);
  const myComments=data.comments.filter((c:D)=>c.userId===me.id);
  const myPosts=data.posts.filter((p:D)=>p.userId===me.id&&!p.channel.startsWith("dm:")&&!p.channel.startsWith("wall:"));
  const chaptersRead=Math.max(readChapters.length,data.history.length);
  const seriesRead=new Set(data.history.map((h:D)=>h.seriesId)).size;
  const activityDates=[...data.history.map((h:D)=>h.updatedAt),...myComments.map((c:D)=>c.createdAt),...myPosts.map((p:D)=>p.createdAt),...data.bookmarks.map((b:D)=>b.updatedAt)];
  const daysActive=new Set(activityDates.map((d:D)=>new Date(d).toDateString())).size;
  const memberSince=new Date(me.createdAt).toLocaleDateString(document.documentElement.lang==="id"?"id-ID":"en-US");
  const typeCounts=[...TYPES,"Other"].map(t=>({t,n:myBookmarks.filter((b:D)=>(TYPES.includes(b.s.type)?b.s.type:"Other")===t).length})).filter(x=>x.n>0);
  const topType=[...typeCounts].sort((a,b)=>b.n-a.n)[0]?.t;
  const genreMap=new Map<string,number>(); const tagMap=new Map<string,number>();
  for(const b of myBookmarks){
   for(const g of String(b.s.genres).split(",").map((x:string)=>x.trim()).filter(Boolean))genreMap.set(g,(genreMap.get(g)||0)+1);
   for(const g of String(b.s.tags).split(",").map((x:string)=>x.trim()).filter(Boolean))tagMap.set(g,(tagMap.get(g)||0)+1);}
  const genreList=[...genreMap.entries()].sort((a,b)=>b[1]-a[1]);
  const genreTotal=Math.max(1,genreList.reduce((a,[,n])=>a+n,0));
  const kpi=(items:[string,string][])=>(
   <div className="grid grid-cols-3 gap-x-2 gap-y-5 py-1">{items.map(([v,l])=>(
    <div key={l} className="text-center"><div className="text-[28px] font-bold leading-tight">{v}</div>
     <div className="mt-0.5 text-[13px]" style={{color:"var(--dim)"}}>{l}</div></div>))}</div>);
  const statKpi=()=>kpi([[String(seriesRead),"Series read"],[String(chaptersRead),"Chapters"],[String(myBookmarks.length),"Bookmarks"],
   [String(myComments.length),"Comments"],[String(myPosts.length),"Posts"],[String(daysActive),"Days active"]]);
  const donut=()=>{
   const total=Math.max(1,typeCounts.reduce((a,b)=>a+b.n,0)); let acc=0;
   return <div className="flex items-center gap-5">
    <svg width="132" height="132" viewBox="0 0 42 42" role="img" aria-label="Library by type chart" className="shrink-0">
     <circle cx="21" cy="21" r="15.9" fill="none" style={{stroke:"var(--raised-soft)"}} strokeWidth="6.5"/>
     {typeCounts.map(({t,n})=>{const frac=n/total;const el=<circle key={t} cx="21" cy="21" r="15.9" fill="none" stroke={t==="Manga"?"#8b7cf6":typeColor(t)} strokeWidth="6.5"
       strokeDasharray={`${Math.max(0,frac*100-0.7)} ${100-Math.max(0,frac*100-0.7)}`} strokeDashoffset={25-acc*100}/>;acc+=frac;return el;})}
    </svg>
    <ul className="min-w-0 flex-1 space-y-2 text-sm">{typeCounts.length?typeCounts.map(({t,n})=>(
     <li key={t} className="flex items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{background:t==="Manga"?"#8b7cf6":typeColor(t)}}/>
      <span className="flex-1 truncate">{t}</span><b className="font-mono text-[13px]">{Math.round(n/total*100)}%</b></li>))
     :<li style={{color:"var(--dim)"}}>Bookmark series to fill this chart.</li>}</ul></div>;
  };
  const genreBar=(showEye=false)=>{
   const shown=genreMore?genreList:genreList.slice(0,4);
   return <div>
    <div className="mb-2.5 flex items-center justify-between"><h3 className="text-[15px] font-semibold">Favorite genres</h3>
     {showEye&&<button className="!p-1" aria-label="Toggle Favorite genres visibility" aria-pressed={prefBool("pubShowGenres",true)}
      style={{color:prefBool("pubShowGenres",true)?"var(--text-soft)":"var(--muted)"}} onClick={()=>act("pref",{key:"pubShowGenres",value:prefBool("pubShowGenres",true)?"0":"1"})}><Icon n="eye" size={18}/></button>}</div>
    {genreList.length?<>
     <div className="flex h-2.5 overflow-hidden rounded-full" role="img" aria-label="Favorite genres bar">
      {genreList.map(([g,n],i)=><span key={g} style={{width:(n/genreTotal*100)+"%",background:GENRE_COLORS[i%GENRE_COLORS.length]}}/>)}
     </div>
     <ul className="mt-2.5 space-y-1.5 text-sm">{shown.map(([g,n],i)=>(
      <li key={g} className="flex items-center gap-2"><span className="h-2 w-2 shrink-0 rounded-full" style={{background:GENRE_COLORS[i%GENRE_COLORS.length]}}/>
       <span className="flex-1 truncate">{g} <span style={{color:"var(--dim)"}}>{n}</span></span>
       <span className="font-mono text-[13px]" style={{color:"var(--dim)"}}>{Math.round(n/genreTotal*100)}%</span></li>))}</ul>
     {genreList.length>4&&<button className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold tracking-wider" style={{color:"var(--dim)"}}
       aria-expanded={genreMore} onClick={()=>setGenreMore(!genreMore)}>{genreMore?"SHOW LESS":"SHOW MORE"}
       <span className="inline-block transition-transform" style={{transform:genreMore?"rotate(-90deg)":"rotate(90deg)"}}><Icon n="chev" size={12}/></span></button>}
    </>:<p className="text-sm" style={{color:"var(--dim)"}}>Bookmark a few series and your favorite genres will start showing up here.</p>}
   </div>;
  };
  const emptyCard=(icon:string,title:string,msg:string,btn?:string,onBtn?:()=>void)=>(
   <div className="panel px-5 py-10 text-center">
    <span className="mx-auto flex h-11 w-11 items-center justify-center" style={{color:"var(--dim)"}}><Icon n={icon} size={26}/></span>
    <h3 className="mt-2 text-[15px] font-semibold">{title}</h3>
    <p className="mx-auto mt-1 max-w-xs text-sm" style={{color:"var(--dim)"}}>{msg}</p>
    {btn&&<button className="btn mt-4" onClick={onBtn}>{btn}</button>}</div>);
  const railHead=(title:string,target:string)=>(
   <button className="group mb-2.5 inline-flex items-center gap-1 text-left" onClick={()=>go({name:"profile",section:target})} aria-label={`${title} — see all`}>
    <span className="text-[15px] font-semibold">{title}</span>
    <span className="transition-transform group-hover:translate-x-0.5" style={{color:"var(--dim)"}}><Icon n="chev" size={15}/></span></button>);
  // Badge profil berbentuk pill: border berwarna + tint lembut,
  // bukan blok warna solid (Specialist biru, Lv hijau, Admin merah).
  const badgeChips=()=>(
   <span className="flex flex-wrap items-center gap-1.5">
    {topType&&<span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold" style={{background:"rgba(56,189,248,.13)",borderColor:"rgba(56,189,248,.55)",color:"#7dd3fc"}}><Icon n="book" size={13}/>{topType} Specialist</span>}
    <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold" style={{background:"rgba(52,211,153,.13)",borderColor:"rgba(52,211,153,.55)",color:"#6ee7b7"}}><Icon n="android" size={13}/>Lv. {level(me.exp)}</span>
    {premium&&<span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold" style={{background:"rgba(245,184,61,.13)",borderColor:"rgba(245,184,61,.55)",color:"#fcd34d"}}><Icon n="crown" size={13}/>Premium</span>}
    {me.role==="admin"&&<span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold" style={{background:"rgba(248,113,113,.13)",borderColor:"rgba(248,113,113,.55)",color:"var(--danger-soft)"}}><Icon n="shield" size={13}/>Admin</span>}
    {isGroupLeader(me.id)&&<span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold"
     style={{background:"color-mix(in srgb,var(--accent) 14%,transparent)",borderColor:"color-mix(in srgb,var(--accent) 55%,transparent)",color:"var(--accent-soft)"}}
     title="Leader of a verified scanlator/uploader group"><Icon n="crown" size={13}/>Group Leader</span>}
    {(()=>{const tier=uploaderTier(me.uploaderPoints||userById(me.id)?.uploaderPoints||0);
     return tier?<span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold"
      style={{background:"color-mix(in srgb,var(--accent) 12%,transparent)",borderColor:"color-mix(in srgb,var(--accent) 50%,transparent)",color:tier.color}}
      title={fmt(tier.points)+" chapters finished by readers"}>
      <Icon n="upload" size={13}/>{tier.label} · {fmt(tier.points)} pts</span>:null;})()}
   </span>);
  let content:D=null;
  let hideMobileTitle=false;

  if(section==="Overview"){
   hideMobileTitle=true;
   const contSeries=data.history.map((h:D)=>seriesById(h.seriesId)).filter(Boolean);
   // Progres level: level L mulai di (L-1)^2*100 EXP, berikutnya di L^2*100.
   const myLevel=level(me.exp);
   const expFloor=(myLevel-1)*(myLevel-1)*100, expCeil=myLevel*myLevel*100;
   const expPct=Math.min(100,Math.round(((me.exp||0)-expFloor)/Math.max(1,expCeil-expFloor)*100));
   // Aktivitas terakhir dari data nyata: baca, komentar, bookmark.
   const recentActivity=[
    ...data.history.map((h:D)=>{const ser=seriesById(h.seriesId);
     const ch=data.chapters.find((c:D)=>c.id===h.chapterId);
     return ser?{icon:"book",label:"Read",title:ser.title,
      sub:ch?`Chapter ${ch.number}`:"",at:h.updatedAt,
      open:()=>ch?openChapter(ser.id,ch.id):openSeries(ser.id)}:null;}),
    ...myComments.map((c:D)=>{const ser=c.seriesId?seriesById(c.seriesId):null;
     return{icon:"msg",label:"Commented",title:ser?ser.title:"Community",
      sub:"",at:c.createdAt,open:()=>ser?openSeries(ser.id):go({name:"community"})};}),
    ...myBookmarks.map((b:D)=>({icon:"bookmark",label:"Bookmarked",title:b.s.title,
      sub:b.status,at:b.updatedAt,open:()=>openSeries(b.seriesId)})),
   ].filter(Boolean).sort((a:D,b:D)=>new Date(b.at).getTime()-new Date(a.at).getTime()).slice(0,6);
   content=<div className="space-y-6">
    {!verified&&<div className="panel p-4">
     <h2 className="flex items-center gap-2 text-[15px] font-bold"><span className="text-sky-300"><Icon n="pin" size={17}/></span>Verify your email address</h2>
     <p className="mt-1.5 text-sm leading-relaxed" style={{color:"var(--dim)"}}>Verify your account first, then you can carry on.</p>
     <div className="mt-3 flex flex-wrap items-center gap-2">
      <button className="btn" onClick={()=>act("verifySend",{})}>Send verification email</button>
      <button className="text-sm font-medium text-sky-300 hover:underline" onClick={()=>go({name:"profile",section:"Developers"})}>Enter code</button>
     </div></div>}
    <div className="flex items-center gap-4 pt-1">
     <span className="shrink-0"><Avatar u={me} size={88}/></span>
     <div className="min-w-0 flex-1">
      <h2 className="truncate text-[26px] font-semibold leading-tight">{dname(me)}</h2>
      {/* @username + tanggal bergabung, lalu badge pill di bawahnya. */}
      <p className="mt-1 text-[15px] leading-snug" style={{color:"var(--dim)"}}>
       <span data-no-i18n className="break-all">@{me.username}</span>{` · Member since ${memberSince}`}</p>
      <div className="mt-2.5">{badgeChips()}</div>
     </div>
    </div>
    {!(userById(me.id)?.links?.discord)&&data.prefs.discordCardDismissed!=="1"&&<div className="panel relative rounded-2xl p-5">
     <button className="absolute right-2 top-2 !p-1.5" aria-label="Dismiss Link your Discord" style={{color:"var(--dim)"}}
      onClick={()=>act("pref",{key:"discordCardDismissed",value:"1"})}><Icon n="x" size={16}/></button>
     <div className="flex gap-4">
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full" style={{background:"#5865F2"}}><ProviderLogo provider="discord" size={36}/></span>
      <div className="min-w-0 pr-6">
       <h3 className="text-[17px] font-bold">Link your Discord</h3>
       <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>Connect your Discord account so it shows on your profile and you can use Suica bot commands as a verified member.</p>
      </div></div>
     <button className="mt-4 inline-flex items-center gap-2 rounded-[10px] px-5 py-2.5 text-[15px] font-semibold text-white transition-transform active:scale-95" style={{background:"#7c6cf0"}} onClick={()=>go({name:"profile",section:"Integrations"})}><ProviderLogo provider="discord" size={19}/>Link Discord</button>
    </div>}
    <section aria-label="Statistics summary">
     <div className="mb-3 flex items-center justify-between"><h3 className="text-[22px] font-semibold">Statistics</h3>
      <button className="inline-flex items-center gap-0.5 text-sm" style={{color:"var(--dim)"}} onClick={()=>go({name:"profile",section:"Statistics"})}>See more <Icon n="chev" size={14}/></button></div>
     <div className="panel rounded-2xl px-4 py-5">
      {statKpi()}
      <div className="mt-5 border-t pt-5" style={{borderColor:"var(--border-soft)"}}>{donut()}</div>
     </div>
     <div className="mt-5">{genreBar()}</div>
    </section>
    <div className="panel p-4" aria-label="Level and EXP">
     {me.bio&&<p className="mb-2 text-sm leading-relaxed" style={{color:"var(--text-soft)"}}>{me.bio}</p>}
     <div className="mb-3">{userGroupChips(me.id)}</div>
     <div className="flex items-baseline justify-between gap-2">
      <b className="text-sm">Level {myLevel}</b>
      <span className="text-xs" style={{color:"var(--dim)"}}>{`${fmt(me.exp||0)} EXP · ${fmt(Math.max(0,expCeil-(me.exp||0)))} to level ${myLevel+1}`}</span>
     </div>
     <div className="mt-2 h-2 overflow-hidden rounded-full" style={{background:"var(--border)"}}
      role="progressbar" aria-label="EXP progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={expPct}>
      <div className="progress-fill h-full rounded-full" style={{transform:`scaleX(${Math.min(100,Math.max(0,expPct))/100})`,background:"linear-gradient(90deg,var(--accent-deep),var(--accent2))"}}/>
     </div>
    </div>
    <section>{railHead("Your bookmarks","Bookmarks")}
     {myBookmarks.length?rail(myBookmarks.map((b:D)=>b.s))
      :<p className="text-sm" style={{color:"var(--dim)"}}>No bookmarks yet. <button className="text-sky-300 hover:underline" onClick={()=>go({name:"explore"})}>Explore series</button></p>}</section>
    <section aria-label="Recent activity">
     <h3 className="mb-2.5 text-[15px] font-semibold">Recent activity</h3>
     {recentActivity.length?<div className="panel divide-y" style={{borderColor:"var(--border-soft)"}}>
      {recentActivity.map((a:D,i:number)=>(
       <button key={i} type="button" onClick={a.open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
         style={{background:"color-mix(in srgb,var(--accent) 16%,transparent)",color:"var(--accent-soft)"}}>
         <Icon n={a.icon} size={16}/></span>
        <span className="min-w-0 flex-1">
         <span className="block truncate text-sm"><span style={{color:"var(--dim)"}}>{a.label}</span>{" "}
          <b data-no-i18n>{a.title}</b></span>
         <span className="block text-xs" style={{color:"var(--faint)"}}>
          {a.sub?a.sub+" · ":""}{ago(a.at)}</span>
        </span>
        <span style={{color:"var(--faint)"}}><Icon n="chev" size={15}/></span>
       </button>))}
     </div>
     :<p className="text-sm" style={{color:"var(--dim)"}}>Nothing yet — read a chapter, bookmark a series, or leave a comment and it'll show up here.</p>}
    </section>
    <section>{railHead("Continue reading","History")}
     {contSeries.length?rail(contSeries)
      :<p className="text-sm" style={{color:"var(--dim)"}}>Start a chapter and it will show up here.</p>}</section>
    <div className="pt-1 text-center">
     <button className="inline-flex items-center gap-2 rounded-[10px] border px-5 py-2.5 text-sm font-semibold transition-transform active:scale-95"
      style={{background:"rgba(185,28,28,.16)",borderColor:"rgba(248,113,113,.35)",color:"var(--danger-soft)"}} onClick={signOut}>
      <Icon n="logout" size={16}/>Sign out</button></div>
   </div>;
  }
  else if(section==="Statistics"){
   hideMobileTitle=true;
   const statusCounts=READ_STATUSES.map(st=>({st,n:myBookmarks.filter((b:D)=>b.status===st).length})).filter(x=>x.n>0);
   const statusTotal=Math.max(1,myBookmarks.length);
   const statusColors:Record<string,string>={Reading:"var(--accent)",Completed:"#34d399","Plan to Read":"#8b7cf6","On Hold":"#f59e0b",Dropped:"#e5484d",Favorite:"#e93d82"};
   const comics=myBookmarks.filter((b:D)=>b.s.type!=="Novel").length;
   const novels=myBookmarks.filter((b:D)=>b.s.type==="Novel").length;
   const finished=myBookmarks.filter((b:D)=>b.status==="Completed").length;
   const readMinutes=chaptersRead*4;
   const readTime=readMinutes>=60?Math.round(readMinutes/60)+" h":readMinutes+" min";
   const catalogTags=new Map<string,number>();
   for(const s of data.series)for(const g of String(s.tags).split(",").map((x:string)=>x.trim()).filter(Boolean))catalogTags.set(g,(catalogTags.get(g)||0)+1);
   const standout=[...tagMap.entries()].sort((a,b)=>b[1]-a[1]).slice(0,6).map(([tag,n])=>{
    const you=myBookmarks.length?n/myBookmarks.length*100:0;
    const everyone=data.series.length?(catalogTags.get(tag)||0)/data.series.length*100:0;
    return{tag,you,everyone,mult:everyone>0?you/everyone:0};});
   const hourCounts=new Array(24).fill(0); const dowCounts=new Array(7).fill(0);
   for(const d of activityDates){const dt=new Date(d);hourCounts[dt.getHours()]++;dowCounts[dt.getDay()]++;}
   const peakHour=hourCounts.indexOf(Math.max(...hourCounts));
   const peakDow=dowCounts.indexOf(Math.max(...dowCounts));
   const heatDays=364;
   const heatSrc=(d:string)=>{
    if(statHeatTab==="Reading")return data.history.filter((h:D)=>new Date(h.updatedAt).toDateString()===d).length;
    if(statHeatTab==="Comments")return myComments.filter((c:D)=>new Date(c.createdAt).toDateString()===d).length;
    if(statHeatTab==="Posts")return myPosts.filter((p:D)=>new Date(p.createdAt).toDateString()===d).length;
    if(statHeatTab==="Lists")return data.lists.filter((l:D)=>l.userId===me.id&&new Date(l.createdAt).toDateString()===d).length;
    return activityDates.filter((x:D)=>new Date(x).toDateString()===d).length;};
   const heat=Array.from({length:heatDays},(_,i)=>heatSrc(new Date(Date.now()-(heatDays-1-i)*DAY0).toDateString()));
   const heatActive=heat.filter(n=>n>0).length;
   const buckets=statRange==="7 days"?Array.from({length:7},(_,i)=>{const d=new Date(Date.now()-(6-i)*DAY0);
      return{label:d.toLocaleDateString(undefined,{weekday:"narrow"}),n:data.history.filter((h:D)=>new Date(h.updatedAt).toDateString()===d.toDateString()).length};})
    :statRange==="30 days"?Array.from({length:30},(_,i)=>{const d=new Date(Date.now()-(29-i)*DAY0);
      return{label:i%5===0?String(d.getDate()):"",n:data.history.filter((h:D)=>new Date(h.updatedAt).toDateString()===d.toDateString()).length};})
    :Array.from({length:12},(_,i)=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-(11-i));
      return{label:d.toLocaleDateString(undefined,{month:"short"}),n:data.history.filter((h:D)=>{const x=new Date(h.updatedAt);return x.getMonth()===d.getMonth()&&x.getFullYear()===d.getFullYear();}).length};});
   const bucketTotal=buckets.reduce((a,b)=>a+b.n,0);
   const bucketMax=Math.max(1,...buckets.map(b=>b.n));
   content=<div className="space-y-7">
    <section>{statKpi()}
     <h3 className="mb-2.5 mt-6 text-[15px] font-semibold">Type distribution</h3>
     {donut()}
     <h3 className="mb-2.5 mt-6 text-[15px] font-semibold">Genre distribution</h3>
     {(()=>{const top=genreList.slice(0,7);
       const rest=genreList.slice(7).reduce((n:number,[,c]:D)=>n+c,0);
       const slices=[...top,...(rest?[["Other",rest] as [string,number]]:[])];
       const total=Math.max(1,slices.reduce((n:number,[,c]:D)=>n+c,0));let acc=0;
       return slices.length?<div className="flex items-center gap-5">
        <svg width="132" height="132" viewBox="0 0 42 42" role="img" aria-label="Library by genre chart" className="shrink-0">
         <circle cx="21" cy="21" r="15.9" fill="none" style={{stroke:"var(--raised-soft)"}} strokeWidth="6.5"/>
         {slices.map(([g,n]:D,i:number)=>{const frac=n/total;
          const el=<circle key={g} cx="21" cy="21" r="15.9" fill="none"
           stroke={GENRE_COLORS[i%GENRE_COLORS.length]} strokeWidth="6.5"
           strokeDasharray={`${Math.max(0,frac*100-0.7)} ${100-Math.max(0,frac*100-0.7)}`}
           strokeDashoffset={25-acc*100}/>;acc+=frac;return el;})}
        </svg>
        <ul className="min-w-0 flex-1 space-y-2 text-sm">{slices.map(([g,n]:D,i:number)=>(
         <li key={g} className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{background:GENRE_COLORS[i%GENRE_COLORS.length]}}/>
          <span className="flex-1 truncate">{g}</span>
          <b className="font-mono text-[13px]">{Math.round(n/total*100)}%</b></li>))}
        </ul></div>
       :<p className="text-sm" style={{color:"var(--dim)"}}>Bookmark series to fill this chart.</p>;})()}
     <div className="mt-5">{genreBar()}</div></section>
    <section aria-label="Bookmark status">
     <h3 className="mb-2.5 text-[15px] font-semibold">Bookmark status</h3>
     {statusCounts.length?<>
      <div className="flex h-2.5 overflow-hidden rounded-full">{statusCounts.map(({st,n})=>(
       <span key={st} style={{width:(n/statusTotal*100)+"%",background:statusColors[st]||"var(--accent)"}}/>))}</div>
      <ul className="mt-2.5 space-y-1.5 text-sm">{(genreMore?statusCounts:statusCounts.slice(0,4)).map(({st,n})=>(
       <li key={st} className="flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{background:statusColors[st]||"var(--accent)"}}/>
        <span className="flex-1">{st}</span><span className="font-mono text-[13px]" style={{color:"var(--dim)"}}>{Math.round(n/statusTotal*100)}%</span></li>))}</ul>
      {statusCounts.length>4&&<button className="mt-2 text-[11px] font-bold tracking-wider" style={{color:"var(--dim)"}} aria-expanded={genreMore}
        onClick={()=>setGenreMore(!genreMore)}>{genreMore?"SHOW LESS":"SHOW MORE"}</button>}
     </>:<p className="text-sm" style={{color:"var(--dim)"}}>No bookmarks yet.</p>}
    </section>
    <section aria-label="Reading totals" className="panel p-4">
     <h3 className="mb-2 text-[15px] font-semibold">Reading</h3>
     <dl className="text-sm">{[["Comics read",comics],["Chapters read",chaptersRead],["Novels read",novels],
      ["Novel chapters",data.history.filter((h:D)=>seriesById(h.seriesId)?.type==="Novel").length],
      ["Series finished",finished],["Bookmarks",myBookmarks.length],["Read time",readTime],
      ["Comments",myComments.length],["Ratings given",data.ratings.length],
      ["Average rating given",data.ratings.length?(data.ratings.reduce((a:number,r:D)=>a+r.score,0)/data.ratings.length).toFixed(1)+" / 10":"—"]].map(([l,v])=>(
      <div key={String(l)} className="flex items-center justify-between border-b py-2 last:border-0" style={{borderColor:"var(--border-soft)"}}>
       <dt style={{color:"var(--dim)"}}>{l}</dt><dd className="font-mono font-semibold">{v}</dd></div>))}</dl>
    </section>
    <section aria-label="Standout tags">
     <h3 className="mb-2 text-[15px] font-semibold">Standout tags</h3>
     {standout.length?<div className="panel overflow-x-auto p-4">
      <table className="w-full min-w-[320px] text-sm"><thead><tr style={{color:"var(--dim)"}}>
       <th className="pb-2 text-left font-medium">Tag</th><th className="pb-2 text-right font-medium">You</th>
       <th className="pb-2 text-right font-medium">Everyone</th><th className="pb-2 text-right font-medium"/></tr></thead>
      <tbody>{standout.map(r=>(
       <tr key={r.tag} className="border-t" style={{borderColor:"var(--border-soft)"}}>
        <td className="py-2">{r.tag}</td><td className="py-2 text-right font-mono">{r.you.toFixed(0)}%</td>
        <td className="py-2 text-right font-mono" style={{color:"var(--dim)"}}>{r.everyone.toFixed(1)}%</td>
        <td className="py-2 text-right font-mono text-sky-300">{r.mult?r.mult.toFixed(1)+"×":"—"}</td></tr>))}</tbody></table></div>
     :<p className="text-sm" style={{color:"var(--dim)"}}>Bookmark tagged series to see what stands out in your taste.</p>}
    </section>
    <section aria-label="Reading patterns" className="panel p-4">
     <h3 className="mb-2 text-[15px] font-semibold">Reading patterns</h3>
     <dl className="text-sm">
      {[["Most active day",activityDates.length?["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][peakDow]:"—"],
        ["Peak hour",activityDates.length?String(peakHour).padStart(2,"0")+":00":"—"],
        ["Active days (past year)",heatActive],
        ["Chapters per active day",daysActive?(chaptersRead/daysActive).toFixed(1):"0"],
        ["Average rating given",data.ratings.length?(data.ratings.reduce((a:number,r:D)=>a+r.score,0)/data.ratings.length).toFixed(1)+" / 10":"—"]]
       .map(([l,v])=>(
       <div key={String(l)} className="flex items-center justify-between border-b py-2 last:border-0" style={{borderColor:"var(--border-soft)"}}>
        <dt style={{color:"var(--dim)"}}>{l}</dt><dd className="font-semibold">{v}</dd></div>))}</dl>
    </section>
    <section aria-label="Activity">
     <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-[15px] font-semibold">Activity</h3>
      <span className="flex gap-1.5"><span className="chip !py-1 text-xs">Past year</span>
       <span className="chip !py-1 text-xs">{new Date().getFullYear()}</span></span></div>
     <div className="mt-1 text-xl font-bold">{heatActive} days</div>
     <div className="mt-2.5 flex gap-1 overflow-x-auto no-scrollbar" role="tablist" aria-label="Activity kind">
      {["All","Reading","Comments","Posts","Lists"].map(t=>(
       <button key={t} role="tab" aria-selected={statHeatTab===t} className="chip shrink-0" style={statHeatTab===t?{background:"var(--input)",borderColor:"var(--muted)",color:"var(--on-raised)"}:{color:"var(--dim)"}}
        onClick={()=>setStatHeatTab(t)}>{t}</button>))}</div>
     <div className="mt-3 overflow-x-auto pb-1">
      <div className="grid w-max grid-flow-col grid-rows-7 gap-[3px]" role="img" aria-label={`Activity heatmap, ${heatActive} active days in the past year`}>
       {heat.map((n,i)=>(<span key={i} title={`${n} activities`} className="h-[11px] w-[11px] rounded-[3px]"
         style={{background:n===0?"var(--input)":n===1?"color-mix(in srgb,var(--accent) 45%,var(--surface))":n===2?"var(--accent)":"var(--accent2)"}}/>))}
      </div></div>
     <div className="mt-1 flex items-center gap-1.5 text-[11px]" style={{color:"var(--faint)"}}>Less
      {["var(--input)","color-mix(in srgb,var(--accent) 45%,var(--surface))","var(--accent)","var(--accent2)"].map(c=><span key={c} className="h-[11px] w-[11px] rounded-[3px]" style={{background:c}}/>)}More</div>
    </section>
    <section aria-label="Chapters chart">
     <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-[15px] font-semibold">Chapters</h3>
      <div className="flex rounded-[10px] p-0.5" style={{background:"var(--input)"}} role="tablist" aria-label="Chapters range">
       {["7 days","30 days","12 months"].map(r=>(
        <button key={r} role="tab" aria-selected={statRange===r} className="rounded-lg px-2.5 py-1 text-xs font-medium"
         style={statRange===r?{background:"var(--raised)",color:"var(--on-raised)"}:{color:"var(--dim)"}} onClick={()=>setStatRange(r)}>{r}</button>))}
      </div></div>
     <div className="mt-1 text-xl font-bold">{bucketTotal}</div>
     <div className="mt-3 flex h-36 items-end gap-1.5" role="img" aria-label={`Chapters read, ${statRange}: ${bucketTotal}`}>
      {buckets.map((b,i)=>(
       <div key={i} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
        {b.n>0&&<span className="font-mono text-[10px]" style={{color:"var(--dim)"}}>{b.n}</span>}
        <div className="w-full max-w-[34px] rounded-t-[4px] transition-all duration-500"
         style={{height:Math.max(3,(b.n/bucketMax)*104)+"px",background:b.n?"linear-gradient(180deg,var(--accent2),var(--accent))":"var(--raised-soft)"}}/>
        <span className="h-3.5 text-[10px]" style={{color:"var(--faint)"}}>{b.label}</span></div>))}
     </div>
    </section>
   </div>;
  }
  else if(section==="Public profile"){
   hideMobileTitle=true;
   const editing=pubMode==="Edit";
   let social:D={}; try{social=JSON.parse(data.prefs.socialLinks||"{}");}catch{social={};}
   const wallPosts=data.posts.filter((p:D)=>p.channel==="wall:"+me.username);
   const earnedBadges:[string,string][]=[];
   if(topType)earnedBadges.push([topType+" Specialist","Your most-bookmarked type"]);
   if(myBookmarks.length>=5)earnedBadges.push(["Bookworm","Bookmark 5 series"]);
   if(data.ratings.length>=5)earnedBadges.push(["Critic","Rate 5 series"]);
   if(premium)earnedBadges.push(["Premium","Premium member"]);
   if(level(me.exp)>=5)earnedBadges.push(["Level "+level(me.exp),"Reader level"]);
   if(isGroupLeader(me.id))earnedBadges.push(["Group Leader","Lead a verified scanlator/uploader group"]);
   const myTier=uploaderTier(me.uploaderPoints||userById(me.id)?.uploaderPoints||0);
   if(myTier)earnedBadges.push([myTier.label,fmt(myTier.points)+" chapters finished by readers"]);
   // Badge pilihan untuk ditampilkan di profil publik (pref yang sama
   // dengan halaman Badges; gratis 2 slot, Premium lebih banyak).
   const equippedBadges=(data.prefs.equippedBadges||"").split(",").filter(Boolean);
   const toggleShowcase=(name:string)=>{
    const has=equippedBadges.includes(name);
    if(!has&&!premium&&equippedBadges.length>=2){
     showToast("Free accounts can show 2 badges. Premium adds 5 more slots.");return;}
    act("pref",{key:"equippedBadges",
     value:(has?equippedBadges.filter((x:string)=>x!==name):[...equippedBadges,name]).join(",")});};
   const eyeRow=(label:string,key:string,body:D)=>{
    const on=prefBool(key,true);
    if(!editing&&!on)return null;
    return <section key={key} aria-label={label} style={{opacity:editing&&!on?.45:1}}>
     <div className="mb-2 flex items-center justify-between"><h3 className="text-[15px] font-semibold">{label}</h3>
      {editing&&<button className="!p-1" aria-label={`Toggle ${label} visibility`} aria-pressed={on}
       style={{color:on?"var(--text-soft)":"var(--muted)"}} onClick={()=>act("pref",{key,value:on?"0":"1"})}><Icon n="eye" size={18}/></button>}</div>
     {body}</section>;
   };
   content=<div className="space-y-5">
    <div className="flex items-center gap-2">
     <div className="flex flex-1 rounded-full p-1" style={{background:"var(--input)"}} role="tablist" aria-label="Public profile mode">
      {["Edit","Preview"].map(m=>(
       <button key={m} role="tab" aria-selected={pubMode===m} className="flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium"
        style={pubMode===m?{background:"var(--raised)",color:"var(--on-raised)"}:{color:"var(--dim)"}} onClick={()=>setPubMode(m)}>
        <Icon n={m==="Edit"?"pencil":"eye"} size={15}/>{m}</button>))}
     </div>
     <button className="ghost inline-flex shrink-0 items-center gap-1.5 !rounded-full text-sm" onClick={()=>{setPubMode("Preview");showToast("Viewing your profile as a visitor.");}}>
      <Icon n="share" size={15}/>View</button>
    </div>
    <div className="relative overflow-hidden rounded-2xl border" style={{borderColor:"var(--border)",height:92,
      ...(me.bannerUrl?{backgroundImage:`url(${me.bannerUrl})`,backgroundSize:"cover",backgroundPosition:"center"}
       :{background:`linear-gradient(110deg,hsl(${Number(data.prefs.bannerHue||212)} 65% 34%),hsl(${(Number(data.prefs.bannerHue||212)+70)%360} 70% 16%))`})}}
     role="img" aria-label={me.bannerUrl?`${dname(me)} profile banner`:"Default profile banner"}>
     {!me.bannerUrl&&<span className="absolute rounded-full opacity-30" style={{width:220,height:220,right:-60,top:-110,background:"radial-gradient(circle,var(--accent-soft),transparent 70%)"}}/>}
    </div>
    {editing&&<div>
     <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="ghost inline-flex items-center gap-1.5 !rounded-full text-sm" disabled={bannerBusy}
       onClick={()=>{setBannerError("");bannerFileRef.current?.click();}}>
       <Icon n="cloud" size={14}/>{bannerBusy?"Uploading…":me.bannerUrl?"Change banner":"Upload banner"}</button>
      {me.bannerUrl&&<button type="button" className="ghost inline-flex items-center gap-1.5 !rounded-full text-sm text-red-300" disabled={bannerBusy}
       onClick={()=>void removeBanner()}><Icon n="trash" size={14}/>Remove banner</button>}
     </div>
     {bannerError&&!bannerCrop&&<p className="mt-2 text-sm text-red-300" role="alert">{bannerError}</p>}
    </div>}
    <div className="flex items-center gap-3.5">
     <span className="relative shrink-0"><Avatar u={me} size={60}/>
      {editing&&<button className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border" aria-label="Edit avatar"
       style={{background:"var(--input)",borderColor:"var(--border-strong)"}} onClick={()=>go({name:"profile",section:"Settings"})}><Icon n="pencil" size={12}/></button>}</span>
     <div className="min-w-0">
      <div className="flex items-center gap-2"><h2 className="truncate text-xl font-bold">{dname(me)}</h2>
       <span style={{color:"var(--dim)"}}><Icon n="eye" size={16}/></span></div>
      <p className="text-[13px]" style={{color:"var(--dim)"}}>@{me.username}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">{badgeChips()}
       {editing&&<button className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
        style={{borderColor:"var(--border-strong)",color:"var(--text-soft)"}} onClick={()=>go({name:"profile",section:"Badges"})}><Icon n="trophy" size={11}/>All badges</button>}</div>
     </div></div>
    <p className="text-sm" style={{color:"var(--dim)"}}><b className="text-white">0</b> followers&nbsp;&nbsp;<b className="text-white">0</b> following</p>
    {!editing&&equippedBadges.length>0&&<div className="flex flex-wrap gap-1.5" aria-label="Showcased badges">
     {equippedBadges.map((name:string)=>(
      <span key={name} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold"
       style={{background:"color-mix(in srgb,var(--accent) 18%,transparent)",color:"var(--accent-soft)"}}>
       <Icon n="trophy" size={11}/>{name}</span>))}
    </div>}
    {editing&&<section className="panel p-4" aria-label="Showcased badges">
     <h3 className="text-[15px] font-bold">Showcased badges</h3>
     <p className="mt-0.5 text-sm" style={{color:"var(--dim)"}}>
      Pick the badges visitors see first. {premium?"Premium slots included.":"Free accounts can show 2."}</p>
     {earnedBadges.length?<div className="mt-2 divide-y" style={{borderColor:"var(--border-soft)"}}>
      {earnedBadges.map(([name,desc])=>(
       <div key={name} className="flex items-center justify-between gap-3 py-2.5">
        <span className="min-w-0"><b className="block truncate text-sm">{name}</b>
         <span className="block truncate text-xs" style={{color:"var(--dim)"}}>{desc}</span></span>
        {switchBtn(equippedBadges.includes(name),`Show ${name} on profile`,()=>toggleShowcase(name))}
       </div>))}
     </div>
     :<p className="mt-2 text-sm" style={{color:"var(--dim)"}}>No badges yet — read, bookmark, and join in first.</p>}
     <button className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-sky-300 hover:underline"
      onClick={()=>go({name:"profile",section:"Badges"})}>All badges <Icon n="chev" size={14}/></button>
    </section>}
    {(()=>{const links=(userById(me.id)?.links||{}) as Record<string,string>;
     const entries=LINK_PROVIDERS.filter(([key])=>links[key]);
     return entries.length?<div className="flex flex-wrap gap-1.5">
      {entries.map(([key,label])=>{const url=linkUrl(key,links[key]!);return url
       ?<a key={key} className="chip inline-flex items-center gap-1.5 hover:border-sky-400" href={url} target="_blank" rel="noreferrer"><ProviderLogo provider={key} size={16}/>{label}: {links[key]}</a>
       :<span key={key} className="chip inline-flex items-center gap-1.5"><ProviderLogo provider={key} size={16}/>{label}: {links[key]}</span>;})}
     </div>:null;})()}
    {(social.discord||social.twitter||social.website)&&<div className="flex flex-wrap gap-1.5">
     {social.discord&&<span className="chip inline-flex items-center gap-1.5"><ProviderLogo provider="discord" size={16}/>{social.discord}</span>}
     {social.twitter&&<span className="chip">@{String(social.twitter).replace(/^@/,"")}</span>}
     {social.website&&<span className="chip inline-flex items-center gap-1.5"><ProviderLogo provider="website" size={16}/>{social.website}</span>}
    </div>}
    {editing&&<div>
     <button className="ghost inline-flex items-center gap-1.5 !rounded-full text-sm" aria-expanded={socialOpen}
      onClick={()=>{setSocialForm({discord:social.discord||"",twitter:social.twitter||"",website:social.website||""});setSocialOpen(!socialOpen);}}>
      <Icon n="pencil" size={14}/>Edit social media</button>
     {socialOpen&&<form className="panel mt-3 space-y-2.5 p-4" onSubmit={e=>{e.preventDefault();
       act("pref",{key:"socialLinks",value:JSON.stringify(socialForm)});setSocialOpen(false);}}>
      <label className="block text-xs font-semibold uppercase tracking-wide" style={{color:"var(--dim)"}}>Discord
       <input className="inp mt-1 normal-case tracking-normal" aria-label="Discord handle" placeholder="username" value={socialForm.discord}
        onChange={e=>setSocialForm({...socialForm,discord:e.target.value})}/></label>
      <label className="block text-xs font-semibold uppercase tracking-wide" style={{color:"var(--dim)"}}>Twitter / X
       <input className="inp mt-1 normal-case tracking-normal" aria-label="Twitter handle" placeholder="@handle" value={socialForm.twitter}
        onChange={e=>setSocialForm({...socialForm,twitter:e.target.value})}/></label>
      <label className="block text-xs font-semibold uppercase tracking-wide" style={{color:"var(--dim)"}}>Website
       <input className="inp mt-1 normal-case tracking-normal" aria-label="Website" placeholder="example.com" value={socialForm.website}
        onChange={e=>setSocialForm({...socialForm,website:e.target.value})}/></label>
      <button className="btn">Save social media</button></form>}
    </div>}
    <div>
     <p className="text-sm leading-relaxed" style={{color:me.bio?"var(--text-soft)":"var(--dim)"}}>{me.bio||"Write a short bio for people visiting your profile."}</p>
     {editing&&<button className="ghost mt-2.5 inline-flex items-center gap-1.5 !rounded-full text-sm" aria-expanded={bioOpen}
       onClick={()=>setBioOpen(!bioOpen)}><Icon n="pencil" size={14}/>{me.bio?"Edit bio":"Create bio"}</button>}
     {editing&&bioOpen&&<form className="panel mt-3 p-4" onSubmit={e=>{e.preventDefault();act("profile",profileForm);setBioOpen(false);}}>
      <label className="block text-sm font-medium">Profile name
       <input className="inp mt-1" aria-label="Profile name" maxLength={40} value={profileForm.profileName}
        onChange={e=>setProfileForm({...profileForm,profileName:e.target.value})}
        placeholder={me.username}/></label>
      <p className="mt-1 text-xs" style={{color:"var(--dim)"}}>Shown instead of your username everywhere. Blank resets it to @{me.username}.</p>
      <label className="mt-3 block text-sm font-medium">Bio
       <textarea className="inp mt-1" rows={3} aria-label="Bio" value={profileForm.bio}
        onChange={e=>setProfileForm({...profileForm,bio:e.target.value})} placeholder="Tell other readers about your taste…"/></label>
      <button className="btn mt-3">Save profile</button></form>}
    </div>
    <div className="flex overflow-x-auto rounded-full p-1 no-scrollbar" style={{background:"var(--input)"}} role="tablist" aria-label="Public profile tabs">
     {[["Overview","user"],["Wall","msg"],["Posts","list"],["Badges","trophy"]].map(([t="",icon=""])=>(
      <button key={t} role="tab" aria-selected={pubTab===t} className="flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium"
       style={pubTab===t?{background:"var(--raised)",color:"var(--on-raised)"}:{color:"var(--dim)"}} onClick={()=>setPubTab(t)}>
       <Icon n={icon} size={15}/>{t}</button>))}
    </div>
    {pubTab==="Overview"&&<div className="space-y-6">
     {eyeRow("Statistics","pubShowStats",statKpi())}
     {eyeRow("Series types","pubShowTypes",donut())}
     {(!editing&&!prefBool("pubShowGenres",true))?null:genreBar(editing)}
     {eyeRow("Your bookmarks","pubShowBookmarks",
       myBookmarks.length?rail(myBookmarks.map((b:D)=>b.s)):<p className="text-sm" style={{color:"var(--dim)"}}>No bookmarks yet.</p>)}
    </div>}
    {pubTab==="Wall"&&<div className="space-y-3">
     <form className="panel p-3" onSubmit={e=>{e.preventDefault();if(commentBody.trim()){act("post",{channel:"wall:"+me.username,body:commentBody.trim()});setCommentBody("");}}}>
      <label className="sr-only" htmlFor="wall-body">Write on your wall</label>
      <textarea id="wall-body" className="inp" rows={2} placeholder="Write something on your wall…" value={commentBody} onChange={e=>setCommentBody(e.target.value)}/>
      <div className="mt-2 text-right"><button className="btn" disabled={!commentBody.trim()}>Post to wall</button></div></form>
     {wallPosts.length?wallPosts.map((p:D)=>{const u=userById(p.userId);return(
      <article key={p.id} className="panel p-4"><div className="flex items-center gap-2">{userAvatarLink(u,32)}
       <span>{userLink(u,{className:"text-sm font-bold"})}
       <span className="block text-xs" style={{color:"var(--dim)"}}>{ago(p.createdAt)} · ♥ {p.likes}</span></span></div>
       <p data-no-i18n className="mt-2 whitespace-pre-wrap text-sm">{richText(p.body)}</p></article>);})
      :emptyCard("msg","Your wall is quiet","Posts visitors leave here will collect on your wall.")}
    </div>}
    {pubTab==="Posts"&&(myPosts.length?<div className="space-y-3">{myPosts.map((p:D)=>(
      <article key={p.id} className="panel p-4"><span className="text-xs" style={{color:"var(--dim)"}}>#{p.channel} · {ago(p.createdAt)} · ♥ {p.likes}</span>
       <p data-no-i18n className="mt-1 whitespace-pre-wrap text-sm">{richText(p.body)}</p></article>))}</div>
     :emptyCard("msg","No posts yet","Posts and reviews you write in the forums will collect here."))}
    {pubTab==="Badges"&&(earnedBadges.length?<div className="grid gap-3 sm:grid-cols-2">{earnedBadges.map(([name,desc])=>(
      <div key={name} className="panel flex items-center gap-3 p-4">
       <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white" style={{background:"linear-gradient(135deg,var(--accent),var(--accent2))"}}><Icon n="trophy" size={20}/></span>
       <span><b className="text-sm">{name}</b><span className="block text-xs" style={{color:"var(--dim)"}}>{desc}</span></span></div>))}</div>
     :emptyCard("trophy","No badges yet","Read, bookmark, and join in — your first badge won't take long.","See all badges",()=>go({name:"profile",section:"Badges"})))}
   </div>;
  }
  else if(section==="Settings"){
   const fieldLabel="block text-[11px] font-semibold uppercase tracking-wider";
   content=<div className="space-y-4">
    {langPanel}
    <div className="panel p-4">
     <h3 className="text-[15px] font-bold">Avatar</h3>
     <p className="mt-0.5 text-sm" style={{color:"var(--dim)"}}>Tap below to upload your avatar</p>
     <div className="mt-4 flex flex-wrap items-center gap-4">
      {me.avatarUrl
       ?<Avatar u={me} size={72}/>
       :<span className="inline-flex shrink-0 items-center justify-center rounded-full border" style={{width:72,height:72,background:"var(--input)",borderColor:"var(--border-strong)",color:"var(--dim)"}} role="img" aria-label="No avatar uploaded yet"><Icon n="user" size={34}/></span>}
      <div className="flex flex-wrap items-center gap-2">
       <button type="button" className="ghost inline-flex items-center gap-2" disabled={avatarBusy}
        onClick={()=>avatarFileRef.current?.click()}><Icon n="cloud" size={18}/>{avatarBusy?"Uploading…":"Choose an image"}</button>
       <input ref={avatarFileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden"
        aria-label="Choose an avatar image"
        onChange={e=>{const f=e.target.files?.[0];e.target.value="";void onAvatarFile(f);}}/>
       {me.avatarUrl&&<button type="button" className="ghost inline-flex items-center gap-2 text-red-300" disabled={avatarBusy}
        onClick={()=>void removeAvatar()}><Icon n="trash" size={16}/>Remove</button>}
      </div>
     </div>
     <p className="mt-3 text-xs leading-relaxed" style={{color:"var(--dim)"}}>JPG, PNG, WebP, or GIF up to 10 MB. You will crop it square before it saves; animated GIFs up to 2 MB keep their animation. Your avatar shows in the header, on your profile, and next to your comments.</p>
     {avatarError&&!avatarCrop&&<p className="mt-2 text-sm text-red-300" role="alert">{avatarError}</p>}
     {avatarCrop&&<div className="fixed inset-0 z-[80] flex items-end justify-center p-4 sm:items-center" style={{background:"rgba(0,0,0,.72)"}}
       role="dialog" aria-modal="true" aria-label="Crop your avatar">
      <div className="panel w-full max-w-sm p-5">
       <h3 className="text-base font-bold">Crop your avatar</h3>
       <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>Drag to position, then zoom. This is how it'll look everywhere.</p>
       <div className="relative mx-auto mt-4 overflow-hidden rounded-full touch-none"
        style={{width:AVATAR_BOX,height:AVATAR_BOX,background:"#111",cursor:cropDrag.current?"grabbing":"grab"}}
        onPointerDown={e=>{cropDrag.current={id:e.pointerId,sx:e.clientX,sy:e.clientY,px:cropPos.x,py:cropPos.y};(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);}}
        onPointerMove={e=>{const d=cropDrag.current;if(!d||d.id!==e.pointerId)return;
         setCropPos(clampCrop(avatarCrop,cropZoom,{x:d.px+(e.clientX-d.sx),y:d.py+(e.clientY-d.sy)}));}}
        onPointerUp={()=>{cropDrag.current=null;}} onPointerCancel={()=>{cropDrag.current=null;}}>
        <img src={avatarCrop.url} alt="Avatar preview" draggable={false}
         className="absolute max-w-none select-none"
         style={{left:cropPos.x,top:cropPos.y,width:avatarCrop.w*cropScale(avatarCrop,cropZoom),height:avatarCrop.h*cropScale(avatarCrop,cropZoom)}}/>
       </div>
       <label className="mt-4 block text-sm" style={{color:"var(--dim)"}}>Zoom
        <Slider min={1} max={3} step={0.01} className="mt-1 w-full" aria-label="Avatar zoom" value={cropZoom}
         onChange={e=>{const z=Number(e.target.value);setCropZoom(z);setCropPos(p=>clampCrop(avatarCrop,z,p));}}/></label>
       {avatarError&&<p className="mt-2 text-sm text-red-300" role="alert">{avatarError}</p>}
       <div className="mt-4 flex gap-2">
        <button type="button" className="ghost flex-1" disabled={avatarBusy} onClick={closeAvatarCrop}>Cancel</button>
        <button type="button" className="btn flex-1" disabled={avatarBusy} onClick={()=>void saveAvatarCrop()}>{avatarBusy?"Uploading…":"Save avatar"}</button>
       </div>
      </div>
     </div>}
    </div>
    <div className="panel p-4">
     <h3 className="text-[15px] font-bold">Profile banner</h3>
     <p className="mt-0.5 text-sm" style={{color:"var(--dim)"}}>Tap below to upload your profile banner</p>
     <div className="relative mt-4 overflow-hidden rounded-xl border" style={{borderColor:"var(--border)",height:84,
       ...(me.bannerUrl?{backgroundImage:`url(${me.bannerUrl})`,backgroundSize:"cover",backgroundPosition:"center"}
        :{background:`linear-gradient(110deg,hsl(${Number(data.prefs.bannerHue||212)} 65% 34%),hsl(${(Number(data.prefs.bannerHue||212)+70)%360} 70% 16%))`})}}
      role="img" aria-label={me.bannerUrl?"Your profile banner":"No profile banner uploaded yet"}>
      {!me.bannerUrl&&<span className="absolute inset-0 flex items-center justify-center gap-1.5 text-sm font-medium text-white/85"><Icon n="image" size={16}/>Default banner</span>}
     </div>
     <div className="mt-3 flex flex-wrap items-center gap-2">
      <button type="button" className="ghost inline-flex items-center gap-2" disabled={bannerBusy}
       onClick={()=>{setBannerError("");bannerFileRef.current?.click();}}><Icon n="cloud" size={18}/>{bannerBusy?"Uploading…":"Choose an image"}</button>
      {me.bannerUrl&&<button type="button" className="ghost inline-flex items-center gap-2 text-red-300" disabled={bannerBusy}
       onClick={()=>void removeBanner()}><Icon n="trash" size={16}/>Remove</button>}
     </div>
     <p className="mt-3 text-xs leading-relaxed" style={{color:"var(--dim)"}}>JPG, PNG, WebP, or GIF up to 10 MB. You will crop it to a wide banner before it saves; animated GIFs up to 2 MB keep their animation. Your banner shows at the top of your public profile.</p>
     {bannerError&&!bannerCrop&&<p className="mt-2 text-sm text-red-300" role="alert">{bannerError}</p>}
    </div>
    <form className="panel p-4" onSubmit={e=>{e.preventDefault();act("profile",profileForm);}}>
     <h3 className="text-[15px] font-bold">Profile name</h3>
     <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>The name other readers see in comments, groups, chat, and on your profile. Your @{me.username} handle stays your sign-in name. Leave blank to use your username.</p>
     <label className={fieldLabel+" mt-3"} style={{color:"var(--dim)"}}>Profile name
      <input className="inp mt-1 normal-case tracking-normal" aria-label="Profile name" maxLength={40}
       placeholder={me.username} value={profileForm.profileName}
       onChange={e=>setProfileForm({...profileForm,profileName:e.target.value})}/></label>
     <button className="btn mt-3.5">Save profile name</button></form>
    <form className="panel p-4" onSubmit={e=>{e.preventDefault();act("changeEmail",{email:setForm.email??me.email,password:setForm.emailPw});}}>
     <h3 className="text-[15px] font-bold">Change email</h3>
     <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>Enter your password to change your email. You can only change it once every 24 hours, and we'll send a verification link to the new address.</p>
     <label className={fieldLabel+" mt-3"} style={{color:"var(--dim)"}}>Email
      <input className="inp mt-1 normal-case tracking-normal" type="email" aria-label="Email" value={setForm.email??me.email}
       onChange={e=>setSetForm({...setForm,email:e.target.value})} required/></label>
     <label className={fieldLabel+" mt-3"} style={{color:"var(--dim)"}}>Password
      <input className="inp mt-1 normal-case tracking-normal" type="password" aria-label="Password for email change" value={setForm.emailPw}
       onChange={e=>setSetForm({...setForm,emailPw:e.target.value})} required/></label>
     <button className="btn mt-3.5">Update</button></form>
    <form className="panel p-4" onSubmit={e=>{e.preventDefault();act("changeUsername",{username:setForm.username??me.username,password:setForm.userPw});}}>
     <h3 className="text-[15px] font-bold">Change username</h3>
     <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>Enter your password to change your username. You can only change it once every 24 hours.</p>
     <label className={fieldLabel+" mt-3"} style={{color:"var(--dim)"}}>Username
      <input className="inp mt-1 normal-case tracking-normal" aria-label="Username" value={setForm.username??me.username}
       onChange={e=>setSetForm({...setForm,username:e.target.value})} required minLength={3} maxLength={30}/></label>
     <label className={fieldLabel+" mt-3"} style={{color:"var(--dim)"}}>Password
      <input className="inp mt-1 normal-case tracking-normal" type="password" aria-label="Password for username change" value={setForm.userPw}
       onChange={e=>setSetForm({...setForm,userPw:e.target.value})} required/></label>
     <button className="btn mt-3.5">Update</button></form>
    <form className="panel p-4" onSubmit={e=>{e.preventDefault();
      if(setForm.newPw!==setForm.confirmPw){showToast("Those new passwords don't match.");return;}
      act("changePassword",{oldPassword:setForm.oldPw,newPassword:setForm.newPw,confirmPassword:setForm.confirmPw});}}>
     <h3 className="text-[15px] font-bold">Change password</h3>
     <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>Changing your password signs you out everywhere else. This session stays signed in.</p>
     <label className={fieldLabel+" mt-3"} style={{color:"var(--dim)"}}>Old password
      <input className="inp mt-1 normal-case tracking-normal" type="password" aria-label="Old password" placeholder="Old password" value={setForm.oldPw}
       onChange={e=>setSetForm({...setForm,oldPw:e.target.value})} required/></label>
     <label className={fieldLabel+" mt-3"} style={{color:"var(--dim)"}}>New password
      <input className="inp mt-1 normal-case tracking-normal" type="password" aria-label="New password" placeholder="New password" value={setForm.newPw}
       onChange={e=>setSetForm({...setForm,newPw:e.target.value})} required minLength={8}/></label>
     <div className="mt-3"><PasswordMeter password={setForm.newPw}/></div>
     <label className={fieldLabel+" mt-1"} style={{color:"var(--dim)"}}>Confirm new password
      <input className="inp mt-1 normal-case tracking-normal" type="password" aria-label="Confirm new password" placeholder="Confirm new password" value={setForm.confirmPw}
       aria-invalid={!!setForm.confirmPw&&setForm.confirmPw!==setForm.newPw}
       onChange={e=>setSetForm({...setForm,confirmPw:e.target.value})} required minLength={8}/></label>
     {setForm.confirmPw&&setForm.confirmPw!==setForm.newPw
      ?<p className="mt-1.5 text-sm text-red-300" role="alert">Those passwords don't match.</p>
      :setForm.confirmPw?<p className="mt-1.5 text-sm text-emerald-300">Passwords match.</p>:null}
     <button className="btn mt-3.5" disabled={!passwordStrong(setForm.newPw)||setForm.confirmPw!==setForm.newPw}>Change password</button></form>
    <div className="panel p-4">
     <h3 className="text-[15px] font-bold">Two-factor authentication (TOTP)</h3>
     {me.totpEnabled
      ?<><p className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-emerald-300"><Icon n="check" size={15}/>Two-factor authentication is on. You'll be asked for your authenticator code when you sign in.</p>
        <form className="mt-3 grid gap-2.5 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();
          act("totpDisable",totpDisableForm);setTotpDisableForm({password:"",code:""});}}>
         <label className="block text-sm">Password
          <input className="inp mt-1" type="password" aria-label="Password to turn off 2FA" value={totpDisableForm.password}
           onChange={e=>setTotpDisableForm({...totpDisableForm,password:e.target.value})} required/></label>
         <label className="block text-sm">Authenticator code
          <input className="inp mt-1 font-mono tracking-[0.3em]" inputMode="numeric" maxLength={6} aria-label="Authenticator code to turn off 2FA" value={totpDisableForm.code}
           onChange={e=>setTotpDisableForm({...totpDisableForm,code:e.target.value.replace(/\D/g,"")})} required/></label>
         <div><button className="ghost text-sm text-red-300">Turn off 2FA</button></div>
        </form></>
      :totpSetup
       ?<div className="mt-3">
         <p className="text-sm leading-relaxed" style={{color:"var(--dim)"}}>Scan this QR code with Google Authenticator, Authy, or any TOTP app — or type the secret in by hand. Then enter a code to confirm.</p>
         <div className="mt-3 flex flex-wrap items-start gap-4">
          <Suspense fallback={<div className="spinner" aria-label="Loading QR code"/>}><QrCode text={totpSetup.uri}/></Suspense>
          <div className="min-w-0 flex-1">
           <div className="text-xs font-bold uppercase tracking-wider" style={{color:"var(--dim)"}}>Secret key</div>
           <code className="mt-1 block break-all rounded-lg bg-black/30 p-2.5 font-mono text-sm">{totpSetup.secret}</code>
           <button className="ghost mt-2 text-sm" onClick={()=>{navigator.clipboard?.writeText(totpSetup.secret);showToast("Secret copied.");}}>Copy secret</button>
           <form className="mt-4 flex gap-2" onSubmit={async e=>{e.preventDefault();
             try{const r=await api.act({token,kind:"totpEnable",payload:JSON.stringify({code:totpCode})});
              showToast(r.message);if(r.ok){setTotpSetup(null);setTotpCode("");qc.invalidateQueries({queryKey:["suica"]});}}
             catch(err){showToast(String(err));}}}>
            <input className="inp flex-1 font-mono tracking-[0.35em]" inputMode="numeric" maxLength={6} placeholder="6-digit code"
             aria-label="Authenticator confirmation code" value={totpCode} onChange={e=>setTotpCode(e.target.value.replace(/\D/g,""))} required/>
            <button className="btn shrink-0" disabled={totpCode.length<6}>Confirm & turn on</button>
           </form>
           <button className="mt-2 text-sm" style={{color:"var(--dim)"}} onClick={()=>setTotpSetup(null)}>Cancel setup</button>
          </div></div>
        </div>
       :<><p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>Add a second step at sign-in with an authenticator app (TOTP). The QR code is generated on your device; the secret never leaves {siteName}.</p>
         <button className="btn mt-3" onClick={async()=>{
          try{const r=await api.act({token,kind:"totpSetup",payload:"{}"});
           if(r.ok&&r.data)setTotpSetup(JSON.parse(r.data));else showToast(r.message);}
          catch(err){showToast(String(err));}}}>Set up 2FA</button></>}
    </div>
    <div className="panel p-4">
     <h3 className="text-[15px] font-bold">Passkeys</h3>
     <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
      Passkeys need a top-level secure origin whose domain matches the relying-party ID. {siteName} currently runs inside a hosted frame, so browsers block passkey creation here — that is a platform limit, not a missing button. Use 2FA above meanwhile; passkeys can be enabled when {siteName} runs on its own domain.</p>
     <button className="ghost mt-3 inline-flex items-center gap-1.5 text-sm" onClick={async()=>{
       const PKC=(window as D).PublicKeyCredential;
       if(!PKC){setPasskeyStatus("This browser does not expose WebAuthn/passkeys at all.");return;}
       try{const available=await PKC.isUserVerifyingPlatformAuthenticatorAvailable?.();
        setPasskeyStatus(available
         ?"This device has a platform authenticator, but passkey registration is still blocked inside this hosted frame. It will work on a self-hosted domain."
         :"No platform authenticator (fingerprint/face/PIN) was detected on this device, and registration is blocked inside this hosted frame anyway.");}
       catch{setPasskeyStatus("Passkey support could not be checked in this frame — registration is blocked here regardless.");}}}>
      <Icon n="key" size={15}/>Check this device</button>
     {passkeyStatus&&<p className="mt-2.5 text-sm" style={{color:"var(--dim)"}} role="status">{passkeyStatus}</p>}
    </div>
    <div className="panel p-4">
     <h3 className="text-[15px] font-bold">Integrations</h3>
     <div className="mt-2.5 flex flex-wrap gap-1.5" aria-hidden="true">{LINK_PROVIDERS.slice(0,6).map(([key])=><ProviderLogo key={key} provider={key} size={24}/>)}</div>
     <button className="ghost mt-3 flex w-full items-center justify-center gap-1 text-sm" onClick={()=>go({name:"profile",section:"Integrations"})}>
      Manage integrations <Icon n="chev" size={14}/></button>
    </div>
    <div className="panel p-4">
     <h3 className="text-[15px] font-bold">Theme</h3>
     <p className="mt-0.5 text-sm" style={{color:"var(--dim)"}}>Recolors Suica instantly and saves to your account.</p>
     <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Theme">
      {THEMES.map(themeCard)}
     </div>
    </div>
    <div className="panel p-4">
     <h3 className="text-[15px] font-bold">Location</h3>
     <label className={fieldLabel+" mt-3"} style={{color:"var(--dim)"}}>Country
      <Select className="inp mt-1 normal-case tracking-normal" aria-label="Country" value={data.prefs.country||"None"}
       onChange={e=>act("pref",{key:"country",value:e.target.value})}>
       {["None","Indonesia","Malaysia","Singapore","Philippines","Thailand","Vietnam","Japan","United States","Other"].map(c=><option key={c}>{c}</option>)}
      </Select></label>
     <label className={fieldLabel+" mt-3"} style={{color:"var(--dim)"}}>Timezone
      <Select className="inp mt-1 normal-case tracking-normal" aria-label="Timezone" value={data.prefs.timezone||"Asia/Jakarta"}
       onChange={e=>act("pref",{key:"timezone",value:e.target.value})}>
       {["Asia/Jakarta","Asia/Makassar","Asia/Jayapura","Asia/Singapore","Asia/Tokyo","UTC","Europe/London","America/New_York"].map(c=><option key={c}>{c}</option>)}
      </Select></label>
    </div>
    <div className="panel p-4">
     <h3 className="text-[15px] font-bold">Speed test</h3>
     <button className="ghost mt-3 flex w-full items-center justify-center gap-1 text-sm" disabled={speedRunning}
      onClick={async()=>{setSpeedRunning(true);setSpeedResult("");
       const t0=performance.now();
       try{const r=await api.bootstrap({token});const ms=Math.max(1,Math.round(performance.now()-t0));
        const kb=Math.round(new Blob([r.data]).size/1024);
        setSpeedResult(`Library loaded in ${ms} ms (${kb} KB) — ${ms<400?"fast":ms<1200?"okay":"slow"} connection.`);}
       catch{setSpeedResult("Speed test failed. Check your connection and try again.");}
       setSpeedRunning(false);}}>
      {speedRunning?"Running…":"Run speed test"} <Icon n="chev" size={14}/></button>
     {speedResult&&<p className="mt-2.5 text-sm" style={{color:"var(--dim)"}} role="status">{speedResult}</p>}
    </div>
    <div className="panel p-4">
     <h3 className="text-[15px] font-bold">Delete account</h3>
     <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>Bookmarks, reading history, lists, notifications, and preferences are deleted for good and can't be restored. Comments, posts, and messages stay, under Deleted user.</p>
     {!setForm.deleteOpen
      ?<button className="mt-3 inline-flex items-center gap-1.5 rounded-[10px] border px-4 py-2 text-sm font-semibold transition-transform active:scale-95"
        style={{background:"rgba(185,28,28,.16)",borderColor:"rgba(248,113,113,.35)",color:"var(--danger-soft)"}}
        onClick={()=>setSetForm({...setForm,deleteOpen:true})}><Icon n="trash" size={15}/>Delete account</button>
      :<form className="mt-3" onSubmit={async e=>{e.preventDefault();
         try{const r=await api.act({token,kind:"deleteAccount",payload:JSON.stringify({password:setForm.deletePw})});
          showToast(r.message);if(r.ok)signOut();}
         catch(err){showToast(String(err));}}}>
        <label className={fieldLabel} style={{color:"var(--dim)"}}>Password
         <input className="inp mt-1 normal-case tracking-normal" type="password" aria-label="Password to delete account" value={setForm.deletePw}
          onChange={e=>setSetForm({...setForm,deletePw:e.target.value})} required/></label>
        <div className="mt-3 flex gap-2">
         <button className="inline-flex items-center gap-1.5 rounded-[10px] border px-4 py-2 text-sm font-semibold"
          style={{background:"rgba(185,28,28,.25)",borderColor:"rgba(248,113,113,.5)",color:"#fecaca"}}><Icon n="trash" size={15}/>Delete forever</button>
         <button type="button" className="ghost text-sm" onClick={()=>setSetForm({...setForm,deleteOpen:false,deletePw:""})}>Cancel</button>
        </div></form>}
    </div>
   </div>;
  }
  else if(section==="Integrations"){
   const myLinks=(userById(me.id)?.links||{}) as Record<string,string>;
   const form=linksForm||myLinks;
   content=<div className="space-y-4">
    <div className="panel p-4">
     <h3 className="flex items-center gap-2 text-[15px] font-bold"><span className="text-sky-300"><Icon n="link" size={17}/></span>Linked accounts</h3>
     <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
      Add your usernames on other services. They are saved to your account and shown on your public profile with links out.
      This is a manual link — {siteName} does not sign in to those services (OAuth needs each provider's app registration and a public domain), so nothing is synced automatically.</p>
     <div className="mt-4 grid gap-3 sm:grid-cols-2">
      {LINK_PROVIDERS.map(([key,label])=>(
       <div key={key} className="rounded-xl border p-3.5" style={{borderColor:"var(--border)",background:"var(--surface-alt)"}}>
        <h4 className="flex items-center gap-2.5 text-[15px] font-bold">
         <ProviderLogo provider={key} size={28}/>{label}
         {myLinks[key]&&<span className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-emerald-300"><Icon n="check" size={13}/>linked</span>}</h4>
        <label className="mt-3 block text-sm">
         <span className="sr-only">{label} username</span>
         <input className="inp" aria-label={label+" username"} placeholder={key==="website"?"https://yoursite.example":"username"}
          value={form[key]||""} onChange={e=>setLinksForm({...form,[key]:e.target.value})}/>
        </label>
        <div className="mt-2.5 flex gap-2">
         <button type="button" className="btn inline-flex flex-1 items-center justify-center gap-2 text-sm"
          aria-label={"Link "+label}
          onClick={()=>{act("integrationsSave",{links:{...myLinks,[key]:(form[key]||"").trim()}});setLinksForm(null);}}>
          <ProviderLogo provider={key} size={17}/>{myLinks[key]?"Update link":"Link "+label}</button>
         {myLinks[key]&&<button type="button" className="ghost text-sm" aria-label={"Unlink "+label}
          onClick={()=>{const next={...myLinks};delete next[key];act("integrationsSave",{links:next});setLinksForm(null);}}>Unlink</button>}
        </div>
       </div>))}
     </div>
    </div>
    {Object.keys(myLinks).length>0&&<div className="panel p-4">
     <h3 className="mb-2.5 text-[15px] font-bold">On your public profile</h3>
     <div className="flex flex-wrap gap-1.5">
      {LINK_PROVIDERS.filter(([key])=>myLinks[key]).map(([key,label])=>{const url=linkUrl(key,myLinks[key]!);return url
       ?<a key={key} className="chip inline-flex items-center gap-1.5 hover:border-sky-400" href={url} target="_blank" rel="noreferrer">
         <ProviderLogo provider={key} size={16}/>{label}: {myLinks[key]}</a>
       :<span key={key} className="chip inline-flex items-center gap-1.5"><ProviderLogo provider={key} size={16}/>{label}: {myLinks[key]}</span>;})}
     </div>
    </div>}
   </div>;
  }
  else if(section==="Developers"){
   hideMobileTitle=true;
   const resources:[string,string][]=[
    ["series","List approved, non-adult series (id, title, type, status, genres, tags, rating, views…)."],
    ["search","Search series by title, author, genre, or tag. Pass query."],
    ["seriesDetail","One series plus its chapter list. Pass id."],
    ["genres","Genre names with series counts."],
    ["stats","Site name, series/chapter counts, total views."]];
   const createKey=async()=>{
    if(!site.publicApiKeysEnabled){showToast("Public API keys are off for now.");return;}
    try{const r=await api.act({token,kind:"apiKeyCreate",payload:"{}"});
     showToast(r.message);
     if(r.ok&&r.data){setApiKeyShown(r.data);setApiTest({...apiTest,key:r.data});qc.invalidateQueries({queryKey:["suica"]});}}
    catch(err){showToast(String(err));}};
   content=<div className="space-y-5">
    <div className="flex w-fit gap-1 rounded-[10px] p-1" style={{background:"var(--input)"}} role="tablist" aria-label="Developer sections">
     {[["Applications","code"],["Docs","book"]].map(([t2="",icon=""])=>(
      <button key={t2} role="tab" aria-selected={devTab===t2} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium"
       style={devTab===t2?{background:"var(--raised)",color:"var(--on-raised)"}:{color:"var(--dim)"}} onClick={()=>setDevTab(t2)}>
       <Icon n={icon} size={15}/>{t2}</button>))}
    </div>
    {devTab==="Applications"&&<div className="space-y-4">
     {!site.publicApiKeysEnabled&&<div className="flex items-center gap-2.5 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3.5 text-sm text-amber-200">
      <Icon n="lock" size={16}/>Public API keys are off for now. Existing keys stop working until they are turned back on; you can still revoke yours below.</div>}
     {!verified&&<div>
      <button className="btn" onClick={()=>act("verifySend",{})}>Verify your email</button>
      <p className="mt-2.5 max-w-md text-sm leading-relaxed" style={{color:"var(--dim)"}}>API keys are tied to a verified email ({me.email}). We will email a 6-digit code (valid 10 minutes){site.emailConfigured?"":" once an admin connects Brevo in Admin → Email — codes are never shown in notifications"}.</p>
      <form className="mt-3 flex max-w-md gap-2" onSubmit={e=>{e.preventDefault();if(verifyCode.trim())act("verifyCheck",{code:verifyCode.trim()});}}>
       <input className="inp flex-1 font-mono tracking-[0.3em]" inputMode="numeric" maxLength={6} placeholder="6-digit code" aria-label="Verification code"
        value={verifyCode} onChange={e=>setVerifyCode(e.target.value)}/>
       <button className="ghost shrink-0" disabled={verifyCode.trim().length<6}>Verify</button></form>
     </div>}
     <div className="panel p-4">
      <h3 className="flex items-center gap-2 text-[15px] font-bold"><span className="text-sky-400"><Icon n="code" size={17}/></span>Read-only API key</h3>
      <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
       One key per account, read-only, stored hashed on the server and shown in full only once at creation.
       Adult and unapproved series are never returned. Keep it secret — anyone with the key can read the catalog as you.</p>
      {!verified?<p className="mt-3 flex items-center gap-2 text-sm" style={{color:"var(--dim)"}}><Icon n="lock" size={15}/>Verify your email above first to create an API key.</p>
       :apiKeyShown?<div className="mt-3">
         <p className="text-sm font-semibold text-emerald-300">Copy your key now — we won't show it again.</p>
         <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input className="inp flex-1 font-mono text-sm" readOnly aria-label="New API key" value={apiKeyShown}/>
          <button className="ghost shrink-0" onClick={()=>{navigator.clipboard?.writeText(apiKeyShown);showToast("API key copied.");}}>Copy</button>
          <button className="ghost shrink-0" onClick={()=>setApiKeyShown("")}>Done</button></div>
        </div>
       :me.apiKeyPrefix?<div className="mt-3">
         <div className="flex flex-wrap items-center gap-2">
          <code className="rounded-lg bg-black/30 px-3 py-2 font-mono text-sm">{me.apiKeyPrefix}</code>
          <button className="ghost text-sm" onClick={createKey}>Regenerate</button>
          <button className="ghost text-sm text-red-300" onClick={()=>askConfirm("Revoke API key?","Tools using this key will stop working immediately.",()=>act("apiKeyRevoke",{}))}>Revoke</button>
         </div>
         <p className="mt-2 text-xs" style={{color:"var(--faint)"}}>
          Created {me.apiKeyCreated?new Date(me.apiKeyCreated).toLocaleString():"—"}
          {me.apiKeyLastUsed?" · last used "+ago(me.apiKeyLastUsed):" · never used yet"}</p>
        </div>
       :<button className="btn mt-3" onClick={createKey}>Create API key</button>}
      {verified&&<p className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300"><Icon n="check" size={14}/>Email verified · {me.email}</p>}
     </div>
     <div className="panel p-4">
      <h3 className="text-[15px] font-bold">Try the API</h3>
      <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>Calls the real <code className="font-mono">publicApi</code> action with your key.</p>
      <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
       <input className="inp font-mono text-sm" aria-label="API key for test" placeholder="sk-suica-…" {...FIELDS.publicApi.apiKey} value={apiTest.key}
        onChange={e=>setApiTest({...apiTest,key:e.target.value})}/>
       <Select className="inp" aria-label="API resource" value={apiTest.resource} onChange={e=>setApiTest({...apiTest,resource:e.target.value})}>
        {resources.map(([r])=><option key={r} value={r}>{r}</option>)}</Select>
       {apiTest.resource==="search"&&<input className="inp" aria-label="Search query" placeholder="Search query" {...FIELDS.publicApi.query} value={apiTest.query}
        onChange={e=>setApiTest({...apiTest,query:e.target.value})}/>}
       {apiTest.resource==="seriesDetail"&&<input className="inp" type="number" aria-label="Series id" placeholder="Series id" value={apiTest.id}
        onChange={e=>setApiTest({...apiTest,id:e.target.value})}/>}
      </div>
      <button className="btn mt-3" disabled={apiTest.busy||!apiTest.key.trim()||!site.publicApiKeysEnabled} onClick={async()=>{
       setApiTest({...apiTest,busy:true,result:""});
       try{const r=await api.publicApi({apiKey:apiTest.key.trim(),resource:apiTest.resource,query:apiTest.query,id:Number(apiTest.id)||0});
        setApiTest(prev=>({...prev,busy:false,result:r.ok?JSON.stringify(JSON.parse(r.data),null,2).slice(0,4000):"Error: "+r.message}));}
       catch(err){setApiTest(prev=>({...prev,busy:false,result:"Error: "+String(err)}));}}}>
       {apiTest.busy?"Calling…":"Call API"}</button>
      {apiTest.result&&<pre className="mt-3 max-h-72 overflow-auto rounded-xl p-3 text-xs leading-relaxed" style={{background:"#111",color:"var(--dim)"}}>{apiTest.result}</pre>}
     </div>
    </div>}
    {devTab==="Docs"&&<div className="space-y-6">
     <section><h3 className="text-[15px] font-bold">How it works here</h3>
      <p className="mt-1 text-sm leading-relaxed" style={{color:"var(--dim)"}}>
       {siteName} runs as a hosted app, so there is no public HTTP endpoint to curl from outside yet.
       The API is the <code className="font-mono">publicApi</code> action, authenticated by your per-user key, and the tester above calls it for real.
       On a self-hosted deployment the same resources map to <code className="font-mono">GET /api/v1/…</code> with the key as a bearer token.</p>
      <pre className="mt-3 overflow-x-auto rounded-xl p-3 text-xs leading-relaxed" style={{background:"#111",color:"var(--dim)"}}>{`publicApi({
  apiKey: "sk-suica-…",
  resource: "search",   // series | search | seriesDetail | genres | stats
  query: "moon",        // for search
  id: 1                 // for seriesDetail
})`}</pre></section>
     <section><h3 className="text-[15px] font-bold">Resources (read-only)</h3>
      <div className="mt-1 divide-y" style={{borderColor:"var(--border-soft)"}}>
       {resources.map(([r,desc])=>(
        <div key={r} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5">
         <span className="rounded px-1.5 py-0.5 font-mono text-[11px] font-black text-white" style={{background:"var(--accent)"}}>READ</span>
         <code className="font-mono text-sm">{r}</code>
         <span className="w-full text-sm sm:w-auto sm:flex-1" style={{color:"var(--dim)"}}>{desc}</span></div>))}
      </div>
      <p className="mt-2 text-xs leading-relaxed" style={{color:"var(--faint)"}}>
       Responses are JSON. Adult and unapproved series are excluded everywhere. Revoking or regenerating a key invalidates the old one immediately.
       Write access and OAuth for third-party apps are not available in this hosted runtime.</p></section>
    </div>}
   </div>;
  }
  else if(section==="Account standing"){
   content=<div className="space-y-4">
    <div className="panel flex gap-3 p-4">
     <span className="mt-0.5 shrink-0 text-emerald-300"><Icon n="shield" size={20}/></span>
     <div>
      <h3 className="text-[15px] font-bold">Good standing</h3>
      <p className="mt-0.5 text-sm leading-relaxed" style={{color:"var(--dim)"}}>Your record is clean and nothing is restricted — you're in good standing.</p>
     </div></div>
    <button className="ghost inline-flex items-center gap-1 text-sm" onClick={()=>go({name:"doc",id:"Rules"})}>
     Read the community guidelines <Icon n="chev" size={14}/></button>
    <div className="panel p-4">
     <h3 className="mb-1 text-[15px] font-bold">What standing unlocks</h3>
     {[["Upload series & chapters",true],["Create groups",verified],["Developer API access",verified],["Direct messages",data.prefs.dmAttested==="1"]].map(([label,ok]:D)=>(
      <div key={label} className="flex items-center gap-2.5 border-b py-2.5 text-sm last:border-0" style={{borderColor:"var(--border-soft)"}}>
       <span style={{color:ok?"#34d399":"#fbbf24"}}><Icon n={ok?"check":"lock"} size={15}/></span>
       <span className="flex-1">{label}</span>
       <span className="text-xs font-semibold" style={{color:ok?"#34d399":"#fbbf24"}}>{ok?"Available":"Needs verification"}</span></div>))}
     {!verified&&<button className="btn mt-3" onClick={()=>go({name:"profile",section:"Developers"})}>Verify my email</button>}
     <p className="mt-3 text-xs" style={{color:"var(--faint)"}}>Trust level {level(me.exp)>=10?3:level(me.exp)>=5?2:1} · Member since {memberSince}</p>
    </div>
    <div className="panel p-4">
     <h3 className="mb-1 text-[15px] font-bold">Account details</h3>
     <dl className="text-sm">
      {[["Account status",me.role==="admin"?"Active · Admin":"Active"],
        ["Member since",memberSince],
        ["Email",me.email],
        ["Email verified",verified?"Yes":"Not yet"],
        ["Premium",premium?`Active (${data.prefs.premium})`:"Free plan"],
        ["Warnings","None on record"],
        ["Level / EXP",`Level ${level(me.exp)} · ${fmt(me.exp||0)} EXP`]].map(([l,v])=>(
       <div key={l} className="flex items-center justify-between gap-3 border-b py-2.5 last:border-0"
        style={{borderColor:"var(--border-soft)"}}>
        <dt style={{color:"var(--dim)"}}>{l}</dt>
        <dd className="min-w-0 truncate text-right font-medium">{v}</dd></div>))}
     </dl>
     <p className="mt-3 text-xs leading-relaxed" style={{color:"var(--faint)"}}>
      Reports about your account are reviewed by admins. If a warning or restriction is ever applied, it will show here and in your notifications.</p>
    </div>
   </div>;
  }
  else if(section==="Premium"){
   // Premium hanya diberikan admin (belum ada checkout di situs ini);
   // benefit di bawah semuanya sudah jalan untuk akun Premium.
   const benefits:[string,string,string][]=[
    ["zap","Early chapters","Read scheduled chapters before they go public."],
    ["ban","No ads","The admin ads slot never shows for Premium."],
    ["download","Offline library","Download chapters and read without a connection."],
    ["headphones","Listen mode","Have novel chapters read aloud in the reader."],
    ["palette","Exclusive reader themes & fonts","Velvet, Ocean, Forest, Rose and extra fonts."],
    ["image","5x saved-media quota","Keep five times as many saved panels and media."],
    ["rocket","Priority series requests","Your requests jump the review queue."],
    ["crown","Premium badge & more badge slots","A crown next to your name and room for more badges."]];
   content=<div className="space-y-4">
    <div className="panel p-6 text-center"><span className="text-sky-300"><Icon n="crown" size={40}/></span>
     <h3 className="mt-2 text-xl font-black">{premium?`Premium (${data.prefs.premium}) is active`:"You are on the free plan"}</h3>
     <p className="mx-auto mt-1 max-w-md text-sm" style={{color:"var(--dim)"}}>
      {premium?"Thanks for supporting the site — every benefit below is on for your account."
       :"Premium is granted by an admin on this site — there is no checkout here yet, so nothing to pay by accident."}</p>
     {site.premiumPriceText?.trim()&&site.premiumPageEnabled&&<p className="mx-auto mt-3 w-fit max-w-full whitespace-pre-wrap rounded-full border border-sky-400/60 bg-sky-500/10 px-4 py-1.5 text-sm font-semibold text-sky-200">{site.premiumPriceText}</p>}
     {site.premiumPageEnabled
      ?<button className="btn mt-4" onClick={()=>go({name:"premium"})}>{premium?"Manage Premium":"See Premium plans"}</button>
      :<p className="mt-4 text-sm" style={{color:"var(--dim)"}}>Premium plans are off for now.</p>}
    </div>
    <section className="panel p-4" aria-label="Premium benefits">
     <h3 className="mb-2 text-[15px] font-bold">Premium benefits</h3>
     <div className="grid gap-2 sm:grid-cols-2">
      {benefits.map(([icon,title,desc])=>(
       <div key={title} className="flex gap-3 rounded-xl border p-3.5"
        style={{borderColor:"var(--border)",background:"var(--surface-alt)"}}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
         style={{background:"color-mix(in srgb,var(--accent) 16%,transparent)",color:"var(--accent-soft)"}}>
         <Icon n={icon} size={16}/></span>
        <span className="min-w-0"><b className="block text-sm">{title}</b>
         <span className="block text-xs leading-relaxed" style={{color:"var(--dim)"}}>{desc}</span></span>
       </div>))}
     </div>
    </section>
   </div>;
  }
  else if(section==="Offline library"){
   content=<div>
    <p className="-mt-2 text-sm" style={{color:"var(--dim)"}}>
     {isPremium?"Downloaded chapters live on this device (page images in Cache Storage, novel text in IndexedDB) and open without a connection."
      :"Offline library is a Premium perk. Download chapters from the reader or a series page once Premium is active."}</p>
    {offlineOpen
     ?<div className="panel mt-4 p-4">
       <button className="ghost !py-1.5 text-sm" onClick={()=>setOfflineOpen(null)}>← Offline library</button>
       <h3 className="mt-3 text-lg font-black">{offlineOpen.seriesTitle} — Chapter {offlineOpen.number}{offlineOpen.title?" · "+offlineOpen.title:""}</h3>
       <p className="text-xs" style={{color:"var(--dim)"}}>Downloaded {new Date(offlineOpen.downloadedAt).toLocaleString()} · reading offline copy</p>
       {offlineOpen.seriesType==="Novel"
        ?<article className="novel-rich mt-4 rounded-2xl px-5 py-6" style={{background:"#111418",color:"#e8e8e8",fontFamily:"Georgia,serif",fontSize:18,lineHeight:1.9}}
          dangerouslySetInnerHTML={{__html:novelBlocks(offlineOpen.content||"",{allowedImageSrc:isHttpsImageSrc}).map((b:D)=>b.html).join("")}}/>
        :<div className="mt-4 space-y-3">{(offlineOpen.pageUrls||[]).length
          ?offlineOpen.pageUrls.map((url:string,i:number)=><img key={i} src={url} alt={`${offlineOpen.seriesTitle} chapter ${offlineOpen.number}, page ${i+1}`} className="mx-auto block w-full max-w-[720px] rounded-lg" loading="lazy"/>)
          :<p className="text-sm" style={{color:"var(--dim)"}}>This chapter is text-only, so there are no page images.</p>}</div>}
      </div>
     :offlineChapters.length
      ?<div className="mt-4 space-y-2">{offlineChapters.map((x:D)=>(
        <div key={x.chapterId} className="panel flex flex-wrap items-center gap-3 p-3.5">
         <span className="min-w-0 flex-1">
          <b className="block break-words text-sm">{x.seriesTitle} — Chapter {x.number}{x.title?" · "+x.title:""}</b>
          <span className="block text-xs" style={{color:"var(--dim)"}}>{x.seriesType} · {(x.pageUrls||[]).length} page image{(x.pageUrls||[]).length===1?"":"s"} · downloaded {new Date(x.downloadedAt).toLocaleDateString()}</span>
         </span>
         <button className="btn !py-1.5 text-sm" onClick={()=>setOfflineOpen(x)}>Read offline</button>
         <button className="ghost !py-1.5 text-sm text-red-300" aria-label={`Remove ${x.seriesTitle} chapter ${x.number} from offline library`}
          onClick={async()=>{await deleteOfflineChapter(x.chapterId,x.pageUrls||[]);setOfflineChapters(await loadOfflineChapters());showToast("Removed from offline library.");}}>Remove</button>
        </div>))}</div>
      :<div className="panel mt-4 p-6 text-center">
        <span className="text-sky-300"><Icon n="download" size={36}/></span>
        <h3 className="mt-2 font-black">No offline chapters yet</h3>
        <p className="mx-auto mt-1 max-w-md text-sm" style={{color:"var(--dim)"}}>Open a chapter and tap Download offline in the reader tools, or use the download button beside a chapter on its series page.</p>
       </div>}
   </div>;
  }
  else if(section==="Preferences"){
   const groups:[string,string[]][]=[
    ["Social",["Comment Replies","Wall Posts","Post Replies","Comment Mentions","Group Mentions","Direct Messages"]],
    ["Groups & lists",["Posts From Groups You Follow","Quotes","List Saves","List Comments","Group Invitations","Group Joins","List Invitations","Your Polls Ending","Polls You Voted In"]],
    ["Content",["New Chapters","Marinating"]],
    ["Badges",["Badge Unlocks"]]];
   let matrix:D={}; try{matrix=JSON.parse(data.prefs.notifMatrix2||"{}");}catch{matrix={};}
   const cell=(r:string,c:string)=>matrix[r+":"+c]!==undefined?matrix[r+":"+c]:c==="In-app";
   const setCell=(r:string,c:string)=>act("pref",{key:"notifMatrix2",value:JSON.stringify({...matrix,[r+":"+c]:!cell(r,c)})});
   content=<div className="space-y-5">
    {langPanel}
    <section className="panel p-4" aria-label="Theme">
     <h3 className="flex items-center gap-2 text-[15px] font-bold"><Icon n="palette" size={17}/>Theme</h3>
     <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>Recolors the whole site and follows your account.</p>
     <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-4" role="radiogroup" aria-label="Site theme">
      {THEMES.map(t=><span key={t.name}>{themeCard(t)}</span>)}
     </div>
    </section>
    <section className="panel flex items-center justify-between gap-3 p-4" aria-label="Content preferences">
     <span className="min-w-0"><b className="flex items-center gap-2 text-[15px]"><Icon n="sliders" size={17}/>Content preferences</b>
      <span className="mt-0.5 block text-sm" style={{color:"var(--dim)"}}>
       Types, format, content rating, excluded genres/tags, and home sections.</span></span>
     <button className="ghost shrink-0 text-sm" onClick={openContentPrefs}>Open</button>
    </section>
    <section className="panel p-4" aria-label="Reader preferences">
     <h3 className="flex items-center gap-2 text-[15px] font-bold"><Icon n="book" size={17}/>Reader</h3>
     <div className="mt-3 space-y-4">
      <div>
       <span className="text-sm font-medium">Reading direction</span>
       <div className="mt-1.5 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Reading direction">
        {[["LTR","Left to right"],["RTL","Right to left"],["Vertical","Vertical"]].map(([v,label])=>(
         <button key={v} type="button" role="radio" aria-checked={rp.direction===v}
          className="rounded-xl border px-2 py-2.5 text-xs font-semibold"
          style={rp.direction===v
           ?{background:"color-mix(in srgb,var(--accent) 16%,transparent)",borderColor:"var(--accent)",color:"var(--accent-soft)"}
           :{background:"var(--input)",borderColor:"var(--border)",color:"var(--dim)"}}
          onClick={()=>setReaderPref({direction:v})}>{label}</button>))}
       </div>
      </div>
      <label className="block text-sm font-medium">Page width — {readerWidth}px
       <Slider min={420} max={1100} step={20} className="range-pill mt-1 w-full" aria-label="Page width"
        value={readerWidth} onChange={e=>setReaderWidth(Number(e.target.value))}/></label>
      <label className="block text-sm font-medium">Novel text size — {novelSize}px
       <Slider min={14} max={26} step={1} className="range-pill mt-1 w-full" aria-label="Novel text size"
        value={novelSize} onChange={e=>setNovelSize(Number(e.target.value))}/></label>
      <p className="text-xs" style={{color:"var(--faint)"}}>
       More reader options (themes, fonts, auto-scroll) live in the reader's own settings.</p>
     </div>
    </section>
    <div className="flex overflow-x-auto gap-1 rounded-[10px] p-1 no-scrollbar" style={{background:"var(--input)"}} role="tablist" aria-label="Preference kinds">
     {[["Notifications","bell"],["Comments","msg"],["Bookmarks","bookmark"]].map(([t="",icon=""])=>(
      <button key={t} role="tab" aria-selected={prefTab===t} className="flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium"
       style={prefTab===t?{background:"var(--raised)",color:"var(--on-raised)"}:{color:"var(--dim)"}} onClick={()=>setPrefTab(t)}>
       <Icon n={icon} size={15}/>{t}</button>))}
    </div>
    {prefTab==="Notifications"&&<div>
     <h3 className="flex items-center gap-2 text-[15px] font-bold"><Icon n="bell" size={17}/>Notifications</h3>
     <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>Choose which updates you want to receive.</p>
     <div className="panel mt-3.5 flex items-center justify-between gap-3 p-3.5">
      <span><b className="text-sm">Allow group invites</b>
       <span className="block text-xs" style={{color:"var(--dim)"}}>Let group leaders and administrators invite you to scanlator, uploader, and friends groups.</span></span>
      {switchBtn(prefBool("allowGroupInvites",true),"Allow group invites",
       ()=>act("pref",{key:"allowGroupInvites",value:prefBool("allowGroupInvites",true)?"0":"1"}))}
     </div>
     <div className="panel mt-3.5 flex items-center justify-between gap-3 p-3.5">
      <span><b className="text-sm">This device</b>
       <span className="block text-xs" style={{color:"var(--dim)"}}>Get notifications here even when Suica is closed.</span></span>
      {switchBtn(pushOn,"This device notifications",()=>{
        const next=!pushOn;setPushOn(next);localStorage.setItem("suica-push",next?"1":"0");
        act("pref",{key:"pushDevice",value:next?"1":"0"});})}
     </div>
     <div className="mt-4 grid items-center gap-2 text-[11px]" style={{gridTemplateColumns:"1fr 44px 44px 44px",color:"var(--faint)"}}>
      <span/><span className="text-center">In-app</span><span className="text-center">Push</span><span className="text-center">Priority</span>
     </div>
     {groups.map(([g,rows])=>(
      <div key={g} className="mt-3">
       <h4 className="mb-1 text-xs font-medium" style={{color:"var(--faint)"}}>{g}</h4>
       {rows.map(r=>(
        <div key={r} className="grid items-center gap-2 py-2" style={{gridTemplateColumns:"1fr 44px 44px 44px"}}>
         <span className="min-w-0 text-sm">{r}</span>
         {["In-app","Push","Priority"].map(c=>(
          <span key={c} className="flex justify-center">{switchBtn(cell(r,c),`${r} via ${c}`,()=>setCell(r,c))}</span>))}
        </div>))}
      </div>))}
     <div className="mt-7">
      <h3 className="flex items-center gap-2 text-[15px] font-bold"><span className="text-sky-300"><Icon n="sparkle" size={17}/></span>What's new</h3>
      <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>Reader sheets, home rails, lists, and the new profile — see everything that changed.</p>
      <button className="ghost mt-3 inline-flex items-center gap-1 text-sm" onClick={()=>go({name:"doc",id:"Changelog"})}>
       Read the changelog <Icon n="chev" size={14}/></button>
     </div>
    </div>}
    {prefTab==="Comments"&&<div className="panel p-4">
     <h3 className="flex items-center gap-2 text-[15px] font-bold"><Icon n="msg" size={17}/>Comments</h3>
     <div className="mt-1">
      {prefToggle("showSpoilers","Show spoilers","Show spoiler comments right away, no tapping needed.")}
      {prefToggle("compactComments","Compact comments","Tighter spacing in comment threads.")}
      {prefToggle("commentBadges","Show badges in comments","Display reader badges next to usernames.",true)}
     </div>
     <label className="mt-3 block text-sm font-medium">Default comment sort
      <Select className="inp mt-1" aria-label="Default comment sort" value={data.prefs.commentSort||"Latest"}
       onChange={e=>act("pref",{key:"commentSort",value:e.target.value})}>
       {["Latest","Oldest","Most liked"].map(o=><option key={o}>{o}</option>)}
      </Select></label>
    </div>}
    {prefTab==="Bookmarks"&&<div className="panel p-4">
     <h3 className="flex items-center gap-2 text-[15px] font-bold"><Icon n="bookmark" size={17}/>Bookmarks</h3>
     <div className="mt-1">
      {prefToggle("compactCards","Compact cards","Smaller cover cards in grids.")}
      {prefToggle("hideRead","Hide read chapters","Dim chapters you have already read.",true)}
      <div className="flex items-center justify-between gap-3 py-3">
       <span><b className="text-sm">Safe mode</b><span className="block text-xs" style={{color:"var(--dim)"}}>On: only non-18+ series. Off: only 18+ series, after you confirm your age.</span></span>
       {switchBtn(safeMode,"Safe mode",()=>requestSafe(!safeMode))}
      </div>
     </div>
    </div>}
   </div>;
  }
  else if(section==="Experiments"){
   // Setiap toggle men-gate fitur nyata (lihat expOn di pemakainya);
   // tersimpan per akun lewat pref, default menyala karena fiturnya
   // sudah jadi perilaku bawaan.
   const exps:[string,string,string][]=[
    ["expSynopsisTranslate","Auto-translate synopsis","Translate series synopses into your UI language, with a view-original toggle."],
    ["expBookmarksLayout","New bookmarks layout","Filter chips, view presets, sorting, and bookmark stats. Off keeps the simple list and grid."],
    ["expListenMode","Listen mode","Show the Listen button in the novel reader."],
    ["expInfinite","Infinite explore scroll","Load more series automatically while scrolling Explore. Off keeps the Load more button."]];
   content=<div className="space-y-3">
    <p className="text-sm" style={{color:"var(--dim)"}}>Try features early, or switch off the ones you don't use. Changes apply right away and follow your account.</p>
    {exps.map(([key,label,desc])=>{const on=prefBool(key,true);return(
    <div key={key} className="panel flex items-start justify-between gap-3 p-4">
     <span><b className="text-sm">{label}</b><span className="mt-0.5 block text-sm leading-relaxed" style={{color:"var(--dim)"}}>{desc}</span></span>
     {switchBtn(on,label,()=>act("pref",{key,value:on?"0":"1"}))}
    </div>);})}
    <p className="text-xs" style={{color:"var(--faint)"}}>Experiments may change or disappear before they officially launch.</p>
   </div>;
  }
  else if(section==="Badges"){
   const likesReceived=myComments.reduce((a:number,c:D)=>a+(c.likes||0),0);
   const equipped=(data.prefs.equippedBadges||"").split(",").filter(Boolean);
   type BadgeDef={name:string;desc:string;value:number;steps:[number,string][];chip:string};
   const defs:[string,BadgeDef[]][]=[
    ["REPUTATION",[{name:"Reputation",desc:"Earned, never given.",value:likesReceived,chip:"var(--accent2)",
      steps:[[0,"Awakened"],[50,"Ascended"],[200,"Transcended"],[500,"Mythic"]]}]],
    ["ACTIVITY",[
     {name:"Keyboard Warrior",desc:"Always has something to say.",value:myComments.length,chip:"#f59e0b",
      steps:[[1,"First Words"],[10,"Chatterbox"],[50,"Debater"],[200,"Keyboard Warrior"]]},
     {name:"Power Reader",desc:"The shelves never stay full for long.",value:myBookmarks.length,chip:"#8b7cf6",
      steps:[[5,"Avid Reader"],[25,"Bookworm"],[100,"Power Reader"],[200,"Bibliophile"]]},
     {name:"Read Time",desc:"Hours disappear here.",value:chaptersRead,chip:"#14b8a6",
      steps:[[10,"Committed"],[50,"Master Reader"],[100,"Immortal"],[500,"Legend"]]},
     {name:"List Curator",desc:"Taste, written down.",value:data.lists.filter((l:D)=>l.userId===me.id).length,chip:"#e93d82",
      steps:[[1,"First List"],[3,"Curator"],[10,"Tastemaker"],[25,"List Curator"]]},
     {name:"Superstar",desc:"A name people know.",value:me.exp,chip:"#facc15",
      steps:[[500,"Popular"],[2000,"Famous"],[10000,"Celebrity"],[50000,"Superstar"]]}]],
    ["READING",[
     ...(topType?[{name:topType+" Specialist",desc:topType==="Manga"?"Right to left, every time.":"Full color, top to bottom.",
       value:typeCounts.find(x=>x.t===topType)?.n||0,chip:"var(--accent)",
       steps:[[1,"Reader"],[10,"Fan"],[30,"Specialist"],[100,"Devotee"]] as [number,string][]}]:[]),
     {name:"Series Finisher",desc:"Endings matter.",value:myBookmarks.filter((b:D)=>b.status==="Completed").length,chip:"#34d399",
      steps:[[1,"Finished One"],[5,"Completionist"],[20,"Marathoner"],[50,"Series Finisher"]]},
     {name:"Critic",desc:"Stars with opinions.",value:data.ratings.length,chip:"#fb7185",
      steps:[[1,"First Rating"],[10,"Reviewer"],[50,"Critic"],[200,"Tastemaker"]]}]]];
   const allDefs=defs.flatMap(([,list])=>list);
   const toggleEquip=(name:string)=>{
    const has=equipped.includes(name);
    if(!has&&!premium&&equipped.length>=2){showToast("Free accounts can show 2 badges. Premium adds 5 more slots.");return;}
    act("pref",{key:"equippedBadges",value:(has?equipped.filter((x:string)=>x!==name):[...equipped,name]).join(",")});};
   const rank=data.users.findIndex((u:D)=>u.id===me.id);
   const topPct=data.users.length?Math.max(0.1,(rank+1)/data.users.length*100):100;
   content=<div className="space-y-6">
    <section className="panel p-4" aria-label="Points summary">
     <div className="grid grid-cols-3 gap-x-2">
      {[[fmt(me.exp||0),"EXP"],[String(likesReceived),"Reputation"],
        [fmt(me.uploaderPoints||userById(me.id)?.uploaderPoints||0),"Uploader points"]]
       .map(([v,l])=><div key={l} className="text-center">
        <div className="text-[22px] font-bold leading-tight">{v}</div>
        <div className="text-xs" style={{color:"var(--dim)"}}>{l}</div></div>)}
     </div>
     <p className="mt-3 text-center text-xs" style={{color:"var(--faint)"}}>
      Earned badges can be shown on your profile; locked ones show exactly how to earn them.</p>
    </section>
    <div className="panel p-3">
     <div className="flex items-center gap-2.5 px-1 py-1"><Avatar u={me} size={26}/>
      <b className="text-sm">{dname(me)}</b>{badgeChips()}</div>
     {equipped.length?equipped.map((name:string)=>{const d=allDefs.find(x=>x.name===name);return(
      <div key={name} className="mt-2 flex items-center gap-2.5 rounded-[10px] px-2.5 py-2" style={{background:"var(--surface-alt)"}}>
       <span style={{color:"var(--faint)"}}><Icon n="grip" size={15}/></span>
       <span className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-semibold"
        style={{background:(d?.chip||"#2b7de9")+"2e",color:d?.chip||"#7dd3fc"}}><Icon n="book" size={12}/>{name}</span>
       <button className="ml-auto !p-1" aria-label={`Unequip ${name}`} style={{color:"var(--dim)"}} onClick={()=>toggleEquip(name)}><Icon n="x" size={15}/></button>
      </div>);})
      :<p className="px-1 py-2 text-sm" style={{color:"var(--dim)"}}>No badges on show yet. Switch one on below and it'll appear on your profile.</p>}
     {!premium&&<div className="mt-2 flex items-center gap-2 rounded-[10px] px-2.5 py-2 text-sm" style={{background:"#222",color:"var(--dim)"}}>
      <Icon n="lock" size={14}/>5 more with Premium
      <button className="ml-auto text-sm font-semibold text-sky-300 hover:underline" onClick={()=>go({name:"profile",section:"Premium"})}>Upgrade</button></div>}
    </div>
    {defs.map(([cat,list])=>(
     <section key={cat} aria-label={`${cat} badges`}>
      <h3 className="mb-2 text-xs font-bold tracking-[0.14em]" style={{color:"var(--dim)"}}>{cat}</h3>
      <div className="space-y-3">{list.map(d=>{
       const curIdx=d.steps.reduce((acc,[need],i)=>d.value>=need?i:acc,-1);
       const next=d.steps[curIdx+1];
       const earned=curIdx>=0;
       const on=equipped.includes(d.name);
       return <div key={d.name} className="panel p-4">
        <div className="flex items-start justify-between gap-3">
         <span>
          <span className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-semibold"
           style={{background:d.chip+"2e",color:d.chip}}>{d.name}{!earned&&<Icon n="lock" size={11}/>}</span>
          <span className="mt-1.5 block text-sm" style={{color:"var(--dim)"}}>{d.desc}</span>
         </span>
         {switchBtn(on,`Show ${d.name} on profile`,()=>toggleEquip(d.name))}
        </div>
        <div className="relative mx-1 mt-5" aria-hidden="true">
         <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2" style={{background:"var(--border-strong)"}}/>
         <span className="progress-fill absolute left-0 top-1/2 h-[3px] rounded-full"
          style={{transform:`translateY(-50%) scaleX(${curIdx<0?0:curIdx/(d.steps.length-1)})`,background:"var(--accent)"}}/>
         <span className="relative flex justify-between">{d.steps.map(([need],i)=>(
          <span key={need} className="h-2.5 w-2.5 rounded-full border-2"
           style={{background:i<=curIdx?"var(--accent)":"var(--surface-alt)",borderColor:i<=curIdx?"var(--accent2)":"#4a4a4a"}}/>))}</span>
        </div>
        <div className="mt-1.5 flex justify-between text-[10px]" style={{color:"var(--faint)"}}>
         {d.steps.map(([,label],i)=><span key={label} className={i===0?"text-left":i===d.steps.length-1?"text-right":"text-center"}
          style={{color:i<=curIdx?"var(--dim)":"#666"}}>{label}</span>)}
        </div>
        <div className="mt-2.5 flex items-center justify-between text-xs" style={{color:"var(--dim)"}}>
         <span>{next?`${d.value} / ${next[0]} to ${next[1]}`:`${d.value} · Max tier reached`}</span>
         {d.name==="Reputation"&&<span>Top {topPct.toFixed(topPct<1?2:1)}%</span>}
        </div>
       </div>;})}
      </div>
     </section>))}
   </div>;
  }
  else if(section==="Bookmarks"){
   hideMobileTitle=true;
   // --- Data bookmark yang diperkaya progres baca ---
   // Hanya seri yang lolos Safe/18+ + preferensi konten (allSeries) yang
   // tampil; server sudah menyaring visibilitas akun, ini saringan tampilannya.
   const bmNewLayout=expOn("expBookmarksLayout");
   const bmViewEff=bmNewLayout?bmView:(bmView==="stats"?"list":bmView);
   const bmVisibleIds=new Set(allSeries.map((x:D)=>x.id));
   const bmReadSet=new Set<number>([...readChapters,...data.history.map((h:D)=>h.chapterId)]);
   const bmMyLists=data.lists.filter((l:D)=>l.userId===me.id);
   const bmEnrich=(b:D)=>{
    const chs=chaptersOf(b.seriesId);
    const hist=data.history.find((h:D)=>h.seriesId===b.seriesId);
    const curCh=hist?chs.find((c:D)=>c.id===hist.chapterId)
     :[...chs].reverse().find((c:D)=>bmReadSet.has(c.id));
    const read=chs.filter((c:D)=>bmReadSet.has(c.id)).length;
    const lastCh=chs[chs.length-1];
    // Bab berikutnya yang belum dibaca setelah posisi terakhir; bila tidak
    // ada (mis. lompat bab), bab belum dibaca pertama yang dipakai.
    const nextCh=chs.find((c:D)=>!bmReadSet.has(c.id)&&(!curCh||c.number>curCh.number))
     ||chs.find((c:D)=>!bmReadSet.has(c.id));
    return {...b,chs,total:chs.length,read,unread:Math.max(0,chs.length-read),
     curCh,lastCh,nextCh,hist,myRating:ratingOf(b.seriesId),
     genreList:String(b.s.genres||"").split(",").map((x:string)=>x.trim()).filter(Boolean),
     format:b.s.type==="Novel"?"Novels":"Comics",
     typeLabel:TYPES.includes(b.s.type)?b.s.type:"Other",
     listIds:data.listItems.filter((i:D)=>i.seriesId===b.seriesId
      &&bmMyLists.some((l:D)=>l.id===i.listId)).map((i:D)=>i.listId),
     updatedTs:lastCh?new Date(lastCh.createdAt).getTime():new Date(b.s.updatedAt).getTime(),
     lastReadTs:hist?new Date(hist.updatedAt).getTime():0,
     bookmarkedTs:new Date(b.updatedAt).getTime()};};
   const bmAll=myBookmarks.filter((b:D)=>bmVisibleIds.has(b.s.id)).map(bmEnrich);
   // --- Tampilan tersimpan (preset buatan sendiri) ---
   // Tersimpan di preferensi akun (pref bookmarkViews) + cermin localStorage
   // supaya tetap ada di perangkat ini sebelum data akun termuat ulang.
   const bmSavedViews:D[]=(()=>{try{
     const fromAccount=JSON.parse(data.prefs.bookmarkViews||"null");
     if(Array.isArray(fromAccount))return fromAccount;
     const fromDevice=JSON.parse(localStorage.getItem("suica-bookmark-views")||"[]");
     return Array.isArray(fromDevice)?fromDevice:[];}catch{return[];}})()
    .filter((v:D)=>v&&typeof v.name==="string"&&v.state);
   const bmPersistViews=(views:D[])=>{
    try{localStorage.setItem("suica-bookmark-views",JSON.stringify(views));}catch{/* mode privat */}
    act("pref",{key:"bookmarkViews",value:JSON.stringify(views)});};
   const bmEmptyF=():Record<string,string[]>=>({status:[],type:[],format:[],pub:[],genres:[],lists:[],options:[]});
   const bmApplyState=(st:D,name:string)=>{
    setBmQ(String(st.q||""));setBmView(["list","grid","stats"].includes(st.view)?st.view:"list");
    setBmSort(String(st.sort||"Updated"));setBmDir(st.dir==="asc"?"asc":"desc");
    const f=bmEmptyF();for(const k of Object.keys(f))
     f[k as keyof typeof f]=Array.isArray(st.f?.[k])?st.f[k].filter((x:D)=>typeof x==="string"):[];
    setBmF(f);setBmPreset(name);setBmMenu("");};
   const bmResetView=()=>bmApplyState({q:"",view:"list",sort:"Updated",dir:"desc",f:bmEmptyF()},"Default");
   // Preset bawaan: kombinasi filter + urutan yang siap pakai.
   const bmApplyPreset=(name:string)=>{
    const f=bmEmptyF();
    if(name==="New chapters"){f.options=["unread"];bmApplyState({q:bmQ,view:bmView,sort:"Updated",dir:"desc",f},name);}
    else if(name==="Reading"){f.status=["Reading"];bmApplyState({q:bmQ,view:bmView,sort:"Last read",dir:"desc",f},name);}
    else if(name==="Plan"){f.status=["Plan to Read"];bmApplyState({q:bmQ,view:bmView,sort:"Bookmarked",dir:"desc",f},name);}
    else if(name==="Recently")bmApplyState({q:bmQ,view:bmView,sort:"Recently",dir:"desc",f},name);
    else bmResetView();};
   const bmSaveView=()=>{
    const name=bmSaveName.trim().slice(0,40);if(!name)return;
    const views=[...bmSavedViews.filter((v:D)=>v.name!==name),
     {name,state:{q:bmQ,view:bmView,sort:bmSort,dir:bmDir,f:bmF}}].slice(-12);
    bmPersistViews(views);setBmPreset(name);setBmSaveOpen(false);setBmSaveName("");};
   const bmDeleteView=(name:string)=>{
    bmPersistViews(bmSavedViews.filter((v:D)=>v.name!==name));
    if(bmPreset===name)setBmPreset("Default");};
   // --- Filter ---
   const bmToggle=(key:string,value:string)=>{
    setBmF((f:D)=>({...f,[key]:f[key].includes(value)
     ?f[key].filter((x:string)=>x!==value):[...f[key],value]}));
    setBmPreset("Custom");};
   const bmClearFilters=()=>{setBmF(bmEmptyF());setBmQ("");setBmPreset("Custom");setBmMenu("");};
   const bmOptionOk=(b:D,key:string)=>key==="unread"?b.unread>0
    :key==="hideCompleted"?b.status!=="Completed"
    :key==="rated"?!!b.myRating
    :key==="notes"?!!String(b.note||"").trim():true;
   let bmRows=bmAll.filter((b:D)=>
    (!bmQ||b.s.title.toLowerCase().includes(bmQ.toLowerCase()))
    &&(!bmF.status.length||bmF.status.includes(b.status))
    &&(!bmF.type.length||bmF.type.includes(b.typeLabel))
    &&(!bmF.format.length||bmF.format.includes(b.format))
    &&(!bmF.pub.length||bmF.pub.includes(b.s.status))
    // Genre multi-pilih: seri harus punya semua genre terpilih (sama
    // seperti filter genre di Explore).
    &&bmF.genres.every((g:string)=>b.genreList.includes(g))
    &&(!bmF.lists.length||(bmF.lists.includes("__none")&&b.listIds.length===0)
     ||b.listIds.some((id:number)=>bmF.lists.includes(String(id))))
    &&bmF.options.every((k:string)=>bmOptionOk(b,k)));
   // --- Urutan (semua bisa naik/turun) ---
   const bmSortVal=(b:D):number|string=>bmSort==="Title"?b.s.title
    :bmSort==="Last read"?b.lastReadTs
    :bmSort==="Bookmarked"?b.bookmarkedTs
    :bmSort==="My rating"?(b.myRating||0)
    :bmSort==="Series rating"?(b.s.rating||0)
    :bmSort==="Length"?b.total
    :bmSort==="Unread"?b.unread
    :bmSort==="Popularity"?((b.s.views||0)+(b.s.follows||0)*10)
    :bmSort==="Recently"?Math.max(b.bookmarkedTs,b.lastReadTs)
    :b.updatedTs;
   bmRows=[...bmRows].sort((a:D,b:D)=>{
    // Yang belum pernah dibaca selalu di bawah pada urutan Last read.
    if(bmSort==="Last read"&&(!a.lastReadTs)!==(!b.lastReadTs))return a.lastReadTs?-1:1;
    const va=bmSortVal(a),vb=bmSortVal(b);
    const cmp=typeof va==="string"?va.localeCompare(String(vb)):Number(va)-Number(vb);
    return (bmDir==="asc"?cmp:-cmp)||a.s.title.localeCompare(b.s.title);});
   // --- Ekspor JSON/CSV dari sisi klien ---
   const bmExportRows=bmAll.map((b:D)=>({title:b.s.title,type:b.typeLabel,format:b.format,
    publication:b.s.status,status:b.status,genres:b.genreList.join(", "),
    myRating:b.myRating||null,seriesRating:b.s.rating||null,
    chaptersRead:b.read,chaptersTotal:b.total,unread:b.unread,note:b.note||"",
    bookmarkedAt:new Date(b.bookmarkedTs).toISOString(),
    lastReadAt:b.lastReadTs?new Date(b.lastReadTs).toISOString():null,
    updatedAt:new Date(b.updatedTs).toISOString()}));
   const bmDownload=(name:string,body:string,type:string)=>{
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([body],{type}));a.download=name;a.click();
    URL.revokeObjectURL(a.href);showToast("Bookmarks exported.");setBmMenu("");};
   const bmExportJson=()=>bmDownload("suica-bookmarks.json",
    JSON.stringify(bmExportRows,null,2),"application/json");
   const bmExportCsv=()=>{
    const cols=Object.keys(bmExportRows[0]||{title:""});
    const esc=(v:D)=>`"${String(v??"").replace(/"/g,'""')}"`;
    bmDownload("suica-bookmarks.csv",
     [cols.join(","),...bmExportRows.map((r:D)=>cols.map(c=>esc(r[c])).join(","))].join("\n"),
     "text/csv");};
   // --- Menu dropdown (panel fixed, posisi dihitung dari tombolnya
   // supaya tidak pernah keluar layar di HP) ---
   const bmOpenMenu=(key:string,e:D)=>{
    if(bmMenu===key){setBmMenu("");return;}
    const r=e.currentTarget.getBoundingClientRect();
    const vw=window.innerWidth,vh=window.innerHeight;
    // Di HP panel membentang hampir selebar layar (margin 12px kiri-
    // kanan) supaya item tidak pernah terpotong tepi layar; di layar
    // lebar panel 248px menempel ke tombol tapi tetap diklem di dalam
    // viewport. Tinggi panel dibatasi 320px, jadi posisi atas diklem
    // juga supaya panel tidak keluar dari bawah/atas layar.
    const width=vw<640?vw-24:248;
    const left=vw<640?12:Math.max(8,Math.min(r.left,vw-width-8));
    const panelH=Math.min(320,Math.round(vh*0.7));
    let top=r.bottom+6;
    if(top+panelH>vh-8)top=r.top-panelH-6;
    top=Math.max(8,Math.min(top,vh-panelH-8));
    setBmMenuPos({top,left,width});
    setBmMenu(key);};
   const bmPanel=(children:D)=>(
    <div className="bm-panel panel fixed z-[60] overflow-y-auto p-1.5 shadow-2xl"
     style={{top:bmMenuPos.top,left:bmMenuPos.left,width:bmMenuPos.width,
      maxWidth:"calc(100vw - 24px)",maxHeight:"min(320px,70dvh)",
      background:"var(--surface-alt)"}} role="menu">{children}</div>);
   const bmMenuItem=(label:string,icon:string,onClick:()=>void,active=false)=>(
    <button key={label} type="button" role="menuitem"
     className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5"
     style={active?{color:"var(--accent-soft)",fontWeight:600}:{}} onClick={onClick}>
     <Icon n={icon} size={15}/><span className="min-w-0 flex-1 truncate">{label}</span>
     {active&&<Icon n="check" size={15}/>}</button>);
   // Chip filter: tombol + panel centang multi-pilih dengan hitungan nyata.
   const bmChip=(key:string,label:string,options:{value:string;label:string;count:number}[])=>{
    const selected:string[]=bmF[key];
    return <span key={key} className="relative inline-block shrink-0">
     <button type="button" aria-haspopup="menu" aria-expanded={bmMenu===key}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[10px] border px-3 py-1.5 text-sm font-medium"
      style={selected.length
       ?{background:"color-mix(in srgb,var(--accent) 16%,transparent)",borderColor:"var(--accent)",color:"var(--accent-soft)"}
       :{background:"var(--input)",borderColor:"var(--border)",color:"var(--text)"}}
      onClick={e=>bmOpenMenu(key,e)}>{label}
      {selected.length>0&&<span className="rounded-full px-1.5 text-[11px] font-bold leading-5 text-white"
       style={{background:"var(--accent)"}}>{selected.length}</span>}
      <span className="inline-block" style={{transform:"rotate(90deg)"}}><Icon n="chev" size={13}/></span>
     </button>
     {bmMenu===key&&bmPanel(<>
      {options.length?options.map(o=>(
       <button key={o.value} type="button" role="menuitemcheckbox"
        aria-checked={selected.includes(o.value)}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5"
        onClick={()=>bmToggle(key,o.value)}>
        <span aria-hidden="true" className="flex h-4 w-4 shrink-0 items-center justify-center rounded border"
         style={selected.includes(o.value)
          ?{background:"var(--accent)",borderColor:"var(--accent)",color:"#fff"}
          :{borderColor:"var(--border-strong)",color:"transparent"}}>
         <Icon n="check" size={11}/></span>
        <span className="min-w-0 flex-1 truncate">{o.label}</span>
        <span className="text-xs" style={{color:"var(--faint)"}}>{o.count}</span>
       </button>))
      :<p className="px-2.5 py-2 text-sm" style={{color:"var(--dim)"}}>Nothing here yet.</p>}
      {selected.length>0&&<button type="button"
       className="mt-1 w-full rounded-lg px-2.5 py-2 text-left text-sm font-medium hover:bg-white/5"
       style={{color:"var(--accent-soft)"}}
       onClick={()=>{setBmF((f:D)=>({...f,[key]:[]}));setBmPreset("Custom");}}>Clear</button>}
     </>)}
    </span>;};
   const bmCount=(fn:(b:D)=>boolean)=>bmAll.filter(fn).length;
   const bmGenreOptions=(()=>{
    const counts=new Map<string,number>();
    for(const b of bmAll)for(const g of b.genreList)counts.set(g,(counts.get(g)||0)+1);
    return [...counts.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))
     .map(([g,n])=>({value:g,label:g,count:n}));})();
   const bmPubOptions=[...new Set([...STATUSES,...bmAll.map((b:D)=>b.s.status)])]
    .filter(st=>bmAll.some((b:D)=>b.s.status===st))
    .map(st=>({value:st,label:st,count:bmCount((b:D)=>b.s.status===st)}));
   // Tombol progres kartu: Start ke bab pertama, selain itu ke bab belum
   // dibaca berikutnya (atau bab posisi terakhir bila sudah tuntas).
   const bmProgressBtn=(b:D,cls:string)=>(
    <button type="button" className={cls}
     aria-label={b.curCh?`Continue ${b.s.title}`:`Start ${b.s.title}`}
     onClick={()=>{const t=b.nextCh||b.curCh||b.chs[0];
      if(t)openChapter(b.seriesId,t.id);else openSeries(b.seriesId);}}>
     {b.curCh?`${b.curCh.number} / ${b.lastCh?.number??b.curCh.number}`:"Start"}
     <Icon n="chev" size={14}/></button>);
   const bmBadge=(b:D)=>b.unread>0&&(
    <span className="absolute -right-1.5 -top-1.5 z-10 rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-4 text-white shadow"
     style={{background:"#7c3aed"}}>+{b.unread}</span>);
   const bmProgressBar=(b:D)=>(
    <div className="mt-1.5 h-1 overflow-hidden rounded-full" style={{background:"var(--border)"}}
     role="progressbar" aria-label={`Reading progress for ${b.s.title}`}
     aria-valuemin={0} aria-valuemax={b.total} aria-valuenow={b.read}>
     <div className="h-full rounded-full" style={{background:"var(--accent)",
      width:(b.total?Math.round(b.read/b.total*100):0)+"%"}}/></div>);
   const bmStatusSelect=(b:D)=>(
    <Select className="rounded-lg px-2.5 py-1.5 text-sm font-semibold text-white"
     style={{background:b.status==="Reading"?"var(--accent-deep)":"var(--raised)",
      border:"1px solid transparent"}}
     aria-label={`Status for ${b.s.title}`} value={b.status}
     onChange={e=>act("bookmark",{seriesId:b.seriesId,status:e.target.value})}>
     {READ_STATUSES.map(x=><option key={x}>{x}</option>)}
     <option value="">Remove bookmark</option></Select>);
   const bmRateSelect=(b:D)=>(
    <label className="shrink-0 text-right">
     <span className="flex items-center justify-end gap-1 text-xs" style={{color:"var(--dim)"}}>
      {b.myRating?b.myRating+"/10":"Rate"}<Icon n="star" size={13}/></span>
     <Select className="inp mt-1 !w-[86px] !px-1.5 !py-1 text-xs"
      aria-label={`Rate ${b.s.title}`} value={b.myRating||""}
      onChange={e=>{if(e.target.value)act("rate",{seriesId:b.seriesId,score:Number(e.target.value)});}}>
      <option value="">Rate</option>
      {[1,2,3,4,5,6,7,8,9,10].map(n=><option key={n} value={n}>{n} ★</option>)}
     </Select></label>);
   const bmNoteBtn=(b:D,cls="")=>(
    <button type="button" className={`shrink-0 rounded-lg border p-1.5 ${cls}`}
     aria-label={b.note?`Edit note for ${b.s.title}`:`Add note for ${b.s.title}`}
     style={b.note
      ?{background:"color-mix(in srgb,var(--accent) 16%,transparent)",borderColor:"var(--accent)",color:"var(--accent-soft)"}
      :cls.includes("absolute")
       ?{background:"rgba(0,0,0,.45)",borderColor:"transparent",color:"#fff"}
       :{background:"transparent",borderColor:"transparent",color:"var(--faint)"}}
     onClick={()=>{setBmNoteFor(b);setBmNoteDraft(b.note||"");}}>
     <Icon n="note" size={16}/></button>);
   // --- Statistik agregat dari baris yang sedang tampil (terfilter) ---
   const bmStats=()=>{
    const totalRead=bmRows.reduce((n:number,b:D)=>n+b.read,0);
    const totalUnread=bmRows.reduce((n:number,b:D)=>n+b.unread,0);
    const rated=bmRows.filter((b:D)=>b.myRating);
    const avgMine=rated.length?rated.reduce((n:number,b:D)=>n+b.myRating,0)/rated.length:0;
    const avgSeries=bmRows.length
     ?bmRows.reduce((n:number,b:D)=>n+(b.s.rating||0),0)/bmRows.length:0;
    const genreCounts=new Map<string,number>();
    for(const b of bmRows)for(const g of b.genreList)genreCounts.set(g,(genreCounts.get(g)||0)+1);
    const bar=(label:string,n:number,max:number)=>(
     <div key={label} className="flex items-center gap-2 text-sm">
      <span className="w-28 shrink-0 truncate">{label}</span>
      <span className="h-2 flex-1 overflow-hidden rounded-full" style={{background:"var(--border)"}}>
       <span className="block h-full rounded-full" style={{background:"var(--accent)",
        width:(max?Math.round(n/max*100):0)+"%"}}/></span>
      <b className="w-8 shrink-0 text-right font-mono text-[13px]">{n}</b></div>);
    const group=(title:string,items:[string,number][])=>{
     const shown=items.filter(([,n])=>n>0);if(!shown.length)return null;
     const max=Math.max(...shown.map(([,n])=>n));
     return <section className="panel p-4" aria-label={title}>
      <h3 className="mb-3 text-[15px] font-semibold">{title}</h3>
      <div className="space-y-2">{shown.map(([label,n])=>bar(label,n,max))}</div></section>;};
    return <div className="space-y-4">
     <section className="panel p-4" aria-label="Bookmark totals">
      <div className="grid grid-cols-3 gap-x-2 gap-y-5">
       {[[String(bmRows.length),"Bookmarks"],[String(totalRead),"Chapters read"],
         [String(totalUnread),"Chapters unread"],
         [rated.length?avgMine.toFixed(1):"—","Avg. my rating"],
         [bmRows.length?avgSeries.toFixed(1):"—","Avg. series rating"],
         [(totalRead+totalUnread?Math.round(totalRead/(totalRead+totalUnread)*100):0)+"%","Read"]]
        .map(([v,l])=><div key={l} className="text-center">
         <div className="text-[22px] font-bold leading-tight">{v}</div>
         <div className="text-xs" style={{color:"var(--dim)"}}>{l}</div></div>)}
      </div></section>
     {group("By status",READ_STATUSES.map(st=>[st,bmRows.filter((b:D)=>b.status===st).length] as [string,number]))}
     {group("By type",[...TYPES,"Other"].map(t=>[t,bmRows.filter((b:D)=>b.typeLabel===t).length] as [string,number]))}
     {group("By format",[["Comics",bmRows.filter((b:D)=>b.format==="Comics").length],
       ["Novels",bmRows.filter((b:D)=>b.format==="Novels").length]] as [string,number][])}
     {group("By publication",[...new Set(bmRows.map((b:D)=>b.s.status))]
       .map(st=>[st,bmRows.filter((b:D)=>b.s.status===st).length] as [string,number]))}
     {group("Top genres",[...genreCounts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,6) as [string,number][])}
    </div>;};
   content=<div>
    {bmMenu&&<button type="button" aria-label="Close menu" className="fixed inset-0 z-50 cursor-default"
     onClick={()=>setBmMenu("")}/>}
    <div className="mb-3 flex items-center gap-1">
     <h2 className="flex-1 text-[22px] font-bold tracking-tight lg:hidden">Bookmarks</h2>
     <span className="hidden flex-1 lg:block"/>
     <button className="ghost !p-2" aria-label="Export bookmarks" onClick={bmExportJson}>
      <Icon n="download" size={17}/></button>
     <span className="relative inline-block">
      <button className="ghost !p-2" aria-label="Bookmark options" aria-haspopup="menu"
       aria-expanded={bmMenu==="dots"} onClick={e=>bmOpenMenu("dots",e)}>
       <Icon n="dots" size={17}/></button>
      {bmMenu==="dots"&&bmPanel(<>
       {bmMenuItem("Export JSON","download",bmExportJson)}
       {bmMenuItem("Export CSV","download",bmExportCsv)}
       {bmMenuItem("Save view...","bookmark",()=>{setBmMenu("");setBmSaveOpen(true);})}
       {bmMenuItem("Clear filters","filter",bmClearFilters)}
       {bmMenuItem("Reset view","reload",()=>{setBmMenu("");bmResetView();})}
      </>)}
     </span>
    </div>
    {/* Di HP switcher tampilan jadi baris sendiri selebar layar dengan
        label utuh (Daftar/Kisi/Statistik), pencarian di bawahnya; mulai
        sm keduanya sejajar seperti semula. */}
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
     <div className="flex w-full shrink-0 rounded-[10px] p-1 sm:w-auto" style={{background:"var(--input)"}}
      role="tablist" aria-label="Bookmarks view">
      {[["list","rows","List","List view"],["grid","grid","Grid","Grid view"],...(bmNewLayout?[["stats","chart","Stats","Stats view"]]:[])]
       .map(([v="",icon="",short="",label=""])=>(
       <button key={v} type="button" role="tab" aria-selected={bmViewEff===v} aria-label={label}
        className="flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-sm font-medium sm:flex-none"
        style={bmViewEff===v?{background:"var(--raised)",color:"var(--on-raised)"}:{color:"var(--dim)"}}
        onClick={()=>{setBmView(v);setBmPreset("Custom");}}><Icon n={icon} size={16}/>{short}</button>))}
     </div>
     <label className="relative min-w-0 flex-1">
      <span className="sr-only">Search bookmarks</span>
      <input className="inp !py-2 pr-9" placeholder="Search bookmarks..." value={bmQ}
       onChange={e=>{setBmQ(e.target.value);setBmPreset("Custom");}}/>
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2"
       style={{color:"var(--faint)"}}><Icon n="search" size={16}/></span>
     </label>
    </div>
    {/* Chip filter: di HP satu baris yang bisa digeser menyamping
        (padding tepi sama dengan konten, chip tidak terpotong);
        mulai sm membungkus seperti semula. */}
    {bmNewLayout&&<div className="no-scrollbar -mx-4 mt-2.5 flex gap-1.5 overflow-x-auto px-4 pb-0.5 [scroll-padding-inline:1rem] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
     {bmChip("status","Status",READ_STATUSES.map(st=>({value:st,label:st,
       count:bmCount((b:D)=>b.status===st)})))}
     {bmChip("type","Type",[...TYPES,"Other"].map(t=>({value:t,label:t,
       count:bmCount((b:D)=>b.typeLabel===t)})))}
     {bmChip("format","Format",["Comics","Novels"].map(f=>({value:f,label:f,
       count:bmCount((b:D)=>b.format===f)})))}
     {bmChip("pub","Publication",bmPubOptions)}
     {bmChip("genres","Genres",bmGenreOptions)}
     {bmChip("lists","Lists",[
       ...bmMyLists.map((l:D)=>({value:String(l.id),label:l.name,
        count:bmCount((b:D)=>b.listIds.includes(l.id))})),
       {value:"__none",label:"Not in any list",count:bmCount((b:D)=>b.listIds.length===0)}])}
     {bmChip("options","Options",[
       {value:"unread",label:"Only unread",count:bmCount((b:D)=>b.unread>0)},
       {value:"hideCompleted",label:"Hide completed",count:bmCount((b:D)=>b.status!=="Completed")},
       {value:"rated",label:"Only rated",count:bmCount((b:D)=>!!b.myRating)},
       {value:"notes",label:"With notes",count:bmCount((b:D)=>!!String(b.note||"").trim())}])}
    </div>}
    {bmNewLayout&&<div className="mt-2.5 flex items-center gap-2">
     <span className="relative inline-block min-w-0 flex-1 sm:flex-none">
      <button type="button" aria-haspopup="menu" aria-expanded={bmMenu==="preset"}
       aria-label="View preset"
       className="ghost inline-flex w-full items-center justify-between gap-1.5 !py-1.5 text-sm font-medium sm:w-auto sm:max-w-[42vw] sm:justify-start"
       onClick={e=>bmOpenMenu("preset",e)}>
       <span className="truncate">{bmPreset}</span>
       <span className="inline-block shrink-0" style={{transform:"rotate(90deg)"}}>
        <Icon n="chev" size={13}/></span></button>
      {bmMenu==="preset"&&bmPanel(<>
       {["Default","New chapters","Reading","Plan","Recently"].map(name=>
        bmMenuItem(name,name==="New chapters"?"zap":name==="Reading"?"book"
         :name==="Plan"?"clock":name==="Recently"?"history":"bookmark",
         ()=>bmApplyPreset(name),bmPreset===name))}
       {bmSavedViews.length>0&&<div className="my-1 border-t" style={{borderColor:"var(--border-soft)"}}/>}
       {bmSavedViews.map((v:D)=>(
        <div key={v.name} className="flex items-center">
         <span className="min-w-0 flex-1">{bmMenuItem(v.name,"bookmark",
          ()=>bmApplyState(v.state,v.name),bmPreset===v.name)}</span>
         <button type="button" className="shrink-0 rounded-lg p-2 hover:bg-white/5"
          aria-label={`Delete saved view ${v.name}`} style={{color:"var(--faint)"}}
          onClick={()=>bmDeleteView(v.name)}><Icon n="trash" size={15}/></button>
        </div>))}
       <div className="my-1 border-t" style={{borderColor:"var(--border-soft)"}}/>
       {bmMenuItem("Save view...","plus",()=>{setBmMenu("");setBmSaveOpen(true);})}
      </>)}
     </span>
     <span className="hidden flex-1 sm:block"/>
     <span className="hidden items-center gap-1.5 text-sm sm:inline-flex" style={{color:"var(--dim)"}}>
      <Icon n="clock" size={15}/>{bmRows.length} series</span>
     <span className="relative inline-block min-w-0 flex-1 sm:flex-none">
      <button type="button" aria-haspopup="menu" aria-expanded={bmMenu==="sort"}
       aria-label="Sort bookmarks"
       className="ghost inline-flex w-full items-center justify-between gap-1.5 !py-1.5 text-sm font-medium sm:w-auto sm:max-w-[42vw] sm:justify-start"
       onClick={e=>bmOpenMenu("sort",e)}>
       <span className="truncate">{bmSort}</span>
       <span className="inline-block shrink-0" style={{transform:"rotate(90deg)"}}>
        <Icon n="chev" size={13}/></span></button>
      {bmMenu==="sort"&&bmPanel(<>
       {["Updated","Last read","Bookmarked","Title","My rating","Series rating",
         "Length","Unread","Popularity",...(bmSort==="Recently"?["Recently"]:[])]
        .map(name=>bmMenuItem(name,"rows",()=>{
          setBmSort(name);setBmDir(name==="Title"?"asc":"desc");
          setBmPreset("Custom");setBmMenu("");},bmSort===name))}
      </>)}
     </span>
     <button type="button" className="ghost shrink-0 !p-2"
      aria-label={bmDir==="asc"?"Ascending":"Descending"}
      onClick={()=>{setBmDir(bmDir==="asc"?"desc":"asc");setBmPreset("Custom");}}>
      <Icon n={bmDir==="asc"?"arrowUp":"arrowDown"} size={16}/></button>
    </div>}
    <div className="mt-4">
     {bmAll.length===0?emptyCard("bookmark","No bookmarks yet",
       "Open a series and set its reading status — that's all it takes to start your library.",
       "Explore series",()=>go({name:"explore"}))
      :bmRows.length===0?emptyCard("search","No bookmarks match",
       "Try a different search or clear the filters above.","Clear filters",bmClearFilters)
      :bmViewEff==="stats"?bmStats()
      :bmViewEff==="grid"?<div className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 lg:grid-cols-5">
        {bmRows.map((b:D)=>(
         <div key={b.id} className="min-w-0">
          <div className="relative">
           <button type="button" className="block w-full" onClick={()=>openSeries(b.seriesId)}
            aria-label={`Open ${b.s.title}`}><Cover s={b.s} small/></button>
           {bmBadge(b)}
           {bmNoteBtn(b,"absolute left-1 top-1 z-10 !border-0")}
          </div>
          {bmProgressBar(b)}
          <button type="button" onClick={()=>openSeries(b.seriesId)}
           className="mt-1.5 block w-full text-left text-[13px] font-semibold leading-snug line-clamp-2 hover:text-sky-300">
           {b.s.title}</button>
          <p className="mt-0.5 truncate text-xs" style={{color:"var(--dim)"}}>{b.status}</p>
          {bmProgressBtn(b,"ghost mt-1.5 flex w-full items-center justify-center gap-0.5 !px-2 !py-1 text-xs font-medium")}
         </div>))}
       </div>
      :<div className="space-y-4">{bmRows.map((b:D)=>(
        <article key={b.id} className="border-b pb-4 last:border-0"
         style={{borderColor:"var(--border-soft)"}}>
         <div className="flex items-start justify-between gap-2">
          <button type="button" onClick={()=>openSeries(b.seriesId)}
           className="min-w-0 flex-1 truncate text-left text-[15px] font-semibold hover:text-sky-300">
           {b.s.title}</button>
          {bmNoteBtn(b)}
         </div>
         <div className="mt-2 flex gap-3">
          <div className="w-[64px] shrink-0">
           <div className="relative">
            <button type="button" className="block w-full" onClick={()=>openSeries(b.seriesId)}
             aria-label={`Open ${b.s.title}`}><Cover s={b.s} small/></button>
            {bmBadge(b)}
           </div>
           {bmProgressBar(b)}
          </div>
          <div className="min-w-0 flex-1">
           <p className="flex items-center gap-1.5 text-xs" style={{color:"var(--dim)"}}>
            <Icon n="book" size={13}/>{ago(b.updatedTs)}</p>
           <p className="mt-1 flex items-center gap-1.5 text-xs" style={{color:"var(--dim)"}}>
            <Icon n="clock" size={13}/>{ago(b.lastReadTs||b.bookmarkedTs)}</p>
           {b.note&&<p data-no-i18n className="mt-1 truncate text-xs italic"
            style={{color:"var(--faint)"}}>{b.note}</p>}
           <div className="mt-2.5">{bmStatusSelect(b)}</div>
          </div>
          <div className="flex shrink-0 flex-col items-end justify-between gap-2">
           {bmRateSelect(b)}
           {bmProgressBtn(b,"ghost inline-flex items-center gap-0.5 !px-3 !py-1.5 text-sm font-medium")}
          </div>
         </div>
        </article>))}
       </div>}
    </div>
    {bmNoteFor&&<div className="modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
      onClick={()=>setBmNoteFor(null)}>
     <div className="panel modal-panel w-full max-w-md p-5 shadow-2xl"
      onClick={e=>e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Bookmark note">
      <h3 className="text-[15px] font-bold">Bookmark note</h3>
      <p data-no-i18n className="mt-0.5 truncate text-sm" style={{color:"var(--dim)"}}>{bmNoteFor.s.title}</p>
      <label className="sr-only" htmlFor="bm-note">Bookmark note</label>
      <textarea id="bm-note" className="inp mt-3 min-h-[110px]" maxLength={2000}
       placeholder="Write a note for yourself..." value={bmNoteDraft}
       onChange={e=>setBmNoteDraft(e.target.value)}/>
      <div className="mt-4 flex gap-2">
       <button type="button" className="ghost flex-1" onClick={()=>setBmNoteFor(null)}>Cancel</button>
       {bmNoteFor.note&&<button type="button" className="ghost btn-danger flex-1"
        onClick={()=>{act("bookmarkNote",{seriesId:bmNoteFor.seriesId,note:""});setBmNoteFor(null);}}>
        Clear note</button>}
       <button type="button" className="btn flex-1"
        onClick={()=>{act("bookmarkNote",{seriesId:bmNoteFor.seriesId,note:bmNoteDraft});setBmNoteFor(null);}}>
        Save note</button>
      </div>
     </div></div>}
    {bmSaveOpen&&<div className="modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
      onClick={()=>setBmSaveOpen(false)}>
     <div className="panel modal-panel w-full max-w-sm p-5 shadow-2xl"
      onClick={e=>e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Save view">
      <h3 className="text-[15px] font-bold">Save view</h3>
      <p className="mt-0.5 text-sm" style={{color:"var(--dim)"}}>
       Saves the current search, filters, sort, and view under a name.</p>
      <label className="sr-only" htmlFor="bm-save-name">View name</label>
      <input id="bm-save-name" className="inp mt-3" maxLength={40} placeholder="View name"
       value={bmSaveName} onChange={e=>setBmSaveName(e.target.value)}
       onKeyDown={e=>{if(e.key==="Enter")bmSaveView();}}/>
      <div className="mt-4 flex gap-2">
       <button type="button" className="ghost flex-1" onClick={()=>setBmSaveOpen(false)}>Cancel</button>
       <button type="button" className="btn flex-1" disabled={!bmSaveName.trim()}
        onClick={bmSaveView}>Save view</button>
      </div>
     </div></div>}
   </div>;
  }
  else if(section==="My lists"){
   const mine=data.lists.filter((l:D)=>l.userId===me.id)
    .filter((l:D)=>myListFilter==="All"||(myListFilter==="Public"?l.isPublic:!l.isPublic))
    .filter((l:D)=>!myListQ||l.name.toLowerCase().includes(myListQ.toLowerCase()));
   const sorted=[...mine].sort((a:D,b:D)=>myListSort==="Oldest"?new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime()
    :myListSort==="Name"?a.name.localeCompare(b.name)
    :new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime());
   const autoCard=(name:string,status:string)=>{
    const items=myBookmarks.filter((b:D)=>b.status===status);
    return <div key={name} className="anim-card">
     <button className="group block w-full rounded-[18px] border p-2 text-left trans-soft hover:-translate-y-1"
      style={{background:"var(--surface)",borderColor:"var(--border)"}}
      onClick={()=>{setBmF({status:[status],type:[],format:[],pub:[],genres:[],lists:[],options:[]});setBmPreset("Custom");go({name:"profile",section:"Bookmarks"});}}
      aria-label={`Open ${name}, ${items.length} series`}>
      <span className="relative block overflow-hidden rounded-xl" style={{aspectRatio:"2.25/1",background:"var(--input)"}}>
       {coverStrips(items.map((b:D)=>b.s))}
       <span className="absolute inset-0" style={{background:"linear-gradient(transparent 34%,rgba(0,0,0,.55) 62%,rgba(0,0,0,.88))"}} aria-hidden="true"/>
       <span className="absolute inset-x-0 bottom-0 block p-3.5">
        <span className="block text-[19px] font-extrabold tracking-tight text-white" style={{textShadow:"0 2px 14px rgba(0,0,0,.7)"}}>{name}</span></span>
      </span>
      <span className="flex items-center gap-4 px-1.5 pb-1 pt-2.5 text-[13px]" style={{color:"var(--text-soft)"}}>
       <span className="inline-flex items-center gap-1.5"><Icon n="eye" size={16}/>0</span>
       <span className="inline-flex items-center gap-1.5"><Icon n="thumb" size={15}/>0</span>
       <span className="inline-flex items-center gap-1.5"><Icon n="book" size={15}/>{items.length}</span>
       <span className="ml-auto inline-flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2.5" style={{background:"var(--input)"}}>
        <Avatar u={me} size={20}/><span data-no-i18n className="max-w-[130px] truncate font-medium text-white">{dname(me)}</span></span>
      </span>
     </button></div>;
   };
   content=<div>
    <button className="btn inline-flex items-center gap-1.5" aria-expanded={newListOpen} onClick={()=>setNewListOpen(!newListOpen)}>
     <Icon n="plus" size={15}/>New list</button>
    {newListOpen&&<form className="panel mt-3 space-y-2.5 p-4" onSubmit={e=>{e.preventDefault();
      if(listForm.name.trim()){act("createList",listForm);setListForm({name:"",description:"",isPublic:true});setNewListOpen(false);}}}>
     <input className="inp" placeholder="List name" aria-label="List name" value={listForm.name}
      onChange={e=>setListForm({...listForm,name:e.target.value})} required/>
     <input className="inp" placeholder="Description (optional)" aria-label="List description" value={listForm.description}
      onChange={e=>setListForm({...listForm,description:e.target.value})}/>
     <div className="flex items-center justify-between gap-3">
      <span className="text-sm">Public list</span>
      {switchBtn(listForm.isPublic,"Public list",()=>setListForm({...listForm,isPublic:!listForm.isPublic}))}
     </div>
     <button className="btn">Create list</button></form>}
    <div className="mt-4 flex items-center justify-between gap-2">
     <div className="flex rounded-[10px] p-1" style={{background:"var(--input)"}} role="tablist" aria-label="List visibility">
      {["All","Public","Private"].map(t=>(
       <button key={t} role="tab" aria-selected={myListFilter===t} className="rounded-lg px-3 py-1.5 text-sm font-medium"
        style={myListFilter===t?{background:"var(--raised)",color:"var(--on-raised)"}:{color:"var(--dim)"}} onClick={()=>setMyListFilter(t)}>{t}</button>))}
     </div>
     <label className="sr-only" htmlFor="mylist-sort">Sort lists</label>
     <Select id="mylist-sort" className="inp !w-auto !py-1.5 text-sm" value={myListSort} onChange={e=>setMyListSort(e.target.value)}>
      {["Newest","Oldest","Name"].map(s=><option key={s}>{s}</option>)}</Select>
    </div>
    <label className="relative mt-2.5 block">
     <span className="sr-only">Search lists</span>
     <input className="inp !py-2 pl-9" placeholder="Search lists" value={myListQ} onChange={e=>setMyListQ(e.target.value)}/>
     <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2" style={{color:"var(--faint)"}}><Icon n="search" size={16}/></span>
    </label>
    <div className="mt-4 grid gap-4 sm:grid-cols-2">
     {autoCard("Favorites","Favorite")}
     {autoCard("Marinating","Plan to Read")}
     {sorted.map((l:D,i:number)=>(
      <div key={l.id} className="relative">
       {listCard(l,i)}
       <button className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full border shadow"
        style={{background:"rgba(20,20,20,.85)",borderColor:"var(--border-strong)",color:"#fca5a5"}}
        aria-label={`Delete list ${l.name}`} onClick={()=>act("deleteList",{id:l.id})}><Icon n="trash" size={15}/></button>
      </div>))}
    </div>
    {mine.length===0&&<p className="mt-4 text-sm" style={{color:"var(--dim)"}}>Favorites and Marinating fill themselves from your bookmarks. Create a list to curate your own.</p>}
   </div>;
  }
  else if(section==="My groups"){
   const mine=data.groups.filter((g:D)=>data.groupIds.includes(g.id)||g.ownerId===me.id);
   content=<div>
    {pendingInvitesPanel()}
    <div className="panel mt-4 flex items-center justify-between gap-3 p-4">
     <span><b className="text-sm">Allow group invites</b>
      <span className="block text-xs" style={{color:"var(--dim)"}}>
       Group leaders and administrators can invite you to join their group. You are in {mine.length} of {site.groupCapPerUser} groups.</span></span>
     {switchBtn(prefBool("allowGroupInvites",true),"Allow group invites",
      ()=>act("pref",{key:"allowGroupInvites",value:prefBool("allowGroupInvites",true)?"0":"1"}))}
    </div>
    <div className="mt-4">{userGroupChips(me.id)}</div>
    <button className="ghost inline-flex items-center gap-1.5 !rounded-full text-sm" aria-expanded={newGroupOpen}
     onClick={()=>setNewGroupOpen(!newGroupOpen)}><Icon n="plus" size={14}/>New group</button>
    {newGroupOpen&&(!verified
     ?<div className="panel mt-4 px-5 py-10 text-center">
       <span className="mx-auto flex h-11 w-11 items-center justify-center" style={{color:"var(--dim)"}}><Icon n="info" size={26}/></span>
       <h3 className="mt-2 text-[15px] font-semibold">Couldn't load your groups</h3>
       <p className="mx-auto mt-1 max-w-xs text-sm" style={{color:"var(--dim)"}}>You need to verify your account first.</p>
       <div className="mt-4 flex flex-wrap justify-center gap-2">
        <button className="ghost" onClick={()=>showToast("Still unverified — send the verification email first.")}>Try again</button>
        <button className="btn" onClick={()=>go({name:"profile",section:"Developers"})}>Verify email</button>
       </div></div>
     :createGroupForm(()=>setNewGroupOpen(false)))}
    <div className="mt-4">
     {!verified&&mine.length===0
      ?<div className="panel px-5 py-10 text-center">
        <span className="mx-auto flex h-11 w-11 items-center justify-center" style={{color:"var(--dim)"}}><Icon n="info" size={26}/></span>
        <h3 className="mt-2 text-[15px] font-semibold">Couldn't load your groups</h3>
        <p className="mx-auto mt-1 max-w-xs text-sm" style={{color:"var(--dim)"}}>You need to verify your account first.</p>
        <button className="ghost mt-4" onClick={()=>go({name:"profile",section:"Developers"})}>Try again</button></div>
      :mine.length?<div className="grid gap-4 sm:grid-cols-2">{mine.map((g:D)=>groupCard(g))}</div>
      :emptyCard("users","No groups yet","Join a reading group and meet people who like what you like — or start your own.","Browse groups",()=>go({name:"groups"}))}
    </div>
   </div>;
  }
  else if(section==="Saved lists"){
   const savedIds=(data.prefs.savedLists||"").split(",").filter(Boolean);
   const saved=data.lists.filter((l:D)=>savedIds.includes(String(l.id)));
   content=saved.length?<div className="grid gap-4 sm:grid-cols-2">{saved.map((l:D,i:number)=>listCard(l,i))}</div>
    :emptyCard("heart","No saved lists yet","Save a list from Browse Lists and it'll be waiting for you here.","Browse lists",()=>go({name:"lists"}));
  }
  else if(section==="Saved"){
   hideMobileTitle=true;
   const savedPostIds=(data.prefs.savedPosts||"").split(",").filter(Boolean);
   const savedCommentIds=(data.prefs.savedComments||"").split(",").filter(Boolean);
   let savedPosts=data.posts.filter((x:D)=>savedPostIds.includes(String(x.id)));
   let savedComments=data.comments.filter((x:D)=>savedCommentIds.includes(String(x.id)));
   if(savedKind==="Reviews")savedComments=savedComments.filter((c:D)=>c.kind==="review");
   const passages=data.moments.filter((m:D)=>String(m.note).length>24);
   const sortBy=(arr:D[])=>[...arr].sort((a:D,b:D)=>savedSort==="Oldest"?new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime()
    :savedSort==="Top"?(b.likes||0)-(a.likes||0)
    :new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime());
   savedPosts=sortBy(savedPosts); savedComments=sortBy(savedComments);
   content=<div>
    <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-[10px] p-1 no-scrollbar" style={{background:"var(--input)"}} role="tablist" aria-label="Saved kinds">
     {[["Posts","list"],["Comments","msg"],["Passages","book"]].map(([t="",icon=""])=>(
      <button key={t} role="tab" aria-selected={savedTab===t} className="flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium"
       style={savedTab===t?{background:"var(--raised)",color:"var(--on-raised)"}:{color:"var(--dim)"}} onClick={()=>setSavedTab(t)}>
       <Icon n={icon} size={15}/>{t}</button>))}
    </div>
    <div className="mt-3 flex rounded-[10px] p-1" style={{background:"var(--input)"}} role="tablist" aria-label="Saved filter">
     {[["All",""],["Posts","list"],["Reviews","star"]].map(([t="",icon=""])=>(
      <button key={t} role="tab" aria-selected={savedKind===t} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium"
       style={savedKind===t?{background:"var(--raised)",color:"var(--on-raised)"}:{color:"var(--dim)"}} onClick={()=>setSavedKind(t)}>
       {icon&&<Icon n={icon} size={14}/>}{t}</button>))}
    </div>
    <div className="mt-2.5 flex gap-1.5 overflow-x-auto no-scrollbar" role="tablist" aria-label="Saved sort">
     {[["Recent","book"],["Oldest","clock"],["Newest post","clock"],["Top","arrowUp"]].map(([t="",icon=""])=>(
      <button key={t} role="tab" aria-selected={savedSort===t} className="chip inline-flex shrink-0 items-center gap-1.5"
       style={savedSort===t?{background:"var(--input)",borderColor:"var(--muted)",color:"var(--on-raised)"}:{color:"var(--dim)"}}
       onClick={()=>setSavedSort(t)}><Icon n={icon} size={13}/>{t}</button>))}
    </div>
    <div className="mt-4">
     {savedTab==="Posts"&&(savedPosts.length&&savedKind!=="Reviews"?<div className="space-y-3">{savedPosts.map((x:D)=>{const u=userById(x.userId);return(
       <article key={x.id} className="panel p-4"><div className="flex items-center gap-2">{userAvatarLink(u,32)}
        <span className="min-w-0 flex-1">{userLink(u,{className:"text-sm font-bold"})}
        <span className="block text-xs" style={{color:"var(--dim)"}}>#{x.channel} · {ago(x.createdAt)} · ♥ {x.likes}</span></span>
        <button className="ghost text-xs" onClick={()=>act("pref",{key:"savedPosts",value:savedPostIds.filter((id:string)=>id!==String(x.id)).join(",")})}>Unsave</button></div>
        <p data-no-i18n className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{richText(x.body)}</p></article>);})}</div>
      :emptyCard("bookmark","Nothing saved yet","Hit Save on a post and it'll be kept here."))}
     {savedTab==="Comments"&&(savedComments.length?<div className="space-y-3">{savedComments.map((c:D)=>commentBlock(c,true))}</div>
      :emptyCard("msg","Nothing saved yet","Save a comment from any discussion and it'll be kept here."))}
     {savedTab==="Passages"&&(passages.length?<div className="space-y-3">{passages.map((m:D)=>{const s=seriesById(m.seriesId);return(
       <figure key={m.id} className="panel p-4">
        <blockquote className="border-l-2 pl-3 font-serif text-[15px] leading-relaxed" style={{borderColor:"var(--accent)"}}>“{m.note}”</blockquote>
        <figcaption className="mt-2 flex flex-wrap items-center gap-2 text-xs" style={{color:"var(--dim)"}}>
         {s&&<button data-no-i18n className="font-semibold text-sky-300 hover:underline" onClick={()=>openSeries(s.id)}>{s.title}</button>}
         <span>{ago(m.createdAt)}</span>
         {m.chapterId&&s&&<button className="text-sky-300 hover:underline" onClick={()=>openChapter(s.id,m.chapterId)}>Jump to chapter</button>}
        </figcaption></figure>);})}</div>
      :emptyCard("quote","Nothing saved yet","Save a passage in the novel reader and it'll be kept here."))}
    </div>
   </div>;
  }
  else if(section==="Moments"){
   const all=data.allMoments.length?data.allMoments:data.moments;
   let shown=momentsTab==="Mine"?all.filter((m:D)=>m.userId===me.id)
    :momentsTab==="Others"?all.filter((m:D)=>m.userId!==me.id):all;
   if(savedSort==="Top")shown=[...shown].sort((a:D,b:D)=>(b.likes||0)-(a.likes||0));
   const momentCard=(m:D)=>{const s=seriesById(m.seriesId);const u=userById(m.userId);if(!s)return null;return(
    <div key={m.id} className="panel flex gap-3 p-3"><button className="w-16 shrink-0" onClick={()=>openSeries(s.id)} aria-label={`Open ${s.title}`}><Cover s={s} small/></button>
     <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2">{userAvatarLink(u,22)}
       <span className="truncate text-xs" style={{color:"var(--dim)"}}>{m.userId===me.id?userLink(me,{label:"You"}):userLink(u)} · {ago(m.createdAt)}</span></div>
      <b data-no-i18n className="mt-1 block truncate">{s.title}</b>
      {m.imageUrl&&<img src={m.imageUrl} alt="" loading="lazy" className="mt-1.5 max-h-40 w-full rounded-xl object-cover"/>}
      <p className="line-clamp-3 text-sm" style={{color:"var(--dim)"}}>{m.note}</p>
      {m.chapterId&&<button className="mt-1 block text-sm text-sky-300 hover:underline" onClick={()=>openChapter(s.id,m.chapterId)}>Jump to chapter</button>}
     </div></div>);};
   content=<div>
    <p className="-mt-2 text-sm" style={{color:"var(--dim)"}}>Panels you captured or starred.</p>
    <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
     <span className="mr-1 text-sm" style={{color:"var(--dim)"}}>{shown.length} Moments</span>
     {["All","Mine","Others"].map(t=>(
      <button key={t} aria-pressed={momentsTab===t} className="chip"
       style={momentsTab===t?{background:"var(--input)",borderColor:"var(--muted)",color:"var(--on-raised)"}:{color:"var(--dim)"}}
       onClick={()=>setMomentsTab(t)}>{t}</button>))}
     <span className="mx-0.5 h-5 w-px" style={{background:"var(--border-strong)"}} aria-hidden="true"/>
     {["Recent","Top"].map(t=>(
      <button key={t} aria-pressed={savedSort===t||(t==="Recent"&&savedSort!=="Top")} className="chip"
       style={(t==="Top"?savedSort==="Top":savedSort!=="Top")?{background:"var(--input)",borderColor:"var(--muted)",color:"var(--on-raised)"}:{color:"var(--dim)"}}
       onClick={()=>setSavedSort(t)}>{t==="Recent"?"Newest":t}</button>))}
    </div>
    <div className="mt-4">{shown.length?<div className="grid gap-4 sm:grid-cols-2">{shown.map(momentCard)}</div>
     :emptyCard("camera","No Moments yet","Hold any panel in the reader to capture one.")}</div>
   </div>;
  }
  else if(section==="Saved media"){
   const quota=me?.savedMediaQuota||site.savedMediaQuota||2000; const used=data.moments.length;
   content=<div>
    <p className="-mt-2 text-sm" style={{color:"var(--dim)"}}>Saving past {quota.toLocaleString()} drops the oldest.{isPremium?" Premium vault: 5x the free quota.":" Premium members get a 5x larger vault ("+((site.savedMediaQuota||2000)*5).toLocaleString()+")."}</p>
    <p className="mt-2 font-mono text-sm"><b>{used}</b> <span style={{color:"var(--dim)"}}>/ {quota.toLocaleString()}</span></p>
    <div className="mt-2.5 h-2 overflow-hidden rounded-full" style={{background:"var(--border)"}} role="progressbar"
     aria-valuenow={used} aria-valuemin={0} aria-valuemax={quota} aria-label="Saved media quota">
     <div className="progress-fill h-full rounded-full" style={{transform:`scaleX(${Math.max(used?1.5:0,used/quota*100)/100})`,background:"linear-gradient(90deg,var(--accent-deep),var(--accent2))"}}/></div>
    <form className="panel mt-4 grid gap-2 p-3 sm:grid-cols-[1fr_1fr_auto]" aria-label="Upload saved media"
     onSubmit={e=>e.preventDefault()}>
     <Select className="inp" aria-label="Series for saved media" value={momentForm.seriesId}
      onChange={e=>setMomentForm({...momentForm,seriesId:Number(e.target.value)})}>
      <option value={0}>Choose a series…</option>
      {data.series.map((s:D)=><option key={s.id} value={s.id}>{s.title}</option>)}
     </Select>
     <input className="inp" aria-label="Saved media note" placeholder="Note (optional)" maxLength={300}
      value={momentForm.note} onChange={e=>setMomentForm({...momentForm,note:e.target.value})}/>
     <label className="btn inline-flex cursor-pointer items-center justify-center gap-1.5">
      <Icon n="image" size={15}/>Upload image
      <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,image/gif"
       aria-label="Upload a saved media image"
       onChange={e=>{const f=e.target.files?.[0];e.target.value="";void pickMomentImage(f);}}/></label>
     <p className="text-xs sm:col-span-3" style={{color:"var(--dim)"}}>JPG, PNG, WebP, or GIF, max 2.5 MB. Saved media counts toward your quota above.</p>
    </form>
    <div className="mt-4">{used?<div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{data.moments.map((m:D)=>{const s=seriesById(m.seriesId);if(!s)return null;return(
       <div key={m.id} className="group relative overflow-hidden rounded-xl">
        <button className="block w-full text-left"
         onClick={()=>m.chapterId?openChapter(s.id,m.chapterId):openSeries(s.id)} aria-label={`Saved media from ${s.title}`}>
         {m.imageUrl?<img src={m.imageUrl} alt="" loading="lazy" className="aspect-[2/3] w-full object-cover"/>:<Cover s={s}/>}
         <span className="absolute inset-x-0 bottom-0 truncate px-2 py-1.5 text-[11px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100"
          style={{background:"linear-gradient(transparent,rgba(0,0,0,.85))"}}>{m.note}</span>
        </button>
        <button className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full text-white"
         style={{background:"rgba(0,0,0,.65)"}} aria-label="Delete this saved media"
         onClick={()=>askConfirm("Delete saved media?","This saved moment and its uploaded image will be deleted.",
          ()=>act("momentDelete",{id:m.id}))}><Icon n="trash" size={13}/></button>
       </div>);})}</div>
     :emptyCard("star","Nothing saved yet","Upload an image above, or save a moment while you're reading.")}</div>
   </div>;
  }
  else if(section==="History"){
   const rows=data.history.map((h:D)=>({...h,s:seriesById(h.seriesId),c:data.chapters.find((x:D)=>x.id===h.chapterId)}))
    .filter((h:D)=>h.s&&h.c&&(!histQ||(h.s.title+" chapter "+h.c.number).toLowerCase().includes(histQ.trim().toLowerCase())));
   const dayLabel=(d:string)=>{
    const dt=new Date(d);const today=new Date();const yest=new Date(Date.now()-DAY0);
    if(dt.toDateString()===today.toDateString())return "Today";
    if(dt.toDateString()===yest.toDateString())return "Yesterday";
    if(Date.now()-dt.getTime()<7*DAY0)return dt.toLocaleDateString(undefined,{weekday:"long"});
    return dt.toLocaleDateString(undefined,{month:"long",day:"numeric",year:"numeric"});};
   const groupsHist:[string,D[]][]=[];
   for(const h of rows){const label=dayLabel(h.updatedAt);
    const g=groupsHist.find(([l])=>l===label);if(g)g[1].push(h);else groupsHist.push([label,[h]]);}
   content=<div>
    <label className="relative block">
     <span className="sr-only">Search your history</span>
     <input className="inp !py-2.5 pr-10" placeholder="Search your history…" value={histQ} onChange={e=>setHistQ(e.target.value)}/>
     <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" style={{color:"var(--faint)"}}><Icon n="search" size={17}/></span>
    </label>
    <div className="mt-3 flex items-center justify-between">
     <span className="text-sm" style={{color:"var(--dim)"}}>{rows.length} series</span>
     <button className="chip inline-flex items-center gap-1.5" aria-pressed={histSelect}
      style={histSelect?{background:"var(--input)",borderColor:"var(--muted)",color:"var(--on-raised)"}:{color:"var(--dim)"}}
      onClick={()=>{setHistSelect(!histSelect);setHistPicked([]);}}><Icon n="check" size={13}/>Select</button>
    </div>
    {histSelect&&histPicked.length>0&&<button className="mt-2.5 inline-flex items-center gap-1.5 rounded-[10px] border px-4 py-2 text-sm font-semibold"
      style={{background:"rgba(185,28,28,.16)",borderColor:"rgba(248,113,113,.35)",color:"var(--danger-soft)"}}
      onClick={async()=>{for(const id of histPicked)await api.act({token,kind:"deleteHistory",payload:JSON.stringify({id})}).catch(()=>{});
       setHistPicked([]);setHistSelect(false);qc.invalidateQueries({queryKey:["suica"]});showToast("Removed from history.");}}>
      <Icon n="trash" size={15}/>Delete {histPicked.length} selected</button>}
    <div className="mt-2">
     {rows.length?groupsHist.map(([label,items])=>(
      <section key={label} aria-label={`History ${label}`}>
       <h3 className="mb-1 mt-5 text-sm font-semibold" style={{color:"var(--text-soft)"}}>{label}</h3>
       <div>{items.map((h:D)=>{
        const m=contMeta({h,s:h.s,c:h.c});
        const pct=m.caughtUp?100:Math.max(4,m.overall);
        const progLabel=m.caughtUp?"Caught up":m.overall<=5?"Just started":m.overall+"%";
        return <div key={h.id} className="flex items-center gap-3 border-b py-3 last:border-0" style={{borderColor:"var(--border-soft)"}}>
         {histSelect&&<Checkbox className="h-5 w-5 shrink-0 accent-sky-500" aria-label={`Select ${h.s.title}`}
           checked={histPicked.includes(h.id)}
           onChange={()=>setHistPicked(histPicked.includes(h.id)?histPicked.filter(x=>x!==h.id):[...histPicked,h.id])}/>}
         <button className="w-11 shrink-0" onClick={()=>openSeries(h.seriesId)} aria-label={`Open ${h.s.title}`}><Cover s={h.s} small/></button>
         <button className="min-w-0 flex-1 text-left" onClick={()=>openChapter(h.seriesId,h.chapterId)}>
          <span className="flex items-baseline justify-between gap-2">
           <b className="truncate text-sm">{h.s.title}</b>
           <span className="shrink-0 text-xs" style={{color:"var(--faint)"}}>{ago(h.updatedAt)}</span></span>
          <span className="mt-0.5 block text-xs" style={{color:"var(--dim)"}}>Chapter {h.c.number} / {m.lastNum}</span>
          <span className="mt-2 flex items-center gap-2.5">
           <span className="h-1 flex-1 overflow-hidden rounded-full" style={{background:"var(--border)"}}>
            <span className="progress-fill block h-full rounded-full" style={{transform:`scaleX(${Math.min(100,Math.max(0,pct))/100})`,background:"linear-gradient(90deg,var(--accent-deep),var(--accent2))"}}/></span>
           <span className="shrink-0 text-[11px]" style={{color:"var(--faint)"}}>
            {m.caughtUp?<span className="rounded px-1.5 py-0.5 font-semibold" style={{background:"var(--input)",color:"var(--dim)"}}>Caught up</span>
             :progLabel}</span>
          </span>
         </button>
         <button className="!p-1.5 shrink-0" aria-label={`Remove ${h.s.title} from history`} style={{color:"var(--faint)"}}
          onClick={()=>act("deleteHistory",{id:h.id})}><Icon n="dots" size={17}/></button>
        </div>;})}
       </div>
      </section>))
      :histQ.trim()?emptyCard("search","No history matches","Try a different title or chapter number.")
      :emptyCard("clock","No history yet","Chapters you read will collect here, sorted by day.","Explore series",()=>go({name:"explore"}))}
    </div>
   </div>;
  }
  else if(section==="Liked chapters"){
   let liked=data.chapters.filter((c:D)=>data.likedChapterIds.includes(c.id));
   if(savedSort==="Oldest")liked=[...liked].reverse();
   content=<div>
    <button className="chip inline-flex items-center gap-1.5" aria-label="Sort liked chapters"
     onClick={()=>setSavedSort(savedSort==="Oldest"?"Recent":"Oldest")}>
     <Icon n="arrowUp" size={13}/>Liked <span aria-hidden="true">{savedSort==="Oldest"?"↑":"↓"}</span></button>
    <div className="mt-4">{liked.length?<div className="panel divide-y" style={{borderColor:"var(--border)"}}>{liked.map((c:D)=>{const s=seriesById(c.seriesId);return(
      <div key={c.id} className="flex items-center gap-3 p-3">
       <button className="w-10 shrink-0" onClick={()=>s&&openSeries(s.id)} aria-label={`Open ${s?.title}`}>{s&&<Cover s={s} small/>}</button>
       <button className="min-w-0 flex-1 text-left" onClick={()=>s&&openChapter(s.id,c.id)}>
        <b className="block truncate text-sm">{s?.title} — Chapter {c.number}</b>
        <span className="text-xs" style={{color:"var(--dim)"}}>{c.title}</span></button>
       <button className="ghost shrink-0 text-sm" onClick={()=>act("likeChapter",{id:c.id})}>Unlike</button></div>);})}</div>
     :emptyCard("arrowUp","No liked chapters yet","Like a chapter while reading and it'll be kept here.")}</div>
   </div>;
  }
  else if(section==="Favorite characters"){
   const favs=data.characters.filter((c:D)=>data.favCharIds.includes(c.id));
   content=<div>
    <div className="flex justify-end">
     <button className="chip inline-flex items-center gap-1.5" aria-label="Sort favorite characters"
      onClick={()=>showToast("Sorted by date favorited.")}>
      <Icon n="calendar" size={13}/>Date favorited <span aria-hidden="true">↓</span></button>
    </div>
    <div className="mt-4">{favs.length?<div className="grid gap-3 sm:grid-cols-2">{favs.map((c:D)=>(
      <div key={c.id} className="panel flex items-center gap-3 p-3"><Avatar u={{username:c.name,hue:c.hue}} img={charPortrait(c,seriesById(c.seriesId)?.title)} size={48}/>
       <span className="min-w-0 flex-1"><b className="block truncate">{c.name}</b>
       <button className="text-xs text-sky-300 hover:underline" onClick={()=>openSeries(c.seriesId)}>{seriesById(c.seriesId)?.title}</button></span>
       <button className="ghost shrink-0 text-sm" onClick={()=>act("favChar",{id:c.id})}>Remove</button></div>))}</div>
     :emptyCard("users","No favorite characters yet","Tap the heart on a character and they'll be kept here.")}</div>
   </div>;
  }
  else if(section==="Notifications"){
   const rows=data.notifications.filter((n:D)=>notifTypeF==="All types"
    ||(notifTypeF==="Unread"&&!n.isRead)
    ||(n.category||"General")===notifTypeF
    ||(notifTypeF==="Groups"&&String(n.category||"").startsWith("Group")));
   content=<div>
    <div className="flex flex-wrap items-center gap-2">
     <h2 className="text-lg font-bold">Notifications</h2>
     {unread>0&&<span className="rounded-md px-2 py-0.5 text-xs font-bold text-white" style={{background:"var(--accent)"}}>{unread} new</span>}
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-2">
     <label className="sr-only" htmlFor="notif-type">Notification type</label>
     <Select id="notif-type" className="inp !w-auto !py-1.5 text-sm" value={notifTypeF} onChange={e=>setNotifTypeF(e.target.value)}>
      {["All types","Unread","New Chapters","Upload Reviews","Groups","Group Applications","Group Invitations","Group Joins","General"].map(t=><option key={t}>{t}</option>)}</Select>
     <button className="ghost inline-flex items-center gap-1.5 !py-1.5 text-sm" onClick={()=>act("notifRead",{})}>
      <Icon n="check" size={14}/>Mark all as read</button>
    </div>
    <div className="mt-4 space-y-3">
     {rows.length?rows.map((n:D)=>{
      const ser=data.series.find((s:D)=>n.text.includes(s.title));
      const chMatch=ser?data.chapters.filter((c:D)=>c.seriesId===ser.id)
        .find((c:D)=>n.text.includes("Ch. "+c.number)||n.text.includes("Chapter "+c.number)):null;
      const lastCh=ser?chaptersOf(ser.id).slice(-1)[0]:null;
      const targetCh=chMatch||lastCh;
      return <article key={n.id} className="panel relative p-3.5" style={{opacity:n.isRead?.72:1}}>
       {!n.isRead&&<span className="absolute -right-1 top-3 h-2.5 w-2.5 rounded-full" style={{background:"var(--accent2)"}} aria-label="Unread"/>}
       <div className="flex items-start gap-3">
        {ser?<button className="w-9 shrink-0" onClick={()=>openSeries(ser.id)} aria-label={`Open ${ser.title}`}><Cover s={ser} small/></button>
         :<span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sky-300" style={{background:"color-mix(in srgb,var(--accent) 15%,transparent)"}}><Icon n="bell" size={17}/></span>}
        <div className="min-w-0 flex-1">
         <p className="text-sm font-semibold leading-snug">{notifText(n)}</p>
         <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs" style={{color:"var(--faint)"}}>
          <span className="rounded-full px-2 py-0.5 font-bold"
           style={{background:"color-mix(in srgb,var(--accent) 18%,transparent)",color:"var(--accent-soft)"}}>
           {n.category||"General"}</span>{ago(n.createdAt)}</p>
         {ser&&<div className="mt-2.5 flex flex-wrap gap-1.5">
          <button className="ghost inline-flex items-center gap-1 !px-2.5 !py-1 text-xs" onClick={()=>openSeries(ser.id)}>Series <Icon n="chev" size={12}/></button>
          {targetCh&&<button className="ghost inline-flex items-center gap-1 !px-2.5 !py-1 text-xs"
           onClick={()=>{act("notifRead",{id:n.id});openChapter(ser.id,targetCh.id);}}>Read Chapter <Icon n="chev" size={12}/></button>}
         </div>}
        </div>
        <span className="flex shrink-0 gap-0.5">
         <button className="!p-1.5" aria-label="Mark notification as read" style={{color:n.isRead?"var(--muted)":"var(--dim)"}}
          onClick={()=>act("notifRead",{id:n.id})}><Icon n="check" size={16}/></button>
         <button className="!p-1.5" aria-label="Dismiss notification" style={{color:"var(--dim)"}}
          onClick={()=>act("notifDelete",{id:n.id})}><Icon n="x" size={16}/></button>
        </span>
       </div>
      </article>;})
      :emptyCard("bell","All caught up","New chapters, replies, and gifts will show up here when they arrive.")}
    </div>
   </div>;
  }
  else if(section==="My comments"){
   const likes=myComments.reduce((a:number,c:D)=>a+(c.likes||0),0);
   const repliesReceived=data.comments.filter((c:D)=>c.parentId&&myComments.some((m:D)=>m.id===c.parentId)).length;
   content=<div>
    <div className="grid grid-cols-4 gap-2 text-center">
     {[[String(myComments.length),"Comments"],[String(likes),"Upvotes"],["0","Downvotes"],[String(repliesReceived),"Replies Received"]].map(([v,l])=>(
      <div key={l} className="panel px-1 py-3">
       <div className="text-lg font-bold">{v}</div>
       <div className="mt-0.5 text-[11px] leading-tight" style={{color:"var(--dim)"}}>{l}</div></div>))}
    </div>
    <div className="mt-3.5 flex flex-wrap gap-1.5">
     <label className="sr-only" htmlFor="mc-source">Comment source</label>
     <Select id="mc-source" className="inp !w-auto !py-1.5 text-sm" defaultValue="Sources">
      {["Sources","Series","Chapters","Lists"].map(t=><option key={t}>{t}</option>)}</Select>
     <label className="sr-only" htmlFor="mc-type">Comment type</label>
     <Select id="mc-type" className="inp !w-auto !py-1.5 text-sm" defaultValue="Types">
      {["Types","Comments","Reviews","Replies"].map(t=><option key={t}>{t}</option>)}</Select>
     <span className="ml-auto inline-flex items-center gap-1.5 text-sm" style={{color:"var(--dim)"}}>Latest <Icon n="sliders" size={14}/></span>
    </div>
    <div className="mt-4">{myComments.length?<div className="space-y-3">{myComments.map((c:D)=>commentBlock(c,true))}</div>
     :emptyCard("msg","You haven't posted any comments yet","Comments you leave on series, chapters and posts collect here.")}</div>
   </div>;
  }
  else if(section==="My posts"){
   const reviews=myComments.filter((c:D)=>c.kind==="review");
   let posts=myPostKind==="Reviews"?[]:myPosts;
   let revs=myPostKind==="Posts"?[]:reviews;
   const sorter=(a:D,b:D)=>myPostSort==="Oldest"?new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime()
    :myPostSort==="Best"?(b.likes||0)-(a.likes||0)
    :myPostSort==="Worst"?(a.likes||0)-(b.likes||0)
    :new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime();
   posts=[...posts].sort(sorter); revs=[...revs].sort(sorter);
   content=<div>
    <div className="flex rounded-[10px] p-1" style={{background:"var(--input)"}} role="tablist" aria-label="My posts kind">
     {[["All",""],["Posts","list"],["Reviews","star"]].map(([t="",icon=""])=>(
      <button key={t} role="tab" aria-selected={myPostKind===t} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium"
       style={myPostKind===t?{background:"var(--raised)",color:"var(--on-raised)"}:{color:"var(--dim)"}} onClick={()=>setMyPostKind(t)}>
       {icon&&<Icon n={icon} size={14}/>}{t}</button>))}
    </div>
    <div className="mt-2.5 flex gap-1.5 overflow-x-auto no-scrollbar" role="tablist" aria-label="My posts sort">
     {[["Newest","clock"],["Oldest","clock"],["Best","arrowUp"],["Worst","arrowUp"]].map(([t="",icon=""])=>(
      <button key={t} role="tab" aria-selected={myPostSort===t} className="chip inline-flex shrink-0 items-center gap-1.5"
       style={myPostSort===t?{background:"var(--input)",borderColor:"var(--muted)",color:"var(--on-raised)"}:{color:"var(--dim)"}}
       onClick={()=>setMyPostSort(t)}><Icon n={icon} size={13}/>{t}</button>))}
    </div>
    <div className="mt-4 space-y-3">
     {posts.map((p:D)=>(
      <article key={"p"+p.id} className="panel p-4"><span className="text-xs" style={{color:"var(--dim)"}}>#{p.channel} · {ago(p.createdAt)} · ♥ {p.likes}</span>
       <p data-no-i18n className="mt-1 whitespace-pre-wrap text-sm">{richText(p.body)}</p></article>))}
     {revs.map((c:D)=>commentBlock(c,true))}
     {!posts.length&&!revs.length&&emptyCard("msg","You haven't posted anything yet","Posts and reviews you write in the forums will collect here.")}
    </div>
   </div>;
  }
  else if(section==="Blocked users"){
   content=<div>
    {data.blocked.length?<div className="space-y-2">{data.blocked.map((name:string)=>(
      <div key={name} className="panel flex items-center gap-3 p-3">{userAvatarLink(name,36)}
       {userLink(name,{className:"flex-1 font-bold"})}<button className="ghost text-sm" onClick={()=>act("block",{name})}>Unblock</button></div>))}</div>
     :<div className="rounded-2xl border border-dashed px-5 py-12 text-center" style={{borderColor:"var(--border-strong)"}}>
       <p className="text-sm" style={{color:"var(--dim)"}}>You haven't blocked anyone.</p></div>}
    <form className="panel mt-4 flex gap-2 p-4" onSubmit={e=>{e.preventDefault();
      if(blockName.trim()){act("block",{name:blockName.trim()});setBlockName("");}}}>
     <input className="inp flex-1" placeholder="Username to block" aria-label="Username to block" value={blockName}
      onChange={e=>setBlockName(e.target.value)} required/>
     <button className="btn shrink-0">Block user</button></form>
   </div>;
  }
  else if(section==="Sign out"){
   content=<div className="panel p-6 text-center"><h3 className="text-lg font-bold">Sign out of Suica?</h3>
    <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>Your library, lists, and progress stay saved on your account.</p>
    <button className="btn mt-4" onClick={signOut}>Sign out</button></div>;
  }
  if(content===null)return notFoundPage("profile page");
  const tabBtn=(label:string,icon:string)=>(
   <button key={label} data-active={section===label?"true":"false"} aria-current={section===label?"page":undefined}
    className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-2 text-sm font-medium transition-colors"
    style={section===label
     ?{background:"var(--surface-alt)",borderColor:"var(--border-strong)",color:"var(--on-raised)"}
     :{background:"transparent",borderColor:"transparent",color:"var(--dim)"}}
    onClick={()=>go({name:"profile",section:label})}>
    <Icon n={icon} size={16}/>{label}
    {label==="Notifications"&&unread>0&&<span className="rounded-full px-1.5 text-[10px] font-bold text-white" style={{background:"var(--accent)"}}>{unread}</span>}
   </button>);
  return <main className="mx-auto max-w-[1170px] px-4 pb-6 sm:px-4">
   {/* Tab profil HP: baris geser dengan padding tepi 16px selaras
       konten (tab pertama/terakhir tidak terpotong), latar opak
       supaya teks di bawahnya tidak tembus saat scroll. */}
   <div ref={profileTabsRef} className="profile-mobile-tabs sticky z-30 -mx-4 overflow-x-auto border-b px-4 py-2 no-scrollbar [scroll-padding-inline:1rem] lg:hidden"
    style={{background:"var(--bg)",borderColor:"var(--border-soft)"}} role="navigation" aria-label="Profile sections">
    <div className="flex w-max gap-1 pr-4">
     {PROFILE_SECTIONS.filter(([label])=>label!=="Sign out").map(([label,icon])=>tabBtn(label,icon))}
    </div>
   </div>
   <div className="mt-2 grid gap-5 lg:mt-4 lg:grid-cols-[230px_1fr]">
    <aside className="hidden lg:sticky lg:top-20 lg:block lg:self-start">
     <div className="panel mb-3 flex items-center gap-3 p-3"><Avatar u={me} size={44}/>
      <span className="min-w-0"><b className="block truncate">{dname(me)}</b>
      <span className="text-xs" style={{color:"var(--dim)"}}>Level {level(me.exp)} · {fmt(me.exp)} EXP</span></span></div>
     <nav className="panel flex max-h-[70vh] flex-col gap-0.5 overflow-y-auto p-2" aria-label="Profile sections">
      {PROFILE_SECTIONS.map(([label,icon])=>(
       <button key={label} aria-current={section===label?"page":undefined}
        className="nav-btn flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium"
        style={section===label?{background:"var(--accent)",color:"var(--on-accent)"}:{color:label==="Sign out"?"var(--danger-soft)":"var(--text-soft)"}}
        onClick={()=>go({name:"profile",section:label})}>
        <Icon n={icon} size={16}/>{label}
        {label==="Notifications"&&unread>0&&<span className="ml-auto rounded-full px-1.5 text-[10px] font-bold text-white" style={{background:"var(--accent)"}}>{unread}</span>}
       </button>))}
     </nav></aside>
    <section key={section} data-anim="profile-content" className="anim-content min-w-0">
     <h1 className={`mb-4 text-[22px] font-bold tracking-tight ${hideMobileTitle?"sr-only lg:not-sr-only":""}`}>
      {section==="Settings"?"Account settings":section}</h1>
     {content}
    </section>
   </div></main>;
 };



 if(q.isPending)return <div className="min-h-screen" style={{background:"var(--bg)"}} aria-busy="true" aria-label="Loading Suica">
  <SafeAreaTopScrim backgroundColor="var(--bg)"/>
  <div className="border-b pt-safe" style={{borderColor:"var(--border)"}}><div className="mx-auto flex h-14 max-w-[1170px] items-center gap-3 px-4">
   <span className="text-lg font-black tracking-[0.14em]">{siteName.toUpperCase()}</span><div className="skeleton mx-auto hidden h-9 w-full max-w-md md:block"/><div className="skeleton ml-auto h-9 w-24"/></div></div>
  <main className="mx-auto max-w-[1170px] px-4 sm:px-4">
   <div className="skeleton mt-4 h-44 w-full sm:h-52"/>
   <div className="skeleton mt-8 h-6 w-48"/>
   <div className="mt-3 flex gap-3 overflow-hidden">{[0,1,2,3,4,5].map(i=><div key={i} className="w-[128px] shrink-0 sm:w-[150px]"><div className="skeleton w-full" style={{aspectRatio:"2/3"}}/><div className="skeleton mt-2 h-4 w-4/5"/><div className="skeleton mt-1.5 h-3 w-3/5"/></div>)}</div>
   <div className="skeleton mt-8 h-6 w-56"/>
   <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">{[0,1,2,3,4,5].map(i=><div key={i}><div className="skeleton w-full" style={{aspectRatio:"2/3"}}/><div className="skeleton mt-2 h-4 w-4/5"/></div>)}</div>
   <p className="sr-only">Loading your library…</p></main></div>;
 if(q.error)return <div className="min-h-screen flex items-center justify-center p-6 text-center" style={{background:"var(--bg)"}}><div><p className="mb-3">Could not load Suica.</p><button className="btn" onClick={()=>q.refetch()}>Retry</button></div></div>;
 // Deep link opaque yang belum ter-resolve: tampilkan loading sebentar
 // (efek router me-resolve-nya), jangan kedip halaman 404.
 if(needsResolve(view))return <div className="min-h-screen flex items-center justify-center p-6 text-center" style={{background:"var(--bg)",color:"var(--dim)"}} aria-busy="true">Loading…</div>;
 // ---------- Shell ----------
 if(site.maintenance&&me?.role!=="admin")return <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center" style={{background:"var(--bg)",color:"var(--text)"}}>
  <SafeAreaTopScrim backgroundColor="var(--bg)"/>
  <span className="flex h-16 w-16 items-center justify-center rounded-full text-sky-300" style={{background:"color-mix(in srgb,var(--accent) 16%,transparent)"}}><Icon n="settings" size={30}/></span>
  <div className="mt-4 text-xl font-black tracking-[0.18em]">{siteName.toUpperCase()}</div>
  <h1 className="mt-2 text-2xl font-black">Under maintenance</h1>
  <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed" style={{color:"var(--dim)"}}>{site.maintenanceMessage||"We will be back soon."}</p>
  <div className="mt-6 flex gap-2">
   {me?<button className="ghost" onClick={signOut}>Sign out ({dname(me)})</button>
    :<button className="btn" onClick={()=>{setAuthMode("login");setAuthOpen(true);}}>Admin sign in</button>}
   <button className="ghost" onClick={()=>q.refetch()}>Check again</button></div>
  {modals}
 </div>;
 return <div className="min-h-screen" style={{background:view.name==="reader"?"#000":"var(--bg)",color:"var(--text)"}}>
  <SafeAreaTopScrim backgroundColor={view.name==="reader"?"#000":"var(--bg)"}/>
  {header}
  {appReturnUrl&&<div className="border-b px-4 py-3 text-center text-sm" style={{borderColor:"var(--border)",background:"var(--surface-alt)"}}>
   Sudah masuk. <a className="btn ml-2 inline-block !px-4 !py-2" href={appReturnUrl}>Kembali ke aplikasi Suica</a></div>}
  {site.maintenance&&me?.role==="admin"&&view.name!=="reader"&&<div className="border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-center text-sm text-amber-200">
   Maintenance mode is ON — readers see the maintenance screen. <button className="font-semibold underline" onClick={()=>go({name:"admin"})}>Manage in Admin Dashboard</button></div>}
  <div key={[view.name,view.id??"",view.chapterId??"",view.groupId??"",view.seriesId??""].join("-")} data-anim="page" className="anim-page">
  {view.name==="home"&&homePage()}
  {view.name==="explore"&&explorePage()}
  {view.name==="foryou"&&forYouPage()}
  {view.name==="series"&&seriesPage(view.id)}
  {view.name==="seriesEdit"&&editSeriesPage(view.id)}
  {view.name==="reader"&&readerPage(view.seriesId,view.chapterId)}
  {view.name==="lists"&&listsPage()}
  {view.name==="list"&&listDetailPage(view.id)}
  {view.name==="groups"&&groupsPage()}
  {view.name==="group"&&groupDetailPage(view.id)}
  {view.name==="groupPost"&&groupPostPage(view.id)}
  {view.name==="leaderboard"&&leaderboardPage()}
  {view.name==="community"&&communityPage()}
  {view.name==="communityPost"&&communityPage(view.id)}
  {view.name==="upload"&&uploadPage()}
  {view.name==="seriesRequest"&&seriesRequestPage()}
  {view.name==="premium"&&premiumPage()}
  {view.name==="doc"&&docPage(view.id)}
  {view.name==="profile"&&profilePage(view.section||"Overview")}
  {view.name==="userProfile"&&userProfilePage(view.id)}
  {view.name==="admin"&&adminPage()}
  {!["home","explore","foryou","series","seriesEdit","reader","lists","list","groups","group","groupPost","leaderboard","community","communityPost","upload","seriesRequest","premium","doc","profile","userProfile","admin"].includes(view.name)&&notFoundPage("page")}
  </div>
  {footer}
  {view.name!=="reader"&&view.name!=="premium"&&<div className="px-4">{adSlot("below content")}</div>}
  {view.name!=="reader"&&view.name!=="premium"&&<>
   <div className="h-20 md:hidden" aria-hidden="true"/>
   <nav className="tabbar fixed inset-x-3 bottom-safe-offset-3 z-40 md:hidden" aria-label="Main">
    <div className="relative mx-auto flex max-w-md items-stretch justify-around rounded-full border px-2 py-1.5 shadow-2xl" style={{background:"var(--surface)",borderColor:"var(--border-strong)"}}>
     {(()=>{const items:D[]=[["home","Home","home",()=>go({name:"home"})],["compass","Explore","explore",()=>go({name:"explore"})],["bookmark","Library","profile",()=>me?go({name:"profile",section:"Bookmarks"}):setAuthOpen(true)],["msg","Community","community",()=>{setCommMobileView("list");go({name:"community"});}],["user","Profile","profile2",()=>me?go({name:"profile",section:"Overview"}):setAuthOpen(true)]];
      // Tujuan tap (pendingView) yang ditampilkan, jadi pill mulai meluncur
      // pada frame yang sama dengan jari terangkat, bukan 92ms kemudian.
      const shown=pendingView||view;
      const isActive=(key:string)=>(key==="home"&&shown.name==="home")||(key==="explore"&&shown.name==="explore")||(key==="community"&&(shown.name==="community"||shown.name==="communityPost"))||(key==="profile"&&shown.name==="profile"&&shown.section==="Bookmarks")||(key==="profile2"&&((shown.name==="profile"&&shown.section!=="Bookmarks")||shown.name==="userProfile"));
      const activeIdx=items.findIndex(([, ,key]:D)=>isActive(key));
      return <>
       <span className="tabbar-ind" aria-hidden="true"
        style={{transform:`translateX(${Math.max(0,activeIdx)*100}%)`,opacity:activeIdx>=0?1:0}}><span/></span>
       {items.map(([icon,label,key,fn]:D,i:number)=>{
        const active=i===activeIdx;
        return <button key={key} aria-label={label} className="tabbar-btn flex flex-1 items-center justify-center rounded-full py-2"
         style={active?{color:"var(--on-raised)",transform:"scale(1.1)"}:{color:"var(--dim)",transform:"scale(1)"}}
         aria-current={active?"page":undefined} onClick={fn}>
         <Icon n={icon} size={24}/></button>;})}
      </>;})()}
    </div></nav></>}
  {modals}
 </div>;
}
