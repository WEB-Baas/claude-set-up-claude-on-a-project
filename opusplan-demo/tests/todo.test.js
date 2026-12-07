const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const store = require('../todo-store');

const CLI = path.join(__dirname, '..', 'todo.js');
let dir;
let file;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-test-'));
  file = path.join(dir, 'todos.json');
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function run(...args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    env: { ...process.env, TODO_FILE: file },
    encoding: 'utf8',
  });
}

test('missing file loads as an empty list', () => {
  assert.deepEqual(store.load(file), []);
});

test('addTask then listTasks returns the task', () => {
  const task = store.addTask(file, '  Buy milk ');
  assert.equal(task.text, 'Buy milk');
  assert.equal(task.done, false);
  assert.deepEqual(store.listTasks(file), [task]);
});

test('ids keep increasing', () => {
  const a = store.addTask(file, 'a');
  const b = store.addTask(file, 'b');
  assert.equal(b.id, a.id + 1);
});

test('empty text is rejected', () => {
  assert.throws(() => store.addTask(file, '   '), /empty/);
});

test('markDone sets done and persists', () => {
  const { id } = store.addTask(file, 'a');
  const { task: done, alreadyDone } = store.markDone(file, id);
  assert.equal(done.done, true);
  assert.equal(alreadyDone, false);
  assert.equal(store.load(file)[0].done, true);
});

test('markDone on a finished task reports alreadyDone and keeps doneAt', () => {
  const { id } = store.addTask(file, 'a');
  const first = store.markDone(file, id).task;
  const again = store.markDone(file, id);
  assert.equal(again.alreadyDone, true);
  assert.equal(again.task.doneAt, first.doneAt);
});

test('markDone on an unknown id throws', () => {
  assert.throws(() => store.markDone(file, 99), /not found/);
});

test('corrupt file gives a clear error', () => {
  fs.writeFileSync(file, '{oops');
  assert.throws(() => store.load(file), /invalid JSON/);
});

test('valid JSON that is not a list is reported as such, not as invalid JSON', () => {
  fs.writeFileSync(file, '{}');
  assert.throws(() => store.load(file), (err) => /expected a list/.test(err.message) && !/invalid JSON/.test(err.message));
});

test('malformed entries are rejected instead of producing NaN ids', () => {
  for (const entry of [{ text: 'no id' }, { id: 'x', text: 'a' }, { id: 1 }, null, 5]) {
    fs.writeFileSync(file, JSON.stringify([entry]));
    assert.throws(() => store.load(file), /malformed/);
    assert.throws(() => store.addTask(file, 'new'), /malformed/);
  }
});

test('save leaves no temp files behind', () => {
  store.addTask(file, 'a');
  store.addTask(file, 'b');
  assert.deepEqual(fs.readdirSync(dir), ['todos.json']);
});

test('save cleans up its temp file when the write fails', () => {
  const missing = path.join(dir, 'no-such-dir', 'todos.json');
  assert.throws(() => store.save(missing, []));
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('concurrent CLI adds do not corrupt the file', async () => {
  const { spawn } = require('node:child_process');
  const runs = Array.from({ length: 5 }, (_, i) => new Promise((resolve) => {
    const p = spawn(process.execPath, [CLI, 'add', `task ${i}`], { env: { ...process.env, TODO_FILE: file } });
    p.on('close', resolve);
  }));
  await Promise.all(runs);
  // Concurrent read-modify-write may still lose tasks (known limitation), but the file must stay valid.
  const todos = store.load(file);
  assert.ok(todos.length >= 1);
  assert.equal(new Set(todos.map((t) => t.id)).size, todos.length);
  assert.deepEqual(fs.readdirSync(dir), ['todos.json']);
});

test('CLI add, list and done', () => {
  assert.match(run('add', 'Buy', 'milk').stdout, /Added #1: Buy milk/);
  assert.match(run('list').stdout, /\[ \] 1 {2}Buy milk/);
  assert.match(run('done', '1').stdout, /Done #1: Buy milk/);
  assert.match(run('list').stdout, /\[x\] 1 {2}Buy milk/);
});

test('CLI says when a task was already done', () => {
  run('add', 'a');
  run('done', '1');
  const again = run('done', '1');
  assert.equal(again.status, 0);
  assert.match(again.stdout, /Already done #1: a/);
});

test('CLI list keeps ids aligned once they reach two digits', () => {
  for (let i = 1; i <= 10; i++) run('add', `task ${i}`);
  const lines = run('list').stdout.trimEnd().split('\n');
  assert.equal(lines.length, 10);
  assert.equal(lines[0], '[ ]  1  task 1');
  assert.equal(lines[9], '[ ] 10  task 10');
  assert.equal(new Set(lines.map((l) => l.indexOf('task'))).size, 1);
});

test('CLI reports errors with exit code 1', () => {
  const bad = run('done', 'abc');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /positive number/);
  assert.equal(run('done', '99').status, 1);
  assert.equal(run('nope').status, 1);
});
