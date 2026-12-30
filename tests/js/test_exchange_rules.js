const fs=require('fs');const s=require('./bundle')(process.argv[2]||'web/index.html');
const g=re=>{const m=s.match(re);if(!m)throw new Error('no '+re);return m[0]};
var S={scores:{},rows:{},cfg:{priceDiv:1000}};
eval([g(/let BAND_CTX[^\n]*\n/),g(/function bandOf[\s\S]*?\n\}\n/),g(/function limOf[\s\S]*?\n\}\n/),g(/function tickOf[^\n]*\n/),g(/function roundTick[^\n]*\n/),g(/const FIXED_HOL[^\n]*\n/),g(/function isHol[^\n]*\n/),g(/function addBD[^\n]*\n/),g(/function todayStr[^\n]*\n/),g(/function t2Info[\s\S]*?\n\}\n/),g(/function clampLim[^\n]*\n/)].join('\n')+`
const A=require('assert');
BAND_CTX='HOSE';A.equal(roundTick(9.987,'down'),9.98);A.equal(roundTick(25.07,'down'),25.05);A.equal(roundTick(60.09,'down'),60);
BAND_CTX='HNX';A.equal(roundTick(9.987,'down'),9.9);A.equal(roundTick(25.07,'up'),25.1);
S.rows.X={ref:20000,ceil:21400,floor:18600};A.equal(bandOf('X'),'HOSE');
S.rows.Y={ref:20000,ceil:22000,floor:18000};A.equal(bandOf('Y'),'HNX');
S.rows.Z={ref:20000,ceil:23000,floor:17000};A.equal(bandOf('Z'),'UPCOM');
A.deepEqual(clampLim('X',22),{price:21.4,hit:'ceil'});A.deepEqual(clampLim('X',18),{price:18.6,hit:'floor'});A.equal(clampLim('X',20).hit,null);A.equal(clampLim('none',20).hit,null);
// T+2: mua thứ Hai 2026-12-07 -> bán được từ thứ Tư 12-09; mua thứ Sáu 12-04 -> thứ Ba 12-08
A.equal(addBD('2026-12-07',2),'2026-12-09');A.equal(addBD('2026-12-04',2),'2026-12-08');
let t=t2Info({qty:1000,lots:[{d:'2026-12-01',q:600},{d:'2026-12-07',q:400}]},'2026-12-08');
A.equal(t.ok,600);A.equal(t.lock,400);A.equal(t.next,'2026-12-09');
t=t2Info({qty:1000,lots:[{d:'2026-12-07',q:400},{d:'2026-12-01',q:600}]},'2026-12-09');A.equal(t.lock,0);A.equal(t.ok,1000);
t=t2Info({qty:500,d:''},'2026-12-09');A.equal(t.ok,500);
S.cfg.priceDiv=1;S.rows.W={ref:20,ceil:21.4,floor:18.6};A.deepEqual(clampLim('W',22),{price:21.4,hit:'ceil'});A.deepEqual(clampLim('W',20.5),{price:20.5,hit:null});
S.cfg.holidays=['2026-12-08'];A.equal(addBD('2026-12-04',2),'2026-12-09');S.cfg.holidays=[];A.equal(addBD('2026-04-29',2),'2026-05-05');
console.log('T8 OK');`);
