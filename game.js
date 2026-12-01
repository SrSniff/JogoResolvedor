/* =========================================================
   O RESOLVEDOR — beat-'em-up de escritório (estilo Double Dragon)
   Setas: mover | Q: soco | Z: chute | A: defesa | Enter: começar
   ========================================================= */
(() => {
"use strict";

const W = 960, H = 540;
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');

// ---------------- Utilidades ----------------
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
const rnd   = (a,b)=>a+Math.random()*(b-a);
const now   = ()=>performance.now()/1000;

// ---------------- Assets ----------------
const IMG = {};
function loadImg(key, src){
  const im = new Image();
  im.onload = ()=>{ IMG[key]=im; };
  im.onerror = ()=>{ IMG[key]=null; console.warn('Falha ao carregar', src); };
  im.src = src;
}
loadImg('heroi','assets/heroi.png');
loadImg('inimigo1','assets/inimigo1.png');
loadImg('inimigo2','assets/inimigo2.png');

// ---------------- Áudio (bipes sintetizados) ----------------
let AC=null;
function beep(freq,dur,type='square',vol=.15,slide=0){
  try{
    if(!AC) AC=new (window.AudioContext||window.webkitAudioContext)();
    const o=AC.createOscillator(), g=AC.createGain();
    o.type=type; o.frequency.value=freq;
    if(slide) o.frequency.exponentialRampToValueAtTime(Math.max(30,freq+slide),AC.currentTime+dur);
    g.gain.setValueAtTime(vol,AC.currentTime);
    g.gain.exponentialRampToValueAtTime(.001,AC.currentTime+dur);
    o.connect(g); g.connect(AC.destination);
    o.start(); o.stop(AC.currentTime+dur);
  }catch(e){}
}
const SFX={
  soco:()=>beep(220,.08,'square',.12,-120),
  chute:()=>beep(140,.12,'sawtooth',.14,-60),
  hit:()=>beep(90,.15,'square',.2,-40),
  dano:()=>beep(70,.25,'sawtooth',.2,-30),
  pegar:()=>{beep(660,.09,'sine',.15);setTimeout(()=>beep(990,.12,'sine',.15),80);},
  derota:()=>{beep(300,.2,'sawtooth',.15,-200);setTimeout(()=>beep(180,.4,'sawtooth',.15,-120),180);},
  vitoria:()=>{[523,659,784,1047].forEach((f,i)=>setTimeout(()=>beep(f,.18,'square',.12),i*140));},
  bloqueio:()=>beep(400,.06,'triangle',.15),
};

// ---------------- Entrada ----------------
const keys={};
addEventListener('keydown',e=>{
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()]=true;
  if(state==='title' && (e.key==='Enter'||e.key===' ')) startGame();
  if((state==='win'||state==='lose') && e.key==='Enter') startGame();
});
addEventListener('keyup',e=>{ keys[e.key.toLowerCase()]=false; });
// controles touch
document.querySelectorAll('.tbtn').forEach(b=>{
  const k=b.dataset.k;
  const on=e=>{e.preventDefault();keys[k]=true; if(state!=='play') startGame();};
  const off=e=>{e.preventDefault();keys[k]=false;};
  b.addEventListener('touchstart',on); b.addEventListener('touchend',off);
  b.addEventListener('mousedown',on); b.addEventListener('mouseup',off);
});
const K=k=>!!keys[k];

// ---------------- Constantes do mundo ----------------
const DEPTH_TOP = 300, DEPTH_BOT = 512;   // faixa de "piso" (perspectiva 2.5D)
const SPEED = 190, ZSPEED = 120;
const FIGHTERS = [];                        // todos os personagens vivos
let camX = 0;

function depthScale(z){ return 0.78 + 0.34*((z-DEPTH_TOP)/(DEPTH_BOT-DEPTH_TOP)); }

// ---------------- Classes ----------------
class Fighter{
  constructor(o){
    Object.assign(this,{
      x:o.x, z:o.z, hp:o.hp, maxhp:o.hp, dir:o.dir||1,
      w:o.w||46, h:o.h||110, speed:o.speed||SPEED,
      isPlayer:!!o.isPlayer, name:o.name||'',
      state:'idle', t:0, atkT:0, atkType:null, hitDone:false,
      hurtT:0, deadT:0, flash:0, bob:rnd(0,6.28), invuln:0,
      punchDmg:o.punchDmg||8, kickDmg:o.kickDmg||13, reach:o.reach||64,
      ai:o.ai||null, cooldown:rnd(.5,1.5), aggro:o.aggro!==false,
      boss:!!o.boss, imgKey:o.imgKey, scaleMul:o.scaleMul||1,
    });
    this.alive=true;
  }
  get px(){ return this.x; }              // posição no chão (x,z)
  get py(){ return this.z - this.h*depthScale(this.z)*this.scaleMul; } // topo do desenho
  get drawH(){ return this.h*depthScale(this.z)*this.scaleMul; }
  get drawW(){ const im=IMG[this.imgKey]; return im? this.drawH*im.width/im.height : this.drawH*.8; }

  update(dt){
    this.t+=dt;
    if(this.invuln>0) this.invuln-=dt;
    if(this.flash>0) this.flash-=dt;
    if(!this.alive){ this.deadT+=dt; return; }
    if(this.hurtT>0){ this.hurtT-=dt; if(this.hurtT<=0) this.state='idle'; return; }

    if(this.isPlayer) this.playerCtl(dt);
    else this.enemyAI(dt);

    // avanço do golpe
    if(this.state==='punch'||this.state==='kick'){
      this.atkT+=dt;
      const dur=this.state==='punch'?.3:.42;
      const hitAt=this.state==='punch'?.12:.18;
      if(!this.hitDone && this.atkT>=hitAt){ this.hitDone=true; this.doHit(); }
      if(this.atkT>=dur){ this.state='idle'; }
    }
  }

  playerCtl(dt){
    let vx=0, vz=0;
    const blocking = K('a') && this.state!=='punch' && this.state!=='kick';
    if(blocking){ this.state='block'; }
    else if(this.state==='block') this.state='idle';

    if(this.state!=='block' && this.state!=='punch' && this.state!=='kick'){
      if(K('arrowleft')){vx=-1;this.dir=-1;}
      if(K('arrowright')){vx=1;this.dir=1;}
      if(K('arrowup'))vz=-1;
      if(K('arrowdown'))vz=1;
    }
    const sp = this.state==='block'? .35 : 1;
    this.x += vx*this.speed*dt*sp;
    this.z += vz*ZSPEED*dt*sp;
    this.x = clamp(this.x, 40, levelWidth-40);
    this.z = clamp(this.z, DEPTH_TOP, DEPTH_BOT);

    if(this.state!=='block'){
      if(K('q')) this.attack('punch');
      else if(K('z')) this.attack('kick');
    }
  }

  attack(type){
    if(this.state==='punch'||this.state==='kick'||this.hurtT>0) return;
    this.state=type; this.atkT=0; this.hitDone=false;
    type==='punch'?SFX.soco():SFX.chute();
  }

  doHit(){
    const dmg = this.state==='punch'? this.punchDmg : this.kickDmg;
    const range = this.reach*depthScale(this.z);
    const hx = this.x + this.dir*range*0.6;
    for(const f of FIGHTERS){
      if(f===this || !f.alive) continue;
      if(f.isPlayer===this.isPlayer) continue;
      const dx=Math.abs(f.x-this.x)-Math.abs(this.dir)*range*0.3;
      const dz=Math.abs(f.z-this.z);
      if(dx<range && dz<34 && Math.sign(f.x-this.x||this.dir)===this.dir){
        f.takeDamage(dmg*(this.state==='kick'?1:1), this);
      }
    }
  }

  takeDamage(dmg, from){
    if(!this.alive) return;
    if(this.isPlayer && this.invuln>0) return;   // jogador não leva dano em sequência
    const blocked = this.state==='block';
    const eff = blocked? Math.ceil(dmg*0.15) : dmg;
    this.hp -= eff;
    this.flash=.18;
    if(blocked){ SFX.bloqueio(); spawnSpark(this.x+from.dir*30, this.py+this.drawH*.4,'#7ecbff'); }
    else{
      SFX.hit();
      this.invuln=.6;                       // breve invulnerabilidade pós-dano
      this.state='hurt'; this.hurtT=.35;
      this.x += from.dir*18;
      spawnSpark(this.x, this.py+this.drawH*.35,'#ffd257');
      shake(from.boss?6:3);
    }
    if(this.hp<=0){
      this.hp=0; this.alive=false; this.deadT=0;
      if(this.isPlayer){ SFX.dano(); setState('lose'); }
      else{ SFX.derota();
        if(this.boss){ setState('win'); SFX.vitoria(); } }
    }
  }

  enemyAI(dt){
    if(this.state==='punch'||this.state==='kick') return;
    this.cooldown-=dt;
    const p=player;
    const dx=p.x-this.x, dz=p.z-this.z;
    const dist=Math.hypot(dx,dz*1.6);
    if(this.boss && p.x < levelWidth-720){   // chefe guarda a sala da presidência
      this.dir=-1; return;
    }
    if(!this.aggro || dist>520){ // patrulha
      this.x += this.patrolDir*this.speed*.35*dt;
      if(this.x<this.homeX-140)this.patrolDir=1;
      if(this.x>this.homeX+140)this.patrolDir=-1;
      this.dir = this.patrolDir;
      return;
    }
    this.dir = dx>=0?1:-1;
    const wantRange = this.reach*0.8;
    if(Math.abs(dx)>wantRange){
      this.x += Math.sign(dx)*this.speed*dt*(this.boss?.9:.8);
    }
    if(Math.abs(dz)>16){
      this.z += Math.sign(dz)*ZSPEED*this.speed/SPEED*dt*.9;
    }
    this.x=clamp(this.x,40,levelWidth-40);
    this.z=clamp(this.z,DEPTH_TOP,DEPTH_BOT);
    if(dist<wantRange+14 && Math.abs(dz)<30 && this.cooldown<=0){
      this.cooldown = this.boss? rnd(.7,1.3) : rnd(1.1,2.2);
      this.attack(Math.random()< (this.boss?.5:.6)?'punch':'kick');
    }
  }
}

// ---------------- Blueprint (coletável) ----------------
class Blueprint{
  constructor(x,z){ this.x=x; this.z=z; this.t=0; this.taken=false; }
  update(dt){
    this.t+=dt;
    const p=player;
    if(!this.taken && Math.abs(p.x-this.x)<40 && Math.abs(p.z-this.z)<30){
      this.taken=true; collected++; SFX.pegar();
      spawnSpark(this.x,this.z-60,'#6fd3ff');
      if(collected===totalBP) announce('ÚLTIMO PROJETO! DERROTE O CHEFE!',2);
    }
  }
  draw(cx,cy){
    if(this.taken) return;
    const s=depthScale(this.z), fy=cy-26*s, bob=Math.sin(this.t*3)*6;
    ctx.save();
    ctx.translate(cx,fy+bob);
    ctx.rotate(Math.sin(this.t*2)*.08);
    // sombra
    ctx.fillStyle='rgba(0,0,0,.3)';
    ctx.beginPath(); ctx.ellipse(0,26-bob*0.5,26*s,7*s,0,0,7); ctx.fill();
    // rolo azul
    const w=46*s,h=34*s;
    ctx.fillStyle='#0d3b66'; ctx.fillRect(-w/2-3,-h/2-3,w+6,h+6);
    ctx.fillStyle='#1b6ca8'; ctx.fillRect(-w/2,-h/2,w,h);
    ctx.strokeStyle='rgba(255,255,255,.85)'; ctx.lineWidth=1.4*s;
    ctx.beginPath();
    ctx.moveTo(-w/2+6,-h/2+8); ctx.lineTo(w/2-6,-h/2+8);
    ctx.moveTo(-w/2+6,-h/2+15); ctx.lineTo(4,-h/2+15); ctx.lineTo(4,0); ctx.lineTo(-10,0); ctx.lineTo(-10,-h/2+15);
    ctx.moveTo(-w/2+6,6); ctx.lineTo(w/2-14,6); ctx.lineTo(w/2-14,h/2-6); ctx.lineTo(w/2-6,h/2-6);
    ctx.stroke();
    ctx.restore();
  }
}

// ---------------- Partículas / efeitos ----------------
const sparks=[], floats=[];
function spawnSpark(x,y,color){
  for(let i=0;i<10;i++)sparks.push({x,y,vx:rnd(-120,120),vy:rnd(-160,-20),life:rnd(.25,.5),color});
}
function floatText(x,y,txt,color){ floats.push({x,y,txt,color,life:.9}); }
let shakeT=0, shakeMag=0;
function shake(m){ shakeMag=Math.max(shakeMag,m); shakeT=.25; }

// ---------------- Níveis ----------------
let levelIdx=0, levelWidth=2600, levelBG=null, blueprints=[];
let collected=0, totalBP=0;
const LEVEL_NAMES=['1º ANDAR — OPEN SPACE','2º ANDAR — SALAS DE REUNIÃO','COBERTURA — C-LEVEL'];

function buildOffice(idx){
  const lw=[2600,3000,2200][idx];
  levelWidth=lw;
  const c=document.createElement('canvas'); c.width=lw; c.height=H;
  const g=c.getContext('2d');

  // parede
  const wallG=g.createLinearGradient(0,0,0,DEPTH_TOP);
  const palettes=[['#dfe6ee','#c3ccd8'],['#e8e2d6','#cfc4ae'],['#cdd7e8','#a9b8d4']];
  const pal=palettes[idx];
  wallG.addColorStop(0,pal[0]); wallG.addColorStop(1,pal[1]);
  g.fillStyle=wallG; g.fillRect(0,0,lw,DEPTH_TOP+20);

  // janelas / quadros
  for(let x=80;x<lw-100;x+=420){
    g.fillStyle='#8fb8d8'; g.fillRect(x,60,220,150);
    g.strokeStyle='#5a6b7d'; g.lineWidth=6; g.strokeRect(x,60,220,150);
    g.beginPath(); g.moveTo(x+110,60); g.lineTo(x+110,210);
    g.moveTo(x,135); g.lineTo(x+220,135); g.stroke();
    // vista cidade
    g.fillStyle='rgba(90,120,150,.5)';
    for(let b=0;b<5;b++) g.fillRect(x+8+b*42,120+((b*37)%40),34,90);
  }
  // faixas da empresa
  g.fillStyle=['#2a6f97','#7a5230','#3d405b'][idx];
  g.fillRect(0,DEPTH_TOP-8,lw,10);

  // piso
  const floorG=g.createLinearGradient(0,DEPTH_TOP,0,H);
  floorG.addColorStop(0,'#9aa3ad'); floorG.addColorStop(1,'#6f7883');
  g.fillStyle=floorG; g.fillRect(0,DEPTH_TOP+2,lw,H-DEPTH_TOP);
  g.strokeStyle='rgba(255,255,255,.12)'; g.lineWidth=2;
  for(let x=0;x<lw;x+=160){ g.beginPath(); g.moveTo(x,H); g.lineTo(x+80,DEPTH_TOP); g.stroke(); }
  for(let y=DEPTH_TOP+30;y<H;y+=42){ g.beginPath(); g.moveTo(0,y); g.lineTo(lw,y); g.stroke(); }

  // ---- móveis ----
  function desk(x,z){
    const s=depthScale(z);
    g.save(); g.translate(x,z);
    g.fillStyle='rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(0,4,90*s,14*s,0,0,7); g.fill();
    g.fillStyle='#7d5a3c'; g.fillRect(-85*s,-58*s,170*s,16*s);      // tampo
    g.fillStyle='#5e452e'; g.fillRect(-80*s,-42*s,160*s,44*s);      // corpo
    g.fillStyle='#3a3f45'; g.fillRect(-60*s,-92*s,44*s,30*s);       // monitor
    g.fillStyle='#7fd4ff'; g.fillRect(-57*s,-89*s,38*s,24*s);
    g.fillStyle='#c8ccd2'; g.fillRect(10*s,-76*s,40*s,14*s);        // teclado/papel
    g.restore();
  }
  function plant(x,z){
    const s=depthScale(z);
    g.save(); g.translate(x,z);
    g.fillStyle='#a4552f'; g.fillRect(-14*s,-30*s,28*s,30*s);
    g.fillStyle='#2e7d32';
    for(let i=0;i<5;i++){ g.beginPath(); g.ellipse(Math.cos(i*1.3)*16*s,-40*s-Math.sin(i)*14*s,14*s,7*s,i*1.3-1,0,7); g.fill(); }
    g.restore();
  }
  function cabinet(x,z){
    const s=depthScale(z);
    g.save(); g.translate(x,z);
    g.fillStyle='rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(0,3,40*s,9*s,0,0,7); g.fill();
    g.fillStyle='#8d99a6'; g.fillRect(-36*s,-120*s,72*s,120*s);
    g.strokeStyle='#5f6a75'; g.lineWidth=2;
    for(let i=1;i<4;i++){ g.beginPath(); g.moveTo(-36*s,-120*s+i*30*s); g.lineTo(36*s,-120*s+i*30*s); g.stroke(); }
    g.fillStyle='#39434d'; g.fillRect(-6*s,-112*s,12*s,6*s);
    g.restore();
  }
  function copier(x,z){
    const s=depthScale(z);
    g.save(); g.translate(x,z);
    g.fillStyle='rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(0,4,60*s,11*s,0,0,7); g.fill();
    g.fillStyle='#b9c1c9'; g.fillRect(-55*s,-70*s,110*s,70*s);
    g.fillStyle='#79828b'; g.fillRect(-55*s,-84*s,110*s,16*s);
    g.fillStyle='#2ecc71'; g.fillRect(30*s,-60*s,10*s,6*s);
    g.restore();
  }

  // layout por fase
  const desksZ=[340,400,470];
  for(let x=200;x<lw-150;x+=330){
    desk(x,desksZ[(x/330|0)%3]);
    if(idx===1) cabinet(x+150,330);
  }
  for(let x=380;x<lw-100;x+=560) plant(x,DEPTH_BOT-6);
  copier(lw*.45,335);
  if(idx===2){ // sala do chefe: mesa grande ao fundo
    g.fillStyle='#4a3623'; g.fillRect(lw-520,300,380,26);
    g.fillStyle='#3a2a1b'; g.fillRect(lw-510,326,360,60);
  }
  levelBG=c;
}

function spawnLevel(idx){
  FIGHTERS.length=0; blueprints=[];
  buildOffice(idx);
  player=new Fighter({x:90,z:430,hp:playerMaxHP,isPlayer:true,imgKey:'heroi',
                      speed:SPEED,h:118,reach:66,punchDmg:9,kickDmg:14});
  playerMaxHP=player.maxhp;
  FIGHTERS.push(player);

  const cfg=[
    // fase 0
    {bp:[[520,470],[1150,330],[1900,500]],
     en:[['inimigo1',620,380],['inimigo2',1250,450],['inimigo1',1950,360]]},
    // fase 1
    {bp:[[480,340],[1050,490],[1750,360],[2450,470]],
     en:[['inimigo2',560,430],['inimigo1',1100,360],['inimigo2',1600,470],['inimigo1',2200,380],['inimigo2',2600,450]]},
    // fase 2 (chefe)
    {bp:[[380,470],[900,350]],
     en:[['inimigo1',700,430],['inimigo2',1150,400],['inimigo2',1450,470]]},
  ][idx];

  cfg.bp.forEach(([x,z])=>blueprints.push(new Blueprint(x,z)));
  totalBP+=cfg.bp.length;
  cfg.en.forEach(([k,x,z])=>spawnEnemy(k,x,z));

  // CHEFE final na última fase
  if(idx===2){
    const boss=new Fighter({x:levelWidth-320,z:400,hp:150,imgKey:'inimigo1',dir:-1,
      h:118, scaleMul:1.45, speed:150, reach:88, punchDmg:12, kickDmg:18,
      name:'DR. PLANIGRAMA', boss:true});
    boss.homeX=boss.x; boss.patrolDir=-1;
    FIGHTERS.push(boss);
  }
}

function spawnEnemy(kind,x,z){
  const stats = kind==='inimigo1'
    ? {hp:40, punchDmg:6, kickDmg:9,  speed:130, reach:60}
    : {hp:55, punchDmg:8, kickDmg:12, speed:150, reach:64};
  const e=new Fighter(Object.assign({x,z,imgKey:kind,h:112},stats));
  e.homeX=x; e.patrolDir=Math.random()<.5?-1:1;
  FIGHTERS.push(e);
}

// ---------------- HUD helpers ----------------
function heart(x,y,on){
  ctx.font='20px serif'; ctx.textAlign='left';
  ctx.globalAlpha = on?1:.25;
  ctx.fillText('❤',x,y);
  ctx.globalAlpha=1;
}

// ---------------- Estado global ----------------
let state='loading', player=null, playerMaxHP=100;
let collectedTotal=0, announceTxt='', announceT=0, timeStart=0, elapsed=0;
function setState(s){ state=s; }
function announce(t,d){ announceTxt=t; announceT=d||2; }

function startGame(){
  levelIdx=0; collected=0; totalBP=0; collectedTotal=0;
  playerMaxHP=100;
  startLevel();
}
function startLevel(){
  collected=0; totalBP=0;
  spawnLevel(levelIdx);
  camX=0; timeStart=now();
  setState('play');
  announce(LEVEL_NAMES[levelIdx],2.4);
}

// ---------------- Desenho ----------------
function drawFighter(f){
  const s=depthScale(f.z)*f.scaleMul;
  const dh=f.drawH, dw=f.drawW;
  const cx=f.x-camX, baseY=f.z;
  const bob = (f.state==='idle'||f.state==='walk')? Math.sin((f.t+f.bob)*6)*2.5 : 0;
  const topY = baseY-dh+bob;

  // sombra
  ctx.fillStyle='rgba(0,0,0,.3)';
  ctx.beginPath(); ctx.ellipse(cx,baseY,dw*.36,dw*.1,0,0,7); ctx.fill();

  // morto -> cai para trás
  ctx.save();
  if(!f.alive){
    ctx.translate(cx,baseY);
    ctx.rotate(f.dir*Math.min(f.deadT*3,1.5));
    ctx.translate(-cx,-baseY);
    ctx.globalAlpha=Math.max(.25,1-f.deadT*.15);
  }
  // pisca ao levar dano / coroa do chefe
  if(f.boss&&f.alive){
    ctx.shadowColor='rgba(255,60,60,.55)'; ctx.shadowBlur=18;
  }
  const im=IMG[f.imgKey];
  if(im){
    // offset horizontal do golpe (braço estendido simulado)
    let ox=0, oy=0, stretch=1;
    if(f.state==='punch'&&f.atkT<.3){ ox=f.dir*(18+22*Math.sin(f.atkT/.3*3.14))*s; stretch=1+.12*Math.sin(f.atkT/.3*3.14);}
    if(f.state==='kick'&&f.atkT<.42){ ox=f.dir*(24+26*Math.sin(f.atkT/.42*3.14))*s; oy=-6*s; stretch=1+.1*Math.sin(f.atkT/.42*3.14);}
    if(f.state==='block'){ oy=4*s; }
    if(f.state==='hurt'){ ox=-f.dir*10*s; }
    ctx.save();
    ctx.translate(cx+ox,topY+oy);
    if(f.dir<0) ctx.scale(-1,1);         // espelha quando olha para a esquerda
    ctx.drawImage(im, -dw*stretch/2, 0, dw*stretch, dh);
    ctx.restore();
  }else{
    ctx.fillStyle=f.isPlayer?'#2a9d8f':'#c0392b';
    ctx.fillRect(cx-dw/2,topY,dw,dh);
  }
  // flash branco de dano
  if(f.flash>0){
    ctx.globalCompositeOperation='source-atop';
    ctx.fillStyle=`rgba(255,255,255,${f.flash*3})`;
    ctx.fillRect(cx-dw/2,topY,dw,dh);
    ctx.globalCompositeOperation='source-over';
  }
  ctx.restore();

  // barra de vida inimigo
  if(!f.isPlayer&&f.alive){
    const bw=46*s, bx=cx-bw/2, by=topY-12;
    ctx.fillStyle='rgba(0,0,0,.5)'; ctx.fillRect(bx-1,by-1,bw+2,6);
    ctx.fillStyle=f.boss?'#ff5252':'#ffb703';
    ctx.fillRect(bx,by,bw*f.hp/f.maxhp,4);
    if(f.boss){ ctx.fillStyle='#fff'; ctx.font='bold 11px sans-serif'; ctx.textAlign='center';
      ctx.fillText(f.name,cx,by-4);}
  }
  // escudo da defesa
  if(f.state==='block'){
    ctx.strokeStyle='rgba(120,200,255,.8)'; ctx.lineWidth=3;
    ctx.beginPath(); ctx.arc(cx+ f.dir*dw*.2, topY+dh*.5, dw*.55, -1.2, 1.2); ctx.stroke();
  }
}

function drawHUD(){
  // painel superior
  ctx.fillStyle='rgba(10,14,22,.72)'; ctx.fillRect(0,0,W,52);
  ctx.fillStyle='#fff'; ctx.font='bold 18px "Segoe UI",sans-serif'; ctx.textAlign='left';
  ctx.fillText('O RESOLVEDOR',14,22);
  ctx.font='12px sans-serif'; ctx.fillStyle='#9fb3c8';
  ctx.fillText(LEVEL_NAMES[levelIdx],14,40);

  // vidas do herói
  const hearts=Math.max(0,Math.ceil(player.hp/playerMaxHP*5));
  for(let i=0;i<5;i++) heart(170+i*24,26,i<hearts);

  // projetos
  ctx.textAlign='center';
  ctx.fillStyle='#6fd3ff'; ctx.font='bold 16px sans-serif';
  ctx.fillText(`PROJETOS ${collected}/${totalBP}`,W/2,32);

  // tempo
  ctx.textAlign='right'; ctx.fillStyle='#cbd6e2'; ctx.font='14px monospace';
  const m=(elapsed/60)|0, sec=(elapsed%60)|0;
  ctx.fillText(`${m}:${String(sec).padStart(2,'0')}`,W-16,30);

  // aviso central
  if(announceT>0){
    ctx.textAlign='center';
    ctx.font='bold 34px "Segoe UI",sans-serif';
    ctx.fillStyle=`rgba(255,215,90,${clamp(announceT,0,1)})`;
    ctx.strokeStyle=`rgba(0,0,0,${clamp(announceT,0,1)*.7})`; ctx.lineWidth=5;
    ctx.strokeText(announceTxt,W/2,H/2-60); ctx.fillText(announceTxt,W/2,H/2-60);
  }
}

function drawTitle(){
  try{ ctx.drawImage(levelBG||officeFallback(),0,0,W,H); }catch(e){}
  ctx.fillStyle='rgba(8,12,20,.78)'; ctx.fillRect(0,0,W,H);
  ctx.textAlign='center';
  ctx.fillStyle='#6fd3ff'; ctx.font='bold 64px "Segoe UI",sans-serif';
  ctx.strokeStyle='#0d3b66'; ctx.lineWidth=8;
  ctx.strokeText('O RESOLVEDOR',W/2,150); ctx.fillText('O RESOLVEDOR',W/2,150);
  ctx.fillStyle='#e8eef5'; ctx.font='20px sans-serif';
  ctx.fillText('Um beat-’em-up de escritório',W/2,190);

  // herói no centro
  const im=IMG['heroi'];
  if(im){ const h=240,w=h*im.width/im.height;
    ctx.drawImage(im,W/2-w-90,230,w,h); }
  const i2=IMG['inimigo2'];
  if(i2){ const h=210,w=h*i2.width/i2.height;
    ctx.drawImage(i2,W/2+90,260,w,h); }

  ctx.fillStyle='#cbd6e2'; ctx.font='17px sans-serif'; ctx.textAlign='center';
  const lines=[
    '← ↑ ↓ →  mover',
    'Q  soco      Z  chute      A  defesa',
    'Colete todos os PROJETOS-BLUEPRINT e enfrente o chefe executivo!',
  ];
  lines.forEach((l,i)=>ctx.fillText(l,W/2,330+i*28));
  ctx.fillStyle=`rgba(255,215,90,${.6+.4*Math.sin(now()*4)})`;
  ctx.font='bold 26px sans-serif';
  ctx.fillText('PRESSIONE ENTER PARA COMEÇAR',W/2,470);
}
function officeFallback(){
  const c=document.createElement('canvas'); c.width=W;c.height=H;
  const g=c.getContext('2d'); g.fillStyle='#33465c'; g.fillRect(0,0,W,H); return c;
}
function drawEnd(win){
  ctx.fillStyle='rgba(8,12,20,.82)'; ctx.fillRect(0,0,W,H);
  ctx.textAlign='center';
  ctx.font='bold 56px sans-serif';
  ctx.fillStyle=win?'#7CFC9B':'#ff6b6b';
  ctx.fillText(win?'VOCÊ RESOLVEU!':'GAME OVER',W/2,200);
  ctx.fillStyle='#e8eef5'; ctx.font='22px sans-serif';
  ctx.fillText(`Projetos coletados: ${collectedTotal}   •   Tempo: ${(elapsed/60)|0}m ${(elapsed%60)|0}s`,W/2,260);
  ctx.fillStyle='#9fb3c8'; ctx.font='16px sans-serif';
  ctx.fillText(win?'Os prazos foram salvos. A empresa agradece.':'Os executivos engavetaram tudo...',W/2,300);
  ctx.fillStyle=`rgba(255,215,90,${.6+.4*Math.sin(now()*4)})`;
  ctx.font='bold 24px sans-serif';
  ctx.fillText('ENTER para jogar novamente',W/2,380);
}

// ---------------- Loop ----------------
let last=now();
function frame(){
  const t=now(); let dt=Math.min(.05,t-last); last=t;

  if(state==='loading'){
    if(IMG['heroi']&&IMG['inimigo1']&&IMG['inimigo2']){
      buildOffice(0);
      setState('title');
    }else{
      ctx.fillStyle='#111'; ctx.fillRect(0,0,W,H);
      ctx.fillStyle='#6fd3ff'; ctx.font='24px sans-serif'; ctx.textAlign='center';
      ctx.fillText('Carregando assets...',W/2,H/2);
    }
    requestAnimationFrame(frame); return;
  }

  if(state==='play'){
    elapsed=now()-timeStart;
    if(announceT>0)announceT-=dt;
    player.update(dt);
    FIGHTERS.forEach(f=>{if(f!==player)f.update(dt);});
    blueprints.forEach(b=>b.update(dt));
    sparks.forEach(p=>{p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=400*dt;});
    for(let i=sparks.length-1;i>=0;i--)if(sparks[i].life<=0)sparks.splice(i,1);
    for(let i=floats.length-1;i>=0;i--){floats[i].life-=dt;floats[i].y-=40*dt;if(floats[i].life<=0)floats.splice(i,1);}
    // câmera
    const target=clamp(player.x-W/2,0,levelWidth-W);
    camX+=(target-camX)*Math.min(1,dt*6);
    // transição de fase
    const allBPs=blueprints.every(b=>b.taken);
    const allEnemies=FIGHTERS.filter(f=>!f.isPlayer&&!f.alive).length === FIGHTERS.filter(f=>!f.isPlayer).length;
    if(allBPs && allEnemies && player.alive){
      collectedTotal+=collected;
      if(levelIdx<2){ levelIdx++; playerMaxHP=Math.min(120,playerMaxHP+10); startLevel(); }
    }
  }

  // -------- render --------
  ctx.clearRect(0,0,W,H);
  if(state==='title'){ drawTitle(); requestAnimationFrame(frame); return; }

  ctx.save();
  if(shakeT>0){shakeT-=dt; ctx.translate(rnd(-shakeMag,shakeMag),rnd(-shakeMag,shakeMag)); if(shakeT<=0)shakeMag=0;}
  if(levelBG){
    const sx=clamp(camX,0,Math.max(0,levelBG.width-W));
    ctx.drawImage(levelBG,sx,0,W,H,0,0,W,H);
  }

  blueprints.forEach(b=>b.draw(b.x-camX,b.z));

  // ordena por profundidade
  const order=[...FIGHTERS].sort((a,b)=>a.z-b.z);
  order.forEach(drawFighter);

  sparks.forEach(p=>{ ctx.globalAlpha=clamp(p.life*3,0,1);
    ctx.fillStyle=p.color; ctx.fillRect(p.x-camX-2,p.y-2,4,4); });
  ctx.globalAlpha=1;
  floats.forEach(f=>{ ctx.globalAlpha=clamp(f.life,0,1); ctx.fillStyle=f.color;
    ctx.font='bold 16px sans-serif'; ctx.textAlign='center';
    ctx.fillText(f.txt,f.x-camX,f.y); });
  ctx.globalAlpha=1;
  ctx.restore();

  drawHUD();
  if(state==='win'){ elapsed=now()-timeStart; drawEnd(true); }
  if(state==='lose'){ drawEnd(false); }

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

})();
