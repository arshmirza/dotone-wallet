import { openDB } from "idb";
const DB="dotone-wallet-vault", STORE="encrypted-wallet", KEY="primary-wallet", ITERATIONS=600000;
type RecordData={id:string;version:1;salt:string;iv:string;ciphertext:string};
const dbPromise=openDB(DB,1,{upgrade(db){if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE,{keyPath:"id"})}});
const b64=(v:Uint8Array)=>{let s="";v.forEach(x=>s+=String.fromCharCode(x));return btoa(s)};
const un64=(v:string)=>Uint8Array.from(atob(v),c=>c.charCodeAt(0));
async function derive(password:string,salt:Uint8Array){const raw=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveKey"]);return crypto.subtle.deriveKey({name:"PBKDF2",salt:salt as BufferSource,iterations:ITERATIONS,hash:"SHA-256"},raw,{name:"AES-GCM",length:256},false,["encrypt","decrypt"])}
export async function hasVault(){return Boolean(await (await dbPromise).get(STORE,KEY))}
export async function saveMnemonic(mnemonic:string,password:string){if(!crypto?.subtle)throw new Error("مرورگر از رمزنگاری امن پشتیبانی نمی‌کند.");const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),key=await derive(password,salt);const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(mnemonic));const record:RecordData={id:KEY,version:1,salt:b64(salt),iv:b64(iv),ciphertext:b64(new Uint8Array(cipher))};await (await dbPromise).put(STORE,record)}
export async function unlockMnemonic(password:string){if(!crypto?.subtle)throw new Error("مرورگر از رمزنگاری امن پشتیبانی نمی‌کند.");const record=(await (await dbPromise).get(STORE,KEY)) as RecordData|undefined;if(!record||record.version!==1)throw new Error("کیف پول ذخیره‌شده پیدا نشد.");const key=await derive(password,un64(record.salt));const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:un64(record.iv)},key,un64(record.ciphertext));return new TextDecoder().decode(plain)}
