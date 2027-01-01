// Alat berat yang jarang dipakai: ekstrak ZIP chapter/emoji, kompres
// gambar halaman, dan encoder QR untuk setup 2FA. File ini dimuat sebagai
// chunk terpisah (dynamic import) supaya bundle awal di HP lebih ringan;
// fitur yang sama tetap tersedia saat benar-benar dibuka.
import { PAGE_MIME_BY_EXT, PAGE_MAX_FILE, extOf, naturalCmp } from "./page-files";

export async function extractZipImages(file:File,opts?:{skipNonImages?:boolean;maxEntries?:number}):Promise<{name:string;blob:Blob}[]>{
 const buf=new Uint8Array(await file.arrayBuffer());
 const dv=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);
 let eocd=-1;
 for(let i=buf.length-22;i>=Math.max(0,buf.length-22-65536);i--){if(dv.getUint32(i,true)===0x06054b50){eocd=i;break;}}
 if(eocd<0)throw new Error("“"+file.name+"” could not be read as a ZIP. It may be corrupted.");
 const count=dv.getUint16(eocd+10,true);let off=dv.getUint32(eocd+16,true);
 if(count===0xffff||off===0xffffffff)throw new Error("That ZIP is too large (ZIP64). Split the chapter into smaller ZIPs.");
 type Entry={name:string;method:number;comp:number;size:number;local:number};
 const entries:Entry[]=[];const dec=new TextDecoder();
 for(let n=0;n<count;n++){
  if(off+46>buf.length||dv.getUint32(off,true)!==0x02014b50)throw new Error("“"+file.name+"” could not be read as a ZIP. It may be corrupted.");
  const nameLen=dv.getUint16(off+28,true),extraLen=dv.getUint16(off+30,true),commentLen=dv.getUint16(off+32,true);
  entries.push({name:dec.decode(buf.subarray(off+46,off+46+nameLen)),method:dv.getUint16(off+10,true),
   comp:dv.getUint32(off+20,true),size:dv.getUint32(off+24,true),local:dv.getUint32(off+42,true)});
  off+=46+nameLen+extraLen+commentLen;}
 let files=entries.filter(e=>!e.name.endsWith("/")&&!e.name.startsWith("__MACOSX/")
  &&!/(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(e.name)
  &&!/(^|\/)\.[^/]+$/.test(e.name));
 if(opts?.skipNonImages)files=files.filter(e=>PAGE_MIME_BY_EXT[extOf(e.name)]);
 if(!files.length)throw new Error("“"+file.name+"” is empty — there are no "
  +(opts?.skipNonImages?"JPG, PNG, WebP, or GIF images":"page images")+" inside it.");
 const maxEntries=opts?.maxEntries??500;
 if(files.length>maxEntries)
  throw new Error("“"+file.name+"” has "+files.length+" images — at most "+maxEntries+" can be added at once.");
 const bad=files.filter(e=>!PAGE_MIME_BY_EXT[extOf(e.name)]);
 if(bad.length)throw new Error("ZIP rejected: “"+file.name+"” contains non-image file"+(bad.length>1?"s":"")+" ("
  +bad.slice(0,3).map(e=>e.name.split("/").pop()).join(", ")+(bad.length>3?", …":"")
  +"). A chapter ZIP may only contain JPG, PNG, WebP, or GIF images.");
 files.sort((a,b)=>naturalCmp(a.name.split("/").pop()||a.name,b.name.split("/").pop()||b.name)||naturalCmp(a.name,b.name));
 const out:{name:string;blob:Blob}[]=[];
 let totalOut=0;
 const MAX_TOTAL_OUT=512*1024*1024;
 for(const e of files){
  if(e.size>PAGE_MAX_FILE)throw new Error("Page “"+e.name.split("/").pop()+"” in the ZIP is over 25 MB. Compress it and zip again.");
  if(e.local+30>buf.length||dv.getUint32(e.local,true)!==0x04034b50)throw new Error("“"+file.name+"” could not be read as a ZIP. It may be corrupted.");
  const start=e.local+30+dv.getUint16(e.local+26,true)+dv.getUint16(e.local+28,true);
  const data=buf.subarray(start,start+e.comp);
  let bytes:Uint8Array;
  if(e.method===0)bytes=data.slice();
  else if(e.method===8){
   if(typeof DecompressionStream==="undefined")throw new Error("This browser can't extract ZIP files. Upload the page images directly instead.");
   const stream=new Blob([data.slice() as unknown as BlobPart]).stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
   // Ukuran asli dihitung saat streaming (audit #31): declared size
   // di central directory bisa bohong, jadi berhenti begitu output
   // nyata melewati cap per file / total, bukan sesudah termaterialisasi.
   const reader=stream.getReader();const chunks:Uint8Array[]=[];let got=0;
   for(;;){const{done,value}=await reader.read();if(done)break;
    if(value){got+=value.length;
     if(got>PAGE_MAX_FILE||totalOut+got>MAX_TOTAL_OUT){
      await reader.cancel().catch(()=>undefined);
      throw new Error("Page “"+e.name.split("/").pop()+"” in the ZIP expands past 25 MB. Compress it and zip again.");}
     chunks.push(value);}}
   bytes=new Uint8Array(got);let off=0;
   for(const c of chunks){bytes.set(c,off);off+=c.length;}}
  else throw new Error("That ZIP uses an unsupported compression method. Re-zip it with standard ZIP compression.");
  if(bytes.length>PAGE_MAX_FILE||totalOut+bytes.length>MAX_TOTAL_OUT)
   throw new Error("Page “"+e.name.split("/").pop()+"” in the ZIP is over 25 MB. Compress it and zip again.");
  totalOut+=bytes.length;
  out.push({name:e.name.split("/").pop()||e.name,blob:new Blob([bytes as unknown as BlobPart],{type:PAGE_MIME_BY_EXT[extOf(e.name)]})});}
 return out;
}
export async function compressPageImage(blob:Blob,targetBytes=4000000):Promise<{blob:Blob;mime:string}>{
 if(blob.type==="image/gif")return{blob,mime:"image/gif"};
 try{
  const bmp=await createImageBitmap(blob);
  const scale=Math.min(1,1400/bmp.width,6000/bmp.height);
  if(scale===1&&blob.size<=900000&&PAGE_MIME_BY_EXT[extOf("x."+(blob.type.split("/")[1]||""))]){
   bmp.close();return{blob,mime:blob.type};}
  const w=Math.max(1,Math.round(bmp.width*scale)),h=Math.max(1,Math.round(bmp.height*scale));
  const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;
  const cx=canvas.getContext("2d");if(!cx)throw new Error("no canvas");
  cx.fillStyle="#ffffff";cx.fillRect(0,0,w,h);cx.drawImage(bmp,0,0,w,h);bmp.close();
  let out=await new Promise<Blob|null>(r=>canvas.toBlob(r,"image/jpeg",0.85));
  if(out&&out.size>targetBytes*0.95)out=await new Promise<Blob|null>(r=>canvas.toBlob(r,"image/jpeg",0.68));
  if(out&&out.size>targetBytes*0.95)out=await new Promise<Blob|null>(r=>canvas.toBlob(r,"image/jpeg",0.5));
  if(!out)throw new Error("encode failed");
  return{blob:out,mime:"image/jpeg"};
 }catch{return{blob,mime:blob.type};}
}


// Minimal QR encoder (byte mode, ECC level M, versions 1-10) so the TOTP
// secret never leaves the device. Mask 0 is always used; any mask is valid.
const QR_TABLE:[number,number,[number,number][]][]=[
 [26,10,[[1,16]]],[44,16,[[1,28]]],[70,26,[[1,44]]],[100,18,[[2,32]]],[134,24,[[2,43]]],
 [172,16,[[4,27]]],[196,18,[[4,31]]],[242,22,[[2,38],[2,39]]],[292,22,[[3,36],[2,37]]],
 [346,26,[[4,43],[1,44]]]];
const QR_ALIGN=[[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50]];
const QR_REMAINDER=[0,7,7,7,7,7,0,0,0,0];
function qrMatrix(text:string):boolean[][]{
 const bytes=[...new TextEncoder().encode(text)];
 let version=0,dataCw=0;
 for(let v=1;v<=10;v++){
  const[total,,groups]=QR_TABLE[v-1]!;
  const dc=groups.reduce((n,[c,s])=>n+c*s,0);
  const bits=4+(v<=9?8:16)+bytes.length*8;
  if(bits<=dc*8){version=v;dataCw=dc;void total;break;}
 }
 if(!version)version=10,dataCw=QR_TABLE[9]![2].reduce((n,[c,s])=>n+c*s,0);
 const bitArr:number[]=[];
 const push=(val:number,len:number)=>{for(let i=len-1;i>=0;i--)bitArr.push((val>>>i)&1);};
 push(0b0100,4);push(bytes.length,version<=9?8:16);
 for(const b of bytes)push(b,8);
 const cap=dataCw*8;
 for(let i=0;i<4&&bitArr.length<cap;i++)bitArr.push(0);
 while(bitArr.length%8)bitArr.push(0);
 const data:number[]=[];
 for(let i=0;i<bitArr.length;i+=8){let b=0;for(let j=0;j<8;j++)b=(b<<1)|(bitArr[i+j]||0);data.push(b);}
 for(let pad=0xec;data.length<dataCw;pad^=0xec^0x11)data.push(pad);
 // Reed-Solomon over GF(256), primitive 0x11d
 const exp=new Array(512).fill(0),log=new Array(256).fill(0);
 for(let i=0,x=1;i<255;i++){exp[i]=x;log[x]=i;x<<=1;if(x&0x100)x^=0x11d;}
 for(let i=255;i<512;i++)exp[i]=exp[i-255];
 const mul=(a:number,b:number)=>a&&b?exp[log[a]!+log[b]!]!:0;
 const[,ecLen,groups]=QR_TABLE[version-1]!;
 let gen=[1];
 for(let i=0;i<ecLen;i++){const next=new Array(gen.length+1).fill(0);
  for(let j=0;j<gen.length;j++){next[j]^=mul(gen[j]!,exp[i]!);next[j+1]^=gen[j]!;}
  gen=next;}
 const ecOf=(block:number[])=>{const res=new Array(ecLen).fill(0);
  for(const b of block){const factor=b^res.shift();res.push(0);
   for(let i=0;i<ecLen;i++)res[i]^=mul(gen[ecLen-1-i]!,factor);}
  return res;};
 const blocks:number[][]=[];const ecs:number[][]=[];let offset=0;
 for(const[count,size]of groups)for(let i=0;i<count;i++){
  const block=data.slice(offset,offset+size);offset+=size;
  blocks.push(block);ecs.push(ecOf(block));}
 const finalBits:number[]=[];
 const maxBlock=Math.max(...blocks.map(b=>b.length));
 for(let i=0;i<maxBlock;i++)for(const b of blocks)if(i<b.length)push2(finalBits,b[i]!);
 for(let i=0;i<ecLen;i++)for(const e of ecs)push2(finalBits,e[i]!);
 function push2(arr:number[],byte:number){for(let i=7;i>=0;i--)arr.push((byte>>>i)&1);}
 for(let i=0;i<(QR_REMAINDER[version-1]||0);i++)finalBits.push(0);
 // Matrix
 const size=version*4+17;
 const mod:boolean[][]=Array.from({length:size},()=>new Array(size).fill(false));
 const fn:boolean[][]=Array.from({length:size},()=>new Array(size).fill(false));
 const set=(x:number,y:number,v:boolean)=>{if(x>=0&&x<size&&y>=0&&y<size){mod[y]![x]=v;fn[y]![x]=true;}};
 const finder=(cx:number,cy:number)=>{for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){
  const d=Math.max(Math.abs(dx),Math.abs(dy));
  set(cx+dx,cy+dy,d!==2&&d!==4);}};
 finder(3,3);finder(size-4,3);finder(3,size-4);
 for(let i=8;i<size-8;i++){set(i,6,i%2===0);set(6,i,i%2===0);}
 const align=QR_ALIGN[version-1]!;
 for(const cy of align)for(const cx of align){
  if((cx===6&&cy===6)||(cx===6&&cy===size-7)||(cx===size-7&&cy===6))continue;
  for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)
   set(cx+dx,cy+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);}
 set(8,size-8,true); // dark module
 // Reserve format info areas
 for(let i=0;i<9;i++){if(i!==6){set(i,8,false);set(8,i,false);}}
 for(let i=0;i<8;i++){set(size-1-i,8,false);set(8,size-1-i,false);}
 if(version>=7)for(let i=0;i<18;i++){set(Math.floor(i/3),size-11+(i%3),false);set(size-11+(i%3),Math.floor(i/3),false);}
 // Place data, mask 0: (row+col) even
 let bitIdx=0;let upward=true;
 for(let col=size-1;col>0;col-=2){
  if(col===6)col=5;
  for(let rowI=0;rowI<size;rowI++){
   const row=upward?size-1-rowI:rowI;
   for(const x of[col,col-1]){
    if(fn[row]![x])continue;
    let bit=finalBits[bitIdx++]||0;
    if((row+x)%2===0)bit^=1;
    mod[row]![x]=bit===1;
   }}
  upward=!upward;
 }
 // Format info: ECC M = 00, mask 000
 const fmtData=0;
 let rem=fmtData;
 for(let i=0;i<10;i++)rem=(rem<<1)^(((rem>>>9)&1)*0x537);
 const fmt=((fmtData<<10)|rem)^0x5412;
 const fmtBit=(i:number)=>((fmt>>>i)&1)===1;
 for(let i=0;i<=5;i++)set(8,i,fmtBit(i));
 set(8,7,fmtBit(6));set(8,8,fmtBit(7));set(7,8,fmtBit(8));
 for(let i=9;i<15;i++)set(14-i,8,fmtBit(i));
 for(let i=0;i<8;i++)set(size-1-i,8,fmtBit(i));
 for(let i=8;i<15;i++)set(8,size-15+i,fmtBit(i));
 set(8,size-8,true);
 if(version>=7){
  let vrem=version;
  for(let i=0;i<12;i++)vrem=(vrem<<1)^(((vrem>>>11)&1)*0x1f25);
  const vinfo=(version<<12)|vrem;
  for(let i=0;i<18;i++){const b=((vinfo>>>i)&1)===1;
   set(Math.floor(i/3),size-11+(i%3),b);set(size-11+(i%3),Math.floor(i/3),b);}}
 return mod;
}
export function QrCode({text,size=196}:{text:string;size?:number}){
 const matrix=qrMatrix(text);const n=matrix.length;const quiet=4;
 const cells:string[]=[];
 matrix.forEach((row,y)=>row.forEach((on,x)=>{if(on)cells.push(`M${x+quiet} ${y+quiet}h1v1h-1z`);}));
 return <svg width={size} height={size} viewBox={`0 0 ${n+quiet*2} ${n+quiet*2}`} role="img" aria-label="QR code for authenticator setup" className="rounded-xl bg-white p-0">
  <rect width={n+quiet*2} height={n+quiet*2} fill="#fff"/>
  <path d={cells.join("")} fill="#111"/></svg>;
}
