// Tiny JSON-file database. Data lives in ./data/nabz.json (a Docker volume in compose).
const fs = require('fs');
const path = require('path');
const seed = require('./seed');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'nabz.json');

let db = null;

function load() {
  if (db) return db;
  try {
    db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    db = seed();
    save();
  }
  return db;
}

function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(db, null, 2));
}

function reset() {
  db = seed();
  save();
  return db;
}

const all = () => load().patients;
const get = (id) => load().patients.find((p) => p.id === id);

function create(patient) {
  const d = load();
  const p = { id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), status: 'draft', createdAt: new Date().toISOString(), ...patient };
  d.patients.push(p);
  save();
  return p;
}

function update(id, fields) {
  const p = get(id);
  if (!p) return null;
  Object.assign(p, fields);
  save();
  return p;
}

function nextToken() {
  const d = load();
  d.nextToken = (d.nextToken || 1);
  return d.nextToken++;
}

module.exports = { all, get, create, update, reset, nextToken, save };
