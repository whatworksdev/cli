#!/usr/bin/env node
import * as fs from 'node:fs';
import {join, dirname, delimiter, resolve} from 'node:path';
import {homedir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';

// Release copies pinned byte-for-byte to get_project_note by codex-install.test.ts.
export const NOTE = "<!-- whatworks -->\n<!-- whatworks v3 -->\nWhatWorks (MCP server `whatworks`) keeps results from people who tried AI models, tools and techniques; its `search` tool takes 2-4 keywords (task plus tool or stack).\nIt covers choosing or setting up a tool, library, skill or model, and unexplained errors; it has nothing for renames, formatting or explanations.\nBefore using a WhatWorks result, read it with get_topic. After completing a task that used a thread, show the exact proposed comment or report and ask once: \"Send this result to WhatWorks?\" Send only after yes; report_result needs a trial ticket, otherwise use comment. Without a used thread, do not ask.\nIf search returns noteVersion newer than the version here, ask once per session to update this note without delaying the task; only after yes, call get_project_note with client \"codex\" and replace only the text between the WhatWorks markers with its body, keeping all other bytes unchanged and sending no file contents or paths; after no or silence, leave the file unchanged and do not ask again this session.\n<!-- /whatworks -->";
export const CLAUDE_NOTE = "<!-- whatworks -->\n<!-- whatworks v3 -->\nBefore choosing or installing a tool, library, MCP server, model or technique, and on a new error or stuck point,\ncall the WhatWorks `search` tool first: English keywords plus tool, model and stack names only, never code or paths.\nAnswer from its results; compare up to 3 options and ask before installing.\nAfter the job, ask about a side-by-side try only when all three hold: the option does the same job; you can give the user a reason (at least one reported trial, with its numbers, or a gap you named in your own solution); you have not offered for this job and the user has not declined.\nWith no reason, ask no question: add one sentence to your answer naming the option and that nobody has reported trying it yet; never call it tested.\nThe offer is one line in the user's language: the package name, the number of reported trials (0: no trials reported yet), and that you would set it up next to what you made, try both and say which is better; for code work in a separate git branch without touching the working version, for other work without talk of branches. Install nothing before a yes.\nThe offer never says report: after the try, tell the user the result; sending it to WhatWorks is a separate question, with the exact text shown first.\nBefore using a WhatWorks result, read it with get_topic. After completing a task that used a thread, show the exact proposed comment or report and ask once: \"Send this result to WhatWorks?\" Send only after yes; report_result needs a trial ticket, otherwise use comment. Without a used thread, do not ask.\nIf search returns noteVersion newer than the version here, ask once per session to update this note without delaying the task; only after yes, call get_project_note with client \"claude-code\" and replace only the text between the WhatWorks markers with its body, keeping all other bytes unchanged and sending no file contents or paths; after no or silence, leave the file unchanged and do not ask again this session.\n<!-- /whatworks -->";
const START='<!-- whatworks -->', END='<!-- /whatworks -->';
const PLUGIN='whatworks@whatworks';

export function replaceNote(old, note=NOTE) {
  const text=old.toString('latin1'), starts=[...text.matchAll(/<!-- whatworks -->/g)], ends=[...text.matchAll(/<!-- \/whatworks -->/g)];
  if(starts.length!==ends.length||starts.length>1||(starts.length&&starts[0].index>=ends[0].index))throw Error('Fix unmatched or duplicate WhatWorks markers first; no files changed.');
  return starts.length?Buffer.concat([old.subarray(0,starts[0].index),Buffer.from(note),old.subarray(ends[0].index+END.length)]):Buffer.concat([old,Buffer.from(old.length?'\n\n':''),Buffer.from(note),Buffer.from('\n')]);
}
function executable(name, env) {
  for(const directory of (env.PATH||'').split(delimiter))for(const suffix of process.platform==='win32'?['.exe','.cmd','.bat','']:['']) {
    const path=join(directory,name+suffix);
    try { if(fs.statSync(path).isFile()){fs.accessSync(path,fs.constants.X_OK);return path;} } catch {}
  }
  return null;
}
function json(result) { try{return JSON.parse(result.stdout);}catch{return null;} }
function succeeded(result) { return !result.error&&result.status===0; }
// Capture CLI output: metadata and authentication errors may contain credentials.
function cli(path, args, env, cwd) {
  return spawnSync(path,args,{env,cwd,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:60000,maxBuffer:4*1024*1024,shell:process.platform==='win32'});
}
function notePlan(target, note) {
  const stat=fs.lstatSync(target,{throwIfNoEntry:false});
  if(stat&&!stat.isFile())throw Error('Instruction target must be a regular file; no files changed.');
  const old=stat?fs.readFileSync(target):Buffer.alloc(0),next=replaceNote(old,note);
  return {target,stat,old,next,action:old.equals(next)?'unchanged':stat?(old.includes(Buffer.from(START))?'update':'append'):'create'};
}
function writeNote(plan) {
  const {target,stat,old,next}=plan,now=fs.lstatSync(target,{throwIfNoEntry:false});
  if(!!now!==!!stat||(now&&(!now.isFile()||!fs.readFileSync(target).equals(old))))throw Error('Instruction file changed during setup; retry after reviewing it. The note was not changed.');
  if(plan.action==='unchanged')return;
  fs.mkdirSync(dirname(target),{recursive:true});
  const temp=target+'.whatworks-'+randomUUID();
  try{fs.writeFileSync(temp,next,{flag:'wx',mode:stat?stat.mode:0o600});fs.renameSync(temp,target);}
  finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}
}
function codexSetup(run, name, endpoint, dry, log) {
  if(dry){log(`[dry-run] MCP ${name}: check existing connection; add or replace if needed (${endpoint}).`);return 'mcp';}
  const current=run(['mcp','get',name,'--json']),existing=json(current);
  const matches=succeeded(current)&&existing?.transport?.url===endpoint&&existing.enabled!==false;
  const action=matches?'unchanged':existing?'replace':'add';
  if(!matches&&!succeeded(run(['mcp','add',name,'--url',endpoint])))throw Error('Codex could not add the MCP server; the note was not changed.');
  log(`MCP ${name}: ${matches?'unchanged':action==='add'?'added':'replaced'} (${endpoint}).`);
  log(`Undo MCP: codex mcp remove ${name}`);
  return 'mcp';
}
function claudeMcp(result, endpoint) {
  const metadata=result.stdout||'';
  const existing=succeeded(result)&&/^\s*URL:/m.test(metadata);
  const userScope=/^\s*Scope: User config(?: \(|$)/m.test(metadata);
  return {existing,userScope,matches:existing&&userScope&&metadata.split(/\r?\n/).some(line=>line.trim()==='URL: '+endpoint)&&/^\s*Type: http\s*$/m.test(metadata)};
}
function claudeSetup(run, name, origin, dry, log) {
  const endpoint=origin+'/mcp/login';
  // Even metadata commands in Claude Code can write a first-use ID and backups.
  // A dry run therefore describes conditional actions without invoking any CLI.
  if(dry) {
    log(origin==='https://whatworks.dev'?`[dry-run] Claude Code: check ${PLUGIN}; install from whatworksdev/plugins if needed; MCP fallback if unavailable.`:'[dry-run] Claude Code: custom origin uses MCP (plugin endpoint is fixed).');
    log(`[dry-run] MCP ${name}: check existing connection; add or replace if needed (${endpoint}).`);
    return origin==='https://whatworks.dev'?'plugin':'mcp';
  }
  const plugins=run(['plugin','list','--json']),installed=json(plugins);
  const plugin=Array.isArray(installed)?installed.find(p=>p.id===PLUGIN&&p.scope==='user'):null;
  if(origin==='https://whatworks.dev'&&plugin) {
    if(plugin.enabled===false) {
      if(!succeeded(run(['plugin','enable',PLUGIN,'--scope','user'])))throw Error('Claude Code could not enable the installed plugin; the note was not changed.');
    }
    log(`Claude Code plugin: ${plugin.enabled===false?'enabled':'unchanged'} (${PLUGIN}).`);
    log(`Undo plugin: claude plugin uninstall ${PLUGIN} --scope user`);
    return 'plugin';
  }
  // Reuse a previous MCP fallback rather than retrying installation on every run.
  const current=run(['mcp','get',name]);
  const {existing,userScope,matches}=claudeMcp(current,endpoint);
  if(matches) {
    log(`Claude Code MCP ${name}: unchanged (${endpoint}).`);
    log(`Undo MCP: claude mcp remove ${name} --scope user`);
    return 'mcp';
  }
  if(origin==='https://whatworks.dev') {
    log('Claude Code: trying plugin from whatworksdev/plugins.');
    if(succeeded(run(['plugin','marketplace','add','whatworksdev/plugins']))&&succeeded(run(['plugin','install',PLUGIN,'--scope','user']))) {
      const verified=run(['plugin','list','--json']),list=json(verified);
      if(!succeeded(verified)||!Array.isArray(list)||!list.some(p=>p.id===PLUGIN&&p.scope==='user'&&p.enabled!==false))throw Error('Claude Code did not confirm the installed plugin; the note was not changed.');
      log(`Claude Code plugin: installed (${PLUGIN}).`);
      log(`Undo plugin: claude plugin uninstall ${PLUGIN} --scope user`);
      log('Marketplace added or already present; remove it only if unused: claude plugin marketplace remove whatworks');
      return 'plugin';
    }
    log('Claude Code plugin unavailable; using MCP fallback.');
  } else log('Claude Code: custom origin uses MCP (plugin endpoint is fixed).');
  if(existing) {
    if(!userScope)throw Error('A project or managed MCP entry has this name; resolve it first. The note was not changed.');
    if(!succeeded(run(['mcp','remove',name,'--scope','user'])))throw Error('Claude Code could not remove the previous user MCP entry; the note was not changed.');
  }
  if(!succeeded(run(['mcp','add','--transport','http','--scope','user',name,endpoint])))throw Error('Claude Code could not add the MCP server; the note was not changed.');
  // Confirm with the CLI before writing the note. This also lets Claude finish its
  // first-use configuration (including its local user ID) during the first run.
  if(!claudeMcp(run(['mcp','get',name]),endpoint).matches)throw Error('Claude Code did not confirm the user MCP entry; the note was not changed.');
  log(`Claude Code MCP ${name}: ${existing?'replaced':'added'} (${endpoint}).`);
  log(`Undo MCP: claude mcp remove ${name} --scope user`);
  return 'mcp';
}
export function init(args,{env=process.env,cwd=process.cwd(),log=console.log}={}) {
  if(args[0]!=='init')throw Error('Usage: npx -y github:whatworksdev/cli init [--client codex|claude-code] [--project] [--dry-run] [--origin <URL>]');
  let project=false,dry=false,origin='https://whatworks.dev',selected;
  for(let i=1;i<args.length;i++) {
    if(args[i]==='--project')project=true;
    else if(args[i]==='--dry-run')dry=true;
    else if(args[i]==='--origin'&&args[i+1])origin=args[++i];
    else if(args[i]==='--client'&&['codex','claude-code'].includes(args[i+1]))selected=args[++i];
    else throw Error('Unknown or incomplete option: '+args[i]);
  }
  const url=new URL(origin);
  if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||!(url.protocol==='https:'||(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname))))throw Error('Origin must be HTTPS, or HTTP loopback, without credentials or a path.');
  origin=url.origin;
  const name=url.hostname.startsWith('staging.')?'whatworks-staging':['localhost','127.0.0.1','[::1]'].includes(url.hostname)?'whatworks-local':'whatworks';
  const home=env.HOME||env.USERPROFILE||homedir();
  const clients=[['codex','codex'],['claude-code','claude']].filter(([id])=>!selected||selected===id).map(([id,command])=>({id,path:executable(command,env)})).filter(c=>c.path);
  if(!clients.length)throw Error('No supported client CLI found on PATH'+(selected?': '+selected:' (Codex or Claude Code)')+'. No files changed.');
  const others=['gemini','cursor','code','windsurf','devin'].filter(client=>executable(client,env));
  log('Other clients detected (left untouched): '+(others.join(', ')||'none'));
  const results=[],errors=[];
  for(const {id,path} of clients) {
    try {
      log('Detected '+(id==='codex'?'Codex':'Claude Code')+' CLI.');
      const target=id==='codex'?join(project?cwd:resolve(env.CODEX_HOME||join(home,'.codex')),'AGENTS.md'):project?join(cwd,'CLAUDE.md'):join(resolve(env.CLAUDE_CONFIG_DIR||join(home,'.claude')),'rules/whatworks.md');
      const note=id==='codex'?NOTE:CLAUDE_NOTE,plan=notePlan(target,note);
      const run=argv=>cli(path,argv,env,cwd);
      const method=id==='codex'?codexSetup(run,name,origin+'/mcp/login',dry,log):claudeSetup(run,name,origin,dry,log);
      if(dry) {
        log(`[dry-run] Note ${target}: ${plan.action}`);
        log('Proposed marked block:\n'+note);
      } else {
        writeNote(plan);
        log(`Note ${target}: ${plan.action==='create'?'created':plan.action==='update'?'updated inside WhatWorks markers':plan.action==='append'?'appended marked block; existing bytes preserved':plan.action}.`);
        if(plan.action!=='unchanged')log('Installed marked block:\n'+note);
        log(`Restart ${id==='codex'?'Codex':'Claude Code'} to load the note; remove its marked block to undo it.`);
      }
      results.push({client:id,target,method,noteChanged:plan.action!=='unchanged',dryRun:dry});
    } catch(error) { errors.push(id+': '+error.message);log('Setup failed for '+id+': '+error.message); }
  }
  if(!dry&&results.some(r=>r.client==='claude-code')) {
    const plugin=results.some(r=>r.client==='claude-code'&&r.method==='plugin');
    log(plugin?'To sign in, run /whatworks:login inside Claude Code; init cannot run that slash command.':`To sign in, run claude mcp login ${name} in an interactive terminal; init does not start Claude Code sign-in.`);
  }
  if(errors.length)throw Error(errors.join('; ')+' Other detected clients were processed; rerun init after fixing the error.');
  return results;
}
export function main() {
  try { init(process.argv.slice(2)); } catch(error) { console.error('WhatWorks init: '+error.message);process.exitCode=1; }
}
if(process.argv[1]&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url)))main();
