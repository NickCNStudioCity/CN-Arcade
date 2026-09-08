const { app, BrowserWindow, globalShortcut, ipcMain, dialog, Menu, shell, nativeImage } = require('electron');
const path = require('path');
const { spawn, exec } = require('child_process');
const store = require('./config-store');

Menu.setApplicationMenu(null);

let mainWindow = null;
let childWindow = null; // used when launching a website
let childProcess = null; // used when launching an app
let currentAccelerator = null;
let quitting = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    goHome();
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    fullscreen: true,
    kiosk: true,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#0a0a0f',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

function applyAutoLaunch(enabled) {
  if (process.platform !== 'win32') return;
  app.setLoginItemSettings({
    openAtLogin: !!enabled,
    path: process.execPath,
    args: app.isPackaged ? [] : [path.resolve(process.argv[1] || '.')],
  });
}

function registerHomeShortcut(accelerator) {
  if (currentAccelerator) {
    try { globalShortcut.unregister(currentAccelerator); } catch (_) {}
    currentAccelerator = null;
  }
  if (!accelerator) return { ok: true };
  try {
    const ok = globalShortcut.register(accelerator, () => {
      goHome();
    });
    if (!ok) return { ok: false, error: 'That key is already in use by Windows or another app.' };
    currentAccelerator = accelerator;
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

function closeChildWebsite() {
  if (childWindow && !childWindow.isDestroyed()) {
    childWindow.close();
  }
  childWindow = null;
}

function killChildProcess() {
  if (childProcess && childProcess.pid) {
    if (process.platform === 'win32') {
      exec(`taskkill /PID ${childProcess.pid} /T /F`);
    } else {
      try { process.kill(-childProcess.pid); } catch (_) {}
    }
  }
  childProcess = null;
}

function goHome() {
  const config = store.load();
  closeChildWebsite();
  if (config.closeAppOnHome) {
    killChildProcess();
  }
  if (mainWindow) {
    mainWindow.show();
    mainWindow.setFullScreen(true);
    mainWindow.focus();
    mainWindow.webContents.send('did-return-home');
  }
}

function launchWebsite(url) {
  closeChildWebsite();
  childWindow = new BrowserWindow({
    fullscreen: true,
    kiosk: true,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#000000',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  childWindow.setMenuBarVisibility(false);
  childWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  childWindow.loadURL(url);
  childWindow.on('closed', () => {
    childWindow = null;
  });
  if (mainWindow) mainWindow.hide();
}

function launchApp(target, args, workingDir) {
  killChildProcess();
  const cwd = workingDir && workingDir.trim().length ? workingDir : path.dirname(target);
  const parsedArgs = (args || '').match(/(?:[^\s"]+|"[^"]*")+/g) || [];
  const cleanedArgs = parsedArgs.map((a) => a.replace(/^"|"$/g, ''));
  try {
    childProcess = spawn(target, cleanedArgs, {
      cwd,
      detached: process.platform !== 'win32',
      stdio: 'ignore',
    });
  } catch (err) {
    dialog.showErrorBox('Could not launch', String(err.message || err));
    return;
  }
  childProcess.on('exit', () => {
    childProcess = null;
    goHome();
  });
  childProcess.on('error', (err) => {
    dialog.showErrorBox('Could not launch', String(err.message || err));
    childProcess = null;
    goHome();
  });
  if (mainWindow) mainWindow.hide();
}

app.whenReady().then(() => {
  const config = store.load();
  createMainWindow();
  applyAutoLaunch(config.autoLaunchEnabled);
  if (config.homeAccelerator) {
    registerHomeShortcut(config.homeAccelerator);
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('before-quit', () => {
  quitting = true;
});

app.on('window-all-closed', () => {
  // Kiosk app: never auto-quit when the main window is "closed" (close is
  // intercepted anyway); only real app.quit() from settings should exit.
});

// ---- IPC ----

ipcMain.handle('config:get', () => store.load());

ipcMain.handle('config:save', (evt, partial) => {
  const current = store.load();
  const next = { ...current, ...partial };
  store.save(next);
  if (Object.prototype.hasOwnProperty.call(partial, 'autoLaunchEnabled')) {
    applyAutoLaunch(next.autoLaunchEnabled);
  }
  return next;
});

ipcMain.handle('home:set-key', (evt, accelerator) => {
  const result = registerHomeShortcut(accelerator);
  if (result.ok) {
    const current = store.load();
    store.save({ ...current, homeAccelerator: accelerator });
  }
  return result;
});

function resizeDownIfLarger(image, { maxWidth, maxHeight } = {}) {
  const size = image.getSize();
  if (!maxWidth && !maxHeight) return image;
  if ((!maxWidth || size.width <= maxWidth) && (!maxHeight || size.height <= maxHeight)) {
    return image;
  }
  const opts = {};
  if (maxWidth && size.width >= (maxHeight ? size.height : Infinity)) opts.width = maxWidth;
  else if (maxHeight) opts.height = maxHeight;
  else opts.width = maxWidth;
  return image.resize(opts);
}

ipcMain.handle('icon:extract-from-exe', async (evt, exePath) => {
  try {
    const icon = await app.getFileIcon(exePath, { size: 'large' });
    const resized = resizeDownIfLarger(icon, { maxWidth: 128, maxHeight: 128 });
    return resized.toDataURL();
  } catch (err) {
    return null;
  }
});

ipcMain.handle('image:pick-and-encode', async (evt, opts = {}) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: opts.title || 'Choose an image',
    properties: ['openFile'],
    filters: [
      { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'ico'] },
    ],
  });
  if (result.canceled || !result.filePaths.length) return null;
  const filePath = result.filePaths[0];
  try {
    const image = nativeImage.createFromPath(filePath);
    if (image.isEmpty()) return null;
    const resized = resizeDownIfLarger(image, { maxWidth: opts.maxWidth, maxHeight: opts.maxHeight });
    return { dataUrl: resized.toDataURL(), fileName: path.basename(filePath) };
  } catch (err) {
    return null;
  }
});

ipcMain.handle('dialog:pick-executable', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose an application',
    properties: ['openFile'],
    filters: [
      { name: 'Programs', extensions: ['exe', 'lnk', 'bat'] },
      { name: 'All files', extensions: ['*'] },
    ],
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('launch:item', (evt, item) => {
  if (!item) return;
  if (item.type === 'url') {
    launchWebsite(item.target);
  } else if (item.type === 'app') {
    launchApp(item.target, item.args, item.workingDir);
  }
});

ipcMain.handle('go-home', () => {
  goHome();
});

ipcMain.handle('app:quit', () => {
  quitting = true;
  app.quit();
});

ipcMain.handle('app:open-external', (evt, url) => {
  shell.openExternal(url);
});
