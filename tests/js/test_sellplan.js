const fs=require('fs');const s=require('./bundle')(process.argv[2]||'web/index.html');
const g=re=>{const m=s.match(re);if(!m)throw new Error('no '+re);return m[0]};
var S={scores:{},rows:{},cfg:{priceDiv:1000}};eval([g(/let BUY_FEE[^\n]*\n/),g(/let BAND_CTX[^\n]*\n/),g(/function bandOf[\s\S]*?\n\}\n/),g(/function limOf[\s\S]*?\n\}\n/),g(/function tickOf[^\n]*\n/),g(/function addBD[^\n]*\n/),g(/function todayStr[^\n]*\n/),g(/function t2Info[\s\S]*?\n\}\n/),g(/function clampLim[^\n]*\n/),g(/function roundTick[^\n]*\n/),g(/function sellPlan\(pos[\s\S]*?\n\}\n/)].join('\n')+`
const A=require('assert');
const pl=sellPlan({cost:20,qty:1000},21,{res:23,res2:26,stop:19,be:20.1});
console.log(JSON.stringify(pl.rows.map(r=>[r.k,r.price,r.qty,r.pnl])));
A.equal(pl.rows[0].price,19);A.equal(pl.rows[0].qty,1000);A.equal(pl.rows[1].price,23);A.equal(pl.rows[1].qty,500);A.equal(pl.rows[2].price,26);
// stop: (19*0.9975-20)*1000*1000 = -1,047,500
A.equal(pl.rows[0].pnl,-1047500);
// t1: 500*(23*0.9975-20)*1000
A.equal(pl.rows[1].pnl,Math.round(500*(23*0.9975-20)*1000));
const p2=sellPlan({cost:20,qty:1000,stop:18.5},21,{res:null,res2:null,stop:19,be:20});A.equal(p2.rows[0].price,18.5);A.equal(p2.rows[1].price,22.05);
A.equal(sellPlan({cost:20},21,{}),null);console.log('OK');`);
