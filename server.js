// YFK TOP UP standalone server — Node.js built-ins only (no npm packages)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const DB_FILE = path.join(ROOT, 'yfk-data.json');
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '3108361114';
const SESSION_TTL = 12 * 60 * 60 * 1000;
const sessions = new Map();
const userSessions = new Map();
const FIREBASE_API_KEY = 'AIzaSyAKpBGLONVqQjoHQbSbuDIGHjxv9riNLqE';
const FIREBASE_PROJECT_ID = 'yfk-topup';

const seedProducts = [
  ['UID Topup (BD)','WEEKLY',158],['UID Topup (BD)','MONTHLY',790],['UID Topup (BD)','25 Diamond',22],
  ['UID Topup (BD)','50 Diamond',36],['UID Topup (BD)','115 Diamond',79],['UID Topup (BD)','240 Diamond',158],
  ['UID Topup (BD)','355 Diamond',237],['UID Topup (BD)','480 Diamond',316],['UID Topup (BD)','610 Diamond',400],
  ['UID Topup (BD)','850 Diamond',558],['UID Topup (BD)','1240 Diamond',800],['UID Topup (BD)','2530 Diamond',1610],
  ['UID Topup (BD)','5060 Diamond',3220],['UID Topup (BD)','10120 Diamond',6440],
  ['FF Likes','200 FF LIKE',30],['FF Likes','3000 FF LIKE',450],['FF Likes','6000 FF LIKE',900],['FF Likes','12000 FF LIKE',1800],
  ['Weekly/Monthly','WEEKLY',155],['Weekly/Monthly','2X WEEKLY',310],['Weekly/Monthly','3X WEEKLY',465],
  ['Weekly/Monthly','MONTHLY',770],['Weekly/Monthly','2X MONTHLY',1540],['Weekly/Monthly','1X WEEKLY+1X MONTHLY',925],
  ['Weekly/Monthly','3X WEEKLY+1X MONTHLY',1235],
  ['Weekly Lite','1X Weekly Lite',40],['Weekly Lite','2X Weekly Lite',80],['Weekly Lite','3X Weekly Lite',120],['Weekly Lite','5X Weekly Lite',200],
  ['Level Up Pass','Level Up Package - Level 6',43],['Level Up Pass','Level Up Package - Level 10',75],
  ['Level Up Pass','Level Up Package - Level 15',75],['Level Up Pass','Level Up Package - Level 20',75],
  ['Level Up Pass','Level Up Package - Level 25',75],['Level Up Pass','Level Up Package - Level 30',105],
  ['Level Up Pass','Full Level Up (1270 Diamond)',448],
  ['Indonesia Server','50 Diamond (Indo)',65],['Indonesia Server','70 Diamond (Indo)',90],
  ['Indonesia Server','100 Diamond (Indo)',130],['Indonesia Server','140 Diamond (Indo)',180],
  ['Indonesia Server','355 Diamond (Indo)',445],['Indonesia Server','720 Diamond (Indo)',890],
  ['Indonesia Server','7290 Diamond (Indo)',8800],['Indonesia Server','Weekly (Indo)',255],['Indonesia Server','Monthly (Indo)',800]
].map((p,i)=>({id:'p'+(i+1),category:p[0],name:p[1],price:p[2],enabled:true}));

function initialDB(){ return {products:seedProducts.map(x=>({...x,stock:999999})),codes:[],transactions:[],payments:[],wallets:{},settings:{siteName:'YFK TOP UP'}}; }
function loadDB(){
  try {
    if(!fs.existsSync(DB_FILE)){ const d=initialDB(); saveDB(d); return d; }
    const d=JSON.parse(fs.readFileSync(DB_FILE,'utf8'));
    if(!Array.isArray(d.products)||!Array.isArray(d.codes)) throw new Error('Invalid database');
    d.transactions=Array.isArray(d.transactions)?d.transactions:[];
    d.payments=Array.isArray(d.payments)?d.payments:[]; d.wallets=d.wallets&&typeof d.wallets==='object'?d.wallets:{};
    d.products=d.products.map(x=>({...x,stock:Number.isFinite(Number(x.stock))?Number(x.stock):999999}));
    d.settings=d.settings||{siteName:'YFK TOP UP'};
    return d;
  } catch(e){ console.error('Database read error:',e.message); return initialDB(); }
}
let db=loadDB();
function saveDB(data=db){
  const tmp=DB_FILE+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(data,null,2),{mode:0o600});
  fs.renameSync(tmp,DB_FILE);
}
function json(res,status,obj){
  const body=JSON.stringify(obj);
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(body);
}
function readBody(req,limit=1024*1024){
  return new Promise((resolve,reject)=>{
    let data='';
    req.on('data',chunk=>{data+=chunk;if(data.length>limit){reject(new Error('Request too large'));req.destroy();}});
    req.on('end',()=>{try{resolve(data?JSON.parse(data):{});}catch(_){reject(new Error('Invalid JSON'));}});
    req.on('error',reject);
  });
}
function safeEqual(a,b){
  const x=Buffer.from(String(a)); const y=Buffer.from(String(b));
  return x.length===y.length && crypto.timingSafeEqual(x,y);
}
function cookie(req,name){
  const part=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='));
  return part?decodeURIComponent(part.slice(name.length+1)):'';
}
function adminSession(req){
  const token=cookie(req,'yfk_admin');
  const s=sessions.get(token);
  if(!s||s.expires<Date.now()){if(token)sessions.delete(token);return null;}
  s.expires=Date.now()+SESSION_TTL;
  return s;
}
function requireAdmin(req,res){
  if(!adminSession(req)){json(res,401,{success:false,message:'Admin login required'});return false;}
  return true;
}
function cleanText(v,max=100){return String(v??'').trim().slice(0,max);}
function adminPage(){
return `<!doctype html><html lang="bn"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>YFK Admin</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0b1220;color:#eef4ff;font:15px system-ui,"Noto Sans Bengali",sans-serif}header{padding:18px;background:#111d30;border-bottom:1px solid #293a54}main{max-width:1050px;margin:22px auto;padding:0 14px}.box{background:#142137;border:1px solid #2b3c56;border-radius:13px;padding:16px;margin:14px 0}h2{font-size:19px;margin:0 0 14px}input,select{width:100%;padding:11px;margin:5px 0 12px;border:1px solid #34445c;border-radius:8px;background:#0b1729;color:white}label{font-size:13px;color:#b8c6d9}button{padding:10px 14px;border:0;border-radius:8px;background:#f59e0b;color:#201600;font-weight:700;cursor:pointer;margin:3px}button.gray{background:#34445c;color:white}button.red{background:#8d2832;color:white}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}.stat{font-size:25px;font-weight:800}.tabs{display:flex;gap:6px;flex-wrap:wrap}.tabs button{background:#34445c;color:white}.tabs button.on{background:#f59e0b;color:#201600}.hide{display:none}.table{overflow:auto}table{width:100%;border-collapse:collapse;min-width:650px}td,th{text-align:left;padding:10px;border-bottom:1px solid #2b3c56}.muted{color:#9eafc5}.ok{color:#86efac}.off{color:#fca5a5}.row{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px}.msg{padding:10px;background:#302611;border-radius:8px;color:#f9dfaa;line-height:1.5}
</style><header><b>⚡ YFK TOP UP — Admin Panel</b></header><main>
<div id="login" class="box"><h2>Admin Login</h2><label>Username</label><input id="user" value="admin"><label>Password</label><input id="pass" type="password" placeholder="Admin password"><button onclick="login()">Login</button><p class="muted">প্রথমবারের ডিফল্ট পাসওয়ার্ড server.js-এ দেওয়া আছে। লাইভ করার আগে ADMIN_PASSWORD environment variable পরিবর্তন করুন।</p><div id="loginMsg"></div></div>
<div id="app" class="hide"><div class="tabs"><button class="on" onclick="tab('dash',this)">Dashboard</button><button onclick="tab('products',this)">প্যাকেজ ও দাম</button><button onclick="tab('payments',this)">Payment Requests</button><button onclick="tab('codes',this)">Redeem Code</button><button onclick="tab('settings',this)">Settings</button><button class="gray" onclick="logout()">Logout</button></div>
<section id="dash"><div class="grid"><div class="box">মোট প্যাকেজ<div class="stat" id="nprod">0</div></div><div class="box">চালু প্যাকেজ<div class="stat" id="nactive">0</div></div><div class="box">মোট Code<div class="stat" id="ncode">0</div></div><div class="box">ব্যবহৃত Code<div class="stat" id="nused">0</div></div></div><div class="box msg">এখান থেকে প্যাকেজের দাম, চালু/বন্ধ অবস্থা এবং Redeem Code নিয়ন্ত্রণ করুন। পরিবর্তন server-এর yfk-data.json ফাইলে সংরক্ষিত হবে।</div></section>
<section id="products" class="hide"><div class="box"><h2 id="ptitle">নতুন প্যাকেজ</h2><input id="pid" type="hidden"><div class="row"><div><label>ক্যাটাগরি</label><input id="pcat" placeholder="UID Topup (BD)"></div><div><label>প্যাকেজের নাম</label><input id="pname" placeholder="100 Diamond"></div><div><label>দাম (৳)</label><input id="pprice" type="number" min="0" step=".01"></div><div><label>স্টক (999999 = Unlimited)</label><input id="pstock" type="number" min="0" step="1" value="999999"></div></div><button onclick="saveProduct()">সেভ</button><button class="gray" onclick="clearProduct()">রিসেট</button></div><div class="box"><h2>সকল প্যাকেজ</h2><div class="table"><table><thead><tr><th>ক্যাটাগরি</th><th>নাম</th><th>দাম</th><th>স্ট্যাটাস</th><th>অ্যাকশন</th></tr></thead><tbody id="prows"></tbody></table></div></div></section>
<section id="payments" class="hide"><div class="box"><h2>Manual Payment Requests</h2><p class="muted">প্রতিটি Transaction ID যাচাই করে তারপর Approve করুন। Approve একবারই করা যাবে।</p><div class="table"><table><thead><tr><th>সময়</th><th>User</th><th>Method</th><th>Amount</th><th>Sender</th><th>Transaction ID</th><th>Status</th><th>Action</th></tr></thead><tbody id="payrows"></tbody></table></div></div></section><section id="codes" class="hide"><div class="box"><h2>নতুন Redeem Code</h2><div class="row"><div><label>Code (খালি রাখলে Auto তৈরি হবে)</label><input id="cname" placeholder="YFK-2026-ABC"></div><div><label>Reward (৳)</label><input id="reward" type="number" min="0" step=".01"></div><div><label>সর্বোচ্চ ব্যবহার</label><input id="maxuses" type="number" min="1" value="1"></div><div><label>মেয়াদ (দিন, 0 = সীমাহীন)</label><input id="days" type="number" min="0" value="0"></div></div><button onclick="createCode()">Code তৈরি</button></div><div class="box"><h2>Code তালিকা</h2><div class="table"><table><thead><tr><th>Code</th><th>Reward</th><th>ব্যবহার</th><th>Expiry</th><th>Status</th><th>Action</th></tr></thead><tbody id="crows"></tbody></table></div></div></section>
<section id="settings" class="hide"><div class="box"><h2>সেটিংস</h2><label>Website Name</label><input id="site"><button onclick="saveSettings()">সেভ</button></div></section>
</div></main><script>
let products=[],codes=[],payments=[],settings={};const $=id=>document.getElementById(id);
async function api(url,opts={}){let r=await fetch(url,{...opts,headers:{'Content-Type':'application/json',...(opts.headers||{})},cache:'no-store'});let d=await r.json();if(!r.ok)throw Error(d.message||'Request failed');return d}
async function login(){try{await api('/api/admin/login',{method:'POST',body:JSON.stringify({username:$('user').value,password:$('pass').value})});$('login').classList.add('hide');$('app').classList.remove('hide');await load()}catch(e){$('loginMsg').textContent=e.message}}
async function logout(){await api('/api/admin/logout',{method:'POST'}).catch(()=>{});location.reload()}
function tab(id,b){['dash','products','payments','codes','settings'].forEach(x=>$(x).classList.toggle('hide',x!==id));document.querySelectorAll('.tabs button').forEach(x=>x.classList.remove('on'));b.classList.add('on')}
async function load(){let d=await api('/api/admin/data');products=d.products;codes=d.codes;payments=d.payments||[];settings=d.settings||{};$('nprod').textContent=products.length;$('nactive').textContent=products.filter(x=>x.enabled).length;$('ncode').textContent=codes.length;$('nused').textContent=codes.reduce((n,x)=>n+x.used,0);$('site').value=settings.siteName||'YFK TOP UP';$('payrows').innerHTML=payments.map(x=>' <tr><td>'+esc(new Date(x.createdAt).toLocaleString())+'</td><td>'+esc(x.name||x.email||x.uid)+'</td><td>'+esc(x.method)+'</td><td>৳'+Number(x.amount).toFixed(2)+'</td><td>'+esc(x.senderNumber)+'</td><td><b>'+esc(x.transactionId)+'</b></td><td class="'+(x.status==='approved'?'ok':x.status==='rejected'?'off':'')+'">'+esc(x.status)+'</td><td>'+(x.status==='pending'?'<button onclick="reviewPay(\''+x.id+'\',\'approve\')">Approve</button><button class="red" onclick="reviewPay(\''+x.id+'\',\'reject\')">Reject</button>':'—')+'</td></tr>').join('')||'<tr><td colspan="8">কোনো পেমেন্ট রিকোয়েস্ট নেই</td></tr>';$('prows').innerHTML=products.map(p=>\`<tr><td>\${esc(p.category)}</td><td>\${esc(p.name)}</td><td>৳\${Number(p.price).toFixed(2)}</td><td class="\${p.enabled?'ok':'off'}">\${p.enabled?'ON':'OFF'} (Stock: \${p.stock??'∞'})</td><td><button onclick="editP('\${p.id}')">Edit</button><button class="gray" onclick="toggleP('\${p.id}')">\${p.enabled?'OFF':'ON'}</button><button class="red" onclick="delP('\${p.id}')">Delete</button></td></tr>\`).join('');$('crows').innerHTML=codes.map(c=>\`<tr><td><b>\${esc(c.code)}</b></td><td>৳\${Number(c.reward).toFixed(2)}</td><td>\${c.used}/\${c.maxUses}</td><td>\${c.expiresAt?new Date(c.expiresAt).toLocaleString():'নেই'}</td><td class="\${c.enabled?'ok':'off'}">\${c.enabled?'ON':'OFF'}</td><td><button class="gray" onclick="toggleC('\${c.id}')">\${c.enabled?'OFF':'ON'}</button><button class="red" onclick="delC('\${c.id}')">Delete</button></td></tr>\`).join('')}
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function clearProduct(){$('pid').value='';$('pcat').value='';$('pname').value='';$('pprice').value='';$('pstock').value='999999';$('ptitle').textContent='নতুন প্যাকেজ'}
function editP(id){let p=products.find(x=>x.id===id);$('pid').value=id;$('pcat').value=p.category;$('pname').value=p.name;$('pprice').value=p.price;$('pstock').value=p.stock??999999;$('ptitle').textContent='প্যাকেজ সম্পাদনা';tab('products',document.querySelectorAll('.tabs button')[1]);window.scrollTo(0,0)}
async function saveProduct(){try{await api('/api/admin/products',{method:'POST',body:JSON.stringify({id:$('pid').value,category:$('pcat').value,name:$('pname').value,price:Number($('pprice').value),stock:Number($('pstock').value)})});clearProduct();await load();alert('সেভ হয়েছে')}catch(e){alert(e.message)}}
async function toggleP(id){try{await api('/api/admin/products/'+id+'/toggle',{method:'POST'});await load()}catch(e){alert(e.message)}}
async function delP(id){if(confirm('প্যাকেজ মুছবেন?')){await api('/api/admin/products/'+id,{method:'DELETE'});await load()}}
async function createCode(){try{let d=await api('/api/admin/codes',{method:'POST',body:JSON.stringify({code:$('cname').value,reward:Number($('reward').value),maxUses:Number($('maxuses').value),days:Number($('days').value)})});$('cname').value='';$('reward').value='';await load();alert('Code তৈরি: '+d.code)}catch(e){alert(e.message)}}
async function reviewPay(id,action){if(action==='approve'&&!confirm('ট্রানজেকশন যাচাই করেছেন? Approve করলে Wallet-এ টাকা যোগ হবে।'))return;try{await api('/api/admin/payments/'+id+'/'+action,{method:'POST'});await load();alert('Payment '+action+' হয়েছে')}catch(e){alert(e.message)}}
async function toggleC(id){await api('/api/admin/codes/'+id+'/toggle',{method:'POST'});await load()}
async function delC(id){if(confirm('Code মুছবেন?')){await api('/api/admin/codes/'+id,{method:'DELETE'});await load()}}
async function saveSettings(){try{await api('/api/admin/settings',{method:'POST',body:JSON.stringify({siteName:$('site').value})});alert('সেভ হয়েছে')}catch(e){alert(e.message)}}
api('/api/admin/me').then(()=>{$('login').classList.add('hide');$('app').classList.remove('hide');load()}).catch(()=>{});
</script></html>`;
}
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.ico':'image/x-icon','.json':'application/json; charset=utf-8'};
async function handle(req,res){
  const url=new URL(req.url,'http://localhost');
  const p=url.pathname;
  if(req.method==='GET'&&p==='/health') return json(res,200,{ok:true,service:'YFK TOP UP'});
  // Search-engine files: keep the sitemap host consistent with the
  // www-prefixed URL-prefix property configured in Google Search Console.
  // Support GET and HEAD so crawlers/diagnostic clients can verify the files.
  if((req.method==='GET'||req.method==='HEAD')&&p==='/robots.txt'){
    const body='User-agent: *\nAllow: /\n\nSitemap: https://www.yfktopup.bond/sitemap.xml\n';
    res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Content-Length':Buffer.byteLength(body),'Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff'});
    return res.end(req.method==='HEAD'?undefined:body);
  }
  if((req.method==='GET'||req.method==='HEAD')&&p==='/sitemap.xml'){
    const body='<?xml version="1.0" encoding="UTF-8"?>\n'+
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+
      '  <url><loc>https://www.yfktopup.bond/</loc></url>\n'+
      '</urlset>\n';
    res.writeHead(200,{'Content-Type':'application/xml; charset=utf-8','Content-Length':Buffer.byteLength(body),'Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff'});
    return res.end(req.method==='HEAD'?undefined:body);
  }
  if(req.method==='GET'&&p==='/admin'){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(adminPage());
  }
  if(p.startsWith('/api/')){
    if(req.method==='POST'&&p==='/api/auth/firebase'){
      let b;try{b=await readBody(req)}catch(e){return json(res,400,{success:false,message:e.message})}
      const idToken=String(b.idToken||'');
      if(!idToken||idToken.length>10000)return json(res,400,{success:false,message:'Firebase ID token পাওয়া যায়নি'});
      try{
        const vr=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(FIREBASE_API_KEY),{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken})
        });
        const vd=await vr.json();
        const u=vd&&vd.users&&vd.users[0];
        if(!vr.ok||!u||!u.localId||!u.email||!u.emailVerified){
          console.warn('Firebase token verification rejected');
          return json(res,401,{success:false,message:'Google account যাচাই করা যায়নি'});
        }
        const isGoogle=(u.providerUserInfo||[]).some(x=>x.providerId==='google.com');
        if(!isGoogle)return json(res,401,{success:false,message:'Google provider account প্রয়োজন'});
        const token=crypto.randomBytes(32).toString('hex');
        userSessions.set(token,{expires:Date.now()+SESSION_TTL,user:{uid:u.localId,email:u.email,name:u.displayName||u.email.split('@')[0],avatar:u.photoUrl||'',verified:true}});
        res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Set-Cookie':`yfk_user=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL/1000}${process.env.NODE_ENV==='production'?'; Secure':''}`});
        return res.end(JSON.stringify({success:true,user:userSessions.get(token).user}));
      }catch(e){console.error('Firebase verification error:',e.message);return json(res,502,{success:false,message:'Firebase যাচাই সার্ভিসে যোগাযোগ করা যায়নি'});}
    }
    if(req.method==='GET'&&p==='/api/auth/me'){
      const token=cookie(req,'yfk_user'),s=userSessions.get(token);
      if(!s||s.expires<Date.now()){if(token)userSessions.delete(token);return json(res,401,{success:false,message:'Login required'});}
      s.expires=Date.now()+SESSION_TTL;
      return json(res,200,{success:true,user:s.user});
    }
    if(req.method==='POST'&&p==='/api/auth/logout'){
      const token=cookie(req,'yfk_user');userSessions.delete(token);
      res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Set-Cookie':'yfk_user=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'});
      return res.end('{"success":true}');
    }
    if(req.method==='POST'&&p==='/api/payments/manual'){
      const token=cookie(req,'yfk_user'),ss=userSessions.get(token); if(!ss||ss.expires<Date.now())return json(res,401,{success:false,message:'প্রথমে Google Login করুন'});
      let b;try{b=await readBody(req)}catch(e){return json(res,400,{success:false,message:e.message})}
      const amount=Number(b.amount),method=cleanText(b.method,20),senderNumber=cleanText(b.senderNumber,20).replace(/\D/g,''),transactionId=cleanText(b.transactionId,50).toUpperCase(),receiver=cleanText(b.receiverNumber,20);
      if(!Number.isInteger(amount)||amount<10||amount>100000||!['bKash','Nagad'].includes(method)||!/^01[3-9]\d{8}$/.test(senderNumber)||transactionId.length<6||receiver!=='01942874651')return json(res,400,{success:false,message:'পেমেন্টের তথ্য সঠিক নয়'});
      if(db.payments.some(x=>x.transactionId.toLowerCase()===transactionId.toLowerCase()))return json(res,409,{success:false,message:'এই Transaction ID আগে জমা হয়েছে'});
      const item={id:crypto.randomUUID(),uid:ss.user.uid,email:ss.user.email,name:ss.user.name,amount,method,senderNumber,transactionId,receiverNumber:receiver,status:'pending',createdAt:new Date().toISOString()};db.payments.push(item);saveDB();return json(res,201,{success:true,payment:{id:item.id,status:item.status}});
    }
    if(req.method==='GET'&&p==='/api/wallet/me'){
      const token=cookie(req,'yfk_user'),ss=userSessions.get(token);if(!ss||ss.expires<Date.now())return json(res,401,{success:false,message:'Login required'});const uid=ss.user.uid;const payments=db.payments.filter(x=>x.uid===uid).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));return json(res,200,{success:true,balance:Number(db.wallets[uid]||0),payments});
    }
    if(req.method==='GET'&&p==='/api/store') return json(res,200,{success:true,products:db.products.filter(x=>x.enabled&&Number(x.stock??999999)>0),settings:db.settings});
    if(req.method==='POST'&&p==='/api/redeem/verify'){
      let b;try{b=await readBody(req)}catch(e){return json(res,400,{success:false,message:e.message})}
      const code=cleanText(b.code,80).toUpperCase();
      const item=db.codes.find(x=>x.code===code);
      if(!item||!item.enabled||item.used>=item.maxUses||(item.expiresAt&&Date.now()>item.expiresAt))
        return json(res,400,{success:false,message:'এই কোডটি সঠিক নয় অথবা মেয়াদ/ব্যবহারসীমা শেষ।'});
      item.used++;
      db.transactions.push({id:crypto.randomUUID(),type:'redeem',code:item.code,amount:item.reward,createdAt:new Date().toISOString()});
      saveDB();
      return json(res,200,{success:true,reward:item.reward,message:'Redeem Code সফলভাবে যাচাই হয়েছে। নির্ধারিত Reward: ৳'+item.reward,remainingUses:Math.max(0,item.maxUses-item.used)});
    }
    if(req.method==='POST'&&p==='/api/admin/login'){
      let b;try{b=await readBody(req)}catch(e){return json(res,400,{message:e.message})}
      if(!safeEqual(b.username||'',ADMIN_USER)||!safeEqual(b.password||'',ADMIN_PASSWORD))return json(res,401,{message:'ভুল Username অথবা Password'});
      const token=crypto.randomBytes(32).toString('hex');sessions.set(token,{expires:Date.now()+SESSION_TTL});
      res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Set-Cookie':`yfk_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL/1000}${process.env.NODE_ENV==='production'?'; Secure':''}`});return res.end(JSON.stringify({success:true}));
    }
    if(req.method==='POST'&&p==='/api/admin/logout'){
      const token=cookie(req,'yfk_admin');sessions.delete(token);
      res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Set-Cookie':'yfk_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'});return res.end('{"success":true}');
    }
    if(p.startsWith('/api/admin/')){
      if(!requireAdmin(req,res))return;
      if(req.method==='GET'&&p==='/api/admin/me')return json(res,200,{success:true});
      if(req.method==='GET'&&p==='/api/admin/data')return json(res,200,{products:db.products,codes:db.codes,settings:db.settings,transactions:db.transactions,payments:db.payments});
      let pm=p.match(/^\/api\/admin\/payments\/([^/]+)\/(approve|reject)$/);if(pm&&req.method==='POST'){const item=db.payments.find(x=>x.id===decodeURIComponent(pm[1]));if(!item)return json(res,404,{message:'Payment পাওয়া যায়নি'});if(item.status!=='pending')return json(res,409,{message:'এই Payment আগেই review করা হয়েছে'});if(pm[2]==='approve'){item.status='approved';item.reviewedAt=new Date().toISOString();db.wallets[item.uid]=Number(db.wallets[item.uid]||0)+Number(item.amount);}else{item.status='rejected';item.reviewedAt=new Date().toISOString();}saveDB();return json(res,200,{success:true,status:item.status,balance:db.wallets[item.uid]||0});}
      if(req.method==='POST'&&p==='/api/admin/products'){
        let b;try{b=await readBody(req)}catch(e){return json(res,400,{message:e.message})}
        const name=cleanText(b.name,100),category=cleanText(b.category,80),price=Number(b.price),stock=Number(b.stock??999999);
        if(!name||!category||!Number.isFinite(price)||price<0||!Number.isInteger(stock)||stock<0)return json(res,400,{message:'সঠিক নাম, ক্যাটাগরি ও দাম দিন'});
        if(b.id){const old=db.products.find(x=>x.id===b.id);if(!old)return json(res,404,{message:'প্যাকেজ পাওয়া যায়নি'});Object.assign(old,{name,category,price,stock});}
        else db.products.push({id:crypto.randomUUID(),name,category,price,stock,enabled:true});
        saveDB();return json(res,200,{success:true});
      }
      let m=p.match(/^\/api\/admin\/products\/([^/]+)(?:\/(toggle))?$/);
      if(m){const id=decodeURIComponent(m[1]),item=db.products.find(x=>x.id===id);if(!item)return json(res,404,{message:'প্যাকেজ পাওয়া যায়নি'});if(req.method==='DELETE'){db.products=db.products.filter(x=>x.id!==id);saveDB();return json(res,200,{success:true})}if(req.method==='POST'&&m[2]==='toggle'){item.enabled=!item.enabled;saveDB();return json(res,200,{success:true,enabled:item.enabled})}}
      if(req.method==='POST'&&p==='/api/admin/codes'){
        let b;try{b=await readBody(req)}catch(e){return json(res,400,{message:e.message})}
        let code=cleanText(b.code,80).toUpperCase().replace(/\s+/g,'');
        if(!code)code='YFK-'+crypto.randomBytes(4).toString('hex').toUpperCase();
        const reward=Number(b.reward),maxUses=Number(b.maxUses),days=Number(b.days||0);
        if(!Number.isFinite(reward)||reward<0||!Number.isInteger(maxUses)||maxUses<1||!Number.isFinite(days)||days<0)return json(res,400,{message:'Reward, ব্যবহারসীমা ও মেয়াদ সঠিক দিন'});
        if(db.codes.some(x=>x.code===code))return json(res,409,{message:'এই Code আগে থেকেই আছে'});
        const item={id:crypto.randomUUID(),code,reward,maxUses,used:0,enabled:true,createdAt:new Date().toISOString(),expiresAt:days?Date.now()+days*86400000:null};
        db.codes.push(item);saveDB();return json(res,201,{success:true,code:item.code});
      }
      m=p.match(/^\/api\/admin\/codes\/([^/]+)(?:\/(toggle))?$/);
      if(m){const id=decodeURIComponent(m[1]),item=db.codes.find(x=>x.id===id);if(!item)return json(res,404,{message:'Code পাওয়া যায়নি'});if(req.method==='DELETE'){db.codes=db.codes.filter(x=>x.id!==id);saveDB();return json(res,200,{success:true})}if(req.method==='POST'&&m[2]==='toggle'){item.enabled=!item.enabled;saveDB();return json(res,200,{success:true,enabled:item.enabled})}}
      if(req.method==='POST'&&p==='/api/admin/settings'){let b;try{b=await readBody(req)}catch(e){return json(res,400,{message:e.message})}db.settings.siteName=cleanText(b.siteName,100)||'YFK TOP UP';saveDB();return json(res,200,{success:true})}
      return json(res,404,{message:'Admin API route not found'});
    }
    return json(res,404,{success:false,message:'API route not found'});
  }
  // Static files. Main HTML can be named index.html or FFX.html.
  let pathname;try{pathname=decodeURIComponent(p)}catch(_){return json(res,400,{message:'Bad URL'})}
  if(pathname==='/')pathname='/index.html';
  const full=path.resolve(ROOT,'.'+pathname);
  if(!full.startsWith(ROOT+path.sep)&&full!==ROOT)return json(res,403,{message:'Forbidden'});
  let target=full;
  if(!fs.existsSync(target)||!fs.statSync(target).isFile()){
    const fallback=['index.html','FFX.html','YFK-TOP-UP-SINGLE-FILE-v4.html'].map(x=>path.join(ROOT,x)).find(x=>fs.existsSync(x)&&fs.statSync(x).isFile());
    if(!fallback)return json(res,404,{message:'HTML file not found. Upload your website HTML beside server.js.'});
    target=fallback;
  }
  const ext=path.extname(target).toLowerCase();res.writeHead(200,{'Content-Type':mime[ext]||'application/octet-stream','Cache-Control':ext==='.html'?'no-store':'public, max-age=3600','X-Content-Type-Options':'nosniff'});
  fs.createReadStream(target).pipe(res);
}
const server=http.createServer((req,res)=>{handle(req,res).catch(err=>{console.error(err);if(!res.headersSent)json(res,500,{success:false,message:'Internal server error'});});});
server.listen(PORT,'0.0.0.0',()=>{console.log(`YFK TOP UP server running on port ${PORT}`);console.log(`Admin panel: /admin`);console.log(`Admin username: ${ADMIN_USER}`); console.log('IMPORTANT: Set ADMIN_PASSWORD to a strong secret in hosting environment before publishing.');});
