const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_FILE = process.env.TODO_FILE || path.join(__dirname, 'todos.json');

function load(file = DEFAULT_FILE) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Could not read ${file}: invalid JSON (${err.message})`);
  }
  if (!Array.isArray(data)) {
    throw new Error(`Could not read ${file}: expected a list of tasks`);
  }
  const bad = data.findIndex(
    (t) => !t || !Number.isInteger(t.id) || t.id < 1 || typeof t.text !== 'string',
  );
  if (bad !== -1) {
    throw new Error(`Could not read ${file}: task at position ${bad + 1} is malformed`);
  }
  return data;
}

function save(file, todos) {
  // Per-process temp name so two simultaneous runs don't overwrite each other's temp file.
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(todos, null, 2) + '\n');
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

function addTask(file, text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) throw new Error('Task text cannot be empty');
  const todos = load(file);
  const id = todos.reduce((max, t) => Math.max(max, t.id), 0) + 1;
  const task = { id, text: trimmed, done: false, createdAt: new Date().toISOString() };
  todos.push(task);
  save(file, todos);
  return task;
}

function listTasks(file) {
  return load(file);
}

// Returns { task, alreadyDone }; alreadyDone is true when the task was done before this call.
function markDone(file, id) {
  const todos = load(file);
  const task = todos.find((t) => t.id === id);
  if (!task) throw new Error(`Task ${id} not found`);
  if (task.done) return { task, alreadyDone: true };
  task.done = true;
  task.doneAt = new Date().toISOString();
  save(file, todos);
  return { task, alreadyDone: false };
}

module.exports = { load, save, addTask, listTasks, markDone, DEFAULT_FILE };
