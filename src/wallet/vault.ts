import { openDB } from "idb";

const DB="dotone-wallet-vault";
const STORE="encrypted-wallet";
const KEY="primary-wallet";
const PIN_ITERATIONS=600000;

type VaultRecord={
 id:string;
 version:2;
 salt:string;
 iv:string;
 ciphertext:string;
 cryptoKey:CryptoKey;
 pinSalt:string;
 pinVerifier:string;
};

const dbPromise=openDB(DB,2,{
 upgrade(db,oldVersion){
  if(!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE,{keyPath:"id"});
 }
});
const toB64=(v:Uint8Array)=>{let s="";v.forEach(x=>s+=String.fromCharCode(x));return btoa(s)};
const fromB64=(v:string)=>Uint8Array.from(atob(v),c=>c.charCodeAt(0));

async function pinDigest(pin:string,salt:Uint8Array){
 const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(pin),"PBKDF2",false,["deriveBits"]);
 const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:salt as BufferSource,iterations:PIN_ITERATIONS,hash:"SHA-256"},material,256);
 return toB64(new Uint8Array(bits));
}

export async function hasVault():Promise<boolean>{
 return Boolean(await (await dbPromise).get(STORE,KEY));
}

/** PIN gates the app UI only; it is deliberately not used as an encryption key. */
export async function saveMnemonic(mnemonic:string,pin:string):Promise<void>{
 if(!globalThis.crypto?.subtle) throw new Error("مرورگر از رمزنگاری امن پشتیبانی نمی‌کند.");
 if(!/^\\d{4}$/.test(pin)) throw new Error("PIN باید دقیقاً ۴ رقم باشد.");
 const cryptoKey=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const ciphertext=await crypto.subtle.encrypt({name:"AES-GCM",iv},cryptoKey,new TextEncoder().encode(mnemonic));
 const pinSalt=crypto.getRandomValues(new Uint8Array(16));
 const pinVerifier=await pinDigest(pin,pinSalt);
 const record:VaultRecord={
  id:KEY,version:2,salt:"",iv:toB64(iv),ciphertext:toB64(new Uint8Array(ciphertext)),
  cryptoKey,pinSalt:toB64(pinSalt),pinVerifier
 };
 await (await dbPromise).put(STORE,record);
}

export async function unlockMnemonic(pin:string):Promise<string>{
 if(!globalThis.crypto?.subtle) throw new Error("مرورگر از رمزنگاری امن پشتیبانی نمی‌کند.");
 if(!/^\\d{4}$/.test(pin)) throw new Error("PIN باید دقیقاً ۴ رقم باشد.");
 const record=(await (await dbPromise).get(STORE,KEY)) as VaultRecord|undefined;
 if(!record) throw new Error("کیف پول ذخیره‌شده پیدا نشد.");
 if(record.version!==2) throw new Error("ساختار کیف پول قبلی است؛ برای ارتقا، کیف پول را با عبارت بازیابی بازیابی کن.");
 const candidate=await pinDigest(pin,fromB64(record.pinSalt));
 if(candidate!==record.pinVerifier) throw new Error("PIN نادرست است.");
 const plaintext=await crypto.subtle.decrypt({name:"AES-GCM",iv:fromB64(record.iv)},record.cryptoKey,fromB64(record.ciphertext));
 return new TextDecoder().decode(plaintext);
}
