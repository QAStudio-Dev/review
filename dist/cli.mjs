#!/usr/bin/env node
import {createRequire as _createRequire} from "node:module"; const require=_createRequire(import.meta.url);
import{Z as u,_ as d,aa as i,m as n,p as l,q as f,t as p,u as c}from"./shared-JEFW447V.mjs";import{readFileSync as o}from"node:fs";import{parseArgs as y}from"node:util";async function h(){let{values:e}=y({options:{config:{type:"string"},diff:{type:"string"},results:{type:"string"},install:{type:"string"},adapter:{type:"string"},model:{type:"string"},"base-url":{type:"string"},"timeout-ms":{type:"string"},help:{type:"boolean",short:"h"},schema:{type:"boolean"}}});if(e.help){console.log(`QA Studio Review
  git diff | qa-review                         Preview numbered requests offline
  qa-review --diff patch.diff --config rules.yml
  qa-review --results replies.json < patch.diff  Replay one response per request
  qa-review --install grok                     Install pinned agent runtime
  qa-review --adapter grok --model MODEL < patch.diff
  qa-review --adapter openai-compatible --model MODEL [--base-url URL]
  qa-review --timeout-ms MS                    Per-request agent budget (default 1800000)
  qa-review --schema                           Print response JSON Schema
  Local CLI reviews stay diff-only; GitHub Action reviews may use read-only file tools.`);return}if(e.schema)return n;if(e.install)return p(e.install);let t=l(e.config?o(e.config,"utf8"):""),m=o(e.diff??0,"utf8"),r=d(u(m),t);if(e.adapter){if(e.results)throw Error("Choose either --results or --adapter.");let a=c(e.adapter,e.model??"",e["base-url"],void 0,void 0,f(e["timeout-ms"]));return{coverage:r.coverage,...await i(r,t,a)}}if(!e.results)return{coverage:r.coverage,requests:r.batches.map(a=>a.request)};let s=JSON.parse(o(e.results,"utf8"));if(!Array.isArray(s)||s.length!==r.batches.length)throw Error("Expected one response per request.");let g=async()=>s.shift();return{coverage:r.coverage,...await i(r,t,g)}}h().then(e=>{e&&console.log(JSON.stringify(e,null,2))}).catch(e=>{console.error(e instanceof SyntaxError?"Invalid JSON.":e.message),process.exitCode=1});
