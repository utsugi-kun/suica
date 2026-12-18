// Suica server actions: auth and all user interactions. Clean install: no dummy seed data.
import { defineAction, z, type ActionsModule, type Ctx } from "./sdk";
import { asc, desc, eq, and } from "drizzle-orm";
import * as s from "./schema";

function hash(p:string){let h=5381;for(let i=0;i<200;i++){for(const c of p)h=((h*33)^c.charCodeAt(0))>>>0;}return "h"+h.toString(36);}
const DAY=86400000;
async function me(ctx:Ctx,token:string){if(!token)return null;const db=ctx.db<typeof s>();const [sess]=await db.select().from(s.sessions).where(eq(s.sessions.token,token));if(!sess)return null;
 // Session lifetime (admin setting, days; 0 = never expires).
 const site=await getSite(ctx).catch(()=>null);
 if(site&&site.sessionLifetimeDays>0&&Date.now()-sess.createdAt.getTime()>site.sessionLifetimeDays*DAY){
  await db.delete(s.sessions).where(eq(s.sessions.token,token));return null;}
 const [u]=await db.select().from(s.users).where(eq(s.users.id,sess.userId));return u??null;}
async function pub(ctx:Ctx,u:typeof s.users.$inferSelect){return{id:u.id,username:u.username,role:u.role,bio:u.bio,hue:u.hue,avatarUrl:u.avatarBlobKey?await ctx.blobs.getUrl(u.avatarBlobKey).catch(()=>null):null,bannerUrl:u.bannerBlobKey?await ctx.blobs.getUrl(u.bannerBlobKey).catch(()=>null):null,exp:u.exp,createdAt:u.createdAt.toISOString()};}
async function pubMe(ctx:Ctx,u:typeof s.users.$inferSelect){return{...(await pub(ctx,u)),email:u.email};}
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
// Animated = more than one GIF graphic-control block, or a WebP ANIM chunk.
// The original bytes are stored untouched, so animation always survives.
function isAnimatedImage(b:Uint8Array,mime:string):boolean{
 if(mime==="image/gif"){let n=0;for(let i=0;i+1<b.length;i++)
   if(b[i]===0x21&&b[i+1]===0xf9){n++;if(n>1)return true;}return false;}
 if(mime==="image/webp"){for(let i=12;i+3<b.length;i++)
   if(b[i]===0x41&&b[i+1]===0x4e&&b[i+2]===0x49&&b[i+3]===0x4d)return true;}
 return false;}
async function notify(ctx:Ctx,userId:number,text:string,category="General",force=false){
 if(!force){
  const site=await getSite(ctx);
  if(!site.notificationsEnabled)return;
  const bucket=category==="New Chapters"?"notifNewChaptersEnabled"
   :category==="Upload Reviews"?"notifUploadReviewsEnabled"
   :category.startsWith("Group")?"notifGroupsEnabled"
   :category==="Account"||category==="Moderation"?"notifAccountEnabled"
   :"notifSocialEnabled";
  if(!site[bucket])return;}
 await ctx.db<typeof s>().insert(s.notifications).values({userId,text,category});}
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
  await notify(ctx,m.userId,"New chapter: "+ser.title+" Ch. "+ch.number,"New Chapters");}
async function promoteScheduled(ctx:Ctx){
 const db=ctx.db<typeof s>();const now=Date.now();
 const due=(await db.select().from(s.chapters)).filter(c=>c.status==="scheduled"&&c.scheduledAt&&c.scheduledAt.getTime()<=now);
 for(const ch of due){await publishChapterRow(ctx,ch);
  if(ch.uploaderId)await notify(ctx,ch.uploaderId,"Your scheduled chapter "+ch.number+" is now published.","Upload Reviews");}}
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
const emailConfigured=(site:SiteSettings)=>site.emailProvider==="brevo"&&!!site.emailApiKey&&!!site.emailSenderEmail;
async function addExp(ctx:Ctx,userId:number,n:number){const db=ctx.db<typeof s>();const [u]=await db.select().from(s.users).where(eq(s.users.id,userId));if(u)await db.update(s.users).set({exp:u.exp+n}).where(eq(s.users.id,userId));}
// Toggles an id inside a comma-separated pref (likedLists, savedLists, ...). Returns the new on/off state.
async function toggleIdPref(ctx:Ctx,userId:number,key:string,id:number):Promise<boolean>{
 const db=ctx.db<typeof s>();
 const [row]=await db.select().from(s.prefs).where(and(eq(s.prefs.userId,userId),eq(s.prefs.key,key)));
 const cur=(row?.value||"").split(",").filter(Boolean);const has=cur.includes(String(id));
 const next=has?cur.filter(x=>x!==String(id)):[...cur,String(id)];
 await db.delete(s.prefs).where(and(eq(s.prefs.userId,userId),eq(s.prefs.key,key)));
 await db.insert(s.prefs).values({userId,key,value:next.join(",")});
 return !has;
}
async function removeIdPref(ctx:Ctx,userId:number,key:string,id:number):Promise<boolean>{
 const db=ctx.db<typeof s>();
 const [row]=await db.select().from(s.prefs).where(and(eq(s.prefs.userId,userId),eq(s.prefs.key,key)));
 const cur=(row?.value||"").split(",").filter(Boolean);if(!cur.includes(String(id)))return false;
 await db.delete(s.prefs).where(and(eq(s.prefs.userId,userId),eq(s.prefs.key,key)));
 await db.insert(s.prefs).values({userId,key,value:cur.filter(x=>x!==String(id)).join(",")});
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
 publicApiKeysEnabled:boolean;premiumPageEnabled:boolean;premiumPriceText:string;
 premiumPerksText:string;
 savedMediaQuota:number;commentImageAttachmentsEnabled:boolean;
 adminTwoFactorRequired:boolean;emailVerificationRequired:boolean;
 sessionLifetimeDays:number;
 emailProvider:string;emailSenderName:string;emailSenderEmail:string;emailApiKey:string;
 smtpHost:string;smtpPort:number;smtpUser:string;smtpPass:string;
 paymentProvider:string;paymentPublicKey:string;paymentSecretKey:string;
};
const SITE_DEFAULTS:SiteSettings={
 siteName:"Suica",tagline:"Read manga, manhwa, manhua, and novels. Track your library, build lists, and join the community.",
 announcement:"",announcementOn:false,maintenance:false,
 maintenanceMessage:"Suica is down for scheduled maintenance. We will be back soon.",
 registrationOpen:true,uploadApproval:false,commentsOpen:true,defaultContent:"safe",
 customGenres:[],customTags:[],
 seoDescription:"Read manga, manhwa, manhua, and novels on Suica. Track your library, build lists, and join the community.",
 seoKeywords:"manga, manhwa, manhua, novel, webtoon, light novel",
 footerText:"",rulesText:"",logoUrl:"",faviconUrl:"",footerLinks:"",guideText:"",
 defaultTheme:"Classic",homeRailsDefault:[],
 chapterMaxPages:200,chapterPageMaxMb:4,chapterMaxTotalMb:300,
 newUploaderDailyCap:5,trustedAutoApprovedChapters:10,
 scheduledReleasesEnabled:true,seriesRequestsEnabled:true,groupCreationEnabled:true,
 groupCapPerUser:50,groupChatReputationGate:10,dmEnabled:true,communityPostingEnabled:true,
 leaderboardEnabled:true,commentMaxLength:2000,autoHideReportThreshold:0,
 notificationsEnabled:true,notifNewChaptersEnabled:true,notifUploadReviewsEnabled:true,
 notifGroupsEnabled:true,notifSocialEnabled:true,notifAccountEnabled:true,
 publicApiKeysEnabled:true,premiumPageEnabled:true,
 premiumPriceText:"",premiumPerksText:"",savedMediaQuota:2000,commentImageAttachmentsEnabled:true,
 adminTwoFactorRequired:false,emailVerificationRequired:false,sessionLifetimeDays:30,
 emailProvider:"none",emailSenderName:"Suica",emailSenderEmail:"",emailApiKey:"",
 smtpHost:"",smtpPort:587,smtpUser:"",smtpPass:"",
 paymentProvider:"none",paymentPublicKey:"",paymentSecretKey:"",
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
 const THEME_NAMES=["Classic","Midnight","Void","Graphite","Plum","Ash","Jade","Snowfall","Gingerbread"];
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
  trustedAutoApprovedChapters:num("trustedAutoApprovedChapters",10,0,1000),
  scheduledReleasesEnabled:bool("scheduledReleasesEnabled",true),
  seriesRequestsEnabled:bool("seriesRequestsEnabled",true),
  groupCreationEnabled:bool("groupCreationEnabled",true),
  groupCapPerUser:num("groupCapPerUser",50,1,500),
  groupChatReputationGate:num("groupChatReputationGate",10,0,100000),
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
  premiumPageEnabled:bool("premiumPageEnabled",true),
  premiumPriceText:str("premiumPriceText",""),premiumPerksText:str("premiumPerksText",""),
  savedMediaQuota:num("savedMediaQuota",2000,1,100000),
  commentImageAttachmentsEnabled:bool("commentImageAttachmentsEnabled",true),
  adminTwoFactorRequired:bool("adminTwoFactorRequired",false),
  emailVerificationRequired:bool("emailVerificationRequired",false),
  sessionLifetimeDays:num("sessionLifetimeDays",30,0,365),
  emailProvider:str("emailProvider","none"),emailSenderName:str("emailSenderName","Suica"),
  emailSenderEmail:str("emailSenderEmail",""),emailApiKey:str("emailApiKey",""),
  smtpHost:str("smtpHost",""),smtpPort:Number(raw.smtpPort)||587,
  smtpUser:str("smtpUser",""),smtpPass:str("smtpPass",""),
  paymentProvider:str("paymentProvider","none"),
  paymentPublicKey:str("paymentPublicKey",""),paymentSecretKey:str("paymentSecretKey",""),
 };
}
async function setSite(ctx:Ctx,key:string,value:string){
 const db=ctx.db<typeof s>();
 await db.delete(s.siteSettings).where(eq(s.siteSettings.key,key));
 await db.insert(s.siteSettings).values({key,value});
}
function publicSite(site:SiteSettings){
 return{siteName:site.siteName,tagline:site.tagline,announcement:site.announcement,
  announcementOn:site.announcementOn,maintenance:site.maintenance,
  maintenanceMessage:site.maintenanceMessage,registrationOpen:site.registrationOpen,
  uploadApproval:site.uploadApproval,commentsOpen:site.commentsOpen,
  defaultContent:site.defaultContent,customGenres:site.customGenres,customTags:site.customTags,
  seoDescription:site.seoDescription,seoKeywords:site.seoKeywords,
  footerText:site.footerText,rulesText:site.rulesText,logoUrl:site.logoUrl,
  faviconUrl:site.faviconUrl,footerLinks:site.footerLinks,guideText:site.guideText,
  defaultTheme:site.defaultTheme,homeRailsDefault:site.homeRailsDefault,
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
  premiumPageEnabled:site.premiumPageEnabled,premiumPriceText:site.premiumPriceText,
  premiumPerksText:site.premiumPerksText,
  savedMediaQuota:site.savedMediaQuota,
  commentImageAttachmentsEnabled:site.commentImageAttachmentsEnabled,
  adminTwoFactorRequired:site.adminTwoFactorRequired,
  emailVerificationRequired:site.emailVerificationRequired,
  sessionLifetimeDays:site.sessionLifetimeDays,
  emailConfigured:emailConfigured(site),
  paymentConfigured:site.paymentProvider!=="none"&&!!site.paymentPublicKey};
}
async function audit(ctx:Ctx,adminId:number,action:string,detail:string){
 await ctx.db<typeof s>().insert(s.auditLog).values({adminId,action,detail:detail.slice(0,500)});
}
// Real email only through Brevo's HTTPS API. SMTP credentials can be stored by
// the admin, but this hosted runtime has no raw SMTP socket, so SMTP sending
// honestly reports as not connected instead of pretending to deliver.
async function sendEmail(site:SiteSettings,to:string,subject:string,text:string):Promise<{ok:boolean;message:string}>{
 if(site.emailProvider==="smtp")return{ok:false,message:"SMTP settings are saved, but SMTP sending is not connected in this hosted runtime. Use Brevo to send real email."};
 if(site.emailProvider!=="brevo"||!site.emailApiKey||!site.emailSenderEmail)
  return{ok:false,message:"Email is not connected yet. Add a Brevo API key and sender in Admin → Email."};
 try{
  const res=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",
   headers:{"api-key":site.emailApiKey,"content-type":"application/json",accept:"application/json"},
   body:JSON.stringify({sender:{name:site.emailSenderName||site.siteName,email:site.emailSenderEmail},
    to:[{email:to}],subject,textContent:text})});
  if(res.ok)return{ok:true,message:"Email sent to "+to+" via Brevo."};
  const body=await res.text().catch(()=>"");
  return{ok:false,message:"Brevo rejected the email ("+res.status+"). "+body.slice(0,180)};
 }catch{return{ok:false,message:"Could not reach Brevo. Check the API key and try again."};}
}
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
async function verifyTotp(secret:string,code:string):Promise<boolean>{
 const clean=String(code||"").replace(/\s/g,"");
 if(!/^\d{6}$/.test(clean))return false;
 const now=Date.now();
 for(const drift of[-30000,0,30000])if(await totpCode(secret,now+drift)===clean)return true;
 return false;
}
async function sha256Hex(text:string):Promise<string>{
 const buf=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
 return[...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
async function setPref(ctx:Ctx,userId:number,key:string,value:string){
 const db=ctx.db<typeof s>();
 await db.delete(s.prefs).where(and(eq(s.prefs.userId,userId),eq(s.prefs.key,key)));
 if(value!=="")await db.insert(s.prefs).values({userId,key,value});
}
async function getPref(ctx:Ctx,userId:number,key:string):Promise<string>{
 const [row]=await ctx.db<typeof s>().select().from(s.prefs)
  .where(and(eq(s.prefs.userId,userId),eq(s.prefs.key,key)));
 return row?.value||"";
}
// Scanlator/uploader groups are verified production teams. Roles:
// Leader > Administrator > Uploader > Member. Only Uploader and above may
// publish under the group; plain Members can read, post, and chat but not
// upload. Friends groups never grant upload.
const UPLOAD_GROUP_TYPES=["Uploader","Scanlator"];
const GROUP_ROLES=["Leader","Administrator","Uploader","Member"];
const normRole=(r:string)=>r==="Moderator"?"Administrator":GROUP_ROLES.includes(r)?r:"Member";
const roleRank=(r:string)=>({Leader:4,Administrator:3,Moderator:3,Uploader:2,Member:1} as Record<string,number>)[r]||0;
const UPLOAD_DENIED="Only uploaders can publish series and chapters: you need the Uploader role (or higher) in a scanlator/uploader group. Start your own group from Upload, or ask a group leader to invite you as an Uploader.";
async function groupRoleOf(ctx:Ctx,group:typeof s.groups.$inferSelect,user:typeof s.users.$inferSelect):Promise<string>{
 if(user.role==="admin")return "Leader";
 if(group.ownerId===user.id)return "Leader";
 const [mem]=await ctx.db<typeof s>().select().from(s.groupMembers)
  .where(and(eq(s.groupMembers.groupId,group.id),eq(s.groupMembers.userId,user.id)));
 return mem?normRole(mem.role):"";
}
async function uploadGroupsForUser(ctx:Ctx,user:typeof s.users.$inferSelect){
 const db=ctx.db<typeof s>();
 const [allGroups,memberships]=await Promise.all([
  db.select().from(s.groups),
  db.select().from(s.groupMembers).where(eq(s.groupMembers.userId,user.id))]);
 const roleByGroup=new Map(memberships.map(m=>[m.groupId,normRole(m.role)]));
 return allGroups.filter(g=>UPLOAD_GROUP_TYPES.includes(g.type)
  &&(user.role==="admin"||g.ownerId===user.id||roleRank(roleByGroup.get(g.id)||"")>=2));
}
async function groupCountOf(ctx:Ctx,userId:number){
 const rows=await ctx.db<typeof s>().select().from(s.groupMembers)
  .where(eq(s.groupMembers.userId,userId));
 return rows.length;
}
// Chapter/series source chosen at upload: a group the uploader publishes
// under, the uploader themself, Official (admin only), or a credited
// translator name. The same chapter number may exist once per source.
async function resolveSource(ctx:Ctx,user:typeof s.users.$inferSelect,p:any){
 const type=["group","user","official","credit"].includes(String(p.sourceType))
  ?String(p.sourceType):(Number(p.groupId)?"group":user.role==="admin"?"user":"group");
 if(type==="official"){
  if(user.role!=="admin")return{ok:false as const,message:"Only admins can publish as Official.",group:null,sourceType:type,sourceName:"Official"};
  return{ok:true as const,message:"",group:null,sourceType:type,sourceName:"Official"};}
 if(type==="credit"){
  const name=String(p.sourceName||"").trim().slice(0,60);
  if(name.length<2)return{ok:false as const,message:"Enter the translator credit for this source (e.g. the scanlation team name).",group:null,sourceType:type,sourceName:name};
  const access=await requireUploadAccess(ctx,user,0);
  if(!access.ok)return{ok:false as const,message:access.message,group:null,sourceType:type,sourceName:name};
  return{ok:true as const,message:"",group:null,sourceType:type,sourceName:name};}
 if(type==="user"){
  const access=await requireUploadAccess(ctx,user,0);
  if(!access.ok)return{ok:false as const,message:access.message,group:null,sourceType:type,sourceName:user.username};
  return{ok:true as const,message:"",group:null,sourceType:type,sourceName:user.username};}
 const access=await requireUploadAccess(ctx,user,p.groupId);
 if(!access.ok)return{ok:false as const,message:access.message,group:null,sourceType:type,sourceName:""};
 if(!access.group)return{ok:false as const,message:"Choose one of your uploader groups as the source, or publish as yourself.",group:null,sourceType:type,sourceName:""};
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
 return{ok:true as const,message:"",group:user.role==="admin"?null:(groups[0]??null)};
}
async function canManageSeries(ctx:Ctx,user:typeof s.users.$inferSelect,ser:typeof s.series.$inferSelect){
 if(user.role==="admin")return true;
 const groups=await uploadGroupsForUser(ctx,user);
 if(!groups.length)return false;
 return ser.uploaderId===user.id||groups.some(g=>g.id===ser.groupId);
}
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
  await db.delete(s.comments).where(eq(s.comments.chapterId,c.id));
  await db.delete(s.likedChapters).where(eq(s.likedChapters.chapterId,c.id));
  await db.delete(s.chapterReads).where(eq(s.chapterReads.chapterId,c.id));
  await db.delete(s.history).where(eq(s.history.chapterId,c.id));
 }
 await db.delete(s.chapters).where(eq(s.chapters.seriesId,id));
 await db.delete(s.comments).where(eq(s.comments.seriesId,id));
 await db.delete(s.bookmarks).where(eq(s.bookmarks.seriesId,id));
 await db.delete(s.ratings).where(eq(s.ratings.seriesId,id));
 await db.delete(s.listItems).where(eq(s.listItems.seriesId,id));
 await db.delete(s.moments).where(eq(s.moments.seriesId,id));
 await db.delete(s.history).where(eq(s.history.seriesId,id));
 const chars=await db.select().from(s.characters).where(eq(s.characters.seriesId,id));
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
 const myLists=await db.select().from(s.lists).where(eq(s.lists.userId,id));
 for(const l of myLists){
  await db.delete(s.listItems).where(eq(s.listItems.listId,l.id));
  await db.delete(s.comments).where(eq(s.comments.listId,l.id));
  await db.delete(s.lists).where(eq(s.lists.id,l.id));
 }
 await db.delete(s.bookmarks).where(eq(s.bookmarks.userId,id));
 await db.delete(s.ratings).where(eq(s.ratings.userId,id));
 await db.delete(s.notifications).where(eq(s.notifications.userId,id));
 await db.delete(s.history).where(eq(s.history.userId,id));
 await db.delete(s.groupMembers).where(eq(s.groupMembers.userId,id));
 await db.delete(s.groupFollows).where(eq(s.groupFollows.userId,id));
 await db.delete(s.groupInvites).where(eq(s.groupInvites.toUserId,id));
 await db.delete(s.groupInvites).where(eq(s.groupInvites.fromUserId,id));
 await db.delete(s.sourceVotes).where(eq(s.sourceVotes.userId,id));
 await db.delete(s.chapterReads).where(eq(s.chapterReads.userId,id));
 await db.delete(s.favChars).where(eq(s.favChars.userId,id));
 await db.delete(s.likedChapters).where(eq(s.likedChapters.userId,id));
 await db.delete(s.prefs).where(eq(s.prefs.userId,id));
 await db.delete(s.moments).where(eq(s.moments.userId,id));
 await db.delete(s.blocked).where(eq(s.blocked.userId,id));
 await db.delete(s.comments).where(eq(s.comments.userId,id));
 await db.delete(s.posts).where(eq(s.posts.userId,id));
 await db.delete(s.reports).where(eq(s.reports.userId,id));
 await db.delete(s.uploaderGroupApplications).where(eq(s.uploaderGroupApplications.userId,id));
 await db.delete(s.seriesRequests).where(eq(s.seriesRequests.userId,id));
 await db.update(s.chapters).set({uploaderId:null}).where(eq(s.chapters.uploaderId,id));
 await db.delete(s.sessions).where(eq(s.sessions.userId,id));
 await db.update(s.groups).set({ownerId:null}).where(eq(s.groups.ownerId,id));
 await db.update(s.series).set({uploaderId:null}).where(eq(s.series.uploaderId,id));
 await db.delete(s.users).where(eq(s.users.id,id));
}

const ok=z.object({ok:z.boolean(),message:z.string(),token:z.string().optional(),data:z.string().optional()});
export const Actions={
 bootstrap:defineAction({description:"Loads the full Suica catalog and the signed-in user's data.",request:z.object({token:z.string().default("")}),response:z.object({data:z.string()}),async handler(ctx,args){
  await promoteScheduled(ctx);const db=ctx.db<typeof s>();const user=await me(ctx,args.token);const site=await getSite(ctx);
  const [allSeries,allChapters,allUsers,allComments,allLists,allItems,allGroups,allChars,allPosts,allMoments,allGroupPosts,allGroupMembers,allGroupEmojis]=await Promise.all([
   db.select().from(s.series).orderBy(desc(s.series.updatedAt)),db.select().from(s.chapters).orderBy(asc(s.chapters.number)),
   db.select().from(s.users).orderBy(desc(s.users.exp)),db.select().from(s.comments).orderBy(desc(s.comments.createdAt)).limit(600),
   db.select().from(s.lists).orderBy(desc(s.lists.createdAt)),db.select().from(s.listItems),db.select().from(s.groups),
   db.select().from(s.characters),db.select().from(s.posts).orderBy(desc(s.posts.createdAt)).limit(400),db.select().from(s.moments).orderBy(desc(s.moments.createdAt)).limit(200),
   db.select().from(s.groupPosts).orderBy(desc(s.groupPosts.createdAt)),db.select().from(s.groupMembers),
   db.select().from(s.groupEmojis).orderBy(asc(s.groupEmojis.name))]);
  const [allInvites,allVotes,allReads]=await Promise.all([
   db.select().from(s.groupInvites).orderBy(desc(s.groupInvites.createdAt)),
   db.select().from(s.sourceVotes),db.select().from(s.chapterReads)]);
  // Uploader points: one per chapter a reader finished (90%+), credited to
  // the chapter's uploader and its group. Derived live, never double-counted
  // because chapter_reads holds one row per reader+chapter.
  const chapterById=new Map(allChapters.map(c=>[c.id,c]));
  const userPoints=new Map<number,number>();const groupPoints=new Map<number,number>();
  for(const r of allReads){const ch=chapterById.get(r.chapterId);if(!ch)continue;
   if(ch.uploaderId)userPoints.set(ch.uploaderId,(userPoints.get(ch.uploaderId)||0)+1);
   if(ch.groupId)groupPoints.set(ch.groupId,(groupPoints.get(ch.groupId)||0)+1);}
  let mine:any={bookmarks:[],ratings:[],notifications:[],history:[],groupIds:[],groupFollowIds:[],favCharIds:[],likedChapterIds:[],prefs:{},moments:[],blocked:[],uploaderApplications:[],seriesRequests:[],uploadGroupIds:[],canUpload:false,groupInvites:[],uploadStats:{trusted:false,submittedToday:0,cap:site.newUploaderDailyCap}};
  if(user){const uid=user.id;const [b,r,n,h,gm,fc,lc,p,mo,bl,gf,apps,reqs]=await Promise.all([
   db.select().from(s.bookmarks).where(eq(s.bookmarks.userId,uid)),db.select().from(s.ratings).where(eq(s.ratings.userId,uid)),
   db.select().from(s.notifications).where(eq(s.notifications.userId,uid)).orderBy(desc(s.notifications.createdAt)).limit(100),
   db.select().from(s.history).where(eq(s.history.userId,uid)).orderBy(desc(s.history.updatedAt)),
   db.select().from(s.groupMembers).where(eq(s.groupMembers.userId,uid)),db.select().from(s.favChars).where(eq(s.favChars.userId,uid)),
   db.select().from(s.likedChapters).where(eq(s.likedChapters.userId,uid)),db.select().from(s.prefs).where(eq(s.prefs.userId,uid)),
   db.select().from(s.moments).where(eq(s.moments.userId,uid)).orderBy(desc(s.moments.createdAt)),db.select().from(s.blocked).where(eq(s.blocked.userId,uid)),
   db.select().from(s.groupFollows).where(eq(s.groupFollows.userId,uid)),
   db.select().from(s.uploaderGroupApplications).where(eq(s.uploaderGroupApplications.userId,uid)).orderBy(desc(s.uploaderGroupApplications.createdAt)),
   db.select().from(s.seriesRequests).where(eq(s.seriesRequests.userId,uid)).orderBy(desc(s.seriesRequests.createdAt))]);
   const myRoleByGroup=new Map(gm.map(m=>[m.groupId,normRole(m.role)]));
   const myUploadGroups=allGroups.filter(g=>UPLOAD_GROUP_TYPES.includes(g.type)
    &&(user.role==="admin"||g.ownerId===uid||roleRank(myRoleByGroup.get(g.id)||"")>=2));
   mine={bookmarks:b,ratings:r,notifications:n,history:h,groupIds:gm.map(x=>x.groupId),groupFollowIds:gf.map(x=>x.groupId),favCharIds:fc.map(x=>x.characterId),likedChapterIds:lc.map(x=>x.chapterId),prefs:Object.fromEntries(p.map(x=>[x.key,x.value])),moments:mo,blocked:bl.map(x=>x.name),
    uploaderApplications:apps,seriesRequests:reqs,uploadGroupIds:myUploadGroups.map(g=>g.id),
    groupInvites:allInvites.filter(i=>i.status==="pending"&&(i.toUserId===uid||i.fromUserId===uid
     ||user.role==="admin"||allGroups.some(g=>g.id===i.groupId&&g.ownerId===uid)
     ||roleRank(myRoleByGroup.get(i.groupId)||"")>=3)),
    canUpload:user.role==="admin"||myUploadGroups.length>0,
    uploadStats:{trusted:isTrustedUploader(user),submittedToday:await submittedToday(ctx,uid),cap:site.newUploaderDailyCap}};}
  // Group reputation comes from real activity: forum posts and their
  // upvotes, wall comments, chat messages, followers, and member rows.
  const repOf=(gid:number)=>{
   const forum=allGroupPosts.filter(x=>x.groupId===gid);
   const wall=allComments.filter(c=>c.groupId===gid);
   const chat=allPosts.filter(x=>x.channel==="group:"+gid);
   const g=allGroups.find(x=>x.id===gid);
   return forum.reduce((n,x)=>n+50+x.likes*10,0)+wall.reduce((n,c)=>n+5+c.likes*2,0)
    +chat.length*2+(g?g.followers*3:0)+allGroupMembers.filter(m=>m.groupId===gid).length*20;};
  const groupsOut=allGroups.map(g=>({...g,rep:repOf(g.id),points:groupPoints.get(g.id)||0,
   releases:allChapters.filter(c=>(c.groupId===g.id||allSeries.find(x=>x.id===c.seriesId)?.groupId===g.id)&&c.status==="published").length}));
  const bannedIds=new Set(allUsers.filter(u=>u.banned).map(u=>u.id));
  const visibleSeries=allSeries.filter(x=>(x.approved||(user&&(user.role==="admin"||x.uploaderId===user.id)))
   &&(!x.hidden||(user&&(user.role==="admin"||x.uploaderId===user.id))));
  const hiddenSeriesIds=new Set(allSeries.filter(x=>x.hidden).map(x=>x.id));
  const visibleSeriesIds=new Set(visibleSeries.map(x=>x.id));
  const seriesOut=await Promise.all(visibleSeries.map(async x=>({...x,
   coverUrl:x.coverBlobKey?await ctx.blobs.getUrl(x.coverBlobKey).catch(()=>null):null,
   bannerUrl:x.bannerBlobKey?await ctx.blobs.getUrl(x.bannerBlobKey).catch(()=>null):null})));
  const linkRows=await db.select().from(s.prefs).where(eq(s.prefs.key,"integrations"));
  const linksOf=new Map(linkRows.map(r=>{try{return[r.userId,JSON.parse(r.value)];}catch{return[r.userId,{}];}}));
  const visibleLists=allLists.filter(l=>l.isPublic===1||(user&&l.userId===user.id));
  const visibleListIds=new Set(visibleLists.map(l=>l.id));
  const pubUsers=await Promise.all(allUsers.filter(u=>!u.banned).map(async u=>({...(await pub(ctx,u)),
   links:linksOf.get(u.id)||{},uploaderPoints:userPoints.get(u.id)||0})));
  const pubMeUser=user?{...(await pubMe(ctx,user)),totpEnabled:user.totpEnabled,trustedUploader:!!user.trustedUploader,
   apiKeyPrefix:await getPref(ctx,user.id,"apiKeyPrefix"),
   apiKeyCreated:await getPref(ctx,user.id,"apiKeyCreated"),
   apiKeyLastUsed:await getPref(ctx,user.id,"apiKeyLastUsed")}:null;
  const pageRows=await db.select().from(s.chapterPages).orderBy(asc(s.chapterPages.idx));
  const pageMap=new Map<number,string[]>();
  await Promise.all(pageRows.map(async r=>{const url=await ctx.blobs.getUrl(r.blobKey).catch(()=>null);
   if(url){const arr=pageMap.get(r.chapterId)||[];arr[r.idx]=url;pageMap.set(r.chapterId,arr);}}));
  const groupEmojisOut=await Promise.all(allGroupEmojis.map(async e=>({id:e.id,groupId:e.groupId,
   name:e.name,url:await ctx.blobs.getUrl(e.blobKey).catch(()=>null),mime:e.mime,
   width:e.width,height:e.height,animated:!!e.animated,createdBy:e.createdBy,createdAt:e.createdAt.toISOString()})));
  const commentsOut=await Promise.all(allComments
   .filter(c=>!bannedIds.has(c.userId)&&(!c.listId||visibleListIds.has(c.listId))
    &&(!c.hidden||(user&&(user.role==="admin"||c.userId===user.id)))
    &&(!c.seriesId||!hiddenSeriesIds.has(c.seriesId)||(user&&(user.role==="admin"||c.userId===user.id))))
   .map(async c=>({...c,imageUrl:c.imageBlobKey?await ctx.blobs.getUrl(c.imageBlobKey).catch(()=>null):null})));
  return{data:JSON.stringify({me:pubMeUser,site:publicSite(site),series:seriesOut,
   chapters:allChapters.filter(c=>visibleSeriesIds.has(c.seriesId)&&(c.status==="published"||(user&&(user.role==="admin"||c.uploaderId===user.id||(c.groupId!=null&&mine.uploadGroupIds.includes(c.groupId)))))).map(c=>({...c,pageUrls:(pageMap.get(c.id)||[]).filter(Boolean)})),users:pubUsers,
   comments:commentsOut,
   lists:visibleLists.filter(l=>!bannedIds.has(l.userId)),listItems:allItems.filter(i=>visibleListIds.has(i.listId)),
   groups:groupsOut,groupEmojis:groupEmojisOut,groupPosts:allGroupPosts.filter(x=>!bannedIds.has(x.userId)),groupMembers:allGroupMembers.filter(m=>!bannedIds.has(m.userId)).map(m=>({...m,role:normRole(m.role)})),characters:allChars.filter(c=>visibleSeriesIds.has(c.seriesId)),
   posts:allPosts.filter(x=>!bannedIds.has(x.userId)
    &&(!x.hidden||(user&&(user.role==="admin"||x.userId===user.id)))
    &&(!x.channel.startsWith("dm:")||(user&&x.channel.split(":").slice(1).includes(user.username)))),
   allMoments:allMoments.filter(m=>!bannedIds.has(m.userId)),
   sourceVotes:allVotes.filter(v=>!bannedIds.has(v.userId)),...mine})};
 }}),
 auth:defineAction({description:"Registers or signs in a Suica account; the first account becomes admin.",request:z.object({mode:z.enum(["register","login","reset"]),username:z.string().trim().min(3).max(30),email:z.string().trim().max(120).default(""),password:z.string().min(6).max(100),code:z.string().trim().max(10).default("")}),response:ok,async handler(ctx,args){
  const db=ctx.db<typeof s>();const site=await getSite(ctx);
  if(args.mode==="reset"){
   const [u]=await db.select().from(s.users).where(eq(s.users.username,args.username));
   if(!u)return{ok:false,message:"No account with that username."};
   const code=await getPref(ctx,u.id,"resetCode");const exp=Number(await getPref(ctx,u.id,"resetCodeExp"))||0;
   if(!code||code!==args.code.trim())return{ok:false,message:"That reset code does not match. Ask an admin for a new one."};
   if(Date.now()>exp)return{ok:false,message:"That reset code expired. Ask an admin for a new one."};
   await db.update(s.users).set({passHash:hash(args.password)}).where(eq(s.users.id,u.id));
   await setPref(ctx,u.id,"resetCode","");await setPref(ctx,u.id,"resetCodeExp","");
   await db.delete(s.sessions).where(eq(s.sessions.userId,u.id));
   const token=crypto.randomUUID();await db.insert(s.sessions).values({token,userId:u.id});
   ctx.invalidateQueries();return{ok:true,message:"Password reset. Welcome back, "+u.username+"!",token};
  }
  if(args.mode==="register"){
   const all=await db.select().from(s.users);const real=all.filter(u=>u.passHash!=="seeded-no-login");
   if(!site.registrationOpen&&real.length>0)return{ok:false,message:"Registration is currently closed by the admin."};
   if(all.some(u=>u.username.toLowerCase()===args.username.toLowerCase()))return{ok:false,message:"That username is taken."};
   if(!args.email.includes("@"))return{ok:false,message:"Enter a valid email address."};
   const [u]=await db.insert(s.users).values({username:args.username,email:args.email,passHash:hash(args.password),role:real.length===0?"admin":"user",hue:265,exp:100}).returning();
   if(!u)return{ok:false,message:"Registration failed."};
   const token=crypto.randomUUID();await db.insert(s.sessions).values({token,userId:u.id});
   await notify(ctx,u.id,real.length===0?"Welcome to Suica! You are the first account, so you have admin access.":"Welcome to Suica! Bookmark a series to start your library.","Account");
   let verifyNote="";
   if(site.emailVerificationRequired&&emailConfigured(site)&&u.role!=="admin"){
    const code=String(Math.floor(100000+Math.random()*900000));
    await setPref(ctx,u.id,"verifyCode",code);
    await sendEmail(site,u.email,site.siteName+" verification code","Your "+site.siteName+" email verification code is "+code+". Verify your email in Profile, Developers to unlock posting, groups, requests, and uploads.");
    await notify(ctx,u.id,"Your "+site.siteName+" email verification code is "+code+". Verify your email in Profile, Developers to unlock posting, groups, requests, and uploads.","Account",true);
    verifyNote=" We emailed a verification code to "+u.email+" — verify it in Profile, Developers to unlock posting and uploads.";}
   ctx.invalidateQueries();return{ok:true,message:(real.length===0?"Account created. You are the admin.":"Account created. Welcome to Suica!")+verifyNote,token};
  }
  const [u]=await db.select().from(s.users).where(eq(s.users.username,args.username));
  if(!u||u.passHash!==hash(args.password))return{ok:false,message:"Wrong username or password."};
  if(u.banned)return{ok:false,message:"This account has been banned by an admin."};
  if(u.totpEnabled&&u.totpSecret){
   if(!args.code.trim())return{ok:false,message:"Enter the 6-digit code from your authenticator app.",data:"totp-required"};
   if(!await verifyTotp(u.totpSecret,args.code))return{ok:false,message:"That authenticator code is not valid. Try the next code.",data:"totp-required"};}
  const token=crypto.randomUUID();await db.insert(s.sessions).values({token,userId:u.id});ctx.invalidateQueries();
  return{ok:true,message:"Welcome back, "+u.username+"!",token};
 }}),
 act:defineAction({description:"Performs a signed-in Suica interaction such as bookmarking, rating, commenting, listing, uploading, or joining a group.",request:z.object({token:z.string(),kind:z.string(),payload:z.string()}),response:ok,async handler(ctx,args){
  const user=await me(ctx,args.token);if(!user)return{ok:false,message:"Sign in first."};
  if(user.banned)return{ok:false,message:"This account has been banned by an admin."};
  const db=ctx.db<typeof s>();const p=JSON.parse(args.payload||"{}");const uid=user.id;let message="Done.";
  const site=await getSite(ctx);
  if(site.maintenance&&user.role!=="admin")return{ok:false,message:site.maintenanceMessage||"Suica is under maintenance."};
  // Mandatory email verification only bites while Brevo can actually send
  // the code; reading, bookmarking, and verifying itself stay open.
  if(site.emailVerificationRequired&&emailConfigured(site)&&user.role!=="admin"
   &&["comment","post","groupPost","createGroup","requestUploaderGroup","requestSeries",
    "createSeries","createChapter","chapterPageUpload","updateUploadChapter","publishReady"]
    .includes(args.kind)
   &&await getPref(ctx,uid,"emailVerified")!=="1")
   return{ok:false,message:"Verify your email first (Profile, Developers). Posting, groups, series requests, and uploads need a verified email on this site."};
  try{
  switch(args.kind){
   case "bookmark":{await db.delete(s.bookmarks).where(and(eq(s.bookmarks.userId,uid),eq(s.bookmarks.seriesId,p.seriesId)));if(p.status){await db.insert(s.bookmarks).values({userId:uid,seriesId:p.seriesId,status:p.status});await addExp(ctx,uid,5);message="Saved as "+p.status+".";}else message="Bookmark removed.";break;}
   case "rate":{await db.delete(s.ratings).where(and(eq(s.ratings.userId,uid),eq(s.ratings.seriesId,p.seriesId)));await db.insert(s.ratings).values({userId:uid,seriesId:p.seriesId,score:p.score});await addExp(ctx,uid,3);message="Rated "+p.score+"/10.";break;}
   case "comment":{if(!site.commentsOpen&&user.role!=="admin")return{ok:false,message:"Comments are currently turned off by the admin."};
     // Series and chapter comments are fully separate scopes: the series page
     // shows only comments with no chapterId, the reader only that chapter's.
     // A reply inherits its parent's scope, a chapter comment derives its
     // series from the chapter row, and exactly one scope survives whatever
     // the client sent, so the two can never leak into each other.
     let seriesId=p.seriesId??null,chapterId=p.chapterId??null,listId=p.listId??null,
      groupId=p.groupId??null,groupPostId=p.groupPostId??null,kind=String(p.kind||"comment");
     if(p.parentId){const [parent]=await db.select().from(s.comments).where(eq(s.comments.id,p.parentId));
      if(!parent)return{ok:false,message:"That comment no longer exists."};
      seriesId=parent.seriesId;chapterId=parent.chapterId;listId=parent.listId;
      groupId=parent.groupId;groupPostId=parent.groupPostId;
      kind=parent.kind==="review"?"comment":parent.kind;}
     else if(chapterId){const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,chapterId));
      if(!ch)return{ok:false,message:"That chapter no longer exists."};
      seriesId=ch.seriesId;listId=null;groupId=null;groupPostId=null;kind="comment";}
     else if(listId){seriesId=null;groupId=null;groupPostId=null;kind="listcomment";}
     else if(groupPostId){seriesId=null;groupId=null;kind="forumpost";}
     else if(groupId){seriesId=null;kind="wall";}
     else if(seriesId){const [ser]=await db.select().from(s.series).where(eq(s.series.id,seriesId));
      if(!ser)return{ok:false,message:"That series no longer exists."};
      kind=kind==="review"?"review":"comment";}
     else return{ok:false,message:"Choose where to post this comment."};
     if(listId){const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,listId));if(!lst||(!lst.isPublic&&lst.userId!==uid))return{ok:false,message:"That list no longer exists."};}
     if(groupId){const [g]=await db.select().from(s.groups).where(eq(s.groups.id,groupId));if(!g)return{ok:false,message:"That group no longer exists."};
       const [mem]=await db.select().from(s.groupMembers).where(and(eq(s.groupMembers.groupId,groupId),eq(s.groupMembers.userId,uid)));
       if(!mem&&g.ownerId!==uid&&user.role!=="admin")return{ok:false,message:"Join "+g.name+" to write on its wall."};}
     if(groupPostId){const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,groupPostId));if(!post)return{ok:false,message:"That forum post no longer exists."};
       if(post.closed&&user.role!=="admin"){const [pg]=await db.select().from(s.groups).where(eq(s.groups.id,post.groupId));
        if(!pg||roleRank(await groupRoleOf(ctx,pg,user))<3)
         return{ok:false,message:"This thread is closed by the group moderators."};}}
     let imageBlobKey:string|null=null;
     if(p.imageBase64&&!site.commentImageAttachmentsEnabled&&user.role!=="admin")
      return{ok:false,message:"Image attachments on comments are currently turned off by the admin."};
     if(p.imageBase64){const mime=String(p.imageMimeType||"");const ext=AVATAR_TYPES[mime];
      if(!ext)return{ok:false,message:"Comment images must be JPG, PNG, WebP, or GIF."};
      const data=String(p.imageBase64||"");
      if(data.length>Math.ceil(AVATAR_MAX_BYTES*4/3)+8)return{ok:false,message:"That image is too large. Choose one under 2.5 MB."};
      let bytes:Uint8Array;try{bytes=fromBase64(data);}catch{return{ok:false,message:"That image could not be read. Try another file."};}
      if(bytes.length>AVATAR_MAX_BYTES)return{ok:false,message:"That image is too large. Choose one under 2.5 MB."};
      if(sniffImage(bytes)!==mime)return{ok:false,message:"That file is not a valid "+ext.toUpperCase()+" image."};
      imageBlobKey="comment-images/"+uid+"/"+crypto.randomUUID()+"."+ext;
      await ctx.blobs.put(imageBlobKey,bytes,{contentType:mime});}
     const commentBody=String(p.body||"");
     if(commentBody.length>site.commentMaxLength)
      return{ok:false,message:"Comments are limited to "+site.commentMaxLength+" characters (yours is "+commentBody.length+"). Shorten it and post again."};
     await db.insert(s.comments).values({userId:uid,seriesId,chapterId,listId,groupId,groupPostId,parentId:p.parentId??null,kind,body:commentBody,imageBlobKey}).returning();await addExp(ctx,uid,10);
     if(p.parentId){const [parent]=await db.select().from(s.comments).where(eq(s.comments.id,p.parentId));if(parent&&parent.userId!==uid)await notify(ctx,parent.userId,user.username+" replied to your comment.","Social");}
     if(listId){const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,listId));if(lst&&lst.userId!==uid)await notify(ctx,lst.userId,user.username+" commented on your list “"+lst.name+"”.","Social");}
     message=(kind==="review"?"Review":"Comment")+" posted.";break;}
   case "listView":{const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,p.id));if(lst&&(lst.isPublic||lst.userId===uid))await db.update(s.lists).set({views:lst.views+1}).where(eq(s.lists.id,p.id));message="View counted.";break;}
   case "likeList":{const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,p.id));if(!lst||(!lst.isPublic&&lst.userId!==uid))return{ok:false,message:"That list no longer exists."};
     const on=await toggleIdPref(ctx,uid,"likedLists",p.id);
     if(on)await removeIdPref(ctx,uid,"dislikedLists",p.id);
     await db.update(s.lists).set({likes:Math.max(0,lst.likes+(on?1:-1))}).where(eq(s.lists.id,p.id));
     message=on?"List liked.":"Like removed.";break;}
   case "dislikeList":{const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,p.id));if(!lst||(!lst.isPublic&&lst.userId!==uid))return{ok:false,message:"That list no longer exists."};
     const on=await toggleIdPref(ctx,uid,"dislikedLists",p.id);
     if(on&&await removeIdPref(ctx,uid,"likedLists",p.id))await db.update(s.lists).set({likes:Math.max(0,lst.likes-1)}).where(eq(s.lists.id,p.id));
     message=on?"List disliked.":"Dislike removed.";break;}
   case "saveList":{const [lst]=await db.select().from(s.lists).where(eq(s.lists.id,p.id));if(!lst||(!lst.isPublic&&lst.userId!==uid))return{ok:false,message:"That list no longer exists."};
     const on=await toggleIdPref(ctx,uid,"savedLists",p.id);
     await db.update(s.lists).set({saves:Math.max(0,lst.saves+(on?1:-1))}).where(eq(s.lists.id,p.id));
     message=on?"List saved to your library.":"Removed from saved lists.";break;}
   case "forkList":{const [src]=await db.select().from(s.lists).where(eq(s.lists.id,p.id));if(!src||(!src.isPublic&&src.userId!==uid))return{ok:false,message:"That list no longer exists."};
     if(src.userId===uid)return{ok:false,message:"This is already your list."};
     const [copy]=await db.insert(s.lists).values({userId:uid,name:(src.name+" (fork)").slice(0,80),description:src.description,isPublic:1}).returning();
     if(copy){const items=await db.select().from(s.listItems).where(eq(s.listItems.listId,src.id));
      for(const it of items)await db.insert(s.listItems).values({listId:copy.id,seriesId:it.seriesId});
      await notify(ctx,src.userId,user.username+" forked your list “"+src.name+"”.","Social");await addExp(ctx,uid,15);}
     message="Forked to your lists.";break;}
   case "likeComment":{const [c]=await db.select().from(s.comments).where(eq(s.comments.id,p.id));if(!c)return{ok:false,message:"That comment no longer exists."};
     const on=await toggleIdPref(ctx,uid,"likedComments",p.id);let delta=on?1:-1;
     if(on&&await removeIdPref(ctx,uid,"dislikedComments",p.id))delta+=1;
     await db.update(s.comments).set({likes:c.likes+delta}).where(eq(s.comments.id,p.id));
     message=on?"Upvoted.":"Upvote removed.";break;}
   case "dislikeComment":{const [c]=await db.select().from(s.comments).where(eq(s.comments.id,p.id));if(!c)return{ok:false,message:"That comment no longer exists."};
     const on=await toggleIdPref(ctx,uid,"dislikedComments",p.id);let delta=on?-1:1;
     if(on&&await removeIdPref(ctx,uid,"likedComments",p.id))delta-=1;
     await db.update(s.comments).set({likes:c.likes+delta}).where(eq(s.comments.id,p.id));
     message=on?"Downvoted.":"Downvote removed.";break;}
   case "deleteComment":{const [c]=await db.select().from(s.comments).where(eq(s.comments.id,p.id));
     if(c&&(c.userId===uid||user.role==="admin")){
      // Replies go with their parent so chapter/series counts stay exact.
      const replies=await db.select().from(s.comments).where(eq(s.comments.parentId,p.id));
      await db.delete(s.comments).where(eq(s.comments.parentId,p.id));
      await db.delete(s.comments).where(eq(s.comments.id,p.id));
      for(const r of[c,...replies])if(r.imageBlobKey)await ctx.blobs.delete(r.imageBlobKey).catch(()=>undefined);}
     message="Deleted.";break;}
   case "createList":{const [l]=await db.insert(s.lists).values({userId:uid,name:String(p.name).slice(0,80),description:String(p.description||"").slice(0,300),isPublic:p.isPublic?1:0}).returning();if(l&&p.seriesId)await db.insert(s.listItems).values({listId:l.id,seriesId:p.seriesId});message="List created.";break;}
   case "toggleListItem":{const [ex]=await db.select().from(s.listItems).where(and(eq(s.listItems.listId,p.listId),eq(s.listItems.seriesId,p.seriesId)));if(ex){await db.delete(s.listItems).where(eq(s.listItems.id,ex.id));message="Removed from list.";}else{await db.insert(s.listItems).values({listId:p.listId,seriesId:p.seriesId});message="Added to list.";}break;}
   case "deleteList":{await db.delete(s.listItems).where(eq(s.listItems.listId,p.id));await db.delete(s.lists).where(and(eq(s.lists.id,p.id),eq(s.lists.userId,uid)));message="List deleted.";break;}
   case "searchCandidates":{
     const access=await requireUploadAccess(ctx,user,p.groupId);
     if(!access.ok)return{ok:false,message:access.message};
     const q=String(p.query||"").trim().slice(0,120);
     if(q.length<2)return{ok:false,message:"Type at least 2 characters to search."};
     const out:any[]=[];
     const fetchJson=async(url:string):Promise<any>=>{
      const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),9000);
      try{const r=await fetch(url,{signal:ctl.signal,headers:{accept:"application/json","user-agent":"Suica/1.0 (series duplicate check)"}});
       if(!r.ok)return null;return await r.json();}catch{return null;}finally{clearTimeout(timer);}};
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
       author:nameOf("author"),artist:nameOf("artist"),year:a.year||new Date().getFullYear(),
       genres:genres.join(","),tags:"",synopsis:String(a.description?.en||"").replace(/\[[^\]]*\]/g,"").trim().slice(0,2000),
       adult:a.contentRating==="erotica"||a.contentRating==="pornographic",
       coverUrl:coverFile?"https://uploads.mangadex.org/covers/"+m.id+"/"+coverFile+".512.jpg":""});}
     // Novels/books: Open Library public search.
     const ol=await fetchJson("https://openlibrary.org/search.json?limit=5&title="+encodeURIComponent(q)
      +"&fields=key,title,author_name,first_publish_year,cover_i,subject");
     for(const d of (ol?.docs||[])){
      if(!d.title)continue;
      const known=["Action","Adventure","Comedy","Drama","Fantasy","Historical","Horror","Martial Arts","Music","Mystery","Romance","School","Sci-Fi","Slice of Life","Supernatural"];
      const genres=known.filter(g=>(d.subject||[]).some((x:string)=>String(x).toLowerCase().includes(g.toLowerCase())));
      out.push({source:"Open Library",externalId:String(d.key||d.title),title:String(d.title),altTitles:"",
       type:"Novel",format:"Novel",status:"Ongoing",author:(d.author_name||[])[0]||"",artist:"",
       year:d.first_publish_year||new Date().getFullYear(),genres:(genres.length?genres:["Fantasy"]).join(","),
       tags:"",synopsis:"",adult:false,
       coverUrl:d.cover_i?"https://covers.openlibrary.org/b/id/"+d.cover_i+"-L.jpg":""});}
     return{ok:true,message:out.length?out.length+" external candidate(s) found.":"No external candidates found for that title.",
      data:JSON.stringify(out)};}
   case "createSeries":{const access=await resolveSource(ctx,user,p);
     if(!access.ok)return{ok:false,message:access.message};
     const title=String(p.title||"").trim().slice(0,120);
     if(title.length<2)return{ok:false,message:"Give the series a title first."};
     const all=await db.select().from(s.series);
     if(all.some(x=>x.title.toLowerCase()===title.toLowerCase()))
      return{ok:false,message:"“"+title+"” is already on Suica. Open it from the duplicate check and upload chapters there instead."};
     const type=["Manga","Manhwa","Manhua","Novel"].includes(String(p.type))?String(p.type):"Manga";
     // Optional cover: uploaded with the form (cropped 2:3 + compressed in the
     // browser), or fetched once from the external candidate and stored as
     // Suica's own blob. Only the two candidate hosts are allowed.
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
      try{
       const u=new URL(String(p.candidateCoverUrl));
       if(u.protocol!=="https:"||!["uploads.mangadex.org","covers.openlibrary.org"].includes(u.hostname))
        throw new Error("host");
       const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),9000);
       const r=await fetch(u.toString(),{signal:ctl.signal});clearTimeout(timer);
       if(!r.ok)throw new Error("fetch");
       const buf=new Uint8Array(await r.arrayBuffer());
       const mime=sniffImage(buf);
       if(!mime||mime==="image/gif"||buf.length>4000000)throw new Error("image");
       coverBytes=buf;coverMime=mime;coverExt=AVATAR_TYPES[mime]!;
      }catch{coverBytes=null;}}
     // New uploaders go through admin review; trusted uploaders publish directly.
     const needsApproval=!isTrustedUploader(user)||(site.uploadApproval&&user.role!=="admin");
     const [row]=await db.insert(s.series).values({title,altTitles:String(p.altTitles||"").slice(0,300),type,
      status:["Ongoing","Completed","Hiatus"].includes(String(p.status))?String(p.status):"Ongoing",
      genres:String(p.genres||"Fantasy").slice(0,200),tags:String(p.tags||"").slice(0,200),
      synopsis:String(p.synopsis||"").slice(0,2000),author:String(p.author||user.username).slice(0,80),
      artist:type==="Novel"?"":String(p.artist||"").slice(0,80),
      year:Math.min(2100,Math.max(1900,Number(p.year)||new Date().getFullYear())),hue:212,rating:0,views:0,follows:0,
      adult:p.adult?1:0,approved:needsApproval?0:1,uploaderId:uid,groupId:access.group?.id??null,
      aiAssistance:type==="Novel"?String(p.aiAssistance||"").slice(0,80):"",
      externalSource:String(p.externalSource||"").slice(0,40),externalId:String(p.externalId||"").slice(0,80)}).returning();
     if(!row)return{ok:false,message:"The series could not be created. Try again."};
     if(coverBytes){
      const key="covers/"+row.id+"/"+crypto.randomUUID()+"."+coverExt;
      await ctx.blobs.put(key,coverBytes,{contentType:coverMime});
      await db.update(s.series).set({coverBlobKey:key}).where(eq(s.series.id,row.id));}
     await db.insert(s.characters).values({seriesId:row.id,name:"Main Character",role:"Protagonist",hue:212});
     await addExp(ctx,uid,50);
     if(needsApproval)await notifyAdmins(ctx,user.username+" submitted new series “"+title+"” for review.","Upload Reviews");
     return{ok:true,data:String(row.id),
      message:needsApproval?"Series submitted for admin review. You can already add chapters as drafts; they publish once the series is approved."
       :"Series published"+(access.group?" under "+access.group.name:access.sourceType==="official"?" as Official":access.sourceType==="credit"?" with credit to "+access.sourceName:"")+". Now add its chapters."};}
   case "chapterPageUpload":{const access=await requireUploadAccess(ctx,user,p.groupId);
     if(!access.ok)return{ok:false,message:access.message};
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
     const key="chapter-pages/"+uid+"/"+uploadId+"/"+index+"."+ext;
     await ctx.blobs.put(key,bytes,{contentType:mime});
     return{ok:true,message:"Page "+(index+1)+" uploaded.",data:key};}
   case "createChapter":{const access=await resolveSource(ctx,user,p);
     if(!access.ok)return{ok:false,message:access.message};
     const [ser0]=await db.select().from(s.series).where(eq(s.series.id,p.seriesId));
     if(!ser0)return{ok:false,message:"Choose a series first."};
     const pageKeys:string[]=Array.isArray(p.pageKeys)?p.pageKeys.map(String):[];
     if(pageKeys.length>site.chapterMaxPages)return{ok:false,message:"A chapter can have at most "+site.chapterMaxPages+" pages."};
     const prefix="chapter-pages/"+uid+"/";
     if(pageKeys.some(k=>!k.startsWith(prefix)||k.includes("..")))return{ok:false,message:"Some page images did not upload correctly. Please publish again."};
     const isNovel=ser0.type==="Novel";
     if(!isNovel&&pageKeys.length===0)return{ok:false,message:"Add at least one page image (or a .cbz/.zip of images) for this chapter."};
     const content=String(p.content||"").slice(0,20000);
     if(isNovel&&!content.trim())return{ok:false,message:"Write the chapter text first."};
     const intent=["draft","ready","publish"].includes(String(p.intent))?String(p.intent):"publish";
     const edition=EDITIONS.includes(String(p.edition))?String(p.edition):"Standard";
     const volume=p.volume===""||p.volume==null||Number.isNaN(Number(p.volume))?null:Number(p.volume);
     const scheduledAt=p.scheduledAt?new Date(String(p.scheduledAt)):null;
     if(scheduledAt&&Number.isNaN(scheduledAt.getTime()))return{ok:false,message:"That scheduled release time is not valid."};
     if(scheduledAt&&scheduledAt.getTime()>Date.now()&&!site.scheduledReleasesEnabled)
      return{ok:false,message:"Scheduled releases are currently turned off by the admin. Publish now, or save it as a draft or Ready."};
     if(pageKeys.length&&ctx.blobs.size){
      let totalBytes=0;
      for(const k of pageKeys){const sz=await ctx.blobs.size(k).catch(()=>null);
       if(sz===null||sz===undefined)return{ok:false,message:"Some page images did not upload correctly. Please publish again."};
       totalBytes+=sz;}
      if(totalBytes>site.chapterMaxTotalMb*1000000)
       return{ok:false,message:"This chapter's pages total "+(totalBytes/1000000).toFixed(1)+" MB, over the "+site.chapterMaxTotalMb+" MB chapter limit. Compress the pages or split the chapter."};}
     if(intent!=="draft"&&!isTrustedUploader(user)){
      const used=await submittedToday(ctx,uid);
      if(used>=site.newUploaderDailyCap)
       return{ok:false,message:"Daily cap reached: new uploaders can submit "+site.newUploaderDailyCap+" chapters per day ("+used+" today). Save it as a draft and publish tomorrow, or ask an admin for trusted uploader status."};}
     const pages=isNovel?Math.max(1,content.split(/\n\s*\n/).filter(x=>x.trim()).length):pageKeys.length;
     const status=intent==="draft"?"draft":intent==="ready"?"ready":publishLanding(user,scheduledAt,site);
     const [ch]=await db.insert(s.chapters).values({seriesId:p.seriesId,number:Number(p.number)||1,
      title:String(p.title||"").slice(0,120),pages,content:isNovel?content:"",uploaderId:uid,
      groupId:access.group?.id??null,sourceType:access.sourceType,sourceName:access.sourceName,edition,volume,status,
      scheduledAt:status==="scheduled"||status==="review"?scheduledAt:null,
      submittedAt:intent==="draft"?null:new Date()}).returning();
     if(!ch)return{ok:false,message:"The chapter could not be saved. Try again."};
     for(let i=0;i<pageKeys.length;i++)await db.insert(s.chapterPages).values({chapterId:ch.id,idx:i,blobKey:pageKeys[i]!});
     if(status==="published"){await publishChapterRow(ctx,ch);await addExp(ctx,uid,30);}
     else if(status==="review")await notifyAdmins(ctx,user.username+" submitted "+ser0.title+" Ch. "+ch.number+" ("+edition+") for review.","Upload Reviews");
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
      :"Chapter published"+(access.group?" under "+access.group.name:access.sourceType==="official"?" as Official":access.sourceType==="credit"?" with credit to "+access.sourceName:" as yourself");
     return{ok:true,data:String(ch.id),message:label+" — Ch. "+ch.number+" ("+edition+") with "+pages+(isNovel?" paragraph":" page")+(pages===1?"":"s")+"."
      +(dup?" Note: this source already has a published "+edition+" Ch. "+ch.number+" on this series.":"")
      +(otherSources?" Ch. "+ch.number+" now has "+(otherSources+1)+" sources readers can switch between.":"")};}
   case "updateUploadChapter":{
     const access=await requireUploadAccess(ctx,user,p.groupId);
     if(!access.ok)return{ok:false,message:access.message};
     const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,p.id));
     if(!ch)return{ok:false,message:"That upload no longer exists."};
     if(user.role!=="admin"&&ch.uploaderId!==uid&&!(ch.groupId!=null&&(await uploadGroupsForUser(ctx,user)).some(g=>g.id===ch.groupId)))
      return{ok:false,message:"You can only edit your own uploads."};
     if(ch.status==="published")return{ok:false,message:"Published chapters are edited from the series page or Admin."};
     const intent=["draft","ready","publish","keep"].includes(String(p.intent))?String(p.intent):"keep";
     const scheduledAt=p.scheduledAt?new Date(String(p.scheduledAt)):ch.scheduledAt;
     if(scheduledAt&&Number.isNaN(scheduledAt.getTime()))return{ok:false,message:"That scheduled release time is not valid."};
     if(p.scheduledAt&&scheduledAt&&scheduledAt.getTime()>Date.now()&&!site.scheduledReleasesEnabled)
      return{ok:false,message:"Scheduled releases are currently turned off by the admin. Publish now, or keep it as a draft or Ready."};
     let status=ch.status;
     if(intent==="draft")status="draft";
     else if(intent==="ready")status="ready";
     else if(intent==="publish")status=publishLanding(user,scheduledAt,site);
     if((intent==="ready"||intent==="publish")&&!ch.submittedAt&&!isTrustedUploader(user)
      &&await submittedToday(ctx,uid)>=site.newUploaderDailyCap)
      return{ok:false,message:"Daily cap reached: new uploaders can submit "+site.newUploaderDailyCap+" chapters per day. Keep it as a draft for now."};
     const set:any={number:p.number!==undefined?Number(p.number)||ch.number:ch.number,
      title:p.title!==undefined?String(p.title).slice(0,120):ch.title,
      edition:EDITIONS.includes(String(p.edition))?String(p.edition):ch.edition,
      volume:p.volume===""||p.volume==null?null:Number(p.volume),
      status,scheduledAt:status==="scheduled"||status==="review"?scheduledAt:null,
      submittedAt:intent==="draft"?ch.submittedAt:(ch.submittedAt||new Date())};
     if(p.content!==undefined){set.content=String(p.content).slice(0,20000);
      set.pages=Math.max(1,set.content.split(/\n\s*\n/).filter((x:string)=>x.trim()).length);}
     await db.update(s.chapters).set(set).where(eq(s.chapters.id,ch.id));
     const [ser]=await db.select().from(s.series).where(eq(s.series.id,ch.seriesId));
     if(status==="published"&&ch.status!=="published"){await publishChapterRow(ctx,{...ch,...set});await addExp(ctx,uid,30);}
     else if(status==="review"&&ch.status!=="review")
      await notifyAdmins(ctx,user.username+" submitted "+(ser?.title||"a series")+" Ch. "+set.number+" ("+set.edition+") for review.","Upload Reviews");
     message=status==="draft"?"Draft saved.":status==="ready"?"Moved to Ready to publish."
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
       await notifyAdmins(ctx,user.username+" submitted "+(ser?.title||"a series")+" Ch. "+ch.number+" ("+ch.edition+") for review.","Upload Reviews");}}
     const parts=[published?published+" published":"",scheduled?scheduled+" scheduled":"",review?review+" sent to admin review":""].filter(Boolean);
     message="Ready queue processed: "+parts.join(", ")+".";break;}
   case "deleteUploadChapter":{
     const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,p.id));
     if(!ch)return{ok:false,message:"That upload no longer exists."};
     if(user.role!=="admin"&&ch.uploaderId!==uid)return{ok:false,message:"You can only delete your own uploads."};
     if(ch.status==="published")return{ok:false,message:"Published chapters cannot be deleted from the upload queue."};
     const pageRows=await db.select().from(s.chapterPages).where(eq(s.chapterPages.chapterId,ch.id));
     for(const r of pageRows)await ctx.blobs.delete(r.blobKey).catch(()=>undefined);
     await db.delete(s.chapterPages).where(eq(s.chapterPages.chapterId,ch.id));
     await db.delete(s.chapters).where(eq(s.chapters.id,ch.id));
     message="Upload deleted.";break;}
   case "deleteSeries":{const [ser]=await db.select().from(s.series).where(eq(s.series.id,p.id));
     if(ser&&await canManageSeries(ctx,user,ser)){await deleteSeriesCascade(ctx,p.id);message="Series deleted.";}
     else return{ok:false,message:"Only an uploader-group member who manages this series, or an admin, can delete it."};break;}
   case "history":{await db.delete(s.history).where(and(eq(s.history.userId,uid),eq(s.history.seriesId,p.seriesId)));await db.insert(s.history).values({userId:uid,seriesId:p.seriesId,chapterId:p.chapterId,progress:Number(p.progress)||0});await addExp(ctx,uid,2);
     if((Number(p.progress)||0)>=90){const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,p.chapterId));
      if(ch&&ch.uploaderId!==uid){const [done]=await db.select().from(s.chapterReads)
        .where(and(eq(s.chapterReads.userId,uid),eq(s.chapterReads.chapterId,ch.id)));
       if(!done)await db.insert(s.chapterReads).values({userId:uid,chapterId:ch.id});}}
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
      if(g.ownerId&&g.ownerId!==uid)await notify(ctx,g.ownerId,user.username+" joined your group "+g.name+".","Group Joins");
      message="Joined "+g.name+".";}break;}
   case "followGroup":{const [g]=await db.select().from(s.groups).where(eq(s.groups.id,p.id));
     if(!g)return{ok:false,message:"That group no longer exists."};
     const [ex]=await db.select().from(s.groupFollows).where(and(eq(s.groupFollows.groupId,p.id),eq(s.groupFollows.userId,uid)));
     if(ex){await db.delete(s.groupFollows).where(eq(s.groupFollows.id,ex.id));await db.update(s.groups).set({followers:Math.max(0,g.followers-1)}).where(eq(s.groups.id,p.id));message="Unfollowed "+g.name+".";}
     else{await db.insert(s.groupFollows).values({groupId:p.id,userId:uid});await db.update(s.groups).set({followers:g.followers+1}).where(eq(s.groups.id,p.id));message="Following "+g.name+".";}break;}
   case "createGroup":{if(!site.groupCreationEnabled&&user.role!=="admin")
     return{ok:false,message:"Group creation is currently turned off by the admin. You can still join and follow existing groups."};
     const name=String(p.name||"").trim().slice(0,80);
     if(!name)return{ok:false,message:"Give your group a name first."};
     if(await groupCountOf(ctx,uid)>=site.groupCapPerUser)
      return{ok:false,message:"You are already in "+site.groupCapPerUser+" groups, the maximum. Leave one before creating another."};
     const type=["Scanlator","Uploader","Friends"].includes(String(p.type))?String(p.type):"Friends";
     if(UPLOAD_GROUP_TYPES.includes(type)&&user.role!=="admin")
      return{ok:false,message:"Uploader and scanlator groups need admin approval. Use Upload → Start an uploader group."};
     const rawLink=String(p.link||"").trim().slice(0,300);
     const link=/^https:\/\/[^\s]+\.[^\s]+$/.test(rawLink)?rawLink:"";
     if(rawLink&&!link)return{ok:false,message:"External link must be a full https:// URL."};
     const [g]=await db.insert(s.groups).values({name,description:String(p.description||"").slice(0,300),hue:Number(p.hue)||212,members:1,type,tag:String(p.tag||"").trim().slice(0,24),followers:0,link,verified:UPLOAD_GROUP_TYPES.includes(type)?1:0,translates:UPLOAD_GROUP_TYPES.includes(type)?String(p.description||"").slice(0,300):"",ownerId:uid}).returning();
     if(g)await db.insert(s.groupMembers).values({groupId:g.id,userId:uid,role:"Leader",joinedAt:new Date()});
     await addExp(ctx,uid,25);message="Group created.";break;}
   case "requestUploaderGroup":{
     if(!site.groupCreationEnabled)return{ok:false,message:"Group creation is currently turned off by the admin, so uploader group applications are paused too."};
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
     for(const a of admins)await notify(ctx,a.id,user.username+" applied to start uploader group “"+name+"”. Review it in Admin Dashboard → Uploader groups.","Group Applications");
     message="Application sent. An admin will review “"+name+"”; once approved you become its leader and can upload.";break;}
   case "requestSeries":{
     if(!site.seriesRequestsEnabled&&user.role!=="admin")
      return{ok:false,message:"Series requests are currently turned off by the admin."};
     const title=String(p.title||"").trim().slice(0,160);
     const type=["Manga","Manhwa","Manhua","Novel"].includes(String(p.type))?String(p.type):"Manga";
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
     await notifyAdmins(ctx,user.username+" requested series “"+title+"” ("+type+"). Review it in Admin Dashboard → Uploader groups.","Upload Reviews");
     message="Series request sent for “"+title+"” (status: Open). You can track it under Your requests.";break;}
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
     if(target.banned)return{ok:false,message:"That account is banned and cannot be invited."};
     if(target.id===uid)return{ok:false,message:"You are already in this group."};
     const role=GROUP_ROLES.includes(String(p.role))&&p.role!=="Leader"?String(p.role):"Member";
     if(role==="Administrator"&&myRole!=="Leader"&&user.role!=="admin")
      return{ok:false,message:"Only the group leader can invite someone as Administrator."};
     const [ex]=await db.select().from(s.groupMembers)
      .where(and(eq(s.groupMembers.groupId,g.id),eq(s.groupMembers.userId,target.id)));
     if(ex)return{ok:false,message:target.username+" is already a member of "+g.name+"."};
     if(await getPref(ctx,target.id,"allowGroupInvites")==="0")
      return{ok:false,message:target.username+" has turned off group invites (Allow group invites is off)."};
     if(await groupCountOf(ctx,target.id)>=site.groupCapPerUser)
      return{ok:false,message:target.username+" is already in "+site.groupCapPerUser+" groups, the maximum."};
     const [pending]=await db.select().from(s.groupInvites)
      .where(and(eq(s.groupInvites.groupId,g.id),eq(s.groupInvites.toUserId,target.id),eq(s.groupInvites.status,"pending")));
     if(pending)return{ok:false,message:target.username+" already has a pending invite to "+g.name+"."};
     await db.insert(s.groupInvites).values({groupId:g.id,fromUserId:uid,toUserId:target.id,role});
     await notify(ctx,target.id,user.username+" invited you to join "+g.name+" as "+role
      +(UPLOAD_GROUP_TYPES.includes(g.type)&&roleRank(role)>=2?". Accepting lets you upload series and chapters under this group.":".")
      +" Accept or decline it from Groups or My groups.","Group Invitations");
     message="Invite sent to "+target.username+" ("+role+"). They join once they accept.";break;}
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
      if(g.ownerId&&g.ownerId!==uid)await notify(ctx,g.ownerId,user.username+" accepted the invite and joined "+g.name+" as "+normRole(inv.role)+".","Group Joins");
      if(inv.fromUserId!==uid&&inv.fromUserId!==g.ownerId)
       await notify(ctx,inv.fromUserId,user.username+" accepted your invite to "+g.name+".","Group Joins");
      message="Joined "+g.name+" as "+normRole(inv.role)+"."
       +(UPLOAD_GROUP_TYPES.includes(g.type)&&roleRank(inv.role)>=2?" You can now upload under this group.":"");
     }else{
      const myRole=await groupRoleOf(ctx,g,user);
      if(inv.toUserId!==uid&&inv.fromUserId!==uid&&roleRank(myRole)<3)
       return{ok:false,message:"Only the invited user or a group administrator can cancel this invite."};
      await db.update(s.groupInvites).set({status:inv.toUserId===uid?"declined":"cancelled"})
       .where(eq(s.groupInvites.id,inv.id));
      if(inv.toUserId===uid&&inv.fromUserId!==uid)
       await notify(ctx,inv.fromUserId,user.username+" declined the invite to "+g.name+".","Group Invitations");
      message=inv.toUserId===uid?"Invite to "+g.name+" declined.":"Invite cancelled.";
     }break;}
   case "groupRemoveMember":{
     const [g]=await db.select().from(s.groups).where(eq(s.groups.id,p.groupId));
     if(!g)return{ok:false,message:"That group no longer exists."};
     const myRole=await groupRoleOf(ctx,g,user);
     if(roleRank(myRole)<3)return{ok:false,message:"Only the group leader or an administrator can kick members."};
     if(Number(p.userId)===g.ownerId)return{ok:false,message:"The group leader cannot be kicked."};
     const [ex]=await db.select().from(s.groupMembers)
      .where(and(eq(s.groupMembers.groupId,g.id),eq(s.groupMembers.userId,Number(p.userId))));
     if(!ex)return{ok:false,message:"That user is not a member of this group."};
     if(roleRank(ex.role)>=roleRank(myRole)&&user.role!=="admin")
      return{ok:false,message:"You cannot kick a member with an equal or higher role."};
     const [target]=await db.select().from(s.users).where(eq(s.users.id,Number(p.userId)));
     await db.delete(s.groupMembers).where(eq(s.groupMembers.id,ex.id));
     await db.update(s.groups).set({members:Math.max(0,g.members-1)}).where(eq(s.groups.id,g.id));
     if(target)await notify(ctx,target.id,"You were removed from "+g.name+".");
     message=(target?.username||"Member")+" kicked from "+g.name+".";break;}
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
      await notify(ctx,targetId,"📣 "+g.name+": "+body,"Group Pings");
     await db.insert(s.posts).values({userId:uid,channel:"group:"+g.id,body:"📣 "+body});
     message="Ping sent to "+targets.size+" member"+(targets.size===1?"":"s")+" and follower"+(targets.size===1?"":"s")+" of "+g.name+".";break;}
   case "sourceVote":{
     const [ser]=await db.select().from(s.series).where(eq(s.series.id,p.seriesId));
     if(!ser)return{ok:false,message:"That series no longer exists."};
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
      await db.insert(s.sourceVotes).values({userId:uid,seriesId:ser.id,sourceKey:key});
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
     let bytes:Uint8Array;try{bytes=fromBase64(data);}catch{return{ok:false,message:"That image could not be read. Try another file."};}
     if(bytes.length>EMOJI_MAX_BYTES)return{ok:false,message:"That emoji is too large. Choose one under 2 MB."};
     if(sniffImage(bytes)!==mime)return{ok:false,message:"That file is not a valid "+ext.toUpperCase()+" image."};
     const size=imageSize(bytes,mime);
     if(!size||size.width<EMOJI_MIN_DIM||size.height<EMOJI_MIN_DIM)
      return{ok:false,message:"That image is too small or unreadable. Emojis need at least "+EMOJI_MIN_DIM+"×"+EMOJI_MIN_DIM+" px."};
     if(size.width>EMOJI_MAX_DIM||size.height>EMOJI_MAX_DIM)
      return{ok:false,message:"That emoji is "+size.width+"×"+size.height+" px. Emojis can be at most "+EMOJI_MAX_DIM+"×"+EMOJI_MAX_DIM+" px."};
     const animated=isAnimatedImage(bytes,mime)?1:0;
     const key="group-emojis/"+g.id+"/"+crypto.randomUUID()+"."+ext;
     await ctx.blobs.put(key,bytes,{contentType:mime});
     try{await db.insert(s.groupEmojis).values({groupId:g.id,name,blobKey:key,mime,
      width:size.width,height:size.height,animated,createdBy:uid});}
     catch(e){await ctx.blobs.delete(key).catch(()=>undefined);
      return{ok:false,message:":"+name+": already exists in "+g.name+". Pick another name."};}
     message="Emoji :"+name+": added to "+g.name+(animated?" (animated)":"")+". Type :"+name+": to use it.";break;}
   case "groupEmojiDelete":{const [e]=await db.select().from(s.groupEmojis).where(eq(s.groupEmojis.id,Number(p.id)));
     if(!e)return{ok:false,message:"That emoji no longer exists."};
     const [g]=await db.select().from(s.groups).where(eq(s.groups.id,e.groupId));
     if(!g||await groupRoleOf(ctx,g,user)!=="Leader")
      return{ok:false,message:"Only the group leader or an admin can delete group emojis."};
     await db.delete(s.groupEmojis).where(eq(s.groupEmojis.id,e.id));
     await ctx.blobs.delete(e.blobKey).catch(()=>undefined);
     message="Emoji :"+e.name+": deleted from "+g.name+".";break;}
   case "groupPost":{const [g]=await db.select().from(s.groups).where(eq(s.groups.id,p.groupId));
     if(!g)return{ok:false,message:"That group no longer exists."};
     const [mem]=await db.select().from(s.groupMembers).where(and(eq(s.groupMembers.groupId,p.groupId),eq(s.groupMembers.userId,uid)));
     if(!mem&&g.ownerId!==uid&&user.role!=="admin")return{ok:false,message:"Join "+g.name+" to post in its forum."};
     const title=String(p.title||"").trim().slice(0,140);
     if(!title)return{ok:false,message:"Give your forum post a title first."};
     const category=["Discussion","Recommendations","Question","Announcement","Media","Memes","Spoilers"].includes(String(p.category))?String(p.category):"Discussion";
     await db.insert(s.groupPosts).values({groupId:p.groupId,userId:uid,category,title,body:String(p.body||"").slice(0,4000),tag:String(p.tag||"").trim().slice(0,24)});
     await addExp(ctx,uid,10);message="Forum post published.";break;}
   case "groupPostLike":{const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,p.id));
     if(!post)return{ok:false,message:"That forum post no longer exists."};
     const on=await toggleIdPref(ctx,uid,"likedGroupPosts",p.id);let delta=on?1:-1;
     if(on&&await removeIdPref(ctx,uid,"dislikedGroupPosts",p.id))delta+=1;
     await db.update(s.groupPosts).set({likes:post.likes+delta}).where(eq(s.groupPosts.id,p.id));
     message=on?"Upvoted.":"Upvote removed.";break;}
   case "groupPostDislike":{const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,p.id));
     if(!post)return{ok:false,message:"That forum post no longer exists."};
     const on=await toggleIdPref(ctx,uid,"dislikedGroupPosts",p.id);let delta=on?-1:1;
     if(on&&await removeIdPref(ctx,uid,"likedGroupPosts",p.id))delta-=1;
     await db.update(s.groupPosts).set({likes:post.likes+delta}).where(eq(s.groupPosts.id,p.id));
     message=on?"Downvoted.":"Downvote removed.";break;}
   case "groupPostView":{const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,p.id));
     if(post)await db.update(s.groupPosts).set({views:(post.views||0)+1}).where(eq(s.groupPosts.id,p.id));
     message="View counted.";break;}
   case "groupPostSave":{const [post]=await db.select().from(s.groupPosts).where(eq(s.groupPosts.id,p.id));
     if(!post)return{ok:false,message:"That forum post no longer exists."};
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
     await db.delete(s.comments).where(eq(s.comments.groupPostId,p.id));
     await db.delete(s.groupPosts).where(eq(s.groupPosts.id,p.id));
     message="Forum post deleted.";break;}
   case "groupRole":{const [g]=await db.select().from(s.groups).where(eq(s.groups.id,p.groupId));
     if(!g)return{ok:false,message:"That group no longer exists."};
     const myRole=await groupRoleOf(ctx,g,user);
     if(roleRank(myRole)<3)return{ok:false,message:"Only the group leader or an administrator can change member roles."};
     const role=GROUP_ROLES.includes(String(p.role))?String(p.role):"Member";
     if(role==="Leader")return{ok:false,message:"The Leader role belongs to the group owner and cannot be assigned."};
     if(role==="Administrator"&&myRole!=="Leader"&&user.role!=="admin")
      return{ok:false,message:"Only the group leader can promote someone to Administrator."};
     if(Number(p.userId)===g.ownerId)return{ok:false,message:"The group leader's role cannot be changed."};
     const [ex]=await db.select().from(s.groupMembers)
      .where(and(eq(s.groupMembers.groupId,g.id),eq(s.groupMembers.userId,Number(p.userId))));
     if(!ex)return{ok:false,message:"That user is not a member of this group."};
     if(roleRank(ex.role)>=roleRank(myRole)&&user.role!=="admin")
      return{ok:false,message:"You cannot change the role of a member with an equal or higher role."};
     await db.update(s.groupMembers).set({role}).where(eq(s.groupMembers.id,ex.id));
     const [target]=await db.select().from(s.users).where(eq(s.users.id,Number(p.userId)));
     if(target&&target.id!==uid)await notify(ctx,target.id,"Your role in "+g.name+" is now "+role
      +(UPLOAD_GROUP_TYPES.includes(g.type)?roleRank(role)>=2?". You can upload series and chapters under this group.":". You can no longer upload under this group.":"."),"Group Invitations");
     message="Member role updated to "+role+".";break;}
   case "post":{const channel=String(p.channel||"general").slice(0,60);
     if(channel.startsWith("dm:")&&!site.dmEnabled&&user.role!=="admin")
      return{ok:false,message:"Direct messages are currently turned off by the admin."};
     if(!channel.startsWith("dm:")&&!channel.startsWith("group:")
      &&!site.communityPostingEnabled&&user.role!=="admin")
      return{ok:false,message:"Community posting is currently turned off by the admin."};
     if(channel.startsWith("group:")){
      const gid=Number(channel.slice(6));
      const [g]=await db.select().from(s.groups).where(eq(s.groups.id,gid));
      if(!g)return{ok:false,message:"That group no longer exists."};
      const [mem]=await db.select().from(s.groupMembers).where(and(eq(s.groupMembers.groupId,gid),eq(s.groupMembers.userId,uid)));
      if(!mem&&g.ownerId!==uid&&user.role!=="admin")return{ok:false,message:"Join "+g.name+" to chat with its members."};
      if((user.exp||0)<=site.groupChatReputationGate&&user.role!=="admin")return{ok:false,message:"You need more than "+site.groupChatReputationGate+" reputation to chat here."};}
     const body=String(p.body||"").trim().slice(0,1000);
     if(!body)return{ok:false,message:"Write a message first."};
     await db.insert(s.posts).values({userId:uid,channel,body});await addExp(ctx,uid,8);message="Posted.";break;}
   case "likePost":{const [x]=await db.select().from(s.posts).where(eq(s.posts.id,p.id));if(x)await db.update(s.posts).set({likes:x.likes+1}).where(eq(s.posts.id,p.id));message="Liked.";break;}
   case "likeChapter":{const [ex]=await db.select().from(s.likedChapters).where(and(eq(s.likedChapters.userId,uid),eq(s.likedChapters.chapterId,p.id)));if(ex){await db.delete(s.likedChapters).where(eq(s.likedChapters.id,ex.id));message="Chapter unliked.";}else{await db.insert(s.likedChapters).values({userId:uid,chapterId:p.id});message="Chapter liked.";}break;}
   case "favChar":{const [ex]=await db.select().from(s.favChars).where(and(eq(s.favChars.userId,uid),eq(s.favChars.characterId,p.id)));if(ex){await db.delete(s.favChars).where(eq(s.favChars.id,ex.id));message="Removed from favorite characters.";}else{await db.insert(s.favChars).values({userId:uid,characterId:p.id});message="Added to favorite characters.";}break;}
   case "pref":{if(["apiKey","apiKeyHash","apiKeyPrefix","apiKeyCreated","apiKeyLastUsed","twoFactor","passkey","premium","emailVerified","verifyCode","resetCode","resetCodeExp","integrations"].includes(String(p.key)))return{ok:false,message:"That setting is managed by its own secure flow."};
     await db.delete(s.prefs).where(and(eq(s.prefs.userId,uid),eq(s.prefs.key,String(p.key))));await db.insert(s.prefs).values({userId:uid,key:String(p.key).slice(0,60),value:String(p.value).slice(0,500)});message="Saved.";break;}
   case "moment":{await db.insert(s.moments).values({userId:uid,seriesId:p.seriesId,chapterId:p.chapterId??null,note:String(p.note||"Saved moment").slice(0,300)});
     // Saved-media quota: keep the newest N moments, drop the oldest past it.
     const mineMoments=await db.select().from(s.moments).where(eq(s.moments.userId,uid)).orderBy(desc(s.moments.createdAt),desc(s.moments.id));
     for(const old of mineMoments.slice(site.savedMediaQuota))
      await db.delete(s.moments).where(eq(s.moments.id,old.id));
     message="Moment saved.";break;}
   case "block":{const [ex]=await db.select().from(s.blocked).where(and(eq(s.blocked.userId,uid),eq(s.blocked.name,String(p.name))));if(ex){await db.delete(s.blocked).where(eq(s.blocked.id,ex.id));message="Unblocked "+p.name+".";}else{await db.insert(s.blocked).values({userId:uid,name:String(p.name).slice(0,60)});message="Blocked "+p.name+".";}break;}
   case "profile":{await db.update(s.users).set({bio:String(p.bio??user.bio).slice(0,500),hue:Number(p.hue??user.hue)}).where(eq(s.users.id,uid));message="Profile updated.";break;}
   case "avatarUpload":{const mime=String(p.mimeType||"");const ext=AVATAR_TYPES[mime];
     if(!ext)return{ok:false,message:"Choose a JPG, PNG, WebP, or GIF image."};
     const data=String(p.dataBase64||"");
     if(!data||data.length>Math.ceil(AVATAR_MAX_BYTES*4/3)+8)return{ok:false,message:"That image is too large. Choose one under 2.5 MB."};
     let bytes:Uint8Array;try{bytes=fromBase64(data);}catch{return{ok:false,message:"That image could not be read. Try another file."};}
     if(bytes.length>AVATAR_MAX_BYTES)return{ok:false,message:"That image is too large. Choose one under 2.5 MB."};
     if(sniffImage(bytes)!==mime)return{ok:false,message:"That file is not a valid "+ext.toUpperCase()+" image."};
     const key="avatars/"+uid+"/"+crypto.randomUUID()+"."+ext;
     await ctx.blobs.put(key,bytes,{contentType:mime});
     await db.update(s.users).set({avatarBlobKey:key}).where(eq(s.users.id,uid));
     if(user.avatarBlobKey&&user.avatarBlobKey!==key)await ctx.blobs.delete(user.avatarBlobKey).catch(()=>undefined);
     message="Avatar updated.";break;}
   case "avatarRemove":{if(user.avatarBlobKey)await ctx.blobs.delete(user.avatarBlobKey).catch(()=>undefined);
     await db.update(s.users).set({avatarBlobKey:null}).where(eq(s.users.id,uid));
     message="Avatar removed.";break;}
   case "profileBannerUpload":{const mime=String(p.mimeType||"");const ext=AVATAR_TYPES[mime];
     if(!ext)return{ok:false,message:"Choose a JPG, PNG, WebP, or GIF image."};
     const data=String(p.dataBase64||"");
     if(!data||data.length>Math.ceil(AVATAR_MAX_BYTES*4/3)+8)return{ok:false,message:"That image is too large. Choose one under 2.5 MB."};
     let bytes:Uint8Array;try{bytes=fromBase64(data);}catch{return{ok:false,message:"That image could not be read. Try another file."};}
     if(bytes.length>AVATAR_MAX_BYTES)return{ok:false,message:"That image is too large. Choose one under 2.5 MB."};
     if(sniffImage(bytes)!==mime)return{ok:false,message:"That file is not a valid "+ext.toUpperCase()+" image."};
     const key="profile-banners/"+uid+"/"+crypto.randomUUID()+"."+ext;
     await ctx.blobs.put(key,bytes,{contentType:mime});
     await db.update(s.users).set({bannerBlobKey:key}).where(eq(s.users.id,uid));
     if(user.bannerBlobKey&&user.bannerBlobKey!==key)await ctx.blobs.delete(user.bannerBlobKey).catch(()=>undefined);
     message="Profile banner updated.";break;}
   case "profileBannerRemove":{if(user.bannerBlobKey)await ctx.blobs.delete(user.bannerBlobKey).catch(()=>undefined);
     await db.update(s.users).set({bannerBlobKey:null}).where(eq(s.users.id,uid));
     message="Profile banner removed.";break;}
   case "premium":{if(!site.premiumPageEnabled&&user.role!=="admin")return{ok:false,message:"Premium is currently turned off by the admin."};
     await db.delete(s.prefs).where(and(eq(s.prefs.userId,uid),eq(s.prefs.key,"premium")));await db.insert(s.prefs).values({userId:uid,key:"premium",value:String(p.plan||"Monthly")});await notify(ctx,uid,"Suica Premium ("+String(p.plan||"Monthly")+") is now active on your account.","Account");message="Premium activated.";break;}
   case "verifySend":{const code=String(Math.floor(100000+Math.random()*900000));await setPref(ctx,uid,"verifyCode",code);
     const sent=await sendEmail(site,user.email,site.siteName+" verification code","Your "+site.siteName+" email verification code is "+code+". It confirms "+user.email+" for developer and group features.");
     await notify(ctx,uid,"Your "+site.siteName+" email verification code is "+code+". It confirms "+user.email+" for developer and group features.","Account",true);
     message=sent.ok?"Verification code emailed to "+user.email+" (also in your notifications).":"Verification code is in your notifications. Real email is not connected yet — an admin can connect Brevo in Admin → Email.";break;}
   case "verifyCheck":{const [row]=await db.select().from(s.prefs).where(and(eq(s.prefs.userId,uid),eq(s.prefs.key,"verifyCode")));if(!row||row.value!==String(p.code).trim())return{ok:false,message:"That code does not match. Request a new one."};await db.delete(s.prefs).where(and(eq(s.prefs.userId,uid),eq(s.prefs.key,"verifyCode")));await db.delete(s.prefs).where(and(eq(s.prefs.userId,uid),eq(s.prefs.key,"emailVerified")));await db.insert(s.prefs).values({userId:uid,key:"emailVerified",value:"1"});await addExp(ctx,uid,20);message="Email verified. Developer and group creation are unlocked.";break;}
   case "giftPremium":{if(!site.premiumPageEnabled&&user.role!=="admin")return{ok:false,message:"Premium is currently turned off by the admin."};
     const [target]=await db.select().from(s.users).where(eq(s.users.username,String(p.username).trim()));if(!target)return{ok:false,message:"No reader with that username."};if(target.id===uid)return{ok:false,message:"Gift Premium to another reader — use the plans above for yourself."};await db.delete(s.prefs).where(and(eq(s.prefs.userId,target.id),eq(s.prefs.key,"premium")));await db.insert(s.prefs).values({userId:target.id,key:"premium",value:String(p.plan||"Monthly")+" (gift)"});await notify(ctx,target.id,user.username+" gifted you Suica Premium ("+String(p.plan||"Monthly")+"). Enjoy!","Account");message="Premium gifted to "+target.username+".";break;}
   case "notifDelete":{await db.delete(s.notifications).where(and(eq(s.notifications.id,p.id),eq(s.notifications.userId,uid)));message="Notification dismissed.";break;}
   case "changeEmail":{if(user.passHash!==hash(String(p.password||"")))return{ok:false,message:"Password is incorrect."};
     const email=String(p.email||"").trim();if(!email.includes("@"))return{ok:false,message:"Enter a valid email address."};
     await db.update(s.users).set({email}).where(eq(s.users.id,uid));
     await db.delete(s.prefs).where(and(eq(s.prefs.userId,uid),eq(s.prefs.key,"emailVerified")));
     message="Email updated. Verify the new address to keep developer access.";break;}
   case "changeUsername":{if(user.passHash!==hash(String(p.password||"")))return{ok:false,message:"Password is incorrect."};
     const name=String(p.username||"").trim();if(name.length<3||name.length>30)return{ok:false,message:"Username must be 3-30 characters."};
     const all=await db.select().from(s.users);
     if(all.some(u=>u.id!==uid&&u.username.toLowerCase()===name.toLowerCase()))return{ok:false,message:"That username is taken."};
     await db.update(s.users).set({username:name}).where(eq(s.users.id,uid));message="Username updated to "+name+".";break;}
   case "changePassword":{if(user.passHash!==hash(String(p.oldPassword||"")))return{ok:false,message:"Old password is incorrect."};
     const np=String(p.newPassword||"");if(np.length<6)return{ok:false,message:"New password must be at least 6 characters."};
     await db.update(s.users).set({passHash:hash(np)}).where(eq(s.users.id,uid));
     const sess=await db.select().from(s.sessions).where(eq(s.sessions.userId,uid));
     for(const x of sess)if(x.token!==args.token)await db.delete(s.sessions).where(eq(s.sessions.token,x.token));
     message="Password changed. Other sessions were signed out.";break;}
   case "deleteAccount":{if(user.passHash!==hash(String(p.password||"")))return{ok:false,message:"Password is incorrect."};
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
     const myLists=await db.select().from(s.lists).where(eq(s.lists.userId,uid));
     for(const l of myLists){await db.delete(s.listItems).where(eq(s.listItems.listId,l.id));await db.delete(s.lists).where(eq(s.lists.id,l.id));}
     await db.delete(s.sessions).where(eq(s.sessions.userId,uid));
     if(user.avatarBlobKey)await ctx.blobs.delete(user.avatarBlobKey).catch(()=>undefined);
     if(user.bannerBlobKey)await ctx.blobs.delete(user.bannerBlobKey).catch(()=>undefined);
     await db.delete(s.users).where(eq(s.users.id,uid));
     message="Account deleted.";break;}
   case "deleteHistory":{await db.delete(s.history).where(and(eq(s.history.id,p.id),eq(s.history.userId,uid)));message="Removed from history.";break;}
   case "clearHistory":{await db.delete(s.history).where(eq(s.history.userId,uid));message="History cleared.";break;}
   case "report":{const targetType=["comment","post","series","user"].includes(p.targetType)?p.targetType:"comment";
     const [existing]=await db.select().from(s.reports).where(and(eq(s.reports.userId,uid),eq(s.reports.targetType,targetType),eq(s.reports.targetId,Number(p.targetId)),eq(s.reports.status,"open")));
     if(existing)return{ok:false,message:"You already reported this. An admin will review it."};
     await db.insert(s.reports).values({userId:uid,targetType,targetId:Number(p.targetId),reason:String(p.reason||"").slice(0,300)});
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
     const key=(isCover?"covers/":"banners/")+ser.id+"/"+crypto.randomUUID()+"."+ext;
     await ctx.blobs.put(key,bytes,{contentType:mime});
     const old=isCover?ser.coverBlobKey:ser.bannerBlobKey;
     await db.update(s.series).set(isCover?{coverBlobKey:key}:{bannerBlobKey:key}).where(eq(s.series.id,ser.id));
     if(old&&old!==key)await ctx.blobs.delete(old).catch(()=>undefined);
     message=(isCover?"Cover":"Banner")+" updated for "+ser.title+".";break;}
   case "coverRemove":case "bannerRemove":{
     const isCover=args.kind==="coverRemove";
     const [ser]=await db.select().from(s.series).where(eq(s.series.id,p.seriesId));
     if(!ser)return{ok:false,message:"Series not found."};
     if(!await canManageSeries(ctx,user,ser))return{ok:false,message:"Only an uploader-group member who manages this series, or an admin, can change its art."};
     const old=isCover?ser.coverBlobKey:ser.bannerBlobKey;
     if(old)await ctx.blobs.delete(old).catch(()=>undefined);
     await db.update(s.series).set(isCover?{coverBlobKey:null}:{bannerBlobKey:null}).where(eq(s.series.id,ser.id));
     message=(isCover?"Cover":"Banner")+" removed.";break;}
   case "totpSetup":{
     if(user.totpEnabled)return{ok:false,message:"Two-factor authentication is already on. Turn it off first to re-set it up."};
     const secret=base32Encode(crypto.getRandomValues(new Uint8Array(20)));
     await db.update(s.users).set({totpSecret:secret,totpEnabled:0}).where(eq(s.users.id,uid));
     const uri="otpauth://totp/"+encodeURIComponent(site.siteName+":"+user.username)+"?secret="+secret+"&issuer="+encodeURIComponent(site.siteName)+"&digits=6&period=30";
     ctx.invalidateQueries();
     return{ok:true,message:"Scan the QR code, then enter a code to confirm.",data:JSON.stringify({secret,uri})};}
   case "totpEnable":{
     if(!user.totpSecret)return{ok:false,message:"Start the setup first to get a secret."};
     if(!await verifyTotp(user.totpSecret,String(p.code||"")))return{ok:false,message:"That code does not match. Check your authenticator app and try the next code."};
     await db.update(s.users).set({totpEnabled:1}).where(eq(s.users.id,uid));
     await notify(ctx,uid,"Two-factor authentication was turned on for your account.","Account");
     message="Two-factor authentication is on. You will need your authenticator code at sign-in.";break;}
   case "totpDisable":{
     if(site.adminTwoFactorRequired&&user.role==="admin")
      return{ok:false,message:"Two-factor authentication is required for admins on this site, so it cannot be turned off."};
     if(user.passHash!==hash(String(p.password||"")))return{ok:false,message:"Password is incorrect."};
     if(user.totpEnabled&&user.totpSecret&&!await verifyTotp(user.totpSecret,String(p.code||"")))
      return{ok:false,message:"Enter a valid authenticator code to turn 2FA off."};
     await db.update(s.users).set({totpSecret:null,totpEnabled:0}).where(eq(s.users.id,uid));
     message="Two-factor authentication is off.";break;}
   case "apiKeyCreate":{
     if(!site.publicApiKeysEnabled)return{ok:false,message:"Public API keys are currently turned off by the admin."};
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
 adminData:defineAction({description:"Admin only: site statistics, settings, users, moderation queues, reports, and audit log.",request:z.object({token:z.string()}),response:z.object({ok:z.boolean(),message:z.string(),data:z.string()}),async handler(ctx,args){
  const user=await me(ctx,args.token);
  if(!user||user.role!=="admin")return{ok:false,message:"Admin access only.",data:""};
  const db=ctx.db<typeof s>();const site=await getSite(ctx);
  if(site.adminTwoFactorRequired&&!user.totpEnabled)
   return{ok:false,message:"Two-factor authentication is required for admins. Turn it on in Profile → Settings, then reopen the dashboard.",data:""};
  const [allUsers,allSeries,allChapters,allComments,allPosts,allLists,allGroups,allReports,allAudit,premiumPrefs,allGroupApps,allSeriesReqs]=await Promise.all([
   db.select().from(s.users),db.select().from(s.series),db.select().from(s.chapters),
   db.select().from(s.comments).orderBy(desc(s.comments.createdAt)).limit(150),
   db.select().from(s.posts).orderBy(desc(s.posts.createdAt)).limit(150),
   db.select().from(s.lists),db.select().from(s.groups),
   db.select().from(s.reports).orderBy(desc(s.reports.createdAt)).limit(200),
   db.select().from(s.auditLog).orderBy(desc(s.auditLog.createdAt)).limit(200),
   db.select().from(s.prefs).where(eq(s.prefs.key,"premium")),
   db.select().from(s.uploaderGroupApplications).orderBy(desc(s.uploaderGroupApplications.createdAt)),
   db.select().from(s.seriesRequests).orderBy(desc(s.seriesRequests.createdAt))]);
  const premiumOf=new Map(premiumPrefs.map(p=>[p.userId,p.value]));
  const [hiddenCommentRows,hiddenPostRows]=await Promise.all([
   db.select().from(s.comments).where(eq(s.comments.hidden,1)),
   db.select().from(s.posts).where(eq(s.posts.hidden,1))]);
  const hiddenCommentIds=new Set(hiddenCommentRows.map(c=>c.id));
  const hiddenPostIds=new Set(hiddenPostRows.map(x=>x.id));
  const nameOf=(id:number|null|undefined)=>allUsers.find(u=>u.id===id)?.username||"—";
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
   totalViews:allSeries.reduce((n,x)=>n+(x.views||0),0),
   newUsers7d:allUsers.filter(u=>u.createdAt.getTime()>weekAgo).length,
   newChapters7d:allChapters.filter(c=>c.createdAt.getTime()>weekAgo).length,
   topSeries:[...allSeries].sort((a,b)=>b.views-a.views).slice(0,5).map(x=>({id:x.id,title:x.title,views:x.views,rating:x.rating})),
   byType:["Manga","Manhwa","Manhua","Novel"].map(t=>({type:t,count:allSeries.filter(x=>x.type===t).length})),
  };
  const mask=(v:string)=>({has:!!v,last4:v?v.slice(-4):""});
  const settings={...publicSite(site),
   emailProvider:site.emailProvider,emailSenderName:site.emailSenderName,emailSenderEmail:site.emailSenderEmail,
   emailApiKey:mask(site.emailApiKey),smtpHost:site.smtpHost,smtpPort:site.smtpPort,smtpUser:site.smtpUser,smtpPass:mask(site.smtpPass),
   paymentProvider:site.paymentProvider,paymentPublicKey:site.paymentPublicKey,paymentSecretKey:mask(site.paymentSecretKey)};
  const users=allUsers.map(u=>({id:u.id,username:u.username,email:u.email,role:u.role,banned:u.banned,
   exp:u.exp,premium:premiumOf.get(u.id)||"",totpEnabled:u.totpEnabled,seeded:u.passHash==="seeded-no-login",
   trustedUploader:!!u.trustedUploader,createdAt:u.createdAt.toISOString(),
   seriesCount:allSeries.filter(x=>x.uploaderId===u.id).length,
   chapterCount:allChapters.filter(x=>x.uploaderId===u.id).length,
   commentCount:allComments.filter(c=>c.userId===u.id).length}));
  const series=allSeries.map(x=>({id:x.id,title:x.title,type:x.type,status:x.status,genres:x.genres,tags:x.tags,
   synopsis:x.synopsis,author:x.author,artist:x.artist,year:x.year,adult:x.adult,featured:x.featured,
   trendingPin:x.trendingPin,approved:x.approved,hidden:x.hidden,views:x.views,rating:x.rating,follows:x.follows,
   uploader:nameOf(x.uploaderId),groupId:x.groupId,
   group:allGroups.find(g=>g.id===x.groupId)?.name||"",
   chapterCount:allChapters.filter(c=>c.seriesId===x.id).length,
   hasCover:!!x.coverBlobKey,hasBanner:!!x.bannerBlobKey,updatedAt:x.updatedAt.toISOString()}));
  const preview=(r:typeof s.reports.$inferSelect)=>{
   if(r.targetType==="comment")return allComments.find(c=>c.id===r.targetId)?.body.slice(0,200)||"(deleted)";
   if(r.targetType==="post")return allPosts.find(p=>p.id===r.targetId)?.body.slice(0,200)||"(deleted)";
   if(r.targetType==="series")return allSeries.find(x=>x.id===r.targetId)?.title||"(deleted)";
   if(r.targetType==="user")return nameOf(r.targetId);
   return "";};
  const reports=allReports.map(r=>({id:r.id,reporter:nameOf(r.userId),targetType:r.targetType,targetId:r.targetId,
   reason:r.reason,status:r.status,preview:preview(r),createdAt:r.createdAt.toISOString(),
   targetHidden:r.targetType==="comment"?hiddenCommentIds.has(r.targetId)
    :r.targetType==="post"?hiddenPostIds.has(r.targetId)
    :r.targetType==="series"?!!allSeries.find(x=>x.id===r.targetId)?.hidden:false}));
  const taxonomy=(field:"genres"|"tags")=>{
   const counts=new Map<string,number>();
   for(const x of allSeries)for(const g of String(x[field]).split(",").map(v=>v.trim()).filter(Boolean))
    counts.set(g,(counts.get(g)||0)+1);
   return[...counts.entries()].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count);};
  return{ok:true,message:"",data:JSON.stringify({stats,settings,users,series,reports,
   comments:allComments.map(c=>({id:c.id,username:nameOf(c.userId),kind:c.kind,body:c.body,likes:c.likes,hidden:c.hidden,
    seriesTitle:c.seriesId?allSeries.find(x=>x.id===c.seriesId)?.title||"":"",createdAt:c.createdAt.toISOString()})),
   posts:allPosts.filter(p=>!p.channel.startsWith("dm:")).map(p=>({id:p.id,username:nameOf(p.userId),channel:p.channel,body:p.body,likes:p.likes,hidden:p.hidden,createdAt:p.createdAt.toISOString()})),
   groups:allGroups.map(g=>({id:g.id,name:g.name,description:g.description,link:g.link||"",members:g.members,owner:nameOf(g.ownerId),type:g.type,tag:g.tag||"",verified:!!g.verified,translates:g.translates||""})),
   uploaderApplications:allGroupApps.map(a=>({id:a.id,username:nameOf(a.userId),name:a.name,link:a.link,description:a.description,
    status:a.status,groupId:a.groupId,group:allGroups.find(g=>g.id===a.groupId)?.name||"",
    createdAt:a.createdAt.toISOString(),reviewedAt:a.reviewedAt?a.reviewedAt.toISOString():""})),
   seriesRequests:allSeriesReqs.map(r=>({id:r.id,username:nameOf(r.userId),title:r.title,type:r.type,link:r.link,note:r.note,
    altTitles:r.altTitles,author:r.author,year:r.year,genres:r.genres,adminNote:r.adminNote,
    status:r.status,createdAt:r.createdAt.toISOString(),reviewedAt:r.reviewedAt?r.reviewedAt.toISOString():""})),
   uploadReviews:allChapters.filter(c=>c.status==="review").map(c=>({id:c.id,seriesId:c.seriesId,
    seriesTitle:allSeries.find(x=>x.id===c.seriesId)?.title||"(deleted series)",
    seriesApproved:allSeries.find(x=>x.id===c.seriesId)?.approved??0,
    number:c.number,title:c.title,edition:c.edition,volume:c.volume,pages:c.pages,
    uploader:nameOf(c.uploaderId),group:allGroups.find(g=>g.id===c.groupId)?.name||"",
    scheduledAt:c.scheduledAt?c.scheduledAt.toISOString():"",
    createdAt:c.createdAt.toISOString()})),
   genres:taxonomy("genres"),tags:taxonomy("tags"),
   audit:allAudit.map(a=>({id:a.id,admin:nameOf(a.adminId),action:a.action,detail:a.detail,createdAt:a.createdAt.toISOString()}))})};
 }}),
 admin:defineAction({description:"Admin only: change site settings and manage series, chapters, users, moderation, groups, taxonomy, premium, and email.",request:z.object({token:z.string(),kind:z.string(),payload:z.string()}),response:ok,async handler(ctx,args){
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
     defaultContent:10,emailProvider:20,emailSenderName:80,emailSenderEmail:160,smtpHost:160,smtpUser:160,
     paymentProvider:20,paymentPublicKey:200,seoDescription:300,seoKeywords:300,
     footerText:500,rulesText:8000,defaultTheme:30,premiumPriceText:200,
     logoUrl:500,faviconUrl:500,footerLinks:2000,guideText:8000,premiumPerksText:2000};
    const boolKeys=["announcementOn","maintenance","registrationOpen","uploadApproval","commentsOpen",
     "dmEnabled","communityPostingEnabled","leaderboardEnabled","publicApiKeysEnabled",
     "premiumPageEnabled","commentImageAttachmentsEnabled","adminTwoFactorRequired",
     "scheduledReleasesEnabled","seriesRequestsEnabled","groupCreationEnabled",
     "notificationsEnabled","notifNewChaptersEnabled","notifUploadReviewsEnabled",
     "notifGroupsEnabled","notifSocialEnabled","notifAccountEnabled",
     "emailVerificationRequired"];
    const numKeys:Record<string,[number,number,number]>={chapterMaxPages:[200,1,1000],
     chapterPageMaxMb:[4,1,25],chapterMaxTotalMb:[300,1,2000],
     newUploaderDailyCap:[5,0,100],trustedAutoApprovedChapters:[10,0,1000],
     groupCapPerUser:[50,1,500],groupChatReputationGate:[10,0,100000],
     savedMediaQuota:[2000,1,100000],commentMaxLength:[2000,50,10000],
     autoHideReportThreshold:[0,0,100],sessionLifetimeDays:[30,0,365]};
    if(patch.adminTwoFactorRequired&&!user.totpEnabled)
     return{ok:false,message:"Turn on two-factor authentication for your own account first (Profile → Settings), then require it for admins."};
    if(patch.defaultTheme!==undefined
     &&!["Classic","Midnight","Void","Graphite","Plum","Ash","Jade","Snowfall","Gingerbread"].includes(String(patch.defaultTheme)))
     return{ok:false,message:"That default theme is not available."};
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
    if(patch.homeRailsDefault!==undefined&&!Array.isArray(patch.homeRailsDefault))
     return{ok:false,message:"Home rails default must be a list of sections."};
    const changed:string[]=[];
    for(const[k,max]of Object.entries(strKeys))if(patch[k]!==undefined){
     let v=String(patch[k]).slice(0,max);
     if(k==="defaultContent")v=v==="adult"?"adult":"safe";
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
    for(const k of["emailApiKey","smtpPass","paymentSecretKey"]){
     if(patch[k+"Clear"]){await setSite(ctx,k,"");changed.push(k+" (cleared)");}
     else if(typeof patch[k]==="string"&&patch[k].trim()){await setSite(ctx,k,patch[k].trim().slice(0,500));changed.push(k);}}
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
   case "emailTest":{
    const site=await getSite(ctx);
    const to=String(p.to||user.email).trim();
    if(!to.includes("@"))return{ok:false,message:"Enter a valid test recipient email."};
    const r=await sendEmail(site,to,site.siteName+" test email",
     "This is a test email from "+site.siteName+". If you can read this, transactional email is connected.");
    await audit(ctx,user.id,"email.test","To "+to+": "+(r.ok?"sent":"failed"));
    ctx.invalidateQueries();
    return{ok:r.ok,message:r.message};}
   case "seriesUpdate":{
    const [ser]=await db.select().from(s.series).where(eq(s.series.id,p.id));
    if(!ser)return{ok:false,message:"Series not found."};
    const f=p.fields||{};const set:Record<string,unknown>={};
    if(f.title!==undefined){if(!String(f.title).trim())return{ok:false,message:"Title cannot be empty."};set.title=String(f.title).slice(0,120);}
    if(f.type!==undefined)set.type=["Manga","Manhwa","Manhua","Novel"].includes(f.type)?f.type:ser.type;
    if(f.status!==undefined)set.status=["Ongoing","Completed","Hiatus"].includes(f.status)?f.status:ser.status;
    for(const k of["genres","tags"] as const)if(f[k]!==undefined)set[k]=String(f[k]).slice(0,300);
    if(f.altTitles!==undefined)set.altTitles=String(f.altTitles).slice(0,300);
    if(f.synopsis!==undefined)set.synopsis=String(f.synopsis).slice(0,2000);
    if(f.author!==undefined)set.author=String(f.author).slice(0,80);
    if(f.artist!==undefined)set.artist=String(f.artist).slice(0,80);
    if(f.year!==undefined)set.year=Math.min(2100,Math.max(1900,Number(f.year)||ser.year));
    if(f.adult!==undefined)set.adult=f.adult?1:0;
    if(f.featured!==undefined)set.featured=f.featured?1:0;
    if(f.trendingPin!==undefined)set.trendingPin=f.trendingPin?1:0;
    if(f.approved!==undefined)set.approved=f.approved?1:0;
    if(f.hidden!==undefined)set.hidden=f.hidden?1:0;
    set.updatedAt=new Date();
    await db.update(s.series).set(set).where(eq(s.series.id,p.id));
    if(f.approved&&!ser.approved&&ser.uploaderId)await notify(ctx,ser.uploaderId,"Your series “"+ser.title+"” was approved and is now public.","Upload Reviews");
    return done("series.update","#"+p.id+" "+ser.title+" ("+Object.keys(set).join(", ")+")","Series updated.");}
   case "seriesDelete":{
    const [ser]=await db.select().from(s.series).where(eq(s.series.id,p.id));
    if(!ser)return{ok:false,message:"Series not found."};
    await deleteSeriesCascade(ctx,p.id);
    return done("series.delete","#"+p.id+" "+ser.title,"Series deleted.");}
   case "chapterUpdate":{
    const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,p.id));
    if(!ch)return{ok:false,message:"Chapter not found."};
    const f=p.fields||{};
    const pageCount=(await db.select().from(s.chapterPages).where(eq(s.chapterPages.chapterId,p.id))).length;
    await db.update(s.chapters).set({
     number:f.number!==undefined?Number(f.number)||ch.number:ch.number,
     title:f.title!==undefined?String(f.title).slice(0,120):ch.title,
     pages:pageCount||(f.pages!==undefined?Math.min(siteNow.chapterMaxPages,Math.max(1,Number(f.pages)||ch.pages)):ch.pages),
     content:f.content!==undefined?String(f.content).slice(0,20000):ch.content,
    }).where(eq(s.chapters.id,p.id));
    return done("chapter.update","Chapter #"+p.id+" of series #"+ch.seriesId,"Chapter updated.");}
   case "chapterDelete":{
    const [ch]=await db.select().from(s.chapters).where(eq(s.chapters.id,p.id));
    if(!ch)return{ok:false,message:"Chapter not found."};
    const pageRows=await db.select().from(s.chapterPages).where(eq(s.chapterPages.chapterId,p.id));
    for(const r of pageRows)await ctx.blobs.delete(r.blobKey).catch(()=>undefined);
    await db.delete(s.chapterPages).where(eq(s.chapterPages.chapterId,p.id));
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
     return{ok:false,message:target.username+" must turn on two-factor authentication before becoming an admin (it is required for admins on this site)."};
    if(target.id===user.id&&role!=="admin")return{ok:false,message:"You cannot demote yourself."};
    if(target.role==="admin"&&role==="user"){
     const admins=(await db.select().from(s.users)).filter(u=>u.role==="admin");
     if(admins.length<=1)return{ok:false,message:"The site needs at least one admin."};}
    await db.update(s.users).set({role}).where(eq(s.users.id,p.id));
    await notify(ctx,target.id,role==="admin"?"You are now a Suica admin. The Admin Dashboard is in your account menu.":"Your admin access was removed.","Account");
    return done("user.role",target.username+" → "+role,target.username+" is now "+role+".");}
   case "userBan":{
    const [target]=await db.select().from(s.users).where(eq(s.users.id,p.id));
    if(!target)return{ok:false,message:"User not found."};
    if(target.id===user.id)return{ok:false,message:"You cannot ban yourself."};
    if(target.role==="admin")return{ok:false,message:"Demote this admin before banning them."};
    await db.update(s.users).set({banned:p.banned?1:0}).where(eq(s.users.id,p.id));
    if(p.banned)await db.delete(s.sessions).where(eq(s.sessions.userId,p.id));
    return done(p.banned?"user.ban":"user.unban",target.username,target.username+(p.banned?" banned. Their content is hidden and sessions ended.":" unbanned."));}
   case "userResetCode":{
    const [target]=await db.select().from(s.users).where(eq(s.users.id,p.id));
    if(!target)return{ok:false,message:"User not found."};
    const code=String(Math.floor(100000+Math.random()*900000));
    await setPref(ctx,target.id,"resetCode",code);
    await setPref(ctx,target.id,"resetCodeExp",String(Date.now()+60*60000));
    const site=await getSite(ctx);
    const sent=await sendEmail(site,target.email,site.siteName+" password reset code",
     "Your "+site.siteName+" password reset code is "+code+". It expires in 60 minutes. Use Sign in → Forgot password to set a new password.");
    await notify(ctx,target.id,"An admin generated a password reset code for your account. It expires in 60 minutes.","Account");
    return done("user.resetCode",target.username+(sent.ok?" (emailed)":" (not emailed)"),
     "Reset code for "+target.username+": "+code+" (valid 60 minutes). "+(sent.ok?"It was also emailed to them.":"Email is not connected, so give this code to them yourself."),code);}
   case "userDelete":{
    const [target]=await db.select().from(s.users).where(eq(s.users.id,p.id));
    if(!target)return{ok:false,message:"User not found."};
    if(target.id===user.id)return{ok:false,message:"You cannot delete your own account from here."};
    if(target.role==="admin"){
     const admins=(await db.select().from(s.users)).filter(u=>u.role==="admin");
     if(admins.length<=1)return{ok:false,message:"The site needs at least one admin."};}
    await deleteUserCascade(ctx,p.id);
    return done("user.delete",target.username,"User "+target.username+" deleted.");}
   case "commentDelete":{
    const [c]=await db.select().from(s.comments).where(eq(s.comments.id,p.id));
    if(!c)return{ok:false,message:"Comment not found."};
    await db.delete(s.comments).where(eq(s.comments.parentId,p.id));
    await db.delete(s.comments).where(eq(s.comments.id,p.id));
    return done("comment.delete","Comment #"+p.id+" by user #"+c.userId,"Comment deleted.");}
   case "postDelete":{
    const [post]=await db.select().from(s.posts).where(eq(s.posts.id,p.id));
    if(!post)return{ok:false,message:"Post not found."};
    await db.delete(s.posts).where(eq(s.posts.id,p.id));
    return done("post.delete","Post #"+p.id+" in #"+post.channel,"Post deleted.");}
   case "reportAction":{
    const [r]=await db.select().from(s.reports).where(eq(s.reports.id,p.id));
    if(!r)return{ok:false,message:"Report not found."};
    if(p.action==="unhide"){
     if(r.targetType==="comment")await db.update(s.comments).set({hidden:0}).where(eq(s.comments.id,r.targetId));
     else if(r.targetType==="post")await db.update(s.posts).set({hidden:0}).where(eq(s.posts.id,r.targetId));
     else if(r.targetType==="series")await db.update(s.series).set({hidden:0}).where(eq(s.series.id,r.targetId));
     else return{ok:false,message:"Only comments, posts, and series can be unhidden."};
     // Dismiss the open reports on this target so the auto-hide threshold
     // does not immediately hide it again on the next save/report.
     const openRows=await db.select().from(s.reports)
      .where(and(eq(s.reports.targetType,r.targetType),eq(s.reports.targetId,r.targetId),eq(s.reports.status,"open")));
     for(const row of openRows)await db.update(s.reports).set({status:"dismissed"}).where(eq(s.reports.id,row.id));
     return done("report.unhide",r.targetType+" #"+r.targetId,
      "Unhidden. The "+r.targetType+" is visible again and its open reports were dismissed.");}
    if(p.action==="deleteContent"){
     if(r.targetType==="comment"){await db.delete(s.comments).where(eq(s.comments.parentId,r.targetId));await db.delete(s.comments).where(eq(s.comments.id,r.targetId));}
     else if(r.targetType==="post")await db.delete(s.posts).where(eq(s.posts.id,r.targetId));
     else if(r.targetType==="series")await deleteSeriesCascade(ctx,r.targetId);
     else if(r.targetType==="user"){
      const [target]=await db.select().from(s.users).where(eq(s.users.id,r.targetId));
      if(target&&target.role!=="admin"){await db.update(s.users).set({banned:1}).where(eq(s.users.id,r.targetId));
       await db.delete(s.sessions).where(eq(s.sessions.userId,r.targetId));}}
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
    await db.delete(s.groupMembers).where(eq(s.groupMembers.groupId,p.id));
    await db.delete(s.groupFollows).where(eq(s.groupFollows.groupId,p.id));
    await db.delete(s.groupInvites).where(eq(s.groupInvites.groupId,p.id));
     const deadEmojis=await db.select().from(s.groupEmojis).where(eq(s.groupEmojis.groupId,p.id));
     await db.delete(s.groupEmojis).where(eq(s.groupEmojis.groupId,p.id));
     for(const e of deadEmojis)await ctx.blobs.delete(e.blobKey).catch(()=>undefined);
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
     return done("uploaderGroup.reject",app.name+" by "+applicant.username,
      "Rejected "+applicant.username+"'s uploader group application for “"+app.name+"”.");}
    const allGroups=await db.select().from(s.groups);
    if(allGroups.some(g=>g.name.toLowerCase()===app.name.toLowerCase()))
     return{ok:false,message:"A group named “"+app.name+"” already exists, so this application cannot be approved with that name."};
    const rawLink=app.link.trim();
    const link=/^https:\/\/[^\s]+\.[^\s]+$/.test(rawLink)?rawLink
     :/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+\/?[^\s]*$/.test(rawLink)?"https://"+rawLink:"";
    const description=(app.description+(rawLink&&!link?"\nSite / Discord / X: "+rawLink:"")).slice(0,1000);
    let hue=212;for(const c of app.name)hue=(hue*31+c.charCodeAt(0))%360;
    const [g]=await db.insert(s.groups).values({name:app.name,description,hue,members:1,
     type:"Uploader",tag:"Uploader",followers:0,link,verified:1,translates:app.description.slice(0,1000),
     ownerId:applicant.id}).returning();
    if(!g)return{ok:false,message:"The group could not be created. Try approving again."};
    const [ex]=await db.select().from(s.groupMembers)
     .where(and(eq(s.groupMembers.groupId,g.id),eq(s.groupMembers.userId,applicant.id)));
    if(!ex)await db.insert(s.groupMembers).values({groupId:g.id,userId:applicant.id,role:"Leader",joinedAt:new Date()});
    await db.update(s.uploaderGroupApplications)
     .set({status:"approved",groupId:g.id,reviewedBy:user.id,reviewedAt:new Date()})
     .where(eq(s.uploaderGroupApplications.id,app.id));
    await addExp(ctx,applicant.id,50);
    await notify(ctx,applicant.id,"Your uploader group “"+g.name+"” was approved. You are its leader and can now upload series and chapters under it.","Group Applications");
    return done("uploaderGroup.approve",g.name+" led by "+applicant.username,
     "Approved. "+applicant.username+" now leads uploader group “"+g.name+"” and can upload.");}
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
     +(scheduled?" was approved and is scheduled for "+ch.scheduledAt!.toLocaleString()+".":" was approved and is now published."),"Upload Reviews");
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
     target.username+(on?" is now a trusted uploader (skips review + daily cap).":" is back to standard uploader review."));}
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
    const [target]=await db.select().from(s.users).where(eq(s.users.id,p.id));
    if(!target)return{ok:false,message:"User not found."};
    const plan=["Monthly","Yearly","Lifetime"].includes(p.plan)?p.plan:"Monthly";
    await setPref(ctx,target.id,"premium",plan+" (admin grant)");
    await notify(ctx,target.id,"An admin granted you Suica Premium ("+plan+"). Enjoy!","Account");
    return done("premium.grant",target.username+" ("+plan+")","Premium ("+plan+") granted to "+target.username+".");}
   case "premiumRevoke":{
    const [target]=await db.select().from(s.users).where(eq(s.users.id,p.id));
    if(!target)return{ok:false,message:"User not found."};
    await setPref(ctx,target.id,"premium","");
    await notify(ctx,target.id,"Your Suica Premium was removed by an admin.","Account");
    return done("premium.revoke",target.username,"Premium revoked for "+target.username+".");}
   default:return{ok:false,message:"Unknown admin action."};
  }}catch(e){return{ok:false,message:e instanceof Error?e.message:"Something went wrong."};}
 }}),
 publicApi:defineAction({description:"Read-only public API authenticated by a per-user API key from Developers: series, search, chapters, genres, and stats.",request:z.object({apiKey:z.string().max(200),resource:z.string().max(40),query:z.string().max(200).default(""),id:z.number().int().default(0)}),response:z.object({ok:z.boolean(),message:z.string(),data:z.string()}),async handler(ctx,args){
  const db=ctx.db<typeof s>();
  const site=await getSite(ctx);
  if(!site.publicApiKeysEnabled)return{ok:false,message:"Public API keys are currently turned off by the admin.",data:""};
  if(!args.apiKey.startsWith("sk-suica-"))return{ok:false,message:"Invalid API key.",data:""};
  const hash=await sha256Hex(args.apiKey);
  const keyRows=await db.select().from(s.prefs).where(eq(s.prefs.key,"apiKeyHash"));
  const owner=keyRows.find(r=>r.value===hash);
  if(!owner)return{ok:false,message:"Invalid or revoked API key.",data:""};
  const [ownerUser]=await db.select().from(s.users).where(eq(s.users.id,owner.userId));
  if(!ownerUser||ownerUser.banned)return{ok:false,message:"API key owner is unavailable.",data:""};
  await setPref(ctx,owner.userId,"apiKeyLastUsed",new Date().toISOString());
  const allSeries=(await db.select().from(s.series)).filter(x=>x.approved&&!x.adult&&!x.hidden);
  const pubSeries=(x:typeof s.series.$inferSelect)=>({id:x.id,title:x.title,type:x.type,status:x.status,
   genres:x.genres.split(",").map(v=>v.trim()).filter(Boolean),tags:x.tags.split(",").map(v=>v.trim()).filter(Boolean),
   synopsis:x.synopsis,author:x.author,artist:x.artist,year:x.year,rating:x.rating,views:x.views,follows:x.follows,
   featured:!!x.featured,updatedAt:x.updatedAt.toISOString()});
  switch(args.resource){
   case "series":return{ok:true,message:"",data:JSON.stringify({site:site.siteName,series:allSeries.slice(0,100).map(pubSeries)})};
   case "search":{const t=args.query.trim().toLowerCase();
    return{ok:true,message:"",data:JSON.stringify({query:args.query,
     series:allSeries.filter(x=>(x.title+" "+x.author+" "+x.genres+" "+x.tags).toLowerCase().includes(t)).slice(0,50).map(pubSeries)})};}
   case "seriesDetail":{const x=allSeries.find(v=>v.id===args.id);
    if(!x)return{ok:false,message:"Series not found.",data:""};
    const chs=(await db.select().from(s.chapters).where(eq(s.chapters.seriesId,x.id)).orderBy(asc(s.chapters.number))).filter(c=>c.status==="published");
    return{ok:true,message:"",data:JSON.stringify({series:pubSeries(x),
     chapters:chs.map(c=>({id:c.id,number:c.number,title:c.title,pages:c.pages,
      sourceType:c.sourceType||(c.groupId?"group":"user"),sourceName:c.sourceName||"",
      groupId:c.groupId,uploaderId:c.uploaderId,createdAt:c.createdAt.toISOString()}))})};}
   case "genres":{const counts=new Map<string,number>();
    for(const x of allSeries)for(const g of x.genres.split(",").map(v=>v.trim()).filter(Boolean))counts.set(g,(counts.get(g)||0)+1);
    return{ok:true,message:"",data:JSON.stringify({genres:[...counts.entries()].map(([name,count])=>({name,count}))})};}
   case "stats":{const chs=await db.select().from(s.chapters);
    return{ok:true,message:"",data:JSON.stringify({site:site.siteName,series:allSeries.length,chapters:chs.length,
     totalViews:allSeries.reduce((n,x)=>n+x.views,0)})};}
   default:return{ok:false,message:"Unknown resource. Use series, search, seriesDetail, genres, or stats.",data:""};
  }
 }}),
} satisfies ActionsModule;
