const express=require('express');
const zlib=require('zlib');
const app=express();
app.use(express.json());
let players=[],deck=[],pile=[],turn=0,wild=null,started=false,drawn=false,msg='Invite code daal ke Join karo';
let inviteCode=''+Math.floor(1000+Math.random()*9000);
let turnEnds=0,mode='points',poolLimit=101,dealAt=0;
let broadcastText='',broadcastAt=0;
let history=[],roundNo=0,autoPlay=false,finalWinner='',nextTimer=null;
const PIN='4752',TURN_TIME=30;
const S=['S','H','D','C'],R=['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
function crc32(buf){let table=crc32.t;if(!table){table=crc32.t=[];for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;table[n]=c>>>0;}}let crc=0xFFFFFFFF;for(let i=0;i<buf.length;i++)crc=table[(crc^buf[i])&255]^(crc>>>8);return (crc^0xFFFFFFFF)>>>0;}
function pngChunk(type,data){let len=Buffer.alloc(4);len.writeUInt32BE(data.length);let td=Buffer.concat([Buffer.from(type),data]);let crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(td));return Buffer.concat([len,td,crc]);}
function makeIcon(size){
  let raw=Buffer.alloc(size*(size*3+1));
  for(let y=0;y<size;y++){
    let row=y*(size*3+1);
    raw[row]=0;
    for(let x=0;x<size;x++){
      let u=x/size,v=y/size;
      let r=13,g=92,b=46;
      let glow=1-Math.min(1,Math.hypot(u-.5,v-.45)*1.4);
      r+=glow*35;g+=glow*70;b+=glow*35;
      let border=Math.min(u,v,1-u,1-v);
      if(border<0.035){r=255;g=193;b=7;}
      else if(border<0.055){r=122;g=31;b=31;}
      let inCard=function(cx,cy,w,h){return Math.abs(u-cx)<w&&Math.abs(v-cy)<h;};
      if(inCard(.40,.50,.155,.235)){r=207;g=216;b=220;}
      if(inCard(.60,.50,.155,.235)){r=255;g=255;b=255;}
      if(inCard(.60,.50,.155,.235)&&Math.min(.155-Math.abs(u-.60),.235-Math.abs(v-.50))<0.012){r=176;g=190;b=197;}
      let diamond=Math.abs(u-.60)/.085+Math.abs(v-.50)/.125;
      if(diamond<1.2){r=255;g=255;b=255;}
      if(diamond<1){r=211;g=47;b=47;}
      let corner=Math.hypot(u-.50,v-.30);
      if(corner<0.045){r=255;g=213;b=74;}
      let o=row+1+x*3;
      raw[o]=Math.min(255,r);raw[o+1]=Math.min(255,g);raw[o+2]=Math.min(255,b);
    }
  }
  let ihdr=Buffer.alloc(13);
  ihdr.writeUInt32BE(size,0);ihdr.writeUInt32BE(size,4);
  ihdr[8]=8;ihdr[9]=2;
  return Buffer.concat([Buffer.from([STRIPPED binary array with 8 items]),pngChunk('IHDR',ihdr),pngChunk('IDAT',zlib.deflateSync(raw)),pngChunk('IEND',Buffer.alloc(0))]);
}
let icon192=makeIcon(192),icon512=makeIcon(512);
app.get('/icon-192.png',(req,res)=>{res.type('png').send(icon192);});
app.get('/icon-512.png',(req,res)=>{res.type('png').send(icon512);});
app.get('/manifest.json',(req,res)=>res.json({name:'Cool Rummy',short_name:'Cool Rummy',description:'Doston ke saath Points aur Pool Rummy khelo',start_url:'/',scope:'/',display:'standalone',orientation:'landscape',background_color:'#0d5c2e',theme_color:'#4d0d0d',icons:[{src:'/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any maskable'},{src:'/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any maskable'}]}));
app.get('/sw.js',(req,res)=>{res.type('js').send("self.addEventListener('install',function(e){self.skipWaiting();});self.addEventListener('activate',function(e){e.waitUntil(clients.claim());});self.addEventListener('fetch',function(e){e.respondWith(fetch(e.request).catch(function(){return caches.match(e.request);}));});");});
function makeDeck(){let d=[];for(let k=0;k<2;k++)for(let s of S)for(let r of R)d.push(r+s);d.push('JOKER','JOKER');for(let i=d.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[d[i],d[j]]=[d[j],d[i]];}return d;}
function val(c){if(c=='JOKER')return 0;let r=c.slice(0,-1);if(wild&&r==wild.slice(0,-1))return 0;if(['A','K','Q','J','10'].includes(r))return 10;return parseInt(r);}
function pts(p){return leftPoints(p.hand);}
function addScore(p,k){if(mode=='pool'){p.poolScore=(p.poolScore||0)+k;if(p.poolScore>=poolLimit){p.elim=true;p.drop=true;p.hand=[];}}else p.points-=k;}
function alive(){return players.filter(x=>!x.elim);}
function next(){do{turn=(turn+1)%players.length;}while(players[turn].drop||players[turn].elim);drawn=false;turnEnds=Date.now()+TURN_TIME*1000;}
function startRound(){
  let act=alive();
  if(act.length<2)return false;
  deck=makeDeck();pile=[];wild=deck.pop();
  players.forEach(p=>{p.hand=[];p.drop=!!p.elim;p.miss=0;if(!p.elim)for(let i=0;i<13;i++)p.hand.push(deck.pop());});
  pile.push(deck.pop());
  turn=players.findIndex(p=>!p.elim);
  drawn=false;started=true;dealAt=Date.now();roundNo++;
  turnEnds=Date.now()+TURN_TIME*1000;
  msg='Round '+roundNo+' chalu! '+players[turn].name+' ki baari';
  return true;
}
function recordAndNext(winner,deltas,reason){
  history.push({round:roundNo,winner:winner,reason:reason,scores:players.map(function(p){return {name:p.name,delta:deltas[p.name]||0,total:mode=='pool'?(p.poolScore||0):p.points};})});
  started=false;
  if(mode=='pool'&&alive().length<=1){
    finalWinner=alive().length?alive()[0].name:winner;
    autoPlay=false;
    msg='🏆 '+finalWinner+' ne pura '+poolLimit+' Pool jeet liya!';
    return;
  }
  if(autoPlay){
    msg='Round '+roundNo+' khatm! Agla round 8 second me apne aap chalu hoga';
    clearTimeout(nextTimer);
    nextTimer=setTimeout(function(){if(autoPlay&&!started)startRound();},8000);
  }
}
setInterval(function(){
  if(!started||!players.length||Date.now()<turnEnds)return;
  let p=players[turn];
  if(!p||p.drop)return;
  p.miss=(p.miss||0)+1;
  if(drawn&&p.hand.length)pile.push(p.hand.pop());
  else if(deck.length)pile.push(deck.pop());
  if(p.miss>=3){
    addScore(p,40);p.drop=true;p.hand=[];
    let left=players.filter(x=>!x.drop);
    if(left.length<=1){
      let d={};d[p.name]=40;
      msg=p.name+' 3 baar time pe nahi khela, Drop! '+left[0].name+' jeet gaya';
      recordAndNext(left[0].name,d,'Baaki sab Drop');
      return;
    }
    msg=p.name+' 3 baar time pe nahi khela, Drop! '+(p.elim?'Pool se bahar!':'-40');
  }else{
    msg=p.name+' ka time khatam! ('+p.miss+'/3)';
  }
  next();
},1000);
function isWild(c){return c=='JOKER'||(wild&&c.slice(0,-1)==wild.slice(0,-1));}
function rankVal(c){return R.indexOf(c.slice(0,-1))+1;}
function canSeq(cards,start,suit,pureOnly){
  function rec(i,used){
    if(i==cards.length)return true;
    let c=cards[i];
    for(let j=0;j<cards.length;j++){
      if(used&(1<<j))continue;
      let pos=start+j,ok=false;
      if(c!='JOKER'&&c.slice(-1)==suit&&(rankVal(c)==pos||(rankVal(c)==1&&pos==14)))ok=true;
      if(!pureOnly&&isWild(c))ok=true;
      if(ok&&rec(i+1,used|(1<<j)))return true;
    }
    return false;
  }
  return rec(0,0);
}
function seqType(cards){
  let L=cards.length,pure=false,seq=false;
  for(let suit of S)for(let start=1;start+L-1<=14;start++){
    if(canSeq(cards,start,suit,true))pure=true;
    if(canSeq(cards,start,suit,false))seq=true;
  }
  return pure?2:(seq?1:0);
}
function isSet(cards){
  for(let r of R){
    let suits=[],ok=true,exact=0;
    for(let c of cards){
      if(c!='JOKER'&&c.slice(0,-1)==r){
        if(suits.includes(c.slice(-1))){ok=false;break;}
        suits.push(c.slice(-1));exact++;
      }else if(!isWild(c)){ok=false;break;}
    }
    if(ok&&exact>=1)return true;
  }
  return false;
}
function validGroups(hand){
  let groups=[];
  function choose(start,cur){
    if(cur.length==3||cur.length==4){
      let cards=cur.map(i=>hand[i]),st=seqType(cards);
      if(st>0||isSet(cards)){
        let mask=0,saved=0;
        cur.forEach(i=>{mask|=1<<i;saved+=val(hand[i]);});
        groups.push({mask:mask,idx:cur.slice(),pure:st==2?1:0,seq:st>0?1:0,saved:saved});
      }
      if(cur.length==4)return;
    }
    for(let i=start;i<hand.length;i++){cur.push(i);choose(i+1,cur);cur.pop();}
  }
  choose(0,[]);
  return groups;
}
function validHand(hand){
  if(hand.length!=13)return false;
  let groups=validGroups(hand);
  let memo={};
  function rec(mask,pure,seq){
    if(mask==(1<<13)-1)return pure>=1&&seq>=2;
    let key=mask+'-'+pure+'-'+seq;
    if(key in memo)return memo[key];
    let first=0;while(mask&(1<<first))first++;
    for(let g of groups){
      if(!(g.mask&(1<<first)))continue;
      if(g.mask&mask)continue;
      if(rec(mask|g.mask,Math.min(2,pure+g.pure),Math.min(2,seq+g.seq))){memo[key]=true;return true;}
    }
    memo[key]=false;return false;
  }
  return rec(0,0,0);
}
function leftPoints(hand){
  if(!hand.length)return 0;
  let total=0;hand.forEach(function(c){total+=val(c);});
  let groups=validGroups(hand);
  let memo={};
  function rec(mask){
    if(mask in memo)return memo[mask];
    let best=0;
    for(let g of groups){
      if(g.mask&mask)continue;
      let v=g.saved+rec(mask|g.mask);
      if(v>best)best=v;
    }
    memo[mask]=best;
    return best;
  }
  return Math.min(80,total-rec(0));
}
function bestGrouping(hand){
  let groups=validGroups(hand);
  let best=null;
  function scoreOf(chosen){
    let pure=0,seq=0,saved=0,covered=0;
    chosen.forEach(function(g){pure+=g.pure;seq+=g.seq;saved+=g.saved;covered+=g.idx.length;});
    return [Math.min(pure,1),Math.min(seq,2),saved,covered,chosen.length];
  }
  function better(a,b){
    if(!b)return true;
    for(let i=0;i<a.length;i++){
      if(a[i]!=b[i])return a[i]>b[i];
    }
    return false;
  }
  function rec(mask,chosen){
    let first=-1;
    for(let i=0;i<hand.length;i++)if(!(mask&(1<<i))){first=i;break;}
    if(first==-1){
      let sc=scoreOf(chosen);
      if(better(sc,best?best.score:null))best={score:sc,groups:chosen.slice()};
      return;
    }
    rec(mask|(1<<first),chosen);
    for(let g of groups){
      if(!(g.mask&(1<<first)))continue;
      if(g.mask&mask)continue;
      chosen.push(g);
      rec(mask|g.mask,chosen);
      chosen.pop();
    }
  }
  rec(0,[]);
  let chosen=best?best.groups:[];
  chosen.sort(function(a,b){
    if(b.pure!=a.pure)return b.pure-a.pure;
    if(b.seq!=a.seq)return b.seq-a.seq;
    return b.saved-a.saved;
  });
  let used={},ordered=[],groupCodes=[];
  chosen.forEach(function(g){
    let idx=g.idx.slice().sort(function(x,y){
      let cx=hand[x],cy=hand[y];
      if(cx=='JOKER')return 1;
      if(cy=='JOKER')return -1;
      return rankVal(cx)-rankVal(cy);
    });
    let codes=[];
    idx.forEach(function(i){used[i]=1;ordered.push(hand[i]);codes.push(hand[i]);});
    groupCodes.push(codes);
  });
  let leftover=[];
  hand.forEach(function(c,i){if(!used[i])leftover.push(c);});
  leftover.sort(function(a,b){return val(b)-val(a);});
  ordered=ordered.concat(leftover);
  let discardIndex=leftover.length?ordered.length-leftover.length:-1;
  return {hand:ordered,groups:groupCodes,discardIndex:discardIndex,leftPoints:leftPoints(hand)};
}
app.get('/',(req,res)=>res.send(`<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><title>Cool Rummy</title><link rel="manifest" href="/manifest.json"><meta name="theme-color" content="#4d0d0d"><link rel="icon" href="/icon-192.png"><link rel="apple-touch-icon" href="/icon-192.png"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Cool Rummy"><style>
*{box-sizing:border-box;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
input{-webkit-user-select:text;user-select:text}
html,body{margin:0;padding:0;overflow:hidden}body{font-family:Arial;background:#fff3e0;color:#263238;text-align:center}
#app{width:100vw;height:100dvh;overflow:hidden;display:flex;flex-direction:column;position:relative;background:radial-gradient(circle,#fffde7,#ffe0b2 78%)}
@media (orientation:portrait){#app{width:100dvh;height:100vw;transform:rotate(90deg);transform-origin:top left;position:absolute;left:100vw;top:0}}
#bar{background:linear-gradient(#7a1f1f,#4d0d0d);color:#fff;padding:2px;font-size:15px;font-weight:bold;flex:none;position:relative}#bar span{color:#ffd54a}
#modeTxt{background:#ffd54a;color:#4d0d0d;border-radius:12px;padding:1px 10px;margin-left:8px;font-size:13px}
#nameBtn{position:absolute;right:6px;top:1px;padding:2px 8px;font-size:12px}
#installBtn{display:none;position:absolute;left:6px;top:1px;padding:2px 10px;font-size:12px;background:linear-gradient(#a5d6a7,#2e7d32);color:#fff;box-shadow:0 2px 0 #1b5e20}
input{padding:4px;border-radius:20px;border:0;width:100px;margin:1px}button{padding:6px 10px;margin:2px;border:0;border-radius:22px;font-weight:bold;background:linear-gradient(#ffe082,#ffb300);color:#442c00;box-shadow:0 3px 0 #8d6e00}
#join{padding:2px;background:rgba(255,255,255,.45);flex:none}
#join input{background:#fff;text-align:center;font-weight:bold;font-size:15px}
#joinStatus{color:#b71c1c;font-weight:bold;font-size:14px;margin-left:8px}
#kb{display:none;position:absolute;left:0;right:0;bottom:0;z-index:80;background:rgba(38,50,56,.96);padding:6px 8px 10px;border-top:4px solid #ffd54a}
#kbTitle{color:#ffd54a;font-weight:bold;font-size:15px;margin-bottom:4px}
#kbVal{background:#fff;border-radius:12px;font-size:22px;font-weight:bold;padding:4px;margin:0 auto 6px;max-width:340px;min-height:36px;color:#263238}
.kbRow{display:flex;justify-content:center;gap:4px;margin:3px 0}
.kbKey{flex:1;max-width:64px;padding:10px 0;font-size:17px;border-radius:10px;background:linear-gradient(#fff,#cfd8dc);color:#263238;box-shadow:0 3px 0 #607d8b;margin:0}
.kbKey:active{transform:translateY(2px)}
.kbWide{max-width:150px}
.kbDone{background:linear-gradient(#a5d6a7,#2e7d32);color:#fff;box-shadow:0 3px 0 #1b5e20}
.kbDel{background:linear-gradient(#ffab91,#d84315);color:#fff;box-shadow:0 3px 0 #bf360c}
@keyframes broadcastIn{0%{transform:translate(-50%,-30px) scale(.8);opacity:0}100%{transform:translate(-50%,0) scale(1);opacity:1}}
#broadcast{display:none;position:absolute;left:50%;top:92px;transform:translateX(-50%);z-index:50;background:linear-gradient(#fff,#fff3c4);color:#4d0d0d;font-size:19px;font-weight:bold;padding:12px 22px;border-radius:20px;border:3px solid #ffb300;box-shadow:0 8px 24px rgba(0,0,0,.35);max-width:82%;animation:broadcastIn .35s}
#broadcast small{display:block;font-size:11px;color:#8d6e00}
#dealer{display:none;align-items:center;gap:8px;position:absolute;left:6px;top:24px;z-index:20;pointer-events:none;transform:scale(.72);transform-origin:top left}
@keyframes bob{0%{transform:translateY(0) rotate(-2deg)}50%{transform:translateY(-5px) rotate(2deg)}100%{transform:translateY(0) rotate(-2deg)}}
@keyframes glowPulse{0%{box-shadow:0 0 12px #ffd54a,0 0 0 4px #b8860b}50%{box-shadow:0 0 34px #ffeb3b,0 0 0 6px #ffd54a}100%{box-shadow:0 0 12px #ffd54a,0 0 0 4px #b8860b}}
@keyframes fanWave{0%{transform:rotate(-24deg)}50%{transform:rotate(20deg)}100%{transform:rotate(-24deg)}}
@keyframes floatSuit{0%{transform:translateY(6px) rotate(-12deg);opacity:.55}50%{transform:translateY(-8px) rotate(14deg);opacity:1}100%{transform:translateY(6px) rotate(-12deg);opacity:.55}}
@keyframes shine{0%{background-position:-200% center}100%{background-position:200% center}}
@keyframes bubblePop{0%{transform:scale(1)}50%{transform:scale(1.045)}100%{transform:scale(1)}}
.dealerWrap{position:relative;width:104px;height:78px;flex:none}
.dealerCircle{width:66px;height:66px;margin:auto;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff8e1,#ffb300 68%,#e65100);display:flex;align-items:center;justify-content:center;animation:glowPulse 1.4s infinite}
.dealerMan{font-size:50px;line-height:1;animation:bob 1.15s infinite;filter:drop-shadow(0 4px 4px rgba(0,0,0,.55))}
.dealerFan{position:absolute;right:-4px;bottom:12px;font-size:30px;transform-origin:bottom left;animation:fanWave .75s infinite;filter:drop-shadow(0 3px 3px rgba(0,0,0,.6))}
.dealerSuit{position:absolute;font-size:18px;font-weight:bold;animation:floatSuit 1.6s infinite;text-shadow:0 0 8px #ffd54a}
.ds1{left:0;top:2px;color:#37474f}.ds2{right:2px;top:0;color:#d32f2f;animation-delay:.35s}.ds3{left:4px;bottom:16px;color:#d32f2f;animation-delay:.7s}.ds4{right:8px;bottom:34px;color:#37474f;animation-delay:1.05s}
.dealerName{position:absolute;left:50%;bottom:0;transform:translateX(-50%);white-space:nowrap;font-size:11px;font-weight:bold;color:#442c00;padding:2px 10px;border-radius:12px;background:linear-gradient(110deg,#b8860b,#fff59d,#ffb300,#fff59d,#b8860b);background-size:200% auto;animation:shine 2s linear infinite;box-shadow:0 2px 6px rgba(0,0,0,.5)}
#dealerTxt{background:linear-gradient(#ffffff,#fff3c4);color:#4d0d0d;font-weight:bold;font-size:15px;padding:7px 12px;border-radius:18px;position:relative;border:3px solid #ffd54a;box-shadow:0 4px 14px rgba(0,0,0,.45);animation:bubblePop 1.6s infinite;max-width:190px}
#dealerTxt:before{content:'';position:absolute;left:-13px;top:50%;transform:translateY(-50%);border:8px solid transparent;border-right-color:#ffd54a;border-left:0}
#dealLayer{position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none;z-index:40;overflow:hidden}
.flyCard{position:absolute;width:34px;height:48px;border-radius:6px;background:repeating-linear-gradient(45deg,#b71c1c,#b71c1c 5px,#7f0000 5px,#7f0000 10px);border:3px solid #fff;box-shadow:0 5px 12px rgba(0,0,0,.45);transform:translate(-50%,-50%)}
#table{position:relative;flex:1;min-height:0;margin:10px 55px 2px;border:11px solid #8d6e63;border-radius:50%;background:radial-gradient(ellipse,#ffffff,#bbdefb 58%,#64b5f6);box-shadow:inset 0 0 45px rgba(21,101,192,.45),0 6px 18px rgba(0,0,0,.22)}
.pl{position:absolute;transform:translate(-50%,-50%);width:82px}.av{width:38px;height:38px;margin:auto;border-radius:50%;background:linear-gradient(#fff,#bdbdbd);font-size:19px;line-height:38px;border:3px solid #ffd54a}
.turn .av{box-shadow:0 0 0 5px #ffeb3b,0 0 25px #ffeb3b}.nm{background:rgba(38,50,56,.78);color:#fff;border-radius:12px;padding:1px 5px;font-size:11px;margin-top:1px}
@keyframes chamak{0%{transform:scale(1)}50%{transform:scale(1.25)}100%{transform:scale(1)}}
.myturn .av{background:linear-gradient(#ff9800,#e65100);border-color:#fff;box-shadow:0 0 0 6px #ffeb3b,0 0 35px #ff9800;animation:chamak .6s infinite}
.myturn .nm{background:#e65100;color:#fff;font-weight:bold}
#center{position:absolute;left:50%;top:62%;transform:translate(-50%,-50%);display:flex;gap:16px;align-items:flex-end;z-index:30}.slot{font-size:10px;color:#263238;font-weight:bold}
.card{background:linear-gradient(#fff,#eceff1);color:#111;width:46px;height:62px;border-radius:8px;display:inline-block;margin:2px;position:relative;box-shadow:0 3px 7px rgba(0,0,0,.35);vertical-align:top;border:1px solid #b0bec5;cursor:pointer}
.card b{position:absolute;left:5px;top:3px;font-size:15px;pointer-events:none}.card i{position:absolute;left:0;right:0;top:21px;font-size:26px;font-style:normal;pointer-events:none}.red{color:#d32f2f}
.deck{background:repeating-linear-gradient(45deg,#b71c1c,#b71c1c 6px,#7f0000 6px,#7f0000 12px);border:4px solid #fff}
@keyframes drawIn{0%{transform:translate(-160px,-130px) rotate(-28deg) scale(.65);opacity:0}55%{opacity:1}100%{transform:translate(0,0) rotate(0) scale(1);opacity:1}}
@keyframes flyOut{0%{transform:translateY(-12px) scale(1);opacity:1}100%{transform:translateY(-165px) scale(.92);opacity:.15}}
@keyframes deckTap{0%{transform:scale(1)}50%{transform:scale(.88) rotate(-4deg)}100%{transform:scale(1)}}
.newCard{animation:drawIn .55s cubic-bezier(.22,1.35,.36,1);z-index:30;outline:3px solid #00c853}
.flyOut{animation:flyOut .24s cubic-bezier(.22,1,.36,1) forwards;z-index:30}
.deck:active{animation:deckTap .3s}
#timerWrap{flex:none;height:15px;margin:1px 70px;background:rgba(38,50,56,.35);border-radius:10px;position:relative;overflow:hidden}
#timerBar{height:100%;width:100%;background:linear-gradient(90deg,#ffeb3b,#ffb300);transition:width 1s linear}
#timerTxt{position:absolute;left:0;right:0;top:0;font-size:12px;font-weight:bold;color:#263238}
#infoLine{flex:none;height:20px;display:flex;justify-content:center;gap:14px;align-items:center}
#msg{font-weight:bold;color:#b71c1c;font-size:14px}
#pointsLeft{font-size:13px;font-weight:bold;color:#263238}
#pointsLeft b{background:#263238;color:#ffd54a;border-radius:12px;padding:1px 10px;font-size:15px}
#hand{height:78px;flex:none;padding:1px;overflow:visible}#hand .card{width:42px;height:58px;margin-left:-9px;transition:transform .18s}#hand .card:first-child{margin-left:0}
#hand .sel{transform:translateY(-12px);outline:3px solid #ff9100}#hand .mark{transform:translateY(-12px);outline:4px solid #0288d1}
.grp{display:inline-block;border:2px solid #0288d1;border-radius:12px;padding:13px 5px 2px;margin:2px;position:relative;background:rgba(255,255,255,.45);vertical-align:top}
.grp:before{content:attr(data-label);position:absolute;top:1px;left:0;right:0;font-size:10px;color:#01579b;font-weight:bold}
#btns{flex:none;padding:1px 2px 3px;white-space:nowrap}
#btns button{padding:6px 7px;margin:1px;font-size:12px}
.small{background:linear-gradient(#fff,#cfd8dc);color:#222;box-shadow:0 3px 0 #607d8b}.blue{background:linear-gradient(#81d4fa,#0288d1);color:#fff;box-shadow:0 3px 0 #01579b}.green{background:linear-gradient(#a5d6a7,#2e7d32);color:#fff;box-shadow:0 3px 0 #1b5e20}
</style></head><body><div id="app">
<div id="bar"><button id="installBtn" onclick="installApp()">📲 APP INSTALL KARO</button>♠ COOL <span>RUMMY</span> ♥<span id="modeTxt">POINTS RUMMY</span><button id="nameBtn" onclick="toggleJoin()">✏️</button></div>
<div id="join"><input id="name" placeholder="Apna naam" readonly onclick="openKb('name')"><input id="code" placeholder="Invite Code" readonly onclick="openKb('code')"><button id="joinBtn" onclick="join()">JOIN</button><span id="joinStatus"></span></div>
<div id="broadcast"></div><div id="dealLayer"></div>
<div id="dealer"><div class="dealerWrap"><span class="dealerSuit ds1">♠</span><span class="dealerSuit ds2">♥</span><span class="dealerSuit ds3">♦</span><span class="dealerSuit ds4">♣</span><div class="dealerCircle"><div class="dealerMan">👳</div></div><span class="dealerFan">🂠</span><div class="dealerName">👑 Ramu Dealer</div></div><div id="dealerTxt">Sab jud jao, main patte baantunga</div></div>
<div id="table"><div id="players"></div><div id="center"></div></div>
<div id="timerWrap"><div id="timerBar"></div><div id="timerTxt"></div></div>
<div id="infoLine"><span id="msg"></span><span id="pointsLeft"></span></div><div id="hand"></div>
<div id="btns"><button class="green" onclick="autoGroup()">✨ AUTO GROUP</button><button class="small" onclick="sortCards()">SORT</button><button class="blue" id="gbtn" onclick="groupMode()">GROUP</button><button class="blue" onclick="makeGroup()">GROUP PAKKA</button><button class="small" onclick="clearGroups()">GROUP TODO</button><button class="small" id="dropBtn" onclick="drop()">DROP</button><button onclick="discard()">DISCARD</button><button onclick="declare()">DECLARE</button></div>
<div id="kb"><div id="kbTitle">Naam likho</div><div id="kbVal"></div><div id="kbKeys"></div></div>
</div><script>
document.addEventListener('contextmenu',function(e){e.preventDefault();});
document.addEventListener('selectstart',function(e){e.preventDefault();});
let installEvent=null;
window.addEventListener('beforeinstallprompt',function(e){
  e.preventDefault();
  installEvent=e;
  document.getElementById('installBtn').style.display='block';
});
window.addEventListener('appinstalled',function(){
  document.getElementById('installBtn').style.display='none';
  alert('Cool Rummy app ban gayi! Home screen pe icon dekho');
});
async function installApp(){
  if(installEvent){
    installEvent.prompt();
    await installEvent.userChoice;
    installEvent=null;
    document.getElementById('installBtn').style.display='none';
  }else{
    alert('Chrome ke upar right me 3 bindu dabao, phir Install app ya Add to Home screen dabao');
  }
}
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(function(){});
let me=localStorage.getItem('me')||'',sel=-1,mark=[],gmode=false,lastHand=[],wasMyTurn=false,audioCtx=null,joinShow=true,prevHandLen=0,lastState=null,wakeLock=null,lastBroadcastAt=0;
let lastDealAt=null,dealing=false,dealtToMe=0,kbTarget='name';
let groups=[];try{groups=JSON.parse(localStorage.getItem('groups')||'[]');}catch(e){groups=[];}
document.getElementById('name').value=me;
function openKb(target){
  kbTarget=target;
  unlockAudio();
  document.getElementById('kbTitle').innerText=target=='name'?'Apna naam likho':'Invite Code likho';
  let rows=target=='name'?['QWERTYUIOP','ASDFGHJKL','ZXCVBNM']:['123','456','789','0'];
  let html=rows.map(function(row){
    return '<div class="kbRow">'+row.split('').map(function(ch){
      return '<button class="kbKey" onclick="kbPress(\\''+ch+'\\')">'+ch+'</button>';
    }).join('')+'</div>';
  }).join('');
  html+='<div class="kbRow"><button class="kbKey kbWide kbDel" onclick="kbBack()">⌫ MITAO</button>'+(target=='name'?'<button class="kbKey kbWide" onclick="kbPress(\\' \\')">SPACE</button>':'')+'<button class="kbKey kbWide kbDone" onclick="closeKb()">✔ HO GAYA</button></div>';
  document.getElementById('kbKeys').innerHTML=html;
  kbShow();
  document.getElementById('kb').style.display='block';
}
function kbShow(){
  let v=document.getElementById(kbTarget).value;
  document.getElementById('kbVal').innerText=v||'...';
}
function kbPress(ch){
  let el=document.getElementById(kbTarget);
  let max=kbTarget=='name'?14:6;
  if(el.value.length<max)el.value+=ch;
  beep(700,0);
  kbShow();
}
function kbBack(){
  let el=document.getElementById(kbTarget);
  el.value=el.value.slice(0,-1);
  kbShow();
}
function closeKb(){
  document.getElementById('kb').style.display='none';
  if(kbTarget=='name'&&!document.getElementById('code').value)openKb('code');
}
async function keepScreenOn(){
  try{
    if(!('wakeLock' in navigator))return;
    if(wakeLock&&!wakeLock.released)return;
    wakeLock=await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release',function(){wakeLock=null;});
  }catch(e){}
}
function letScreenSleep(){
  try{if(wakeLock&&!wakeLock.released)wakeLock.release();}catch(e){}
  wakeLock=null;
}
document.addEventListener('visibilitychange',function(){
  if(document.visibilityState=='visible'&&lastState&&lastState.started)keepScreenOn();
});
function toggleJoin(){joinShow=!joinShow;document.getElementById('join').style.display=joinShow?'block':'none';document.getElementById('dealer').style.display=joinShow?'none':'flex';}
function unlockAudio(){try{if(!audioCtx)audioCtx=new (window.AudioContext||window.webkitAudioContext)();if(audioCtx.state=='suspended')audioCtx.resume();}catch(e){}}
function unlockVoice(){
  try{
    if(!('speechSynthesis' in window))return;
    let u=new SpeechSynthesisUtterance(' ');
    u.volume=0;
    speechSynthesis.speak(u);
  }catch(e){}
}
function speakText(text){
  try{
    if(!('speechSynthesis' in window))return;
    speechSynthesis.cancel();
    let u=new SpeechSynthesisUtterance(text);
    u.lang='hi-IN';
    u.rate=0.95;
    u.pitch=1;
    u.volume=1;
    let voices=speechSynthesis.getVoices();
    let hindi=voices.find(function(v){return v.lang&&v.lang.toLowerCase().startsWith('hi');});
    if(hindi)u.voice=hindi;
    speechSynthesis.speak(u);
  }catch(e){}
}
if('speechSynthesis' in window)speechSynthesis.getVoices();
function beep(freq,delay){if(!audioCtx)return;let o=audioCtx.createOscillator(),g=audioCtx.createGain();o.type='sine';o.frequency.value=freq;g.gain.value=0.25;o.connect(g);g.connect(audioCtx.destination);let t=audioCtx.currentTime+delay;o.start(t);o.stop(t+0.18);}
function slideSound(from,to,dur,type,vol){unlockAudio();if(!audioCtx)return;let o=audioCtx.createOscillator(),g=audioCtx.createGain();o.type=type;let t=audioCtx.currentTime;o.frequency.setValueAtTime(from,t);o.frequency.exponentialRampToValueAtTime(to,t+dur);g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(0.001,t+dur);o.connect(g);g.connect(audioCtx.destination);o.start(t);o.stop(t+dur);}
function drawSound(){slideSound(500,1200,0.16,'triangle',0.30);}
function dealSound(n){slideSound(900+(n%5)*120,300,0.09,'triangle',0.22);}
function discardSound(){slideSound(700,180,0.18,'square',0.18);setTimeout(function(){slideSound(220,90,0.12,'sine',0.35);},40);if(navigator.vibrate)navigator.vibrate(40);}
function myTurnAlert(){unlockAudio();beep(880,0);beep(1174,0.22);if(navigator.vibrate)navigator.vibrate([250,120,250]);}
function broadcastAlert(text){
  unlockAudio();
  beep(659,0);beep(880,0.18);
  if(navigator.vibrate)navigator.vibrate([150,80,150]);
  setTimeout(function(){speakText(text);},450);
}
let playerPos=[[50,30],[84,38],[84,66],[50,82],[16,66],[16,38]];
async function startDeal(d){
  if(dealing)return;
  dealing=true;
  dealtToMe=0;
  groups=[];mark=[];sel=-1;
  localStorage.setItem('groups','[]');
  unlockAudio();
  document.getElementById('dealerTxt').innerText='Ruko, main patte baant raha hu...';
  let layer=document.getElementById('dealLayer');
  let act=[];
  d.players.forEach(function(p,i){if(!p.elim)act.push(i);});
  let gap=act.length<=2?95:(act.length<=4?75:58);
  let n=0;
  for(let round=0;round<13;round++){
    for(let k=0;k<act.length;k++){
      let i=act[k];
      let el=document.createElement('div');
      el.className='flyCard';
      el.style.left='9%';
      el.style.top='20%';
      layer.appendChild(el);
      let tx=playerPos[i][0],ty=playerPos[i][1];
      el.animate([
        {left:'9%',top:'20%',transform:'translate(-50%,-50%) rotate(-35deg) scale(.7)',opacity:0},
        {opacity:1,offset:.25},
        {left:tx+'%',top:ty+'%',transform:'translate(-50%,-50%) rotate('+(Math.random()*30-15)+'deg) scale(1)',opacity:1}
      ],{duration:gap*3.2,easing:'cubic-bezier(.22,1,.36,1)'});
      dealSound(n++);
      if(d.players[i].name==me){
        dealtToMe=round+1;
        let backs='';
        for(let b=0;b<dealtToMe;b++)backs+='<span class="card deck"></span>';
        document.getElementById('hand').innerHTML=backs;
      }
      setTimeout(function(){el.remove();},gap*3.4);
      await new Promise(function(r){setTimeout(r,gap);});
    }
  }
  await new Promise(function(r){setTimeout(r,350);});
  beep(880,0);beep(1174,0.16);
  dealing=false;
  load();
}
async function post(u,b){let r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});let t=await r.text();if(t)alert(t);load();return t;}
async function join(){
  let st=document.getElementById('joinStatus');
  st.innerText='JOIN ho raha hai...';
  try{
    unlockAudio();unlockVoice();keepScreenOn();
    document.getElementById('kb').style.display='none';
    me=document.getElementById('name').value.trim();
    let code=document.getElementById('code').value.trim();
    if(!me){st.innerText='Naam likho';return;}
    if(!code){st.innerText='Code likho';return;}
    localStorage.setItem('me',me);
    let r=await fetch('/join',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:me,code:code})});
    let t=await r.text();
    st.innerText=t;
    if(t.includes('Join ho gaya'))joinShow=false;
    load();
  }catch(e){
    st.innerText='Net atak gaya, dobara dabao';
  }
}
async function draw(f){unlockAudio();keepScreenOn();let t=await post('/draw',{name:me,from:f});if(!t)drawSound();}
async function autoGroup(){
  unlockAudio();keepScreenOn();
  let r=await fetch('/autogroup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:me})});
  let d=await r.json();
  if(d.error){alert(d.error);return;}
  groups=d.groups;
  localStorage.setItem('groups',JSON.stringify(groups));
  mark=[];gmode=false;
  document.getElementById('gbtn').innerText='GROUP';
  sel=d.discardIndex;
  beep(880,0);beep(1174,0.15);
  if(!d.groups.length)alert('Is haath me abhi koi group ban hi nahi sakta');
  load();
}
function exitGroupMode(){gmode=false;mark=[];document.getElementById('gbtn').innerText='GROUP';}
async function discard(){
  unlockAudio();keepScreenOn();
  if(sel<0&&mark.length)sel=mark[mark.length-1];
  exitGroupMode();
  if(sel<0){alert('Pehle phenkne wala card chuno');return;}
  let el=document.querySelector('#hand .sel')||document.querySelector('#hand .mark');
  if(el){el.classList.add('flyOut');discardSound();await new Promise(function(r){setTimeout(r,150);});}
  let t=await post('/discard',{name:me,i:sel});
  sel=-1;
}
function declare(){if(sel<0&&mark.length)sel=mark[mark.length-1];exitGroupMode();if(sel<0){alert('Phenkne wala card chuno');return;}if(confirm('Pakka Declare? Galat hua to 80 katega')){post('/declare',{name:me,i:sel});sel=-1;}}
function drop(){
  let mine=lastState&&lastState.players.find(function(p){return p.name==me;});
  if(!mine){alert('Tu '+me+' naam se join hi nahi hai. Upar ✏️ dabake sahi naam se JOIN kar');return;}
  if(mine.drop){alert(me+' pehle hi DROP ho chuka hai');return;}
  if(confirm(me+' ka Drop karna hai?'))post('/drop',{name:me});
}
function sortCards(){post('/sort',{name:me});sel=-1;}
function groupMode(){gmode=!gmode;mark=[];document.getElementById('gbtn').innerText=gmode?'GROUP BAND':'GROUP';document.getElementById('hand').innerHTML=renderHand(lastHand);}
function makeGroup(){if(mark.length<3||mark.length>4){alert('3 ya 4 card chuno, abhi '+mark.length+' chune hain');return;}let codes=mark.map(function(i){return lastHand[i];});groups=groups.filter(function(g){return !g.some(function(c){return codes.includes(c);});});groups.push(codes);localStorage.setItem('groups',JSON.stringify(groups));exitGroupMode();document.getElementById('hand').innerHTML=renderHand(lastHand);}
function clearGroups(){groups=[];exitGroupMode();localStorage.setItem('groups','[]');document.getElementById('hand').innerHTML=renderHand(lastHand);}
function cardTap(i){unlockAudio();keepScreenOn();sel=i;if(gmode){let k=mark.indexOf(i);if(k>=0)mark.splice(k,1);else if(mark.length<4)mark.push(i);else alert('Zyada se zyada 4 card');}document.getElementById('hand').innerHTML=renderHand(lastHand);}
function cardHtml(c,click,extra){if(!c)return '<span class="card"></span>';if(c=='JOKER')return '<span class="card red '+(extra||'')+'" onclick="'+click+'"><b>J</b><i>★</i></span>';let r=c.slice(0,-1),s=c.slice(-1),sym={S:'♠',H:'♥',D:'♦',C:'♣'}[s],cls=(s=='H'||s=='D')?'card red':'card';return '<span class="'+cls+' '+(extra||'')+'" onclick="'+click+'"><b>'+r+'</b><i>'+sym+'</i></span>';}
function renderHand(hand){
  let isNew=hand.length>prevHandLen&&prevHandLen>=13;
  prevHandLen=hand.length;
  lastHand=hand;
  let count={};hand.forEach(function(c){count[c]=(count[c]||0)+1;});
  groups=groups.filter(function(g){let need={};g.forEach(function(c){need[c]=(need[c]||0)+1;});for(let c in need){if((count[c]||0)<need[c])return false;}for(let c in need)count[c]-=need[c];return true;});
  localStorage.setItem('groups',JSON.stringify(groups));
  let used={},html='';
  groups.forEach(function(g,gi){
    html+='<span class="grp" data-label="Group '+(gi+1)+'">';
    g.forEach(function(c){
      let idx=-1;for(let i=0;i<hand.length;i++){if(hand[i]==c&&!used[i]){idx=i;break;}}
      if(idx>=0){used[idx]=1;html+=cardHtml(c,'cardTap('+idx+')',(idx==sel?'sel':'')+(mark.includes(idx)?' mark':'')+(isNew&&idx==hand.length-1?' newCard':''));}
    });
    html+='</span>';
  });
  hand.forEach(function(c,i){if(!used[i])html+=cardHtml(c,'cardTap('+i+')',(i==sel?'sel':'')+(mark.includes(i)?' mark':'')+(isNew&&i==hand.length-1?' newCard':''));});
  if(gmode)html='<div style="color:#01579b;font-weight:bold;font-size:13px">Group ke 3-4 card chuno ('+mark.length+'/4), phir GROUP PAKKA dabao</div>'+html;
  return html;
}
async function load(){if(!me)return;let d=await (await fetch('/state?name='+encodeURIComponent(me))).json();
lastState=d;
if(lastDealAt===null)lastDealAt=d.dealAt;
else if(d.dealAt&&d.dealAt!=lastDealAt){lastDealAt=d.dealAt;if(d.started)startDeal(d);}
if(d.started)keepScreenOn();else letScreenSleep();
if(d.broadcastAt&&d.broadcastAt!=lastBroadcastAt){
  lastBroadcastAt=d.broadcastAt;
  let b=document.getElementById('broadcast');
  b.innerHTML='<small>👑 ADMIN KA MESSAGE</small>🔊 '+d.broadcastText;
  b.style.display='block';
  broadcastAlert(d.broadcastText);
  setTimeout(function(){b.style.display='none';},9000);
}
let pos=[[50,2],[92,22],[92,80],[50,99],[8,80],[8,22]];
let joined=d.players.some(function(p){return p.name==me;});
if(joined&&joinShow&&document.getElementById('kb').style.display!='block'){joinShow=false;}
document.getElementById('join').style.display=joinShow?'block':'none';
document.getElementById('dealer').style.display=joinShow?'none':'flex';
document.getElementById('modeTxt').innerText=d.mode=='pool'?(d.poolLimit+' POOL RUMMY'):'POINTS RUMMY';
document.getElementById('dropBtn').innerText='DROP ('+me+')';
let turnName=d.players[d.turn]?d.players[d.turn].name:'';
if(!dealing)document.getElementById('dealerTxt').innerText=d.started?(turnName==me?'Tumhari baari hai, card uthao!':turnName+' ki baari hai'):(d.players.length>=2?d.msg:'Sab jud jao, main patte baantunga');
let isMyTurn=!!(d.started&&d.players[d.turn]&&d.players[d.turn].name==me);
if(isMyTurn&&!wasMyTurn&&!dealing)myTurnAlert();
wasMyTurn=isMyTurn;
document.getElementById('players').innerHTML=d.players.map(function(p,i){let cls='pl';if(i==d.turn)cls+=' turn';if(i==d.turn&&p.name==me)cls+=' myturn';let score=d.mode=='pool'?('Score '+p.poolScore+'/'+d.poolLimit):('🪙 '+p.points);return '<div class="'+cls+'" style="left:'+pos[i][0]+'%;top:'+pos[i][1]+'%"><div class="av">'+(p.elim?'💀':'👤')+'</div><div class="nm">'+p.name+'<br>'+p.count+' card • '+score+(p.elim?'<br>BAHAR':(p.drop?'<br>DROP':''))+((i==d.turn&&p.name==me)?'<br>TUMHARI BAARI':'')+'</div></div>';}).join('');
document.getElementById('center').innerHTML='<div class="slot"><span class="card deck" onclick="draw(\\'deck\\')"></span><br>DECK '+d.deck+'</div><div class="slot">'+cardHtml(d.top,"draw('pile')")+'<br>DISCARD</div><div class="slot">'+cardHtml(d.wild,'')+'<br>WILD</div>';
let bar=document.getElementById('timerBar');
bar.style.width=(d.timeLeft/30*100)+'%';
bar.style.background=d.timeLeft<=10?'linear-gradient(90deg,#ff5252,#b71c1c)':'linear-gradient(90deg,#ffeb3b,#ffb300)';
document.getElementById('timerTxt').innerText=d.started?('⏱ '+d.timeLeft+' second'):'';
if(isMyTurn&&d.timeLeft<=5&&d.timeLeft>0&&navigator.vibrate)navigator.vibrate(80);
document.getElementById('msg').innerText=dealing?'🂠 Ramu patte baant raha hai...':d.msg;
document.getElementById('pointsLeft').innerHTML=(!dealing&&d.hand.length)?('Bache points <b>'+d.myPoints+'</b>'):'';
if(!dealing)document.getElementById('hand').innerHTML=renderHand(d.hand);}
setInterval(load,1000);load();
</script></body></html>`));
app.get('/admin',(req,res)=>res.send(`<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cool Rummy Admin</title><link rel="manifest" href="/manifest.json"><meta name="theme-color" content="#102a43"><link rel="icon" href="/icon-192.png"><style>*{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}input{-webkit-user-select:text;user-select:text}body{font-family:Arial;background:#102a43;color:#fff;text-align:center;padding:15px}button{padding:13px;margin:6px;border:0;border-radius:10px;font-size:16px;font-weight:bold;background:#ffd54a}button.on{background:#69f0ae;outline:3px solid #fff}input{padding:12px;border-radius:10px;border:0;font-size:17px;width:150px;text-align:center}#code{font-size:52px;font-weight:bold;color:#ffd54a;letter-spacing:8px}.pl{background:rgba(255,255,255,.12);margin:6px;padding:10px;border-radius:10px}.pl b{font-size:19px;color:#ffd54a}.amt{width:90px;padding:9px;font-size:16px}.pm{padding:9px 16px;font-size:19px}.plus{background:#69f0ae}.minus{background:#ff8a80}#bmsg{width:88%;max-width:420px}.live{background:linear-gradient(#ffffff,#bbdefb);color:#263238;border-radius:16px;padding:10px;margin:10px 0;border:3px solid #ffd54a}.live h3{margin:4px}.chip{display:inline-block;background:#fff;border:1px solid #90a4ae;border-radius:6px;padding:3px 6px;margin:2px;font-weight:bold;font-size:15px}.chip.red{color:#d32f2f}.livePlayer{background:rgba(255,255,255,.65);border-radius:12px;padding:7px;margin:7px 0}.livePlayer.turnNow{outline:3px solid #ff9100;background:#fff3c4}.dot{display:inline-block;width:10px;height:10px;border-radius:50%;background:#ff1744;animation:blink 1s infinite}@keyframes blink{50%{opacity:.25}}.report{background:#fff;color:#263238;border-radius:16px;padding:12px;margin:12px 0;border:3px solid #69f0ae;text-align:left}.report h3{text-align:center;margin:4px}.roundBox{background:#e3f2fd;border-radius:12px;padding:9px;margin:8px 0}.roundBox b{color:#0d47a1}.finalBox{background:linear-gradient(#fff9c4,#ffd54a);border-radius:12px;padding:12px;text-align:center;font-size:20px;font-weight:bold;color:#4d0d0d}</style></head><body><h2>👑 Cool Rummy Admin</h2><input id="pin" type="password" placeholder="Admin PIN" inputmode="numeric" autocomplete="off"><button onclick="load()">KHOLO</button><div id="box"></div><script>
document.addEventListener('contextmenu',function(e){if(e.target.tagName!='INPUT')e.preventDefault();});
async function post(u,b){b.pin=document.getElementById('pin').value;let r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});alert(await r.text());load();}
function newCode(){post('/newcode',{});}function start(){post('/start',{});}function resetAll(){if(confirm('Sab saaf kar du? Points bhi ud jayenge'))post('/reset',{});}function kick(n){if(confirm(n+' ko nikalu? Uske points bhi jayenge'))post('/kick',{name:n});}
function setMode(m,limit){post('/setmode',{mode:m,poolLimit:limit});}
function adjust(name,i,sign){let amt=parseInt(document.getElementById('amt'+i).value)||0;if(!amt){alert('Rakam likho');return;}post('/adjust',{name:name,delta:sign*amt});}
function broadcast(){let t=document.getElementById('bmsg').value.trim();if(!t){alert('Message likho');return;}post('/broadcast',{text:t});}
function chip(c){
  if(!c)return '<span class="chip">-</span>';
  if(c=='JOKER')return '<span class="chip red">★ Joker</span>';
  let r=c.slice(0,-1),s=c.slice(-1),sym={S:'♠',H:'♥',D:'♦',C:'♣'}[s];
  return '<span class="chip'+((s=='H'||s=='D')?' red':'')+'">'+r+sym+'</span>';
}
async function load(){
  let pin=document.getElementById('pin').value;if(!pin)return;
  let ae=document.activeElement;
  if(ae&&(ae.className=='amt'||ae.id=='bmsg'))return;
  let d=await (await fetch('/adminstate?pin='+pin)).json();
  if(d.error){document.getElementById('box').innerHTML='<p>PIN galat hai</p>';return;}
  let cur=d.mode=='pool'?(d.poolLimit+' POOL RUMMY'):'POINTS RUMMY';
  let turnName=d.players[d.turn]?d.players[d.turn].name:'-';
  let live='<div class="live"><h3><span class="dot"></span> LIVE GAME</h3>'
    +'<div>'+(d.started?('Round '+d.roundNo+' • <b>'+turnName+'</b> ki baari • ⏱ '+d.timeLeft+' second'):'Round chalu nahi hai')+'</div>'
    +'<div>Wild Joker '+chip(d.wild)+' Discard '+chip(d.top)+' Deck me <b>'+d.deck+'</b> patte</div>'
    +'<div>'+d.msg+'</div>'
    +d.players.map(function(p,i){
      return '<div class="livePlayer'+(d.started&&i==d.turn?' turnNow':'')+'"><b>'+p.name+'</b>'+(d.started&&i==d.turn?' 👈 baari':'')+(p.elim?' 💀 BAHAR':(p.drop?' DROP':''))+' • Bache points <b>'+p.leftPoints+'</b><br>'+(p.hand.length?p.hand.map(chip).join(''):'Koi patta nahi')+'</div>';
    }).join('')
    +'</div>';
  let report='<div class="report"><h3>📋 PURE GAME KI REPORT</h3>';
  if(d.finalWinner)report+='<div class="finalBox">🏆 Pura game jeeta: '+d.finalWinner+'</div>';
  if(!d.history.length)report+='<p style="text-align:center">Abhi koi round pura nahi hua</p>';
  report+=d.history.map(function(h){
    return '<div class="roundBox"><b>Round '+h.round+'</b> • Jeeta: <b>'+h.winner+'</b> ('+h.reason+')<br>'
      +h.scores.map(function(s){
        let sign=s.delta>0?'+':'';
        return s.name+': <b>'+sign+s.delta+'</b> (kul '+s.total+')';
      }).join('<br>')
      +'</div>';
  }).join('');
  report+='</div>';
  document.getElementById('box').innerHTML='<p>Invite Code doston ko bhejo:</p><div id="code">'+d.code+'</div><button onclick="newCode()">🔄 NAYA CODE</button>'+live+'<h3>📢 Sabko Message Bhejo, Awaaz Me Sunega</h3><input id="bmsg" placeholder="Jo bolna hai wo likho"><br><button onclick="broadcast()">🔊 SABKO SUNAO</button><h3>Game Type: '+cur+'</h3><button class="'+(d.mode=='pool'&&d.poolLimit==101?'on':'')+'" onclick="setMode(\\'pool\\',101)">101 POOL</button><button class="'+(d.mode=='pool'&&d.poolLimit==201?'on':'')+'" onclick="setMode(\\'pool\\',201)">201 POOL</button><button class="'+(d.mode=='points'?'on':'')+'" onclick="setMode(\\'points\\',101)">POINTS</button><br><button onclick="start()">▶ ROUND START</button><button onclick="resetAll()">🗑 SAB SAAF</button><h3>Khiladi aur Points ('+d.players.length+'/6)</h3>'+d.players.map(function(p,i){let score=d.mode=='pool'?('Score <b>'+p.poolScore+'/'+d.poolLimit+'</b>'+(p.elim?' BAHAR':'')):('🪙 <b>'+p.points+'</b> points');return '<div class="pl">'+p.name+' • '+score+'<br><input class="amt" id="amt'+i+'" value="100" inputmode="numeric"><button class="pm plus" onclick="adjust(\\''+p.name+'\\','+i+',1)">+</button><button class="pm minus" onclick="adjust(\\''+p.name+'\\','+i+',-1)">−</button><button onclick="kick(\\''+p.name+'\\')">Nikalo</button></div>';}).join('')+report;
}
setInterval(load,2000);
</script></body></html>`));
app.get('/state',(req,res)=>{let p=players.find(x=>x.name==req.query.name);res.json({players:players.map(x=>({name:x.name,count:x.hand.length,points:x.points,poolScore:x.poolScore||0,drop:x.drop,elim:!!x.elim})),hand:p?p.hand:[],myPoints:p?leftPoints(p.hand):0,turn:turn,wild:wild,top:pile[pile.length-1]||null,deck:deck.length,msg:msg,started:started,mode:mode,poolLimit:poolLimit,dealAt:dealAt,roundNo:roundNo,finalWinner:finalWinner,broadcastText:broadcastText,broadcastAt:broadcastAt,timeLeft:started?Math.max(0,Math.ceil((turnEnds-Date.now())/1000)):0});});
app.get('/adminstate',(req,res)=>{if(req.query.pin!=PIN)return res.json({error:1});res.json({code:inviteCode,mode:mode,poolLimit:poolLimit,started:started,turn:turn,wild:wild,top:pile[pile.length-1]||null,deck:deck.length,msg:msg,roundNo:roundNo,history:history,finalWinner:finalWinner,timeLeft:started?Math.max(0,Math.ceil((turnEnds-Date.now())/1000)):0,players:players.map(x=>({name:x.name,points:x.points,poolScore:x.poolScore||0,drop:x.drop,elim:!!x.elim,hand:x.hand,leftPoints:leftPoints(x.hand)}))});});
app.post('/autogroup',(req,res)=>{let p=players.find(x=>x.name==req.body.name);if(!p)return res.json({error:'Ye naam join hi nahi hai'});if(!p.hand.length)return res.json({error:'Abhi patte nahi mile'});let r=bestGrouping(p.hand);p.hand=r.hand;res.json(r);});
app.post('/broadcast',(req,res)=>{if(req.body.pin!=PIN)return res.send('PIN galat');let t=(req.body.text||'').trim().slice(0,140);if(!t)return res.send('Message likho');broadcastText=t;broadcastAt=Date.now();msg='Admin: '+t;res.send('Message sabko suna diya');});
app.post('/adjust',(req,res)=>{if(req.body.pin!=PIN)return res.send('PIN galat');let p=players.find(x=>x.name==req.body.name);if(!p)return res.send('Khiladi nahi mila');let d=parseInt(req.body.delta)||0;if(mode=='pool'){p.poolScore=Math.max(0,(p.poolScore||0)+d);p.elim=p.poolScore>=poolLimit;if(!p.elim&&!started)p.drop=false;if(p.elim){p.drop=true;p.hand=[];}msg='Admin ne '+p.name+' ka score '+(d>0?'+':'')+d+' kiya, ab '+p.poolScore+'/'+poolLimit;return res.send(msg);}p.points+=d;msg='Admin ne '+p.name+' ke points '+(d>0?'+':'')+d+' kiye, ab '+p.points;res.send(msg);});
app.post('/setmode',(req,res)=>{if(req.body.pin!=PIN)return res.send('PIN galat');mode=req.body.mode=='pool'?'pool':'points';poolLimit=req.body.poolLimit==201?201:101;started=false;autoPlay=false;clearTimeout(nextTimer);history=[];roundNo=0;finalWinner='';players.forEach(function(p){p.poolScore=0;p.elim=false;p.drop=false;p.hand=[];});msg=(mode=='pool'?poolLimit+' Pool Rummy':'Points Rummy')+' lag gaya, Admin Start karega';res.send(msg);});
app.post('/newcode',(req,res)=>{if(req.body.pin!=PIN)return res.send('PIN galat');inviteCode=''+Math.floor(1000+Math.random()*9000);res.send('Naya code: '+inviteCode);});
app.post('/reset',(req,res)=>{if(req.body.pin!=PIN)return res.send('PIN galat');players=[];deck=[];pile=[];wild=null;started=false;autoPlay=false;clearTimeout(nextTimer);history=[];roundNo=0;finalWinner='';inviteCode=''+Math.floor(1000+Math.random()*9000);msg='Invite code daal ke Join karo';res.send('Sab saaf, naya code: '+inviteCode);});
app.post('/kick',(req,res)=>{if(req.body.pin!=PIN)return res.send('PIN galat');players=players.filter(x=>x.name!=req.body.name);if(turn>=players.length)turn=0;res.send('Nikaal diya');});
app.post('/join',(req,res)=>{let n=(req.body.name||'').trim();let c=String(req.body.code||'').trim();if(!n)return res.send('Naam likho');if(c!=inviteCode)return res.send('Invite Code galat hai');if(players.find(x=>x.name==n))return res.send('Join ho gaya');if(players.length>=6)return res.send('6 dost pure ho gaye');players.push({name:n,hand:[],points:10000,poolScore:0,drop:false,elim:false,miss:0});msg=n+' jud gaya, Admin ke Start ka wait karo';res.send('Join ho gaya, 10000 points mile');});
app.post('/start',(req,res)=>{if(req.body.pin!=PIN)return res.send('PIN galat hai');if(alive().length<2)return res.send('Kam se kam 2 dost chahiye');autoPlay=true;finalWinner='';clearTimeout(nextTimer);if(startRound())return res.send('Round '+roundNo+' shuru, ab agle round apne aap chalenge');res.send('Round chalu nahi hua');});
app.post('/draw',(req,res)=>{let p=players[turn];if(!started||!p||p.name!=req.body.name)return res.send('Tumhari baari nahi');if(drawn)return res.send('Card utha liya hai, ek phenko');if(req.body.from=='pile'&&pile.length)p.hand.push(pile.pop());else p.hand.push(deck.pop());drawn=true;msg=p.name+' ne card uthaya';res.send('');});
app.post('/discard',(req,res)=>{let p=players[turn];if(!p||p.name!=req.body.name)return res.send('Tumhari baari nahi');if(!drawn)return res.send('Pehle card uthao');if(req.body.i<0)return res.send('Card chuno');pile.push(p.hand.splice(req.body.i,1)[0]);p.miss=0;next();msg=players[turn].name+' ki baari';res.send('');});
app.post('/sort',(req,res)=>{let p=players.find(x=>x.name==req.body.name);if(p)p.hand.sort((a,b)=>{if(a=='JOKER')return 1;if(b=='JOKER')return -1;let d=S.indexOf(a.slice(-1))-S.indexOf(b.slice(-1));return d||R.indexOf(a.slice(0,-1))-R.indexOf(b.slice(0,-1));});res.send('');});
app.post('/declare',(req,res)=>{
  let p=players[turn];
  if(!p||p.name!=req.body.name)return res.send('Tumhari baari nahi');
  if(!drawn)return res.send('Pehle card uthao');
  if(req.body.i<0||p.hand.length!=14)return res.send('Phenkne wala card chuno');
  let finish=p.hand.splice(req.body.i,1)[0];
  pile.push(finish);
  if(!validHand(p.hand)){
    addScore(p,80);
    let d={};d[p.name]=mode=='pool'?80:-80;
    msg=p.name+' ka GALAT Declare! '+(mode=='pool'?'+80':'-80');
    recordAndNext('Koi nahi',d,p.name+' ka galat Declare');
    return res.send(msg);
  }
  let deltas={};
  if(mode=='pool'){
    players.forEach(function(x){
      if(x!=p&&!x.drop&&!x.elim){let k=pts(x);deltas[x.name]=k;addScore(x,k);}
      else deltas[x.name]=0;
    });
    msg=p.name+' Round '+roundNo+' jeet gaya!';
    recordAndNext(p.name,deltas,'Declare');
    return res.send(msg);
  }
  let jeeta=0;
  players.forEach(function(x){
    if(x!=p&&!x.drop){let k=pts(x);x.points-=k;deltas[x.name]=-k;jeeta+=k;}
    else deltas[x.name]=0;
  });
  p.points+=jeeta;
  deltas[p.name]=jeeta;
  msg=p.name+' Round '+roundNo+' jeet gaya! +'+jeeta+' points';
  recordAndNext(p.name,deltas,'Declare');
  res.send(msg);
});
app.post('/drop',(req,res)=>{
  let p=players.find(x=>x.name==req.body.name);
  if(!p)return res.send('Ye naam join hi nahi hai');
  if(p.drop)return res.send(p.name+' pehle hi DROP ho chuka hai');
  let k=(players[turn]==p&&drawn)?40:20;
  addScore(p,k);p.drop=true;p.hand=[];
  msg=p.name+' ne Drop kiya, '+(mode=='pool'?('+'+k+' score'):('-'+k))+(p.elim?', Pool se bahar!':'');
  if(started){
    let left=players.filter(x=>!x.drop);
    if(left.length<=1){
      let d={};d[p.name]=mode=='pool'?k:-k;
      msg=msg+' '+left[0].name+' jeet gaya';
      recordAndNext(left[0].name,d,'Baaki sab Drop');
      return res.send(msg);
    }
    if(players[turn]==p)next();
  }
  res.send(msg);
});
app.listen(process.env.PORT||3000,function(){console.log('Cool Rummy Live')});
