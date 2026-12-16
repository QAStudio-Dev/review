#!/usr/bin/env node
import {createRequire as _createRequire} from "node:module"; const require=_createRequire(import.meta.url);
import{b as o,c as p,d as f,g as l,h as c,t as u,u as d,w as i}from"./shared-G3R5GXNG.mjs";import{readFileSync as n}from"node:fs";import{parseArgs as h}from"node:util";async function y(){let{values:e}=h({options:{config:{type:"string"},diff:{type:"string"},results:{type:"string"},install:{type:"string"},adapter:{type:"string"},model:{type:"string"},"base-url":{type:"string"},"timeout-ms":{type:"string"},help:{type:"boolean",short:"h"},schema:{type:"boolean"}}});if(e.help){console.log(`QA Studio Review
  git diff | qa-review                         Preview numbered requests offline
  qa-review --diff patch.diff --config rules.yml
  qa-review --results replies.json < patch.diff  Replay one response per request
  qa-review --install grok                     Install pinned agent runtime
  qa-review --adapter grok --model MODEL < patch.diff
  qa-review --adapter openai-compatible --model MODEL [--base-url URL]
  qa-review --timeout-ms MS                    Per-request agent budget (default 1800000)
  qa-review --schema                           Print response JSON Schema`);return}if(e.schema)return o;if(e.install)return l(e.install);let t=p(e.config?n(e.config,"utf8"):""),m=n(e.diff??0,"utf8"),r=d(u(m),t);if(e.adapter){if(e.results)throw Error("Choose either --results or --adapter.");let a=c(e.adapter,e.model??"",e["base-url"],void 0,void 0,f(e["timeout-ms"]));return{coverage:r.coverage,...await i(r,t,a)}}if(!e.results)return{coverage:r.coverage,requests:r.batches.map(a=>a.request)};let s=JSON.parse(n(e.results,"utf8"));if(!Array.isArray(s)||s.length!==r.batches.length)throw Error("Expected one response per request.");let g=async()=>s.shift();return{coverage:r.coverage,...await i(r,t,g)}}y().then(e=>{e&&console.log(JSON.stringify(e,null,2))}).catch(e=>{console.error(e instanceof SyntaxError?"Invalid JSON.":e.message),process.exitCode=1});
