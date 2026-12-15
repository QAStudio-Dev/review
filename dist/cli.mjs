#!/usr/bin/env node
import {createRequire as _createRequire} from "node:module"; const require=_createRequire(import.meta.url);
import{a as n,b as p,c as l,d as f,e as c,f as u,h as i}from"./shared-SKAPEOSE.mjs";import{readFileSync as o}from"node:fs";import{parseArgs as m}from"node:util";async function h(){let{values:e}=m({options:{config:{type:"string"},diff:{type:"string"},results:{type:"string"},install:{type:"string"},adapter:{type:"string"},model:{type:"string"},"base-url":{type:"string"},help:{type:"boolean",short:"h"},schema:{type:"boolean"}}});if(e.help){console.log(`QA Studio Review
  git diff | qa-review                         Preview numbered requests offline
  qa-review --diff patch.diff --config rules.yml
  qa-review --results replies.json < patch.diff  Replay one response per request
  qa-review --install cursor                   Install pinned agent runtime
  qa-review --adapter cursor --model MODEL < patch.diff
  qa-review --adapter openai-compatible --model MODEL [--base-url URL]
  qa-review --schema                           Print response JSON Schema`);return}if(e.schema)return n;if(e.install)return l(e.install);let t=p(e.config?o(e.config,"utf8"):""),d=o(e.diff??0,"utf8"),r=u(c(d),t);if(e.adapter){if(e.results)throw Error("Choose either --results or --adapter.");let a=f(e.adapter,e.model??"",e["base-url"]);return{coverage:r.coverage,...await i(r,t,a)}}if(!e.results)return{coverage:r.coverage,requests:r.batches.map(a=>a.request)};let s=JSON.parse(o(e.results,"utf8"));if(!Array.isArray(s)||s.length!==r.batches.length)throw Error("Expected one response per request.");let g=async()=>s.shift();return{coverage:r.coverage,...await i(r,t,g)}}h().then(e=>{e&&console.log(JSON.stringify(e,null,2))}).catch(e=>{console.error(e instanceof SyntaxError?"Invalid JSON.":e.message),process.exitCode=1});
