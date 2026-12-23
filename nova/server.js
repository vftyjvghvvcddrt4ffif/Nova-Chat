const express=require('express'),http=require('http'),crypto=require('crypto');
const {Server}=require('socket.io'),Database=require('better-sqlite3'),{OAuth2Client}=require('google-auth-library');
const PORT=process.env.PORT||3000, OWNER_PHONE='4455', OWNER_PASS=process.env.OWNER_PASSWORD||'';
const GCID=process.env.GOOGLE_CLIENT_ID||'', DB=process.env.DB_PATH||'./nova.db';
const OWNER=4455, BOT=1000, CHANNEL=2000, FREE_DELAY=900, DAY=864e5, PLANS={'1m':30,'2m':60,'3m':90,'unlimited':-1};
const db=new Database(DB);db.pragma('journal_mode=WAL');
db.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,phone TEXT UNIQUE,email TEXT UNIQUE,name TEXT,verified INT DEFAULT 0,premium_until INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid INT);
CREATE TABLE IF NOT EXISTS msgs(id INTEGER PRIMARY KEY AUTOINCREMENT,a INT,b INT,text TEXT,payload TEXT,ts INT);
CREATE TABLE IF NOT EXISTS prem(username TEXT PRIMARY KEY,hash TEXT,days INT,used_by INT);
CREATE TABLE IF NOT EXISTS reqs(id INTEGER PRIMARY KEY AUTOINCREMENT,uid INT,username TEXT,valid INT,status TEXT DEFAULT 'pending');`);
db.prepare(`INSERT OR IGNORE INTO users(id,name,verified,phone) VALUES(?,?,1,?)`).run(OWNER,'Nova',OWNER_PHONE||null);
db.prepare(`INSERT OR IGNORE INTO users(id,name,verified) VALUES(?,?,1)`).run(BOT,'Nova Bot');
if(OWNER_PHONE)db.prepare(`UPDATE users SET phone=? WHERE id=?`).run(OWNER_PHONE,OWNER);
db.exec(`CREATE TABLE IF NOT EXISTS blocks(a INT,b INT,PRIMARY KEY(a,b));CREATE TABLE IF NOT EXISTS stories(id INTEGER PRIMARY KEY AUTOINCREMENT,uid INT,text TEXT,bg TEXT,ts INT);`);
db.prepare(`INSERT OR IGNORE INTO users(id,name,verified) VALUES(?,?,1)`).run(CHANNEL,'کانال Nova');
if(!db.prepare('SELECT 1 FROM msgs WHERE a=? AND b=?').get(CHANNEL,CHANNEL))db.prepare('INSERT INTO msgs(a,b,text,ts) VALUES(?,?,?,?)').run(CHANNEL,CHANNEL,'📢 به کانال رسمی Nova خوش آمدی! خبرها و تخفیف‌های پرمیوم اینجا اعلام می‌شود.',Date.now());
db.prepare(`INSERT OR IGNORE INTO users(id,name) VALUES(9999,'-')`).run(); // new users start at 10000
const hash=p=>crypto.scryptSync(p,'nova-salt',32).toString('hex');
const rnd=n=>crypto.randomBytes(n).toString('base64url').slice(0,n);
const fs=require('fs'),path=require('path'),UPFX=process.env.PREMIUM_USER_PREFIX||'iuei',PPFX=process.env.PREMIUM_PASS_PREFIX||'h199';
try{db.exec('ALTER TABLE reqs ADD COLUMN cred TEXT')}catch(e){}
try{db.exec('ALTER TABLE users ADD COLUMN banned INT DEFAULT 0')}catch(e){}
try{db.exec('ALTER TABLE users ADD COLUMN prev_until INTEGER DEFAULT 0')}catch(e){}
try{db.exec('ALTER TABLE users ADD COLUMN username TEXT')}catch(e){}
try{db.exec('ALTER TABLE users ADD COLUMN hide_contact INT DEFAULT 0')}catch(e){}
try{db.exec('ALTER TABLE users ADD COLUMN expires INTEGER DEFAULT 0')}catch(e){}
try{db.exec('ALTER TABLE users ADD COLUMN trial_phone TEXT')}catch(e){}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS uname ON users(lower(username))');
db.prepare("UPDATE users SET username='nova' WHERE id=? AND username IS NULL").run(OWNER);
try{db.exec('ALTER TABLE users ADD COLUMN tg_id INTEGER')}catch(e){}
try{db.exec('ALTER TABLE users ADD COLUMN kind TEXT')}catch(e){}
try{db.exec('ALTER TABLE users ADD COLUMN owner_id INTEGER')}catch(e){}
db.exec(`CREATE TABLE IF NOT EXISTS members(gid INT,uid INT,PRIMARY KEY(gid,uid));CREATE TABLE IF NOT EXISTS reacts(mid INT,uid INT,emoji TEXT,PRIMARY KEY(mid,uid));CREATE TABLE IF NOT EXISTS tgv(token TEXT PRIMARY KEY,tg_id INT,phone TEXT,status TEXT DEFAULT 'wait',ts INT)`);
db.exec('CREATE TABLE IF NOT EXISTS errs(id INTEGER PRIMARY KEY AUTOINCREMENT,uid INT,msg TEXT,ts INT)');
db.exec('CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT)');
db.exec("CREATE TABLE IF NOT EXISTS receipts(id INTEGER PRIMARY KEY AUTOINCREMENT,uid INT,url TEXT,plan TEXT,status TEXT DEFAULT 'pending')");
const VER=String(process.env.APP_VERSION||process.env.RAILWAY_DEPLOYMENT_ID||require('./package.json').version);
{const o=db.prepare("SELECT v FROM kv WHERE k='ver'").get();if(!o||o.v!==VER){db.prepare('DELETE FROM sessions').run();db.prepare("INSERT OR REPLACE INTO kv VALUES('ver',?)").run(VER);console.log('نسخه جدید ('+VER+') → همه از سایت خارج شدند و باید دوباره وارد شوند')}}
db.exec(`CREATE TABLE IF NOT EXISTS ipbans(ip TEXT PRIMARY KEY);CREATE TABLE IF NOT EXISTS attempts(id INTEGER PRIMARY KEY AUTOINCREMENT,uid INT,ip TEXT,ua TEXT,why TEXT,status TEXT DEFAULT 'pending',ts INT);CREATE TABLE IF NOT EXISTS files(name TEXT PRIMARY KEY,uid INT,type TEXT,mime TEXT);`);
const ADV='⭐ Nova Premium: بدون تبلیغ، ارسال سریع، استیکر و GIF ویژه، بیش از ۵ استوری، بلاک آزاد، و ارسال عکس، ویدیو، ویس و ویدیو‌پیام تا ۵۰ مگابایت.\n📢 کانال رسمی ما: آی‌دی 2000\n💬 خرید پرمیوم: همین‌جا به Nova (4455) پیام بده.';
const KEY=crypto.scryptSync(process.env.SECRET_KEY||OWNER_PASS||'nova-dev','nova-cred',32);
const enc=t=>{const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',KEY,iv),d=Buffer.concat([c.update(t,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),d]).toString('base64')};
const dec=b=>{const x=Buffer.from(b,'base64'),d=crypto.createDecipheriv('aes-256-gcm',KEY,x.subarray(0,12));d.setAuthTag(x.subarray(12,28));return Buffer.concat([d.update(x.subarray(28)),d.final()]).toString('utf8')};
const mask=t=>String(t).slice(0,2)+'•'.repeat(Math.max(4,String(t).length-2));
const app=express(),srv=http.createServer(app),io=new Server(srv);
app.set('trust proxy',1);app.use(express.json());app.use(express.static('public'));
const otps=new Map(), gclient=new OAuth2Client(GCID);
const session=uid=>{const t=rnd(40);db.prepare('INSERT INTO sessions VALUES(?,?)').run(t,uid);return t};
const user=id=>db.prepare('SELECT * FROM users WHERE id=?').get(id);
const isPrem=u=>u.id===OWNER||u.id===BOT||u.premium_until===-1||u.premium_until>Date.now();
const pub=u=>u&&({id:u.id,name:u.name,username:u.username||null,verified:u.id===OWNER,premium:isPrem(u),...(u.kind?{kind:u.kind,owner:u.owner_id,count:db.prepare('SELECT COUNT(*) c FROM members WHERE gid=?').get(u.id).c}:{})});
const selfPub=u=>({...pub(u),premium_until:u.premium_until,via:u.phone?'phone':'google',hide:!!u.hide_contact});
const contact=u=>!u.hide_contact&&u.trial_phone?u.trial_phone+' (تاییدنشده)':u.hide_contact?`🔒 مخفی (${u.phone?'شماره':'اکانت گوگل'}) • ${u.username?'@'+u.username:'بدون یوزرنیم'}`:((u.phone||u.email||'—')+(u.tg_id?' • TG '+u.tg_id:''));
function newUser(f){const id=Number(db.prepare(`INSERT INTO users(phone,email,name) VALUES(?,?,?)`).run(f.phone||null,f.email||null,f.name).lastInsertRowid);
 send(BOT,id,'👋 به Nova خوش آمدی!\n📢 کانال رسمی ما (2000) به گفتگوهایت اضافه شد.\n⭐ برای خرید پرمیوم به پیوی Nova (آی‌دی 4455) پیام بده.\n\n'+ADV);return id}
const peersOf=u=>{const ids=new Set([BOT,OWNER,CHANNEL,u]);db.prepare('SELECT a,b FROM msgs WHERE a=? OR b=?').all(u,u).forEach(m=>ids.add(m.a===u?m.b:m.a));db.prepare('SELECT gid FROM members WHERE uid=?').all(u).forEach(r=>ids.add(r.gid));ids.delete(u);return ids};
const blocked=(a,b)=>!!db.prepare('SELECT 1 FROM blocks WHERE a=? AND b=?').get(a,b);
const guard=(f,t)=>{if(!user(t))return 'گیرنده پیدا نشد';if(f===t)return null;if(blocked(t,f))return 'این کاربر شما را بلاک کرده است';
 if(blocked(f,t)&&!isPrem(user(f)))return 'این کاربر را بلاک کرده‌اید؛ اول آنبلاک کنید (پرمیوم این محدودیت را ندارد).';return null};
const FREE_ST=['😀','😂','😍','👍','🔥','🎉','😎','❤️'],PRO_ST=['🤩','🦄','👑','💎','🚀','🌈','⚡','🧿','🪐','🎆','🥳','😈','👽','🤖','🐉','🌟','💥','🍀','🎸','🏆'];
app.get('/api/config',(q,r)=>r.json({googleClientId:GCID,tg:!!process.env.TELEGRAM_BOT_TOKEN,sms:!!(process.env.KAVENEGAR_API_KEY||process.env.TWILIO_SID)}));
if((process.env.OWNER_USER||'').startsWith(UPFX)||OWNER_PASS.startsWith(PPFX))console.warn('⚠️ نام کاربری/رمز مالک نباید با پیشوند اکانت‌های پرمیوم شروع شود.');
async function sendSms(p,c){const K=process.env.KAVENEGAR_API_KEY,T=process.env.TWILIO_SID;
 if(K&&/^09/.test(p)){const r=await fetch(`https://api.kavenegar.com/v1/${K}/verify/lookup.json?receptor=${p}&token=${c}&template=${encodeURIComponent(process.env.KAVENEGAR_TEMPLATE||'nova')}`);if(!r.ok)throw new Error('kavenegar '+r.status);return}
 if(T&&process.env.TWILIO_TOKEN&&process.env.TWILIO_FROM){const r=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${T}/Messages.json`,{method:'POST',headers:{Authorization:'Basic '+Buffer.from(T+':'+process.env.TWILIO_TOKEN).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({To:'+'+p,From:process.env.TWILIO_FROM,Body:'Nova: کد ورود شما '+c})});if(!r.ok)throw new Error('twilio '+r.status);return}
 console.log('[OTP] (SMS تنظیم نشده)',p,c)}
const lastAlert=new Map(),lastAuto=new Map();
function ownerAlert(q,why){const ip=q.ip,ua=String(q.headers['user-agent']||'').slice(0,120),tk=(q.headers.authorization||'').replace('Bearer ',''),se=tk&&db.prepare('SELECT uid FROM sessions WHERE token=?').get(tk),uid=se?se.uid:0,k=ip+why;
 if(Date.now()-(lastAlert.get(k)||0)<3e5)return;lastAlert.set(k,Date.now());
 const id=db.prepare('INSERT INTO attempts(uid,ip,ua,why,ts) VALUES(?,?,?,?,?)').run(uid,ip,ua,why,Date.now()).lastInsertRowid,u=uid&&user(uid);
 send(BOT,OWNER,`🚨 تلاش برای ورود به حساب شما\n🆔 آی‌دی عددی: ${u?u.id+' ('+u.name+')':'ناشناس (بدون حساب)'}\n📱 تماس: ${u?contact(u):'—'}\n🌐 IP: ${ip}\n📝 چه کرده: ${why}\n🖥 دستگاه: ${ua}`,{banId:id})}
const ipBanned=q=>!!db.prepare('SELECT 1 FROM ipbans WHERE ip=?').get(q.ip);
const tries=new Map(),sh=x=>crypto.createHash('sha256').update(String(x)).digest();
app.post('/api/owner-login',(q,r)=>{if(ipBanned(q))return r.status(403).json({error:'دسترسی شما مسدود شده است'});const ip=q.ip,t=tries.get(ip)||{n:0,at:Date.now()};if(Date.now()-t.at>9e5){t.n=0;t.at=Date.now()}
 if(t.n>=5)return r.status(429).json({error:'تلاش زیاد؛ ۱۵ دقیقه بعد دوباره امتحان کن'});
 const a=crypto.timingSafeEqual(sh(q.body.username),sh(process.env.OWNER_USER||'\0')),b=crypto.timingSafeEqual(sh(q.body.password),sh(OWNER_PASS||'\0'));
 if(!process.env.OWNER_USER||!OWNER_PASS||!(a&&b)){t.n++;tries.set(ip,t);ownerAlert(q,'ورود ناموفق مالک (نام کاربری/رمز اشتباه)');return r.status(400).json({error:'نام کاربری یا رمز اشتباه است'})}
 tries.delete(ip);r.json({token:session(OWNER)})});
const tgApi=(m,b)=>fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${m}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(r=>r.json());
app.post('/api/tg/start',(q,r)=>{if(!process.env.TELEGRAM_BOT_TOKEN||!process.env.TELEGRAM_BOT_USERNAME)return r.status(400).json({error:'ورود با تلگرام هنوز تنظیم نشده'});
 db.prepare('DELETE FROM tgv WHERE ts<?').run(Date.now()-6e5);const t=rnd(24);db.prepare('INSERT INTO tgv(token,ts) VALUES(?,?)').run(t,Date.now());
 r.json({token:t,link:`https://t.me/${process.env.TELEGRAM_BOT_USERNAME}?start=${t}`})});
app.get('/api/tg/poll',(q,r)=>{const w=db.prepare('SELECT * FROM tgv WHERE token=?').get(String(q.query.token||''));if(!w)return r.status(400).json({error:'منقضی شد؛ دوباره امتحان کن'});
 if(w.status!=='ok')return r.json({wait:1});
 const u=db.prepare('SELECT * FROM users WHERE phone=?').get(w.phone);if(u&&u.banned)return r.status(403).json({error:'حساب شما مسدود شده است'});
 const id=u?u.id:newUser({phone:w.phone,name:'کاربر '+w.phone.slice(-4)});db.prepare('UPDATE users SET tg_id=? WHERE id=?').run(w.tg_id,id);db.prepare('DELETE FROM tgv WHERE token=?').run(w.token);r.json({token:session(id)})});
async function tgHandle(m){if(!m||!m.from)return;const id=m.from.id,chat=m.chat.id;
 if(m.text&&m.text.startsWith('/start')){const tok=m.text.split(' ')[1]||'',row=tok&&db.prepare("SELECT * FROM tgv WHERE token=? AND status='wait'").get(tok);
  if(!row)return tgApi('sendMessage',{chat_id:chat,text:'سلام! برای ورود، از داخل سایت Nova دکمه‌ی «ورود با تلگرام» را بزن.'});
  db.prepare('UPDATE tgv SET tg_id=? WHERE token=?').run(id,tok);
  return tgApi('sendMessage',{chat_id:chat,text:'برای تایید شماره‌ات دکمه‌ی زیر را بزن 👇',reply_markup:{keyboard:[[{text:'📱 ارسال شماره‌ی من',request_contact:true}]],resize_keyboard:true,one_time_keyboard:true}})}
 if(m.contact){const row=db.prepare("SELECT * FROM tgv WHERE tg_id=? AND status='wait' ORDER BY ts DESC").get(id);
  if(!row||m.contact.user_id!==id)return tgApi('sendMessage',{chat_id:chat,text:'❌ فقط شماره‌ی خودت را بفرست (با دکمه‌ی «ارسال شماره‌ی من»).'});
  let p=String(m.contact.phone_number).replace(/\D/g,'');if(/^98\d{10}$/.test(p))p='0'+p.slice(2);
  db.prepare("UPDATE tgv SET phone=?,status='ok' WHERE token=?").run(p,row.token);
  return tgApi('sendMessage',{chat_id:chat,text:'✅ شماره‌ات تایید شد. به سایت Nova برگرد.',reply_markup:{remove_keyboard:true}})}}
async function tgLoop(){if(!process.env.TELEGRAM_BOT_TOKEN)return;let off=0;await tgApi('deleteWebhook',{}).catch(()=>{});
 for(;;){try{const r=await tgApi('getUpdates',{offset:off,timeout:30,allowed_updates:['message']});for(const u of r.result||[]){off=u.update_id+1;await tgHandle(u.message)}}catch(e){await new Promise(x=>setTimeout(x,3000))}}}
const made=new Map(),expired=u=>u.expires>0&&u.expires<Date.now();
function tempUser(q,r,name,username,phone,ms){const k=q.ip,m=(made.get(k)||[]).filter(t=>Date.now()-t<36e5);if(m.length>=5)return r.status(429).json({error:'از این اینترنت زیاد حساب ساخته شده؛ یک ساعت دیگر امتحان کن'});
 db.prepare('UPDATE users SET username=NULL WHERE expires>0 AND expires<?').run(Date.now());
 if(username&&db.prepare('SELECT 1 FROM users WHERE lower(username)=lower(?)').get(username))return r.status(400).json({error:'این یوزرنیم گرفته شده'});
 const id=newUser({name});db.prepare('UPDATE users SET username=?,trial_phone=?,expires=? WHERE id=?').run(username,phone,Date.now()+ms,id);m.push(Date.now());made.set(k,m);r.json({token:session(id)})}
app.post('/api/guest',(q,r)=>tempUser(q,r,'مهمان '+rnd(4),null,null,36e5));
app.post('/api/trial',(q,r)=>{const p=String(q.body.phone||'').replace(/\D/g,''),n=String(q.body.username||'').trim().replace(/^@/,'');
 if(!/^\d{11}$/.test(p))return r.status(400).json({error:'شماره باید ۱۱ رقم باشد'});
 if(!/^[a-zA-Z][a-zA-Z0-9_]{4,19}$/.test(n)||/^(nova|admin|support|bot|official)/i.test(n))return r.status(400).json({error:'یوزرنیم ۵ تا ۲۰ حرف انگلیسی باشد (رزرو نباشد)'});
 tempUser(q,r,n,n,p,3*DAY)});
app.get('/health',(q,r)=>r.send('ok'));
app.post('/api/otp',(q,r)=>{const p=String(q.body.phone||'').replace(/\D/g,'');if(p===OWNER_PHONE)return r.json({ok:true,owner:true});
 if(!process.env.KAVENEGAR_API_KEY&&!process.env.TWILIO_SID)return r.status(400).json({error:'ورود با شماره فقط از طریق تلگرام انجام می‌شود'});if(!/^\d{11}$/.test(p))return r.status(400).json({error:'شماره باید ۱۱ رقم باشد (مثل 09123456789)'});
 const c=String(crypto.randomInt(100000,999999));otps.set(p,{c,exp:Date.now()+3e5});
 sendSms(p,c).then(()=>r.json({ok:true})).catch(e=>{console.error('SMS',e.message);r.status(502).json({error:'ارسال پیامک ناموفق بود؛ کمی بعد دوباره امتحان کن'})})});
app.post('/api/login',(q,r)=>{const p=String(q.body.phone||'').replace(/\D/g,''),o=otps.get(p);
 if(p===OWNER_PHONE){if(ipBanned(q))return r.status(403).json({error:'دسترسی شما مسدود شده است'});if(!OWNER_PASS||String(q.body.code)!==OWNER_PASS){ownerAlert(q,'رمز اشتباه با شماره 4455');return r.status(400).json({error:'رمز مالک اشتباه است'})}return r.json({token:session(OWNER)})}
 if(!o||o.exp<Date.now()||o.c!==String(q.body.code))return r.status(400).json({error:'کد اشتباه یا منقضی است'});otps.delete(p);
 let u=db.prepare('SELECT * FROM users WHERE phone=?').get(p);if(u&&u.banned)return r.status(403).json({error:'حساب شما مسدود شده است'});const id=u?u.id:newUser({phone:p,name:'کاربر '+p.slice(-4)});
 r.json({token:session(id)})});
app.post('/api/google',async(q,r)=>{try{const t=await gclient.verifyIdToken({idToken:q.body.credential,audience:GCID}),pl=t.getPayload();
 let u=db.prepare('SELECT * FROM users WHERE email=?').get(pl.email);if(u&&u.banned)return r.status(403).json({error:'حساب شما مسدود شده است'});const id=u?u.id:newUser({email:pl.email,name:pl.name||pl.email});
 r.json({token:session(id)})}catch(e){r.status(400).json({error:'ورود گوگل ناموفق بود'})}});
function send(a,b,text,payload){const ts=Date.now(),id=db.prepare('INSERT INTO msgs(a,b,text,payload,ts) VALUES(?,?,?,?,?)').run(a,b,text,payload?JSON.stringify(payload):null,ts).lastInsertRowid;
 const m={id,a,b,text,payload,ts};io.to('u'+a).to('u'+b).emit('msg',m);return m}
io.use((s,n)=>{const r=db.prepare('SELECT uid FROM sessions WHERE token=?').get(s.handshake.auth.token||'');if(!r||user(r.uid).banned||expired(user(r.uid)))return n(new Error('auth'));s.uid=r.uid;n()});
io.on('connection',s=>{const ex=user(s.uid).expires;if(ex>0){const t=setTimeout(()=>{s.emit('expired');s.disconnect(true)},Math.min(ex-Date.now(),2e9));s.on('disconnect',()=>clearTimeout(t))}const me=()=>user(s.uid);s.join('u'+s.uid);s.emit('me',selfPub(me()));
 s.on('chats',cb=>cb([{...pub(me()),name:'پیام‌های ذخیره‌شده',verified:false,saved:true},...[...peersOf(s.uid)].map(i=>pub(user(i))).filter(Boolean)]));
 s.on('history',(peer,cb)=>{const g=user(peer);if(g&&g.kind&&!db.prepare('SELECT 1 FROM members WHERE gid=? AND uid=?').get(peer,s.uid))return cb([]);const q=g&&g.kind?db.prepare('SELECT m.*,u.name sname FROM msgs m JOIN users u ON u.id=m.a WHERE m.b=? ORDER BY m.id DESC LIMIT 200').all(peer):peer===CHANNEL?db.prepare('SELECT * FROM msgs WHERE a=? AND b=? ORDER BY id DESC LIMIT 200').all(CHANNEL,CHANNEL):db.prepare('SELECT * FROM msgs WHERE (a=? AND b=?) OR (a=? AND b=?) ORDER BY id DESC LIMIT 200').all(s.uid,peer,peer,s.uid);cb(q.reverse().map(m=>({...m,payload:m.payload&&JSON.parse(m.payload),rx:rx(m.id)})))});
 const deliver=(u,to,text,payload,cb)=>{const g=user(to);
  if(g&&g.kind){if(!db.prepare('SELECT 1 FROM members WHERE gid=? AND uid=?').get(to,u.id))return cb&&cb({error:'عضو این '+(g.kind==='group'?'گروه':'کانال')+' نیستی'});if(g.kind==='channel'&&g.owner_id!==u.id)return cb&&cb({error:'فقط مالک کانال پست می‌گذارد'});
   const go=()=>{const ts=Date.now(),id=db.prepare('INSERT INTO msgs(a,b,text,payload,ts) VALUES(?,?,?,?,?)').run(u.id,to,text,payload?JSON.stringify(payload):null,ts).lastInsertRowid,m={id,a:u.id,b:to,text,payload,ts,sname:u.name};db.prepare('SELECT uid FROM members WHERE gid=?').all(to).forEach(r=>io.to('u'+r.uid).emit('msg',m))};
   isPrem(u)?go():setTimeout(go,FREE_DELAY);return cb&&cb({ok:true})}
  const e=to===CHANNEL?(u.id===OWNER?null:'فقط Nova در کانال پست می‌گذارد'):guard(u.id,to);if(e)return cb&&cb({error:e});
  const go=()=>{if(to===CHANNEL){const ts=Date.now(),id=db.prepare('INSERT INTO msgs(a,b,text,payload,ts) VALUES(?,?,?,?,?)').run(CHANNEL,CHANNEL,text,payload?JSON.stringify(payload):null,ts).lastInsertRowid;io.emit('msg',{id,a:CHANNEL,b:CHANNEL,text,payload,ts})}else send(u.id,to,text,payload)};
  isPrem(u)?go():setTimeout(go,FREE_DELAY);
  if(to===OWNER&&u.id!==OWNER&&!(io.sockets.adapter.rooms.get('u'+OWNER)||{size:0}).size&&Date.now()-(lastAuto.get(u.id)||0)>216e5){lastAuto.set(u.id,Date.now());
   setTimeout(()=>send(OWNER,u.id,'🤖 ربات ادمین Nova: الان Nova آنلاین نیست و به‌محض برگشتن جواب می‌دهد.\n\n'+ADV,{auto:1}),1500)}
  cb&&cb({ok:true})};
 s.on('send',({to,text},cb)=>{text=String(text||'').trim().slice(0,4000);if(!text)return;deliver(me(),to,text,null,cb)});
 s.on('sendrich',({to,kind,v},cb)=>{const u=me();let p;
  if(kind==='sticker'){if(!FREE_ST.includes(v)&&!(PRO_ST.includes(v)&&isPrem(u)))return cb&&cb({error:'این استیکر ویژه‌ی پرمیوم است',pro:1});p={kind,v}}
  else if(kind==='gif'&&/^https:\/\/media\d*\.giphy\.com\//.test(String(v)))p={kind,v};
  else if(kind==='media'&&v&&v.url){const f=db.prepare('SELECT * FROM files WHERE name=? AND uid=?').get(String(v.url).replace('/files/',''),u.id);if(!f)return cb&&cb({error:'فایل پیدا نشد'});p={kind:'media',type:f.type,url:'/files/'+f.name,mime:f.mime}}else return;
  deliver(u,to,kind==='sticker'?v:kind==='gif'?'GIF':'📎 رسانه',p,cb)});
 s.on('block',({peer,on},cb)=>{if([OWNER,BOT,CHANNEL,s.uid].includes(peer)||!user(peer))return cb&&cb({error:'امکان بلاک این حساب نیست'});
  on?db.prepare('INSERT OR IGNORE INTO blocks VALUES(?,?)').run(s.uid,peer):db.prepare('DELETE FROM blocks WHERE a=? AND b=?').run(s.uid,peer);cb&&cb({ok:true,on:!!on})});
 s.on('blockstate',(peer,cb)=>cb({blocked:blocked(s.uid,peer)}));
 s.on('story_add',({text,bg},cb)=>{const u=me(),n=db.prepare('SELECT COUNT(*) c FROM stories WHERE uid=? AND ts>?').get(u.id,Date.now()-DAY).c,pr=isPrem(u),max=pr?30:4;text=String(text||'').trim();if(!text)return;
  if(n>=max)return cb({error:pr?'به سقف ۳۰ استوری رسیدی':'کاربر عادی حداکثر ۴ استوری فعال دارد. با پرمیوم تا ۳۰ استوری بگذار.',pro:!pr});
  db.prepare('INSERT INTO stories(uid,text,bg,ts) VALUES(?,?,?,?)').run(u.id,text.slice(0,300),/^#[0-9a-f]{6}$/i.test(bg)?bg:'#7a5cff',Date.now());cb({ok:true})});
 s.on('stories',cb=>{const ids=peersOf(s.uid);ids.add(s.uid);cb(db.prepare('SELECT s.id,s.uid,s.text,s.bg,u.name FROM stories s JOIN users u ON u.id=s.uid WHERE s.ts>? ORDER BY s.ts').all(Date.now()-DAY).filter(r=>ids.has(r.uid)))});
 s.on('gifs',async(q,cb)=>{const k=process.env.GIPHY_API_KEY,p=isPrem(me());if(!k)return cb({error:'GIPHY_API_KEY در سرور تنظیم نشده'});
  try{const u=(p&&q)?`https://api.giphy.com/v1/gifs/search?api_key=${k}&q=${encodeURIComponent(q)}&limit=30`:`https://api.giphy.com/v1/gifs/trending?api_key=${k}&limit=${p?30:8}`;
   const j=await (await fetch(u)).json();cb({gifs:j.data.map(g=>g.images.fixed_height.url)})}catch(e){cb({error:'دریافت GIF ناموفق بود'})}});
 s.on('premium_try',({username,password},cb)=>{const u=me(),row=db.prepare('SELECT * FROM prem WHERE username=?').get(String(username||'').trim());
  const valid=!!row&&!row.used_by&&row.hash===hash(String(password||''));
  const rid=db.prepare('INSERT INTO reqs(uid,username,valid,cred) VALUES(?,?,?,?)').run(u.id,String(username).slice(0,60),valid?1:0,enc(JSON.stringify({username:String(username),password:String(password)}))).lastInsertRowid;
  const where=u.phone?(/^09\d{9}$/.test(u.phone)?'🇮🇷 ایران':'🌍 خارج'):'—';
  send(BOT,OWNER,`🔔 درخواست تایید پرمیوم #${rid}\n📱 ${u.phone?'شماره':'اکانت'}: ${contact(u)} (${where})\n🆔 آی‌دی: ${u.id}\n👤 نام کاربری: ${mask(username)}\n🔑 پسورت: ${mask(password)}  (برای دیدن، 👁 بزن)\n${valid?'✅ مشخصات معتبر است':'⚠️ مشخصات نامعتبر/استفاده‌شده'}`,{reqId:rid});
  cb({ok:true,msg:'درخواست برای تایید ارسال شد. منتظر پاسخ Nova بمان.'})});
 s.on('decide',({reqId,ok},cb)=>{if(s.uid!==OWNER)return;const q=db.prepare('SELECT * FROM reqs WHERE id=?').get(reqId);if(!q||q.status!=='pending')return cb&&cb({error:'قبلا بررسی شده'});
  if(ok){const p=db.prepare('SELECT * FROM prem WHERE username=?').get(q.username);if(!q.valid||!p||p.used_by)return cb&&cb({error:'مشخصات معتبر نیست، رد کن'});
   const u=user(q.uid),base=u.premium_until>Date.now()?u.premium_until:Date.now();
   db.prepare('UPDATE users SET premium_until=? WHERE id=?').run(p.days===-1?-1:base+p.days*DAY,q.uid);db.prepare('UPDATE prem SET used_by=? WHERE username=?').run(q.uid,q.username)}
  db.prepare('UPDATE reqs SET status=? WHERE id=?').run(ok?'approved':'rejected',reqId);
  send(BOT,q.uid,ok?'🎉 پرمیوم شما فعال شد!':'❌ درخواست پرمیوم شما رد شد.');
  io.to('u'+q.uid).emit('me',selfPub(user(q.uid)));cb&&cb({ok:true,status:ok?'approved':'rejected'});io.to('u'+OWNER).emit('reqdone',{reqId,status:ok?'approved':'rejected'})});
 s.on('owner_new',({plan,u,p},cb)=>{if(s.uid!==OWNER||!(plan in PLANS))return;
  const username=UPFX+(String(u||'').trim().slice(0,40)||rnd(6).toLowerCase()),password=PPFX+(String(p||'').trim().slice(0,40)||rnd(8));
  if(db.prepare('SELECT 1 FROM prem WHERE username=?').get(username))return cb({error:'این نام کاربری قبلا ساخته شده'});
  db.prepare('INSERT INTO prem(username,hash,days) VALUES(?,?,?)').run(username,hash(password),PLANS[plan]);cb({username,password,plan})});
 s.on('ban',({id,ban},cb)=>{if(s.uid!==OWNER)return;const a=db.prepare('SELECT * FROM attempts WHERE id=?').get(id);if(!a||a.status!=='pending')return cb&&cb({error:'قبلا بررسی شده'});
  if(ban){db.prepare('INSERT OR IGNORE INTO ipbans VALUES(?)').run(a.ip);
   if(a.uid&&a.uid!==OWNER){db.prepare('UPDATE users SET banned=1 WHERE id=?').run(a.uid);db.prepare('DELETE FROM sessions WHERE uid=?').run(a.uid);io.to('u'+a.uid).emit('banned');io.in('u'+a.uid).disconnectSockets(true)}}
  db.prepare('UPDATE attempts SET status=? WHERE id=?').run(ban?'banned':'ignored',id);cb&&cb({ok:true});io.to('u'+OWNER).emit('reqdone',{reqId:'b'+id,status:ban?'banned':'ignored'})});
 const setPlan=(id,act)=>{const t=user(id);if(!t||id===OWNER)return false;
  if(act==='downgrade'){db.prepare('UPDATE users SET prev_until=?,premium_until=0 WHERE id=?').run(t.premium_until,id);send(BOT,id,'ℹ️ حساب شما موقتاً به حالت عادی برگشت تا مشکل فنی بررسی شود. Nova (4455) به‌زودی پیگیری می‌کند.')}
  else if(act==='restore'){db.prepare('UPDATE users SET premium_until=prev_until,prev_until=0 WHERE id=?').run(id);send(BOT,id,'✅ پرمیوم شما دوباره فعال شد.')}
  else if(act==='unban')db.prepare('UPDATE users SET banned=0 WHERE id=?').run(id);
  else if(act==='logout'){db.prepare('DELETE FROM sessions WHERE uid=?').run(id);io.in('u'+id).disconnectSockets(true)}
  else return false;io.to('u'+id).emit('me',selfPub(user(id)));return true};
 s.on('client_error',msg=>{const u=me();if(u.id===OWNER)return;msg=String(msg).slice(0,200);db.prepare('INSERT INTO errs(uid,msg,ts) VALUES(?,?,?)').run(u.id,msg,Date.now());
  const n=db.prepare('SELECT COUNT(*) c FROM errs WHERE uid=? AND ts>?').get(u.id,Date.now()-6e5).c;
  if(isPrem(u)&&n>=3&&Date.now()-(lastAlert.get('e'+u.id)||0)>18e5){lastAlert.set('e'+u.id,Date.now());send(BOT,OWNER,`⚠️ حساب پرمیوم خطا می‌دهد\n🆔 ${u.id} (${u.name})\n❗ ${n} خطا در ۱۰ دقیقه\nآخرین: ${msg}`,{downId:u.id})}});
 s.on('admin_user',(id,cb)=>{if(s.uid!==OWNER)return;const t=user(+id);if(!t)return cb(null);
  cb({id:t.id,name:t.name,username:t.username,hidden:!!t.hide_contact,phone:t.hide_contact?null:t.phone,email:t.hide_contact?null:t.email,banned:!!t.banned,premium:isPrem(t),until:t.premium_until,prev:t.prev_until,errors:db.prepare('SELECT msg,ts FROM errs WHERE uid=? ORDER BY id DESC LIMIT 5').all(t.id),online:!!(io.sockets.adapter.rooms.get('u'+t.id)||{size:0}).size})});
 s.on('admin_set',({id,act},cb)=>{if(s.uid!==OWNER)return;cb({ok:setPlan(+id,act)})});
 s.on('admin_msg',({id,text},cb)=>{if(s.uid!==OWNER||!user(+id)||!String(text||'').trim())return;send(OWNER,+id,String(text).slice(0,2000),{support:1});cb({ok:true})});
 s.on('owner_account',({phone,name,plan},cb)=>{if(s.uid!==OWNER)return;phone=String(phone||'').replace(/\D/g,'');
  if(!/^\d{11}$/.test(phone))return cb({error:'شماره باید ۱۱ رقم باشد'});if(db.prepare('SELECT 1 FROM users WHERE phone=?').get(phone))return cb({error:'این شماره قبلا حساب دارد'});
  const id=newUser({phone,name:String(name||'').trim().slice(0,40)||'کاربر '+phone.slice(-4)});
  if(plan in PLANS)db.prepare('UPDATE users SET premium_until=? WHERE id=?').run(PLANS[plan]===-1?-1:Date.now()+PLANS[plan]*DAY,id);
  cb({ok:true,id})});
 const PL={'1m':'۱ ماه','2m':'۲ ماه','3m':'۳ ماه','unlimited':'نامحدود'};
 s.on('send_receipt',({url,plan},cb)=>{const u=me(),f=db.prepare('SELECT * FROM files WHERE name=? AND uid=? AND type=?').get(String(url).replace('/files/',''),u.id,'photo');
  if(!f||!(plan in PL))return cb({error:'عکس فیش یا نوع پلن نامعتبر است'});
  if(db.prepare("SELECT COUNT(*) c FROM receipts WHERE uid=? AND status='pending'").get(u.id).c>=3)return cb({error:'چند فیش در انتظار بررسی دارید؛ کمی صبر کنید'});
  const id=db.prepare('INSERT INTO receipts(uid,url,plan) VALUES(?,?,?)').run(u.id,f.name,plan).lastInsertRowid;
  send(BOT,OWNER,`🧾 فیش خرید پرمیوم #${id}\n🆔 آی‌دی: ${u.id} (${u.name})\n📱 ${u.phone?'شماره':'اکانت'}: ${contact(u)}\n📦 پلن: ${PL[plan]}`,{rcptId:id});
  send(BOT,OWNER,'🧾 عکس فیش',{kind:'media',type:'photo',url:'/files/'+f.name,mime:'image/*'});
  send(BOT,u.id,'🧾 فیش شما دریافت شد. بعد از بررسی، Nova نتیجه را همین‌جا اعلام می‌کند.');cb({ok:true})});
 s.on('receipt_decide',({id,ok},cb)=>{if(s.uid!==OWNER)return;const r=db.prepare('SELECT * FROM receipts WHERE id=?').get(id);if(!r||r.status!=='pending')return cb&&cb({error:'قبلا بررسی شده'});
  db.prepare('UPDATE receipts SET status=? WHERE id=?').run(ok?'approved':'rejected',id);
  send(BOT,r.uid,ok?'✅ فیش شما تایید شد. نام کاربری و پسورت پرمیوم به‌زودی از طرف Nova برایتان فرستاده می‌شود؛ آن را در بخش ⭐ پرمیوم وارد کنید.':'❌ فیش شما تایید نشد. برای پیگیری به Nova (4455) پیام بدهید.');
  io.to('u'+OWNER).emit('reqdone',{reqId:'r'+id,status:ok?'approved':'rejected'});cb&&cb({ok:true})});
 s.on('set_username',(n,cb)=>{n=String(n||'').trim().replace(/^@/,'');
  if(!n){db.prepare('UPDATE users SET username=NULL WHERE id=?').run(s.uid);s.emit('me',selfPub(me()));return cb({ok:true})}
  if(!/^[a-zA-Z][a-zA-Z0-9_]{4,19}$/.test(n))return cb({error:'یوزرنیم ۵ تا ۲۰ حرف انگلیسی/عدد/_ باشد و با حرف شروع شود'});
  if(s.uid!==OWNER&&/^(nova|admin|support|bot|official)/i.test(n))return cb({error:'این یوزرنیم رزرو است'});
  try{db.prepare('UPDATE users SET username=? WHERE id=?').run(n,s.uid)}catch(e){return cb({error:'این یوزرنیم قبلا گرفته شده'})}
  s.emit('me',selfPub(me()));cb({ok:true})});
 s.on('set_hide',(on,cb)=>{db.prepare('UPDATE users SET hide_contact=? WHERE id=?').run(on?1:0,s.uid);s.emit('me',selfPub(me()));cb&&cb({ok:true})});
 s.on('resolve',(q,cb)=>{q=String(q||'').trim();const u=/^\d+$/.test(q)?user(+q):db.prepare('SELECT * FROM users WHERE lower(username)=lower(?)').get(q.replace(/^@/,''));cb(u&&u.id!==9999?pub(u):null)});
 s.on('create_conv',({kind,name,username},cb)=>{if(!['group','channel'].includes(kind))return;name=String(name||'').trim().slice(0,40);if(!name)return cb({error:'نام را وارد کن'});
  if(db.prepare('SELECT COUNT(*) c FROM users WHERE owner_id=? AND kind=?').get(s.uid,kind).c>=1)return cb({error:kind==='group'?'هر کاربر فقط یک گروه می‌تواند بسازد':'هر کاربر فقط یک کانال می‌تواند بسازد'});
  const un=String(username||'').trim().replace(/^@/,'')||null;if(un&&!/^[a-zA-Z][a-zA-Z0-9_]{4,19}$/.test(un))return cb({error:'یوزرنیم نامعتبر است'});
  let id;try{id=Number(db.prepare('INSERT INTO users(name,username,kind,owner_id) VALUES(?,?,?,?)').run(name,un,kind,s.uid).lastInsertRowid)}catch(e){return cb({error:'این یوزرنیم قبلا گرفته شده'})}
  db.prepare('INSERT INTO members VALUES(?,?)').run(id,s.uid);cb({ok:true,id,name})});
 s.on('join',(id,cb)=>{const g=user(+id);if(!g||!g.kind)return cb&&cb({error:'پیدا نشد'});db.prepare('INSERT OR IGNORE INTO members VALUES(?,?)').run(g.id,s.uid);cb&&cb({ok:true})});
 s.on('leave',(id,cb)=>{db.prepare('DELETE FROM members WHERE gid=? AND uid=?').run(+id,s.uid);cb&&cb({ok:true})});
 const FREE_RX=['👍','❤️','😂','🔥'],PRO_RX=['😍','🤩','👏','🎉','😮','😢','🙏','💯','🤯','🥳','💎','🚀'];
 const rx=mid=>db.prepare('SELECT emoji e,COUNT(*) c FROM reacts WHERE mid=? GROUP BY emoji').all(mid);
 s.on('react',({mid,emoji},cb)=>{const u=me(),m=db.prepare('SELECT * FROM msgs WHERE id=?').get(+mid);if(!m)return;
  if(!FREE_RX.includes(emoji)&&!(PRO_RX.includes(emoji)&&isPrem(u)))return cb&&cb({error:'این ری‌اکشن ویژه‌ی پرمیوم است',pro:1});
  const g=user(m.b),aud=m.a===CHANNEL?null:(g&&g.kind)?db.prepare('SELECT uid FROM members WHERE gid=?').all(m.b).map(r=>r.uid):[m.a,m.b];if(aud&&!aud.includes(u.id))return;
  const ex=db.prepare('SELECT emoji FROM reacts WHERE mid=? AND uid=?').get(m.id,u.id);
  if(ex&&ex.emoji===emoji)db.prepare('DELETE FROM reacts WHERE mid=? AND uid=?').run(m.id,u.id);else db.prepare('INSERT OR REPLACE INTO reacts VALUES(?,?,?)').run(m.id,u.id,emoji);
  const ev={mid:m.id,list:rx(m.id)};aud?aud.forEach(x=>io.to('u'+x).emit('reacts',ev)):io.emit('reacts',ev);cb&&cb({ok:true})});
 s.on('reveal',(reqId,cb)=>{if(s.uid!==OWNER)return;const q=db.prepare('SELECT cred FROM reqs WHERE id=?').get(reqId);try{cb(q&&q.cred?JSON.parse(dec(q.cred)):null)}catch(e){cb(null)}});
});
const UP=process.env.UPLOAD_DIR||path.join(path.dirname(DB),'uploads');fs.mkdirSync(UP,{recursive:true});
const EXT={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov','audio/webm':'webm','audio/ogg':'ogg','audio/mpeg':'mp3','audio/mp4':'m4a','audio/wav':'wav'},CAT={photo:'image',video:'video',vnote:'video',voice:'audio'};
app.use('/files',express.static(UP,{index:false,setHeaders:r=>r.setHeader('X-Content-Type-Options','nosniff')}));
app.post('/api/upload',express.raw({type:()=>true,limit:'55mb'}),(q,r)=>{const se=db.prepare('SELECT uid FROM sessions WHERE token=?').get((q.headers.authorization||'').replace('Bearer ',''));if(!se)return r.sendStatus(401);
 const u=user(se.uid);if(u.banned)return r.sendStatus(403);const mime=String(q.headers['content-type']||'').split(';')[0],kind=q.headers['x-kind'],ext=EXT[mime];
 if(!ext||!CAT[kind]||!mime.startsWith(CAT[kind]+'/')||!Buffer.isBuffer(q.body)||!q.body.length)return r.status(400).json({error:'نوع فایل پشتیبانی نمی‌شود'});
 const pr=isPrem(u);if(q.body.length>(pr?50e6:8e6))return r.status(413).json({error:pr?'حداکثر ۵۰ مگابایت':'کاربر عادی حداکثر ۸ مگابایت می‌فرستد. با پرمیوم تا ۵۰ مگابایت.',pro:!pr});
 const name=rnd(24)+'.'+ext;fs.writeFileSync(path.join(UP,name),q.body);db.prepare('INSERT INTO files VALUES(?,?,?,?)').run(name,u.id,kind,mime);r.json({url:'/files/'+name,type:kind})});
const BDIR=process.env.BACKUP_DIR||path.join(path.dirname(DB),'backups');
async function backup(){fs.mkdirSync(BDIR,{recursive:true});await db.backup(path.join(BDIR,'nova-'+new Date().toISOString().slice(0,10)+'.db'));
 fs.readdirSync(BDIR).forEach(n=>{const f=path.join(BDIR,n);if(Date.now()-fs.statSync(f).mtimeMs>30*DAY)fs.unlinkSync(f)})}
backup().catch(console.error);setInterval(()=>backup().catch(console.error),DAY);
app.get('/api/owner/backup',(q,r)=>{const x=db.prepare('SELECT uid FROM sessions WHERE token=?').get((q.headers.authorization||'').replace('Bearer ',''));if(!x||x.uid!==OWNER)return r.sendStatus(403);
 const f=fs.existsSync(BDIR)?fs.readdirSync(BDIR).sort():[];if(!f.length)return r.sendStatus(404);r.download(path.join(BDIR,f.at(-1)))});
tgLoop().catch(console.error);
srv.listen(PORT,()=>console.log('Nova on',PORT));
