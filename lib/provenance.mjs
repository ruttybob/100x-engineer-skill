import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sameModel } from './models.mjs';

// The model on a review is a name the agent writes into a note, and an app can run another model than the one it was asked for.
// Cursor writes the input of every hook it runs into its own log. For a subagentStart hook that input names the model the helper was
// started on, which is the one record of it that the agent did not write. Cursor only logs an event when some hook is set for it.
// Pi needs no hook: it keeps every session as a file, and the file of a subagent names the model it started on.
export const HOOK_SNIPPET = '{ "version": 1, "hooks": { "subagentStart": [{ "command": "true" }] } }';

const STAMP = /^\[(\d{4}-\d\d-\d\dT[\d:.]+Z)\]/;
const HOOK_LOG = /^cursor\.hooks\..*\.log$/;

// X100_CURSOR_LOGS moves the folder, and an empty one turns the check off. The tests use both.
export function cursorLogsDir() {
  if (process.env.X100_CURSOR_LOGS !== undefined) return process.env.X100_CURSOR_LOGS;
  const home = os.homedir();
  if (process.platform === 'win32') return path.join(process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming'), 'Cursor', 'logs');
  return process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support', 'Cursor', 'logs') : path.join(home, '.config', 'Cursor', 'logs');
}

// X100_PI_SESSIONS moves the folder, and an empty one turns it off. The tests use both.
export function piSessionsDir() {
  if (process.env.X100_PI_SESSIONS !== undefined) return process.env.X100_PI_SESSIONS;
  return path.join(process.env.PI_CODING_AGENT_DIR ?? path.join(os.homedir(), '.pi', 'agent'), 'sessions');
}

function hookLogs(dir, sinceMs, depth = 0) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const found = [];
  for (const entry of entries) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory() && depth < 4) found.push(...hookLogs(file, sinceMs, depth + 1));
    else if (entry.isFile() && HOOK_LOG.test(entry.name)) {
      const stat = fs.statSync(file);
      if (stat.mtimeMs >= sinceMs) found.push({ file, mtimeMs: stat.mtimeMs });
    }
  }
  return found;
}

// One block per hook run: a [timestamp] line, then "INPUT:", the JSON the hook was given, and "OUTPUT:". A block that is not a
// subagentStart is skipped before it is parsed, because most of a log is tool calls and thoughts.
export function parseHelperStarts(text) {
  const lines = text.split('\n');
  const starts = [];
  let stamp = null;
  for (let i = 0; i < lines.length; i += 1) {
    const stampLine = STAMP.exec(lines[i]);
    if (stampLine) stamp = stampLine[1];
    if (lines[i] !== 'INPUT:') continue;
    let end = i + 1;
    while (end < lines.length && lines[end] !== 'OUTPUT:') end += 1;
    const body = lines.slice(i + 1, end).join('\n');
    i = end;
    if (!body.includes('"hook_event_name": "subagentStart"')) continue;
    try {
      const payload = JSON.parse(body);
      starts.push({ at: stamp, id: payload.subagent_id, toolCallId: payload.tool_call_id ?? payload.subagent_id, model: payload.subagent_model ?? payload.model ?? null, type: payload.subagent_type ?? null, task: String(payload.task ?? '') });
    } catch {
      // A block cut off at the end of a log is not an event.
    }
  }
  return starts;
}

// Pi keeps a session as one JSONL file, a subagent's included. A subagent's header names the thread that started it, the line after
// the header holds the model, and its first user message is the task that thread gave. The file of a thread of the user's own is not a helper.
export function parsePiSession(text) {
  let header;
  try {
    header = JSON.parse(text.split('\n')[0]);
  } catch {
    return null;
  }
  if (header.type !== 'session' || !header.parentSession) return null;
  const helper = { at: header.timestamp, id: header.id, toolCallId: header.id, model: null, type: null, task: '' };
  for (const line of text.split('\n').slice(1)) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      break; // The last line of a file still being written.
    }
    if (entry.type === 'model_change' && !helper.model) helper.model = `${entry.provider}/${entry.modelId}`;
    if (entry.type === 'message' && entry.message?.role === 'user') {
      const { content } = entry.message;
      helper.task = typeof content === 'string' ? content : (content ?? []).filter((part) => part.type === 'text').map((part) => part.text).join('\n');
      break;
    }
  }
  return helper;
}

// The helpers whose session file was written since `sinceMs`. Only the head of a file is read: its three lines are at the start, and a session grows to megabytes.
function piSessions(dir, sinceMs) {
  let folders = [];
  try {
    folders = fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  } catch {
    return [];
  }
  const helpers = [];
  for (const folder of folders) {
    let names = [];
    try {
      names = fs.readdirSync(path.join(dir, folder.name));
    } catch {
      // Removed while this ran.
    }
    for (const name of names) {
      if (!name.endsWith('.jsonl')) continue;
      const file = path.join(dir, folder.name, name);
      if (fs.statSync(file).mtimeMs < sinceMs) continue;
      const head = Buffer.alloc(64 * 1024);
      const fd = fs.openSync(file, 'r');
      const read = fs.readSync(fd, head, 0, head.length, 0);
      fs.closeSync(fd);
      const helper = parsePiSession(head.subarray(0, read).toString('utf8'));
      if (helper) helpers.push(helper);
    }
  }
  return helpers;
}

// Cursor logs two starts for one helper, one under the id of the tool call and one under the helper's own id. They are one helper.
function onePerHelper(starts) {
  const byCall = new Map();
  for (const start of starts) {
    const held = byCall.get(start.toolCallId);
    if (!held || (held.id === held.toolCallId && start.id !== start.toolCallId)) byCall.set(start.toolCallId, start);
  }
  return [...byCall.values()].sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

// Helpers started in the last `hours`, oldest first, from the newest hook logs of Cursor and the session files of Pi.
export function recentHelpers({ hours = 24, now = Date.now(), logsDir = cursorLogsDir(), sessionsDir = piSessionsDir(), maxLogs = 12 } = {}) {
  const sinceMs = now - hours * 3_600_000;
  const logs = logsDir ? hookLogs(logsDir, sinceMs).sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, maxLogs) : [];
  const starts = logs.flatMap(({ file }) => parseHelperStarts(fs.readFileSync(file, 'utf8')));
  const cutoff = new Date(sinceMs).toISOString();
  return onePerHelper([...starts, ...(sessionsDir ? piSessions(sessionsDir, sinceMs) : [])]).filter((start) => !start.at || start.at >= cutoff);
}

// ok means the app ran the model that was asked for. mismatch means it ran another one. unknown means the log cannot say.
export function verifyHelper(helpers, { requested, taskHas = null }) {
  const matching = helpers.filter((helper) => !taskHas || helper.task.includes(taskHas));
  const helper = matching.at(-1);
  if (!helper) {
    const why = helpers.length ? `${helpers.length} helpers are in the log and none was started with ${taskHas ? `a task that names ${taskHas}` : 'a task'}` : 'the log holds no helper start';
    return { status: 'unknown', requested, why };
  }
  const status = helper.model && sameModel(helper.model, requested) ? 'ok' : helper.model ? 'mismatch' : 'unknown';
  return { status, requested, ran: helper.model, id: helper.id, startedAt: helper.at, ...(status === 'unknown' ? { why: 'the log names no model for that helper' } : {}) };
}

// "composer-2.5-fast x6, muse-wonder-1.0-xhigh x2", the most used first.
export function tally(helpers) {
  const counts = new Map();
  for (const helper of helpers) counts.set(helper.model ?? 'no model named', (counts.get(helper.model ?? 'no model named') ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([model, count]) => `${model} x${count}`).join(', ');
}
