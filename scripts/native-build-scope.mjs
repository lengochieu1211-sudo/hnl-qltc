import {readFileSync,appendFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

// Conservative first phase: pure styling only. TS/TSX, data, native bridge,
// permissions, dependencies, public assets, config, new/deleted files and
// unfamiliar changes always require a native build. Never skip main/manual.
const stylingFiles = new Set(['src/index.css']);
const sha = v => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v) && !/^0+$/.test(v);

export function decideNativeBuild({eventName,ref,repository,event,head,changes,ancestor}) {
  const build = reason => ({buildNative:true,reason});
  if (repository !== 'lengochieu1211-sudo/hnl-qltc') return build('unverified repository');
  if (!sha(head) || !ancestor) return build('unverified diff');
  if (eventName === 'push') {
    if (ref !== 'refs/heads/dev' || event.ref !== ref || event.forced !== false || event.deleted !== false ||
        event.created !== false || !sha(event.before) || event.after !== head)
      return build('not a verified ordinary DEV push');
  } else if (eventName === 'pull_request') {
    const pr=event.pull_request;
    if (pr?.base?.ref !== 'dev' || pr?.base?.repo?.full_name !== repository ||
        pr?.head?.repo?.full_name !== repository || !sha(pr?.base?.sha) || !sha(pr?.head?.sha))
      return build('not a same-repository DEV PR');
  } else return build('manual or other event');
  if (!Array.isArray(changes) || !changes.length) return build('empty or unavailable diff');
  if (!changes.every(c=>c.status==='M' && stylingFiles.has(c.path))) return build('native-sensitive or unknown change');
  return {buildNative:false,reason:'DEV styling-only; existing native offline bundle unchanged until explicit rebuild'};
}

export function parseNameStatus(raw) {
  if (!raw.endsWith('\0')) throw Error('invalid diff');
  const fields=raw.split('\0');fields.pop();
  if(fields.length%2)throw Error('invalid diff records');
  const out=[];
  for(let i=0;i<fields.length;i+=2){
    if(!/^[AMDTUXB]$/.test(fields[i])||!fields[i+1])throw Error('unsupported diff record');
    out.push({status:fields[i],path:fields[i+1]});
  }
  return out;
}

function main(){
  let decision={buildNative:true,reason:'classification unavailable'};
  try{
    const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
    const eventName=process.env.GITHUB_EVENT_NAME,ref=process.env.GITHUB_REF,repository=process.env.GITHUB_REPOSITORY;
    const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:8*1024*1024});
    const head=git('rev-parse','HEAD').trim();
    if(head!==process.env.GITHUB_SHA)throw Error('checkout mismatch');
    const base=eventName==='push'?event.before:eventName==='pull_request'?event.pull_request?.base?.sha:null;
    if(!sha(base)||!sha(head))throw Error('missing exact diff endpoints');
    git('merge-base','--is-ancestor',base,head);
    if(eventName==='pull_request'){
      // Checkout must be the PR merge commit with the event's exact base and head.
      const parents=git('show','-s','--format=%P',head).trim().split(' ');
      if(parents.length!==2||parents[0]!==base||parents[1]!==event.pull_request.head.sha)throw Error('PR merge mismatch');
    }
    const changes=parseNameStatus(git('diff','--name-status','--no-renames','-z',base,head,'--'));
    decision=decideNativeBuild({eventName,ref,repository,event,head,changes,ancestor:true});
  }catch{ /* fail closed: a missing or ambiguous diff must build native */ }
  console.log('Native scope: '+decision.reason+'; build_native='+decision.buildNative);
  appendFileSync(process.env.GITHUB_OUTPUT,'build_native='+decision.buildNative+'\n');
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,'### Native build scope\n'+decision.reason+'\n');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)main();
