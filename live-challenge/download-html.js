// Live Challenge — GeoGuessr Party HUD v2.1.10 の保存画面を使用
(() => {
    'use strict';

    const element = id => document.getElementById('lc-' + id);
    const list = value => Array.isArray(value) ? value.filter(Boolean) : [];
    const number = value => value == null || value === '' || !Number.isFinite(+value) ? null : +value;

    // Firestore のドキュメントから表示に必要な項目だけを取り出す。
    function archiveData(data) {
        const source = list(data.rounds);
        const first = source[0] || {};
        const question = first.question?.panoramaQuestionPayload || {};
        const m = question.movementOptions;
        const mode = !m ? '' : !m.forbidMoving ? 'Move' : m.forbidRotating && m.forbidZooming ? 'NMPZ' : 'NM';
        const start = first.startTime;
        const date = new Date(start?.toDate?.() ?? (start?.seconds != null ? start.seconds * 1000 : start ?? NaN));
        const rounds = source.map((round, i) => {
            const pano = round.question?.panoramaQuestionPayload?.panorama || round.panorama || {};
            const point = round.answer?.coordinateAnswerPayload?.coordinate || pano;
            return {
                n: number(round.roundNumber) ?? i + 1, lat: number(point.lat), lng: number(point.lng),
                heading: number(pano.heading) ?? 0, pitch: number(pano.pitch) ?? 0
            };
        });
        const players = list(data.topPlayers).map(p => ({
            name: String(p.name ?? ''), avatar: String(p.avatarPath ?? ''),
            score: number(p.totalScore), time: number(p.totalTime),
            guesses: list(p.guesses).map(g => ({
                n: number(g.roundNumber ?? g.round), lat: number(g.lat), lng: number(g.lng),
                score: number(g.score), time: number(g.time)
            }))
        }));
        return {
            map: String(data.mapName || question.mapName || 'Live Challenge'), mode, rounds, players,
            date: Number.isFinite(+date) ? date.toISOString() : null,
            limit: number(first.roundTime), count: number(data.playerCount) ?? players.length
        };
    }

    // 保存HTMLにもこの関数を埋め込む。外側の変数には依存しない。
    function setupCSV(players, get) {
        players.sort((a, b) => b.score - a.score || a.time - b.time);
        players.forEach((p, i) => {
            const prev = players[i - 1];
            p.rank = prev && prev.score === p.score && prev.time === p.time ? prev.rank : i + 1;
        });
        const quote = s => /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
        const csv = 'position,name,totalScore,totalTime\r\n' + players.map(p =>
            [p.rank, quote([...p.name].slice(0, 12).join('')), p.score, p.time].join(',') + '\r\n'
        ).join('');
        const preview = get('manual'), toggle = get('csvToggle'), copy = get('copy'), msg = get('msg');
        preview.value = csv;
        function show(open) {
            preview.hidden = !open;
            toggle.setAttribute('aria-expanded', String(open));
            toggle.textContent = open ? '▲ CSVを閉じる' : '▼ CSVを開く';
        }
        toggle.onclick = () => show(preview.hidden);
        let timer;
        copy.onclick = async () => {
            clearTimeout(timer);
            try {
                await navigator.clipboard.writeText(csv);
            } catch {
                const wasOpen = !preview.hidden;
                show(true);
                preview.focus();
                preview.select();
                try {
                    if (!document.execCommand('copy')) throw Error();
                    show(wasOpen);
                    copy.focus();
                } catch {
                    msg.textContent = '選択したCSVを手動でコピーしてください';
                    return;
                }
            }
            msg.textContent = players.length + '人分をコピーしました';
            timer = setTimeout(() => msg.textContent = '', 3000);
        };
        toggle.disabled = copy.disabled = false;
    }

    function downloadHTML(data) {
        const date = new Date(data.date);
        const stamp = data.date ? new Date(+date - date.getTimezoneOffset() * 60000)
            .toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '') : 'unknown';
        const map = data.map.replace(/[\\/:*?"<>|\x00-\x1f\s]+/g, '_').slice(0, 90);
        const a = document.createElement('a');
        a.download = 'LiveChallenge_' + stamp + '_' + map + '.html';
        a.href = URL.createObjectURL(new Blob([archiveHTML(data)], {type: 'text/html;charset=utf-8'}));
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    }

    window.setupLiveExports = source => {
        const msg = element('msg');
        try {
            const data = archiveData(source);
            if (!data.players.length) {
                msg.textContent = '出力できる成績がありません。';
                return;
            }
            setupCSV(data.players, element);
            if (!data.rounds.length) {
                msg.textContent = 'ラウンド情報がないためCSVのみ利用できます。';
                return;
            }
            const button = element('download');
            button.disabled = false;
            button.onclick = () => {
                try { downloadHTML(data); }
                catch (error) {
                    console.error(error);
                    msg.textContent = 'HTMLの保存に失敗しました。';
                }
            };
        } catch (error) {
            console.error(error);
            msg.textContent = '出力データの準備に失敗しました。';
        }
    };

    // 以下のスタイルとスクリプトはダウンロードしたファイル内だけで動作する。
    function archiveHTML(data) {
        const json = JSON.stringify(data).replace(/</g, '\\u003c');
        return String.raw`<!doctype html><html lang="ja"><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><meta name=referrer content=no-referrer>
<title>Live Challenge • Results</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f2f9ff;color:#122d49;font:14px system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{width:100%;margin:0;padding:0;display:flex;flex-direction:column;min-height:100vh}header,nav,.bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}header,.bar{justify-content:space-between}
b,small{color:#1269ab}b{letter-spacing:2px;font-size:12px}h1{font-size:clamp(22px,3vw,32px);margin:3px 0;overflow-wrap:anywhere}button,a{font:inherit;color:#035f9f;cursor:pointer;text-decoration:none}
button{padding:8px 13px;border:1px solid #c7e2f6;border-radius:9px;background:white;font-weight:650}button:hover,a:hover{background:#e4f6ff}.on,#copy{background:#0077db;color:white;border-color:#0077db}
nav{margin:20px 0 10px}#plot{height:clamp(240px,36vh,430px);position:relative;overflow:hidden;border-radius:16px;background-color:#dfedf6;background-image:linear-gradient(#fff6 1px,transparent 1px),linear-gradient(90deg,#fff6 1px,transparent 1px);background-size:40px 40px;isolation:isolate}
.pin,svg{position:absolute}svg{inset:0;width:100%;height:100%;pointer-events:none}.pin{transform:translate(-50%,-50%);padding:0;border:2px solid white;box-shadow:0 1px 6px #1236;background:#046bc0;color:white;border-radius:50%;width:28px;height:28px;font-size:12px}.pin:hover,.chosen{background:#102749;z-index:2}.answer{background:#ce4322!important;font-size:18px;width:34px;height:34px;z-index:3}
details{margin:10px 0 20px}summary{cursor:pointer;font-weight:650}#links{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}#links a{padding:6px 10px;background:white;border-radius:6px}
.wrap{overflow:auto;max-height:70vh;border-radius:13px;border:1px solid #d5e6f4;background:white;margin:10px 0}table{border-collapse:separate;border-spacing:0;width:100%;white-space:nowrap;text-align:right}th,td{padding:10px 15px;border-bottom:1px solid #e4f0fa}th{position:sticky;top:0;z-index:2;background:#173b5d;color:white;cursor:pointer}td:nth-child(2),th:nth-child(2){text-align:left;position:sticky;left:0;max-width:32vw;overflow:hidden;text-overflow:ellipsis}th:nth-child(2){z-index:3}td{background:white}tr:hover td,.sel td{background:#e2f4ff;cursor:pointer}.active{background:#eff9ff}th.active{background:#076cb5}strong{color:#0065b6;font-weight:850}td small{display:block;color:#567086}td img,.initial{vertical-align:middle;width:28px;height:28px;border-radius:50%;margin-right:8px}.initial{display:inline-grid;place-items:center;background:#deefff;color:#15528b}textarea{width:100%;height:120px}#msg{color:#006298}footer{font-size:12px;color:#526f83}
@media(max-width:600px){th,td{padding:8px}td img,.initial{display:none}}
body{background:white;color:#222}b,small,td small,footer{color:#444}
button,a,#links a{color:#222;border:1px solid #ccc;background:#f9f9f9}
button:hover,a:hover,#links a:hover{background:#e9e9e9}
.on,#copy{background:#eef5ff;border-color:#879bb2;color:#111}
th,th:nth-child(2){background:#f1f1f1;color:#111}
th.active,td.active{background:#eef5ff}tr:nth-child(even) td:not(.active){background:#f9f9f9}
tr:hover td,tr.sel td,tr:nth-child(even):hover td:not(.active),tr.sel:nth-child(even) td:not(.active){background:#dcefd6}
strong{color:#507b0c}td:has(strong){box-shadow:inset 0 -2px yellowgreen;background:#f6fff0!important}
.wrap,td,th{border-color:#ddd}.wrap,button,#plot{border-radius:5px}
#plot{background-color:#f1f1f1;border:1px solid #ccc;touch-action:none;cursor:grab}
#plot:active{cursor:grabbing}#gm{position:absolute;inset:0;width:100%;height:100%;border:0;pointer-events:auto}
#tools{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:8px 0}#tools button{padding:4px 12px}#tools small{margin-right:auto}
#layer{position:absolute;inset:0;pointer-events:none}
#layer .pin{pointer-events:auto}
#layer::before{content:"";position:absolute;inset:0;pointer-events:auto;clip-path:polygon(164px 0,100% 0,100% 100%,0 100%,0 56px,164px 56px)}
#manual{display:block;margin:12px 0 0;padding:12px;border:1px solid #ccc;border-radius:5px;background:#f9f9f9;font:14px/1.6 Consolas,monospace;height:clamp(110px,25vh,300px);resize:vertical}
#manual[hidden],#mapLink[hidden],#streetLink[hidden]{display:none}
#quickMaps{display:grid;grid-template-columns:repeat(2,1fr);gap:6px;max-width:100%}
@media(max-width:540px){#quickMaps{grid-template-columns:1fr;width:100%}}
#mapLink,#streetLink{text-align:center;padding:5px 10px;color:#075ba8;border-radius:5px}
#csvToggle[aria-expanded=true]{background:#eef5ff}
.pin{color:white}.pin:hover{background:#173b5d}.pin.answer{color:white}

main>*{min-width:0;flex-shrink:0}
header,nav,.bar,#tools,details,footer{margin:0;padding:4px 8px}
header>div{min-width:0;overflow-wrap:anywhere}
h1{font-size:clamp(18px,2vw,26px);margin:0}
.wrap,#manual{margin:0;border-radius:0}
#plot{border-radius:0;flex-grow:1;height:clamp(235px,35vh,420px)}
th,td{padding:5px 10px}
button{padding:5px 10px}
#coords{overflow-wrap:anywhere}
#screen{margin:2px 0}
</style>
<main><header><div><b>LIVE CHALLENGE　/　RESULTS</b><h1 id="title"></h1><div id="meta"></div></div><div><span id="msg" role=status></span> <button id="screen">⛶ 全画面</button> <button id="csvToggle" aria-controls="manual" aria-expanded="false">▼ CSVを開く</button> <button id="copy">CSVをコピー</button></div></header>
<textarea hidden id="manual" readonly wrap="off" spellcheck="false" aria-label="総合順位順のCSV"></textarea>
<nav id="tabs"></nav>
<div id="plot"><iframe id="gm" title="Google マップ" referrerpolicy="no-referrer-when-downgrade"></iframe><div id="layer"></div></div>
<div id="tools"><small>🔵 ピン番号は総合順位（初期表示は各ラウンド上位10名）　🟠 正解　｜　ホイールで拡大縮小・ドラッグで移動</small><div id="quickMaps"><a id="mapLink" target="_blank" rel="noopener noreferrer">正解地点をGoogle マップで開く ↗</a><a id="streetLink" target="_blank" rel="noopener noreferrer">ストリートビューで開く ↗</a></div><button id="minus">−</button><button id="top10">上位10名</button><button id="fit">全体</button><button id="plus">＋</button></div>
<details id="menu"><summary id="coords"></summary><div id="links"></div></details>
<div class="bar"><b>LEADERBOARD</b><span id="focus"></span><small>列名で並べ替え ・ 行でピンを強調</small></div>
<div class="wrap"><table><thead><tr id="head"></tr></thead><tbody id="body"></tbody></table></div>
<footer>CSVは総合順位順（名前は先頭12文字）。Google マップの背景とアバターはオンライン時に読み込みます。背景が表示されない場合もピンの位置関係を確認できます。</footer></main>
<script type="application/json" id="data">${json}</script>
<script>
'use strict';
const $=id=>document.getElementById(id), d=JSON.parse($('data').textContent);
function el(parent,tag,text,cls=''){const a=document.createElement(tag);a.className=cls;if(text!=null)a.textContent=text;parent.append(a);return a}
const screenBtn=$('screen');
screenBtn.onclick=async()=>{
 try{
   if(document.fullscreenElement)await document.exitFullscreen();
   else await document.documentElement.requestFullscreen();
 }catch{$('msg').textContent='全画面にできません。F11をお試しください。'}
};
document.onfullscreenchange=()=>{screenBtn.textContent=document.fullscreenElement?'全画面を終了':'⛶ 全画面'};
const players=d.players;
(${setupCSV.toString()})(players,$);
$('title').textContent=d.map;document.title=d.map+' • Live Challenge';
$('meta').textContent=[d.date && new Date(d.date).toLocaleString('ja-JP'),d.mode,d.limit&&d.limit+'秒',d.rounds.length+' rounds',players.length+'人分'+(d.count>players.length?'（参加 '+d.count+'人）':'')].filter(Boolean).join('　/　');
let round=d.rounds[0],selected=null,col=0,dir=1;
const guess=(p,r)=>p.guesses.find(g=>g.n==r.n);
function select(p){selected=selected===p?null:p;render()}
function table(){
 $('head').replaceChildren();$('body').replaceChildren();
 ['順位','プレイヤー','合計','時間',...d.rounds.map(r=>'R'+r.n)].forEach((s,i)=>{
 const h=el($('head'),'th',s+(i===col?(dir===1?' ↑':' ↓'):''),d.rounds[i-4]===round?'active':'');
 h.tabIndex=0;h.onclick=()=>{dir=i===col?-dir:i===2||i>=4?-1:1;col=i;table()};h.onkeydown=e=>{if(e.key==='Enter')h.click()}
 });
 const val=p=>col<4?[p.rank,p.name,p.score,p.time][col]:guess(p,d.rounds[col-4])?.score;
 [...players].sort((a,b)=>{
 const x=val(a),y=val(b);if(x==null||y==null)return (x==null)-(y==null);
 return dir*(col===1?x.localeCompare(y,'ja'):x-y)||(col>=4?guess(a,d.rounds[col-4]).time-guess(b,d.rounds[col-4]).time:0)
 }).forEach(p=>{
 const tr=el($('body'),'tr',null,p===selected?'sel':'');tr.onclick=()=>select(p);
 el(tr,'td',p.rank);const cell=el(tr,'td');cell.title=p.name;
 const avatar=el(cell,'span',[...p.name][0],'initial');
 if(/^([\w-]+\/)*[\w.-]+$/.test(p.avatar||'')){
 const img=new Image();img.alt='';img.onload=()=>avatar.replaceWith(img);img.src='https://www.geoguessr.com/images/plain/'+p.avatar}
 cell.append(p.name);el(el(tr,'td'),d.rounds.every(r=>guess(p,r)?.score===5000)?'strong':'span',p.score);
 el(tr,'td',p.time+'s');
 d.rounds.forEach(r=>{const g=guess(p,r),c=el(tr,'td',null,r===round?'active':'');if(!g){c.textContent='—';return}
 el(c,g.score===5000?'strong':'span',g.score);el(c,'small',g.time+'s');c.onclick=e=>{e.stopPropagation();selected=p;change(r)}})
 })
}
function links(){
 const z=Math.max(17,view?.z??17);
 const {lat,lng,heading,pitch}=round,xy=lat+','+lng;
 $('mapLink').hidden=!valid(round);$('mapLink').href='https://www.google.com/maps?ll='+xy+'&q='+xy+'&z='+z;
 $('links').replaceChildren();$('menu').hidden=!valid(round);
 $('coords').textContent='正解地点を外部地図で開く　'+xy;
 const urls={
 'Google Maps':'https://www.google.com/maps?ll='+xy+'&q='+xy+'&z='+z,
 'Street View':'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint='+xy+'&heading='+(heading||0)+'&pitch='+(pitch||0),
 'Google Earth':'https://earth.google.com/web/@'+xy+',36a,'+Math.round(600*2**(17-z))+'d',
 '地理院地図':'https://maps.gsi.go.jp/#'+z+'/'+lat+'/'+lng+'/',
 '歴史境界':'https://hanishina.net/maps/historymap.html?y='+lat+'&x='+lng+'&z='+z+'&date0=1995-01-01&date1=2020-01-01',
 'Yahoo! MAP':'https://map.yahoo.co.jp/?lat='+lat+'&lon='+lng+'&zoom='+z,
 'OSM':'https://www.openstreetmap.org/#map='+z+'/'+lat+'/'+lng,
 'Apple Maps':'https://maps.apple.com/?ll='+xy+'&z='+z,
 Mapion:'https://www.mapion.co.jp/m2/'+xy+','+z,MapFan:'https://mapfan.com/map?c='+xy+','+z+'&s=std,pc,ja&p=none',
 Bing:'https://www.bing.com/maps?cp='+lat+'~'+lng+'&lvl='+z,Mapple:'https://labs.mapple.com/mapplevt.html#'+z+'/'+lat+'/'+lng};
 $('streetLink').hidden=!valid(round);
 $('streetLink').href=urls['Street View'];
 for(const [label,url] of Object.entries(urls))Object.assign(el($('links'),'a',label),{href:url,target:'_blank',rel:'noopener noreferrer'})
}
function valid(g){return Number.isFinite(g?.lat)&&Number.isFinite(g?.lng)}
let view=null, timer, drag=null;
function plot(showAll=false){
 const layer=$('layer'),w=$('plot').clientWidth,h=$('plot').clientHeight;
 layer.replaceChildren();
 const pts=players.map(p=>({p,g:guess(p,round)})).filter(o=>valid(o.g));
 if(valid(round))pts.push({g:round});
 if(!pts.length){clearTimeout(timer);view=null;$('gm').src="about:blank";el(layer,'p','座標データがありません');return}
 const ref=pts.at(-1).g.lng;
 for(const o of pts){o.x=(ref+((o.g.lng-ref+540)%360)-180+180)/360;
 o.y=(1-Math.asinh(Math.tan(Math.max(-85,Math.min(85,o.g.lat))*Math.PI/180))/Math.PI)/2}
 // Fit by round performance only. Keep every pin and its overall rank.
 const bounds=showAll===true?pts:pts.filter(o=>o.p)
   .sort((a,b)=>(b.g.score??-1)-(a.g.score??-1)||(a.g.time??Infinity)-(b.g.time??Infinity)||a.p.rank-b.p.rank)
   .slice(0,10);
 if(showAll!==true&&valid(round))bounds.push(pts.at(-1));
 const xs=bounds.map(o=>o.x),ys=bounds.map(o=>o.y),x=Math.min(...xs),y=Math.min(...ys),dx=Math.max(...xs)-x,dy=Math.max(...ys)-y;
 const base=Math.min(17,Math.floor(Math.log2(Math.min((w-80)/dx,(h-90)/dy)/256)));
 const z=Math.max(1,Math.min(19,view?.z??base)),S=256*2**z;
 const center=view||{x:x+dx/2,y:y+dy/2};
 view={x:center.x,y:Math.max(0,Math.min(1,center.y)),z};
 const left=view.x*S-w/2,top=view.y*S-h/2;
 const lat=Math.atan(Math.sinh(Math.PI*(1-2*view.y)))*180/Math.PI;
 const lng=((view.x%1+1)%1)*360-180;
 const url='https://www.google.com/maps?ll='+lat+','+lng+'&z='+z+'&t=m&hl=ja&output=embed';
 clearTimeout(timer);
 const frame=$('gm');
 if(frame.src!==url){
   frame.style.opacity='.35';
   timer=setTimeout(()=>{frame.onload=()=>frame.style.opacity='1';frame.src=url},160);
 }else frame.style.opacity='1';
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');layer.append(svg);
 for(const o of pts){o.X=o.x*S-left;o.Y=o.y*S-top}
 const a=pts.at(-1);
 for(const o of pts){
 const p=o.p;
 if(p&&valid(round)){
 const l=document.createElementNS(ns,'line');svg.append(l);
 for(const [k,v] of Object.entries({x1:a.X,y1:a.Y,x2:o.X,y2:o.Y,stroke:selected===p?'#083567':'#0978b7','stroke-width':selected===p?3:1.4,'stroke-dasharray':'4 4',opacity:selected&&selected!==p ? .22 : .85}))l.setAttribute(k,v)}
 const pin=el(layer,'button',p?p.rank:'★','pin '+(!p?'answer':selected===p?'chosen':''));
 pin.style.left=o.X+'px';pin.style.top=o.Y+'px';
 pin.title=p?p.name+' / '+o.g.score+' pts / '+o.g.time+'s':'正解地点 • 地図リンク';
 if(p){pin.onclick=()=>select(p);if(selected===p)pin.style.outline='5px solid #0af9'}
 else pin.onclick=pin.oncontextmenu=e=>{e.preventDefault();$('menu').open=true;$('menu').scrollIntoView({block:'nearest'})}
 }
}
function change(r){round=r;view=null;render()}
function render(){
 $('tabs').replaceChildren();for(const r of d.rounds)el($('tabs'),'button','R'+r.n,r===round?'on':'').onclick=()=>change(r);
 const g=selected&&guess(selected,round);
 $('focus').textContent=selected?selected.name+'　R'+round.n+'　'+(g?g.score+' pts / '+g.time+'s':'—'):'';
 plot();links();table()
}
const box=$('plot');
function scale(step,x=0,y=0){
 if(!view)return;
 const z=Math.max(1,Math.min(19,view.z+step)),diff=(2**(-view.z)-2**(-z))/256;
 view={x:view.x+x*diff,y:view.y+y*diff,z};plot();links()
}
let sum=0,last=0;
box.addEventListener('wheel',e=>{
 if(!view||!e.deltaY)return;
 e.preventDefault();
 if(e.timeStamp-last>180 || sum*e.deltaY<0)sum=0;
 last=e.timeStamp;sum+=e.deltaY*(e.deltaMode?32:1);
 if(Math.abs(sum)<30)return;
 const r=box.getBoundingClientRect();
 scale(-Math.sign(sum),e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2);sum=0
},{passive:false});
box.onpointerdown=e=>{
 if(e.button!==0||!view||e.target.closest('button'))return;
 box.setPointerCapture(e.pointerId);drag={id:e.pointerId,x:e.clientX,y:e.clientY,start:view}
};
box.onpointermove=e=>{
 if(!drag||drag.id!==e.pointerId)return;
 const v=drag.start,size=256*2**v.z;
 view={x:v.x+(drag.x-e.clientX)/size,y:v.y+(drag.y-e.clientY)/size,z:v.z};plot()
};
box.onlostpointercapture=()=>drag=null;
$('top10').onclick=()=>{view=null;plot()};
$('plus').onclick=()=>scale(1);$('minus').onclick=()=>scale(-1);$('fit').onclick=()=>{view=null;plot(true)};
new ResizeObserver(()=>plot()).observe($('plot'));render();
</script></html>
`;
    }
})();
