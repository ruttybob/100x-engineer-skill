import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const shQuote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
// cmd.exe expands %NAME% even inside quotes. Doubling each % makes a path
// literal in a batch file, without changing the intentional %*.
const batchLiteral = (value) => value.replaceAll('%', '%%');

// The bin entry in package.json points at the 100x CLI. A DSH shell normally
// has the DSH installation's directory on PATH, not this package's bin folder.
// Prepend a per-load temporary folder whose 100x command runs the same checked
// out or installed CLI. process.execPath is already the runtime that loaded
// this plugin: Node 22+ when DSH runs on Node, or DSH's bundled Electron Node
// when it runs from the desktop app. ELECTRON_RUN_AS_NODE makes both paths run
// a script as Node instead of opening Electron.
export function installCliShim({ packageRoot, env = process.env, execPath = process.execPath, platform = process.platform, tmpRoot = os.tmpdir() }) {
  const cli = path.join(packageRoot, 'bin', '100x.mjs');
  if (!fs.existsSync(cli)) throw new Error(`100x DSH plugin: CLI entry not found at ${cli}`);

  const dir = fs.mkdtempSync(path.join(tmpRoot, 'dsh-100x-bin-'));
  const logsDir = path.join(dir, 'cursor-logs');
  const restorePath = () => {
    if (typeof env.PATH !== 'string') return;
    const separator = platform === 'win32' ? ';' : ':';
    const parts = env.PATH.split(separator).filter((part) => part !== dir);
    if (!parts.length && previous === undefined) delete env.PATH;
    else env.PATH = parts.join(separator);
  };
  let previous;
  try {
    // review-verify reads Cursor's helper-start logs unless X100_CURSOR_LOGS
    // names another folder. Give every shimmed 100x run its own empty folder,
    // so it reports unknown and can never borrow a local Cursor run's records.
    fs.mkdirSync(logsDir);
    if (platform === 'win32') {
      // cmd.exe resolves the bare command name through PATHEXT to 100x.cmd.
      // %* preserves the argument quoting the caller gave the batch file.
      const command = [
        '@echo off',
        'setlocal DisableDelayedExpansion',
        'set "ELECTRON_RUN_AS_NODE=1"',
        `set "X100_CURSOR_LOGS=${batchLiteral(logsDir)}"`,
        `"${batchLiteral(execPath)}" "${batchLiteral(cli)}" %*`,
        '',
      ].join('\r\n');
      fs.writeFileSync(path.join(dir, '100x.cmd'), command);
    } else {
      const command = [
        '#!/bin/sh',
        'export ELECTRON_RUN_AS_NODE=1',
        `export X100_CURSOR_LOGS=${shQuote(logsDir)}`,
        `exec ${shQuote(execPath)} ${shQuote(cli)} "$@"`,
        '',
      ].join('\n');
      const file = path.join(dir, '100x');
      fs.writeFileSync(file, command, { mode: 0o700 });
      fs.chmodSync(file, 0o700);
    }
    previous = env.PATH;
    const separator = platform === 'win32' ? ';' : ':';
    env.PATH = previous ? `${dir}${separator}${previous}` : dir;
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }

  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    restorePath();
    fs.rmSync(dir, { recursive: true, force: true });
  };
}
