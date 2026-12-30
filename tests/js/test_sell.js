const fs=require('fs');const s=require('./bundle')(process.argv[2]||'web/index.html');
const g=re=>{const m=s.match(re);if(!m)throw new Error('no '+re);return m[0]};
const S={cfg:{}};eval([g(/const r2 = [^\n]*\n/),g(/function lotsFix[^\n]*\n/),g(/function sellCalc[\s\S]*?\n\}\n/),g(/const FIXED_HOL[^\n]*\n/),g(/function isHol[^\n]*\n/),g(/function addBD[^\n]*\n/),g(/function cashInit[\s\S]*?\n\}\n/),g(/function cashNc[\s\S]*?\n\}\n/),g(/function assetNow[\s\S]*?\n\}\n/),g(/function cashOf[\s\S]*?\n\}\n/)].join('\n')+`
const A=require('assert');
const p={cost:20.5,qty:1000,lots:[{d:'2026-12-01',q:600,p:20},{d:'2026-12-03',q:400,p:21.25}]};
const L=lotsFix(p);A.equal(L.cost,20.5);
let c=sellCalc(p,700,22,0.0015,0.001);
A.equal(c.avg,20.5);A.equal(c.remain,300);
A.equal(c.gross,Math.round(700*(22-20.5)*1000));
A.equal(c.fee,Math.round(700*22*1000*0.0025));
A.equal(c.net,c.gross-c.fee);
// bán lô cũ trước, phần còn lại giữ giá vốn bình quân
A.deepEqual(c.rest.map(l=>[l.d,l.q]),[['2026-12-03',300]]);
A.ok(c.rest.every(l=>l.p===20.5));
A.equal(lotsFix({lots:c.rest}).cost,20.5);
A.ok(Math.abs(c.adjCost-(20.5-c.net/(300*1000)))<1e-9);
// bán hết
c=sellCalc(p,1000,19,0.0015,0.001);A.equal(c.remain,0);A.equal(c.adjCost,null);A.ok(c.net<0);
// không hợp lệ
A.equal(sellCalc(p,1001,20,0,0),null);A.equal(sellCalc(p,0,20,0,0),null);A.equal(sellCalc(p,10,0,0,0),null);
// không có lô: dùng cost/qty
c=sellCalc({cost:18,qty:500,d:'2026-12-02'},200,19,0,0);A.equal(c.remain,300);A.equal(c.rest[0].p,18);
// lãi chốt cộng dồn
const c2=sellCalc({cost:18,qty:500,rz:100000},100,19,0,0);A.equal(c2.rz,100000+c2.net);
// bán chưa hết lô cũ: lô sau không được giữ giá riêng, giá vốn phải y nguyên
c=sellCalc(p,300,22,0.0015,0.001);A.equal(lotsFix({lots:c.rest}).cost,20.5);A.equal(lotsFix({lots:c.rest}).qty,700);
// tiền mặt: 100tr, giữ 1000@20.5; bán 300 giá 22
c=sellCalc(p,300,22,0.0015,0.001);
const k0=cashOf(1e8,0,0,[],20.5e6,22e6,'2026-12-24');A.equal(k0.cash,79.5e6);A.equal(k0.total,101.5e6);
const amt=300*22*1000-c.fee,k1=cashOf(1e8,0,c.net,[{d:'2026-12-24',amt}],700*20.5*1000,700*22*1000,'2026-12-24');
A.equal(k1.cash,79.5e6+amt);A.equal(k1.total,101.5e6-c.fee);A.equal(k1.pend,amt);A.equal(k1.next,'2026-12-28');A.ok(Math.abs(k1.pct+k1.inv-100)<1e-9);
A.equal(cashOf(1e8,0,0,[{d:'2026-12-22',amt}],0,0,'2026-12-24').pend,0);
A.ok(cashOf(1e7,0,0,[],2e7,2e7,'2026-12-24').cash<0);
// khôi phục lần bán cũ từ nhật ký (bán hết, vị thế đã xóa) và từ rz của vị thế
const i=cashInit({SSI:{rz:5000}},[{d:'2026-12-01',s:'HPG',side:'B',q:100,p:20},{d:'2026-12-22',s:'HPG',side:'S',q:100,p:22,note:'bán từ Danh mục'},{d:'2026-12-22',s:'SSI',side:'S',q:100,p:22,note:'bán từ Danh mục'}],0,0);
A.equal(i.rz,5000+200000);A.equal(i.sells.length,2);
// sổ chỉ có lần bán, không có lần mua: không được tính cả tiền bán là lãi
const j=cashInit({},[{d:'2026-12-24',s:'SSI',side:'S',q:200,p:17.25,note:'bán từ Danh mục'}],0.0015,0.001);
A.equal(j.rz,0);A.equal(j.sells[0].nc,true);A.equal(j.sells[0].amt,3441375);
let n=cashNc({rz:0,sells:j.sells,adj:0},[[0,19.69]]);A.equal(n.rz,-496625);A.ok(!n.sells[0].nc);
n=cashNc({rz:0,sells:j.sells,adj:1000},[[0,19.69]]);A.equal(n.rz+n.adj,1000);A.equal(cashNc({rz:0,sells:j.sells,adj:0},[[0,NaN]]),null);
{const a=assetNow({cash:3634411,paid:15105780,total:17115111});A.equal(a.t0,18740191);A.equal(a.d,-1625080);A.ok(Math.abs(a.pct+0.08672)<1e-4);A.equal(assetNow({cash:0,paid:0,total:0}).pct,null);}
console.log('T12 OK');`);
