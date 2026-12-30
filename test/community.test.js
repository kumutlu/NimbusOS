import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {selectHomeQuoteForMinute,selectQuoteForMinute} from '../public/literaryClock.js';
import {isAllowedHostHeader, resolveHosts} from '../src/config.js';
test('clean setup is local and does not trust arbitrary DNS names',()=>{
  assert.deepEqual(resolveHosts(''),['127.0.0.1']);
  assert.equal(isAllowedHostHeader('dashboard.example.org'),false);
});
test('both clocks work without the private library',()=>{
  const db=JSON.parse(readFileSync('public/data/literary-quotes.json','utf8'));
  for (let i=0;i<1440;i++){
    const key=new Date(i*60000).toISOString().slice(11,16);
    assert.ok(selectQuoteForMinute(db,key).quote.quote_en);
    for(const lang of ['en','tr']){
      const result=selectHomeQuoteForMinute(db,key,{lang});
      assert.equal(result.lang,lang);
      assert.ok(result.text.length>4);
      assert.equal(result.author,null);
    }
  }
});

test('first visit lets a Turkish reader open Location and saves dismissal',async()=>{
  const {runInNewContext}=await import('node:vm');
  const code=readFileSync('public/app.js','utf8').split('// Per-browser setup.')[1];
  const source=code.slice(code.indexOf('function welcome()'));
  const store=new Map();
  let language='en', opened;
  const el=()=>({
    children:[],setAttribute(){},focus(){},
    set textContent(text){this.text=text;this.children=[];},
    appendChild(child){this.children.push(child);child.remove=()=>this.children.splice(this.children.indexOf(child),1);}
  });
  const body=el();
  const api={document:{body,createElement:el},localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
    lang:()=>language,switchLanguage:()=>{language='tr';},openSheet:(kind,opts)=>{opened=[kind,opts.category];}};
  runInNewContext(source,api);
  const card=body.children[0].children[0];
  card.children.find(x=>x.text==='Türkçe').onclick();
  card.children.find(x=>x.text==='Şehrimi seç').onclick();
  assert.equal(language,'tr');
  assert.deepEqual(opened,['settings','location']);
  runInNewContext(source,api);
  assert.equal(body.children.length,0);
});

test('NimbusOS web and installed names match and all icons ship',()=>{
  const manifest=JSON.parse(readFileSync('public/manifest.json','utf8'));
  const html=readFileSync('public/index.html','utf8');
  assert.equal(manifest.name,'NimbusOS');
  assert.equal(manifest.short_name,manifest.name);
  assert.ok(html.includes('<title>'+manifest.name+'</title>'));
  assert.ok(readFileSync('public/nimbus.svg','utf8').includes('NimbusOS'));
  for (const icon of [...manifest.icons,{src:'/nimbus-180.png',sizes:'180x180'}]){
    const data=readFileSync('public'+icon.src);
    assert.equal(data.readUInt32BE(16)+'x'+data.readUInt32BE(20),icon.sizes);
  }
});
