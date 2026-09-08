const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const CONFIG_FILE = path.join(app.getPath('userData'), 'config.json');

const DEFAULT_CONFIG = {
  items: [],
  homeAccelerator: null,
  settingsCombo: [],
  settingsHoldMs: 1200,
  autoLaunchEnabled: true,
  closeAppOnHome: true,
  wallpaper: null,
  logo: null,
};

function load() {
  try {
    const raw = fs.readFileSync(CONFIG_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_CONFIG, ...parsed };
  } catch (err) {
    return { ...DEFAULT_CONFIG };
  }
}

function save(config) {
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf-8');
}

module.exports = { load, save, CONFIG_FILE, DEFAULT_CONFIG };
