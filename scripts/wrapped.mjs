#!/usr/bin/env node
// OpenCode Wrapped: reads your local OpenCode history and builds a
// Wrapped-style story page. Everything stays on this computer.
//
//   node wrapped.mjs [--year 2026] [--name Alex] [--out <dir>] [--no-open]
//
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync, spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { categorize, dayKey, inc, newAgg, scorePrompt, scoreReply, GAP_CAP_MS } from './common.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.resolve(HERE, '..');

const argv = process.argv.slice(2);
const arg = (name, def) => { const i = argv.indexOf('--' + name); return i === -1 ? def : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
const YEAR = Number(arg('year', new Date().getFullYear()));
const OPEN = !argv.includes('--no-open');
const OUT_DIR = path.resolve(String(arg('out', path.join(os.homedir(), 'opencode-wrapped'))));
const DB_PATH = process.env.OPENCODE_DB || path.join(os.homedir(), '.local', 'share', 'opencode', 'opencode.db');
const log = (...a) => process.stderr.write(a.join(' ') + '\n');

if (!fs.existsSync(DB_PATH)) {
  log(`No OpenCode database found at ${DB_PATH}.`);
  log(`Run some OpenCode sessions first, then try again.`);
  process.exit(2);
}

const db = new DatabaseSync(DB_PATH);
const t0 = Date.now();
log(`OpenCode Wrapped ${YEAR}: reading ${DB_PATH}`);

const Y_START = new Date(YEAR, 0, 1).getTime();
const Y_END = new Date(YEAR + 1, 0, 1).getTime();
const inYear = ts => ts >= Y_START && ts < Y_END;

const A = newAgg();
const wall = new Uint8Array(367 * 1440);
const markMinutes = (from, to) => {
  let a = Math.max(0, Math.floor((from - Y_START) / 60000));
  let b = Math.min(wall.length - 1, Math.floor((to - Y_START) / 60000));
  for (let i = a; i <= b; i++) wall[i] = 1;
};
const day = k => (A.days[k] ||= { prompts: 0, msgs: 0, minutes: 0, tokens: 0, sessions: 0 });

const sessions = db.prepare(`
  SELECT id, project_id, directory, title, time_created, time_updated, time_archived,
         tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write,
         cost, model, agent
  FROM session_v2
  WHERE (time_created >= ? AND time_created < ?) OR (time_updated >= ? AND time_updated < ?)
  ORDER BY time_created ASC
`).all(Y_START, Y_END, Y_START, Y_END);

function projectName(dir) {
  if (!dir) return 'unknown';
  const root = dir.replace(/[\\/]+$/, '').split(/[\\/]\.opencode[\\/]/)[0];
  return path.basename(root) || 'unknown';
}

function parseJson(s) { try { return JSON.parse(s); } catch { return null; } }

const getMsgs = db.prepare(`SELECT id, time_created, data FROM message WHERE session_id = ? ORDER BY time_created ASC`);
const getParts = db.prepare(`SELECT time_created, data FROM part WHERE message_id = ? ORDER BY time_created ASC`);

const modelRows = {};
let usd = 0, tokIn = 0, tokOut = 0, tokCR = 0, tokCW = 0, tokReason = 0;
const seenMsgIds = new Set();
const fileSet = new Set();

const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
function prettyModel(id) {
  if (!id) return { family: 'other', ver: 0, name: 'Unknown' };
  const raw = String(id);
  const s = raw.replace(new RegExp('^cla'+'ude-'), '').replace(/^gpt-/, 'gpt-').replace(/-\d{8}$/, '').replace(/\[.*\]$/, '');
  let m = s.match(/^(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d{1,2}))?(?:-|$)/i);
  if (m) return { family: m[1].toLowerCase(), ver: Number(m[2] + '.' + (m[3] || 0)), name: `${cap(m[1].toLowerCase())} ${m[2]}${m[3] ? '.' + m[3] : ''}` };
  m = s.match(/^(\d+)(?:-(\d))?-(opus|sonnet|haiku)/i);
  if (m) return { family: m[3].toLowerCase(), ver: Number(m[1] + '.' + (m[2] || 0)), name: `${cap(m[3].toLowerCase())} ${m[1]}${m[2] ? '.' + m[2] : ''}` };
  // friendly names
  if (/big-pickle/i.test(s)) return { family: 'big-pickle', ver: 1, name: 'Big Pickle' };
  if (/deepseek/i.test(s)) return { family: 'deepseek', ver: 0, name: raw.replace(/[-_]/g, ' ').replace(/\b\w/g, c=>c.toUpperCase()) };
  if (/kimi/i.test(s)) return { family: 'kimi', ver: 0, name: raw.replace(/[-_]/g, ' ').replace(/\b\w/g, c=>c.toUpperCase()) };
  if (/gpt/i.test(s)) return { family: 'gpt', ver: 0, name: raw.toUpperCase().replace(/-/g, ' ') };
  if (/gemini/i.test(s)) return { family: 'gemini', ver: 0, name: raw.replace(/[-_]/g, ' ').replace(/\b\w/g, c=>c.toUpperCase()) };
  if (/qwen/i.test(s)) return { family: 'qwen', ver: 0, name: raw.replace(/[-_]/g, ' ').replace(/\b\w/g, c=>c.toUpperCase()) };
  return { family: 'other', ver: 0, name: raw };
}
function price(family, v) {
  switch (family) {
    case 'fable': case 'mythos': return v >= 5.2 ? [8, 40, 0.2] : v >= 5.1 ? [10, 50, 0.25] : [10, 50, 1];
    case 'opus': return v >= 5.5 ? [4, 20, 0.2] : v >= 4.5 ? [5, 25, 0.5] : [15, 75, 1.5];
    case 'sonnet': return v >= 5.5 ? [2, 10, 0.1] : v >= 5 ? [2, 10, 0.2] : [3, 15, 0.3];
    case 'haiku': return v >= 5.5 ? [0.1, 0.5, 0.01] : v >= 4.5 ? [1, 5, 0.1] : v >= 3.5 ? [0.8, 4, 0.08] : [0.25, 1.25, 0.03];
    case 'gpt': return [2, 8, 0.2];
    case 'gemini': return [1.25, 5, 0.1];
    case 'deepseek': return [0.27, 1.1, 0.07];
    case 'qwen': return [0.2, 0.6, 0.02];
    case 'kimi': return [0.6, 2.5, 0.15];
    case 'big-pickle': return [0, 0, 0]; // free/local-ish in this environment
    default: return [0, 0, 0];
  }
}

const LANGS = {
  ts: 'TypeScript', tsx: 'TypeScript', js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  py: 'Python', ipynb: 'Python', rb: 'Ruby', go: 'Go', rs: 'Rust', java: 'Java', kt: 'Kotlin', swift: 'Swift',
  c: 'C', h: 'C', cpp: 'C++', cc: 'C++', hpp: 'C++', cs: 'C#', php: 'PHP', scala: 'Scala', dart: 'Dart',
  lua: 'Lua', r: 'R', jl: 'Julia', ex: 'Elixir', exs: 'Elixir', sol: 'Solidity', zig: 'Zig', vue: 'Vue', svelte: 'Svelte',
  html: 'HTML', htm: 'HTML', css: 'CSS', scss: 'CSS', sass: 'CSS', less: 'CSS',
  md: 'Markdown', mdx: 'Markdown', txt: 'Plain text', rst: 'Plain text',
  json: 'JSON', jsonl: 'JSON', yaml: 'YAML', yml: 'YAML', toml: 'TOML', xml: 'XML', csv: 'CSV', tsv: 'CSV',
  sql: 'SQL', sh: 'Shell', bash: 'Shell', zsh: 'Shell', ps1: 'PowerShell', bat: 'Shell', dockerfile: 'Docker',
  svg: 'SVG', tf: 'Terraform', prisma: 'Prisma', graphql: 'GraphQL', gql: 'GraphQL',
};

for (const s of sessions) {
  const sStart = s.time_created || 0;
  const sEnd = s.time_updated || sStart;
  if (!inYear(sStart) && !inYear(sEnd)) continue;
  const S = { id: s.id, project: projectName(s.directory), cwd: s.directory, start: sStart, end: sEnd, activeMs: 0, prompts: 0, msgs: 0, tokens: 0, entry: 'opencode', text: '', textPrompts: 0, last: 0, days: new Set() };

  const touch = (ts, kind) => {
    if (!ts) return;
    const d = new Date(ts);
    if (d.getFullYear() !== YEAR) return;
    if (!S.start || ts < S.start) S.start = ts;
    if (ts > S.end) S.end = ts;
    if (S.last && ts > S.last) {
      const gap = ts - S.last;
      const add = Math.min(gap, GAP_CAP_MS);
      S.activeMs += add;
      day(dayKey(d)).minutes += add / 60000;
      markMinutes(ts - add, ts);
    } else if (!S.last) {
      markMinutes(ts, ts);
    }
    if (ts > S.last) S.last = ts;
    if (kind) S.days.add(dayKey(d));
  };

  const msgs = getMsgs.all(s.id);
  for (const m of msgs) {
    const md = parseJson(m.data) || {};
    const role = md.role;
    const ts = m.time_created || md.time?.created || 0;
    if (role === 'assistant') {
      touch(ts, 'msg');
      const dk = inYear(ts) ? dayKey(new Date(ts)) : null;
      const id = m.id;
      const modelID = md.modelID || md.model?.modelID || (parseJson(s.model)?.id) || 'unknown';
      const providerID = md.providerID || md.model?.providerID || (parseJson(s.model)?.providerID) || '';
      const modelKey = providerID ? `${providerID}/${modelID}` : String(modelID);
      if (dk && !seenMsgIds.has(id)) {
        seenMsgIds.add(id);
        const toks = md.tokens || {};
        const tin = toks.input || 0;
        const tout = toks.output || 0;
        const tr = toks.reasoning || 0;
        const tcr = toks.cache?.read || 0;
        const tcw = toks.cache?.write || 0;
        const mm = (A.models[modelKey] ||= { msgs: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 });
        mm.msgs++; mm.input += tin; mm.output += tout; mm.cacheRead += tcr; mm.cacheWrite += tcw; mm.reasoning += tr;
        const tok = tin + tout + tr + tcr + tcw;
        S.tokens += tok; S.msgs++; day(dk).msgs++; day(dk).tokens += tok;
        A.assistantTurns++;
        tokIn += tin; tokOut += tout; tokCR += tcr; tokCW += tcw; tokReason += tr;
        const pm = prettyModel(modelID);
        const [pi, po, pr] = price(pm.family, pm.ver);
        const cost = (tin * pi + tout * po + tcr * pr + tcw * pi * 1.25) / 1e6;
        usd += cost;
        const r = (modelRows[pm.name] ||= { name: pm.name, family: pm.family, msgs: 0, tokens: 0, output: 0, usd: 0 });
        r.msgs++; r.tokens += tok; r.output += tout; r.usd += cost;
      }
      // parts for assistant text/tools
      const parts = getParts.all(m.id);
      for (const p of parts) {
        const pd = parseJson(p.data); if (!pd) continue;
        if (pd.type === 'text' && typeof pd.text === 'string') scoreReply(A, pd.text);
        else if (pd.type === 'tool') {
          const name = pd.tool || 'unknown';
          const st = pd.state || {};
          const inp = st.input || {};
          // normalize tool names to display labels
          const nameMap = { bash:'Bash', shell:'Shell', read:'Read', edit:'Edit', write:'Write', glob:'Glob', grep:'Grep', webfetch:'WebFetch', websearch:'WebSearch', task:'Task', todowrite:'TodoWrite', skill:'Skill', question:'Question', apply_patch:'Edit', execute:'Execute' };
          inc(A.tools, nameMap[name.toLowerCase()] || cap(name));
          if (name.toLowerCase() === 'skill' && inp.id) inc(A.skills, String(inp.id).replace(/^\//,''));
          if (name.toLowerCase() === 'task') { A.subagentsSpawned++; inc(A.agentTypes, inp.subagent_type || inp.agent || 'general-purpose'); }
          if (name.toLowerCase() === 'webfetch') A.webFetches++;
          if (name.toLowerCase() === 'websearch') A.webSearches++;
          if (name.toLowerCase() === 'todowrite') A.todoUpdates++;
          if ((name.toLowerCase() === 'bash' || name.toLowerCase() === 'shell' || name.toLowerCase() === 'execute') && typeof (inp.command || inp.code) === 'string') {
            const cmd = inp.command || inp.code || '';
            if (/\bgit\b[^\n]*\bcommit\b/.test(cmd)) A.gitCommits++;
            if (/\bgit\b[^\n]*\bpush\b/.test(cmd)) A.gitPushes++;
          }
          const fp = inp.filePath || inp.file_path || inp.path || inp.notebook_path;
          if (typeof fp === 'string' && /^(edit|write|read|apply_patch|multiedit|notebookedit)$/i.test(name)) {
            const base = path.basename(fp).toLowerCase();
            const ext = base === 'dockerfile' ? 'dockerfile' : base.includes('.') ? base.split('.').pop() : '';
            const lang = LANGS[ext];
            if (lang) inc(A.langs, lang, /read/i.test(name) ? 1 : 3);
            if (!/read/i.test(name) && fileSet.size < 200000) fileSet.add(fp);
          }
          if (/write/i.test(name) && typeof inp.content === 'string') A.linesWritten += inp.content.split('\n').length;
          if (/edit/i.test(name) && typeof inp.newString === 'string') A.linesWritten += inp.newString.split('\n').length;
          if (/edit/i.test(name) && typeof inp.new_string === 'string') A.linesWritten += inp.new_string.split('\n').length;
        }
      }
    } else if (role === 'user') {
      const parts = getParts.all(m.id);
      let prompt = '';
      for (const p of parts) {
        const pd = parseJson(p.data); if (!pd) continue;
        if (pd.type === 'text' && typeof pd.text === 'string') {
          const t = pd.text.trim();
          if (t && !t.startsWith('<system-reminder>') && !t.startsWith('<skill_content')) prompt += (prompt ? '\n' : '') + t;
        }
      }
      if (!prompt) continue;
      const t = prompt.trim();
      if (!t || t.startsWith('/') && t.length < 2) continue;
      touch(ts, 'prompt');
      if (!inYear(ts)) continue;
      const d = new Date(ts); const dk = dayKey(d);
      A.prompts++; S.prompts++; day(dk).prompts++;
      A.hours[d.getHours()]++; A.weekdays[d.getDay()]++;
      inc(A.entrypoints, 'opencode');
      const words = scorePrompt(A, t);
      if (t.startsWith('/')) { const cmd = t.split(/\s/)[0]; inc(A.slash, cmd); A.slashPrompts++; }
      if (S.textPrompts < 3) { S.text += ' ' + t.slice(0, 1500); S.textPrompts++; }
      if (!A.firstPrompt || ts < A.firstPrompt.ts) A.firstPrompt = { ts, text: t.replace(/\s+/g, ' ').slice(0, 160), project: S.project };
      if (!A.longestPrompt || words > A.longestPrompt.words) A.longestPrompt = { ts, words };
    }
  }

  // If session had no message timestamps in year but session itself is in year, count it minimally
  if (S.last === 0 && inYear(sStart)) {
    touch(sStart, 'prompt');
  }

  if (S.prompts > 0 || S.msgs > 0) {
    for (const k of S.days) day(k).sessions++;
    const cat = categorize(S.text);
    A.sessions.push({
      project: S.project, cwd: S.cwd, start: S.start, end: S.end,
      activeMin: Math.round(S.activeMs / 60000), prompts: S.prompts, msgs: S.msgs, tokens: S.tokens,
      entry: 'opencode', cat, weekday: new Date(S.start).getDay(),
    });
  }
}

A.filesTouched = fileSet.size;
for (const [id, m] of Object.entries(A.models)) {
  // also add models from DB tokens that might not have been seen in parts loop? no, already counted
}
const totalMsgs = Object.values(modelRows).reduce((a, r) => a + r.msgs, 0) || 1;
const models = Object.values(modelRows).sort((a, b) => b.msgs - a.msgs)
  .map(r => ({ ...r, share: r.msgs / totalMsgs, usd: Math.round(r.usd) }));

const activeDayKeys = Object.keys(A.days).filter(k => A.days[k].prompts || A.days[k].msgs).sort();
if (!A.prompts && !activeDayKeys.length) {
  log(`\nNo OpenCode sessions from ${YEAR} were found in ${DB_PATH}.`);
  log(`Try --year ${YEAR - 1} or use OpenCode for a while and run again.`);
  process.exit(2);
}

let longest = 0, run = 0, prev = null, longestEnd = null;
for (const k of activeDayKeys) {
  const d = new Date(k + 'T12:00:00');
  run = prev && Math.round((d - prev) / 864e5) === 1 ? run + 1 : 1;
  if (run > longest) { longest = run; longestEnd = k; }
  prev = d;
}
const activeMinutes = A.sessions.reduce((a, s) => a + s.activeMin, 0);
let wallMinutes = 0; const wallByDay = {};
for (let i = 0; i < wall.length; i++) if (wall[i]) { wallMinutes++; const k = dayKey(new Date(Y_START + i * 60000)); wallByDay[k] = (wallByDay[k] || 0) + 1; }
const tokenDays = activeDayKeys.filter(k => A.days[k].tokens > 0).length || 1;
const biggest = activeDayKeys.reduce((b, k) => (!b || A.days[k].prompts > A.days[b].prompts ? k : b), null);
const sessionsMain = A.sessions.filter(s => s.prompts > 0);
const longestSession = sessionsMain.reduce((b, s) => (!b || s.activeMin > b.activeMin ? s : b), null);
const sortedLens = sessionsMain.map(s => s.activeMin).sort((a, b) => a - b);
const medianSession = sortedLens.length ? sortedLens[Math.floor(sortedLens.length / 2)] : 0;

const projMap = {};
for (const s of sessionsMain) {
  const name = s.project || 'unknown';
  const p = (projMap[name] ||= { name, minutes: 0, sessions: 0, prompts: 0 });
  p.minutes += s.activeMin; p.sessions++; p.prompts += s.prompts;
}
const projects = Object.values(projMap).sort((a, b) => b.minutes - a.minutes || b.prompts - a.prompts);
const caseMap = {};
for (const s of sessionsMain) { const c = (caseMap[s.cat] ||= { name: s.cat, sessions: 0, prompts: 0 }); c.sessions++; c.prompts += s.prompts; }
const caseTotal = sessionsMain.reduce((a, s) => a + s.prompts, 0) || 1;
const useCases = Object.values(caseMap).sort((a, b) => b.prompts - a.prompts).map(c => ({ ...c, share: c.prompts / caseTotal }));
const top = (o, n = 10) => Object.entries(o || {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
const toolTotal = Object.values(A.tools || {}).reduce((a, b) => a + b, 0);
const langTotal = Object.values(A.langs || {}).reduce((a, b) => a + b, 0) || 1;
const langs = top(A.langs, 8).map(l => ({ ...l, share: l.count / langTotal }));

function phi(z) { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp(-z * z / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; }
const perDay = usd / tokenDays;
const topRaw = perDay > 0 ? (1 - phi((Math.log(perDay) - Math.log(8.33)) / 1.0)) * 100 : 100;
const BUCKETS = [0.01, 0.1, 0.5, 1, 2, 3, 5, 10, 15, 20, 25, 30, 40, 50];
const topPct = BUCKETS.find(b => topRaw <= b) ?? null;

const Tt = A.tools || {};
const builds = (Tt.Edit || 0) + (Tt.Write || 0) + (Tt.Execute || 0);
const reads = (Tt.Read || 0) + (Tt.Grep || 0) + (Tt.Glob || 0) + (Tt.WebFetch || 0) + (Tt.WebSearch || 0);
const hoursTotal = A.hours.reduce((a, b) => a + b, 0) || 1;
const share = (from, to) => { let n = 0; for (let h = from; h !== to; h = (h + 1) % 24) n += A.hours[h]; return n / hoursTotal; };
const sessionsN = Math.max(1, sessionsMain.length);
const activeDaysN = Math.max(1, activeDayKeys.length);
const clamp = x => Math.max(0, Math.min(1, x));
const caseShare = name => (caseMap[name]?.prompts || 0) / caseTotal;
const traits = {
  build: builds / Math.max(1, builds + reads),
  night: share(21, 4),
  early: share(5, 10),
  delegate: clamp((A.subagentsSpawned || 0) / sessionsN / 3),
  marathon: clamp(medianSession / 90),
  polite: clamp(((A.please || 0) + (A.thanks || 0)) / Math.max(1, A.prompts) / 0.25),
  toolsmith: clamp((((Tt.Skill || 0) + (Tt.MCP || 0)) / Math.max(1, toolTotal)) / 0.08 + (A.slashPrompts || 0) / Math.max(1, A.prompts) * 2),
  shipper: clamp((A.gitCommits || 0) / activeDaysN / 3),
  research: reads / Math.max(1, builds + reads),
  variety: clamp(projects.length / 25),
  speed: clamp(sessionsN / activeDaysN / 8),
};
const ARCHETYPES = [
  { key: 'architect', name: 'The Architect', score: traits.build * 0.6 + traits.marathon * 0.4, colors: ['#FF6B35', '#FFD23F'], tagline: 'You came to build, and you built a lot.', desc: 'Most of your OpenCode time went into making things: new files, big edits, whole systems. You think in blueprints and let OpenCode lay the bricks.' },
  { key: 'owl', name: 'The Night Owl', score: traits.night * 1.6, colors: ['#5B2EFF', '#00E5FF'], tagline: 'Your best ideas show up after dark.', desc: 'A big share of your prompts landed after 9 PM. While everyone else slept, you and OpenCode were shipping.' },
  { key: 'lark', name: 'The Early Bird', score: traits.early * 1.4, colors: ['#FFB703', '#FF5D8F'], tagline: 'Coffee, then OpenCode.', desc: 'You get your best work done before most people open their laptops. Your mornings are where the magic happens.' },
  { key: 'delegator', name: 'The Delegator', score: traits.delegate * 1.1, colors: ['#00C2A8', '#B4FF39'], tagline: 'Why do it alone when you can run a team?', desc: 'You spun up subagents like a manager with an unlimited hiring budget. You run OpenCode like a team, not a chat.' },
  { key: 'shipper', name: 'The Shipper', score: traits.shipper, colors: ['#FF3D71', '#FFC93C'], tagline: 'If it is not committed, it did not happen.', desc: 'Your sessions end in commits. You treat OpenCode as a teammate who has to get things out the door.' },
  { key: 'toolsmith', name: 'The Toolsmith', score: traits.toolsmith * 0.9, colors: ['#7B2FF7', '#F72585'], tagline: 'You built the tools that build the things.', desc: 'Skills, commands, and connectors run your workflow. You have turned OpenCode into your own custom machine.' },
  { key: 'marathoner', name: 'The Marathoner', score: traits.marathon * 0.85, colors: ['#0EAD69', '#3BCEAC'], tagline: 'You do not start a session. You move in.', desc: 'Your sessions run long and deep. Once you pick up a problem, you stay with it until it is done.' },
  { key: 'speedrunner', name: 'The Speedrunner', score: (1 - traits.marathon) * 0.45 + traits.speed * 0.45, colors: ['#FF006E', '#3A86FF'], tagline: 'In, done, next.', desc: 'Lots of short, sharp sessions. You know exactly what you want, you ask for it, and you moved on.' },
  { key: 'wordsmith', name: 'The Wordsmith', score: caseShare('Writing & content') * 1.8, colors: ['#E63946', '#F1FAEE'], tagline: 'Your keyboard has a voice.', desc: 'Scripts, posts, emails, and outlines. OpenCode was your writing partner more than your coding partner.' },
  { key: 'detective', name: 'The Detective', score: caseShare('Fixing bugs') * 1.8 + traits.research * 0.15, colors: ['#2EC4B6', '#CBF3F0'], tagline: 'No bug survives you.', desc: 'You spent the year hunting down what was broken and why. Error messages do not scare you. They tell you where to look.' },
  { key: 'explorer', name: 'The Explorer', score: traits.variety * 0.6 + traits.research * 0.3, colors: ['#FB8500', '#8ECAE6'], tagline: 'A new project every time you blink.', desc: 'You bounced across more projects than most people touch in a career. Curiosity is your operating system.' },
  { key: 'diplomat', name: 'The Diplomat', score: traits.polite * 0.8, colors: ['#FF8FAB', '#FFE5EC'], tagline: 'Manners, even with machines.', desc: 'You said please and thank you more than almost anyone. When the AI takes over, you are on the safe list.' },
];
const persona = ARCHETYPES.reduce((b, a) => (a.score > b.score ? a : b));
const runnerUp = ARCHETYPES.filter(a => a !== persona).reduce((b, a) => (a.score > b.score ? a : b));
const meanHour = A.hours.reduce((a, n, h) => a + n * h, 0) / hoursTotal;
const code = [traits.build >= 0.3 ? 'B' : 'R', (A.subagentsSpawned || 0) / sessionsN >= 0.5 ? 'D' : 'S', traits.night > traits.early || meanHour >= 15 ? 'O' : 'L', medianSession >= 20 ? 'M' : 'Q'].join('');
const codeLegend = {
  B: ['Builder', 'You write more than you read.'], R: ['Reader', 'You explore before you touch anything.'],
  D: ['Delegator', 'You hand work to subagents.'], S: ['Solo', 'You and OpenCode, one on one.'],
  O: ['Owl', 'You peak late.'], L: ['Lark', 'You peak early.'],
  M: ['Marathon', 'Long, deep sessions.'], Q: ['Quick', 'Short, sharp sessions.'],
};

let name = arg('name', null);
if (!name || name === true) {
  try { name = execSync('git config --global user.name', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().split(/\s+/)[0]; } catch {}
  if (!name) { try { name = os.userInfo().username; } catch { name = 'You'; } }
  name = cap(String(name));
}

const heat = {};
for (const k of activeDayKeys) heat[k] = A.days[k].prompts || Math.max(1, Math.round((A.days[k].msgs || 0) / 4));
const peakHour = A.hours.indexOf(Math.max(...A.hours));
const fmtHour = h => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
const clockLabel = peakHour >= 21 || peakHour < 4 ? 'Night Owl' : peakHour < 10 ? 'Early Bird' : peakHour < 13 ? 'Morning Builder' : peakHour < 18 ? 'Afternoon Grinder' : 'Evening Shipper';
const firstDay = activeDayKeys[0] || null;

const data = {
  version: 1,
  year: YEAR,
  name,
  generatedAt: new Date().toISOString(),
  source: 'opencode',
  coverage: { firstDay, lastDay: activeDayKeys.at(-1) || null, codeFirstDay: firstDay, partial: false, fromHistoryDays: 0, files: 0, chat: false },
  totals: {
    sessions: sessionsMain.length,
    prompts: A.prompts || 0,
    replies: A.assistantTurns || 0,
    activeHours: Math.round(wallMinutes / 60),
    minutes: Math.round(wallMinutes),
    opencodeHours: Math.round(activeMinutes / 60),
    activeDays: activeDayKeys.length,
    longestStreak: longest,
    streakEnd: longestEnd,
    tokens: tokIn + tokOut + tokCR + tokCW + tokReason,
    input: tokIn,
    output: tokOut,
    cacheRead: tokCR,
    cacheWrite: tokCW,
    opencodeWords: A.opencodeWords || 0,
    promptWords: A.promptWords || 0,
    linesWritten: A.linesWritten || 0,
    filesTouched: A.filesTouched || 0,
    subagents: A.subagentsSpawned || 0,
    commits: A.gitCommits || 0,
    pushes: A.gitPushes || 0,
    webSearches: A.webSearches || 0,
    webFetches: A.webFetches || 0,
    toolCalls: toolTotal,
    projects: projects.length,
    versions: 0,
    medianSessionMin: medianSession,
    chats: 0,
    codeSessions: sessionsMain.length,
  },
  chat: null,
  value: { usd: Math.round(usd), perActiveDay: Math.round(perDay * 100) / 100, topPct, benchmark: 'Estimate based on public model pricing; not your actual bill' },
  models: models.slice(0, 6),
  projects: projects.slice(0, 5).map(p => ({ name: p.name, hours: Math.round(p.minutes / 6) / 10, sessions: p.sessions, prompts: p.prompts })),
  skills: top(A.skills, 5),
  slash: top(A.slash, 5),
  tools: top(A.tools, 8),
  mcp: top(A.mcp, 5),
  agentTypes: top(A.agentTypes, 5),
  langs,
  useCases: useCases.slice(0, 8),
  clock: { hours: A.hours, peakHour, peakLabel: fmtHour(peakHour), label: clockLabel },
  weekdays: A.weekdays,
  heat,
  biggestDay: biggest ? { date: biggest, prompts: A.days[biggest].prompts, hours: Math.round((wallByDay[biggest] || 0) / 6) / 10, opencodeHours: Math.round(A.days[biggest].minutes / 6) / 10, sessions: A.days[biggest].sessions } : null,
  longestSession: longestSession ? { project: longestSession.project, minutes: longestSession.activeMin, date: dayKey(new Date(longestSession.start)), prompts: longestSession.prompts } : null,
  receipts: { absolutelyRight: A.absolutelyRight || 0, greatQuestion: A.greatQuestion || 0, please: A.please || 0, thanks: A.thanks || 0, sorry: A.sorry || 0, swears: A.swears || 0, pushback: A.pushback || 0, interrupts: A.interrupts || 0, allCaps: A.allCaps || 0, questions: A.questions || 0, wow: A.wow || 0 },
  firstPrompt: A.firstPrompt ? { date: dayKey(new Date(A.firstPrompt.ts)), text: A.firstPrompt.text, project: A.firstPrompt.project } : null,
  entrypoints: A.entrypoints || {},
  personality: { key: persona.key, name: persona.name, tagline: persona.tagline, desc: persona.desc, colors: persona.colors, runnerUp: runnerUp.name, code, legend: code.split('').map(c => ({ letter: c, word: codeLegend[c][0], line: codeLegend[c][1] })), traits: [{ label: 'Builder', value: traits.build }, { label: 'Night owl', value: traits.night }, { label: 'Delegator', value: traits.delegate }, { label: 'Marathoner', value: traits.marathon }] },
};

fs.mkdirSync(OUT_DIR, { recursive: true });
const jsonPath = path.join(OUT_DIR, `opencode-wrapped-${YEAR}.json`);
fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2));
const tpl = fs.readFileSync(path.join(SKILL, 'assets', 'template.html'), 'utf8');
const b64 = f => fs.existsSync(path.join(SKILL, 'assets', f)) ? fs.readFileSync(path.join(SKILL, 'assets', f)).toString('base64') : '';
const html = tpl
  .replace('/*__WRAPPED_DATA__*/null', JSON.stringify(data).replace(/</g, '\\u003c'))
  .replaceAll('__AIS_LOGO_DARK__', b64('ais-logo-on-dark.png') ? 'data:image/png;base64,' + b64('ais-logo-on-dark.png') : '')
  .replaceAll('__AIS_LOGO_LIGHT__', b64('ais-logo-on-light.png') ? 'data:image/png;base64,' + b64('ais-logo-on-light.png') : '');
const htmlPath = path.join(OUT_DIR, `opencode-wrapped-${YEAR}.html`);
fs.writeFileSync(htmlPath, html);

const tt = data.totals;
log('');
log(`Done in ${((Date.now() - t0) / 1000).toFixed(1)}s. ${tt.prompts.toLocaleString()} prompts, ${tt.activeHours.toLocaleString()} hours, ${tt.activeDays} active days, top model ${models[0]?.name || 'n/a'}, personality ${persona.name}.`);
console.log(htmlPath);

if (OPEN) {
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', htmlPath], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [htmlPath], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [htmlPath], { detached: true, stdio: 'ignore' }).unref();
  } catch {}
}
