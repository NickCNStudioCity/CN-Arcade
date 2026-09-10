(() => {
  const api = window.cnarcade;

  let config = null;
  let focusIndex = 0;
  const heldCodes = new Set();
  let comboTimer = null;
  let comboStart = 0;
  let comboRaf = null;

  const grid = document.getElementById('grid');
  const emptyState = document.getElementById('empty-state');
  const settingsEl = document.getElementById('settings');
  const comboOverlay = document.getElementById('combo-overlay');
  const comboFill = document.getElementById('combo-fill');
  const modalRoot = document.getElementById('modal-root');

  const TILE_COLORS = ['#7c5cff', '#ff5c8a', '#33c2a3', '#ff9f43', '#4d9eff', '#c85cff'];

  function colorFor(name) {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return TILE_COLORS[h % TILE_COLORS.length];
  }

  async function refreshConfig() {
    config = await api.getConfig();
    renderGrid();
    renderSettingsFields();
    applyAppearance();
  }

  function applyAppearance() {
    const wallpaperEl = document.getElementById('wallpaper-bg');
    if (config.wallpaper) {
      wallpaperEl.style.backgroundImage = `url("${config.wallpaper}")`;
      wallpaperEl.classList.remove('no-image');
    } else {
      wallpaperEl.style.backgroundImage = '';
      wallpaperEl.classList.add('no-image');
    }
    const logoEl = document.getElementById('logo');
    if (config.logo) {
      logoEl.src = config.logo;
      logoEl.classList.remove('hidden');
    } else {
      logoEl.src = '';
      logoEl.classList.add('hidden');
    }
  }

  function renderGrid() {
    grid.innerHTML = '';
    const items = config.items || [];
    emptyState.classList.toggle('hidden', items.length > 0);
    items.forEach((item, i) => {
      const tile = document.createElement('div');
      tile.className = 'tile' + (i === focusIndex ? ' focused' : '');
      tile.tabIndex = -1;
      tile.dataset.index = String(i);
      let badge;
      if (item.icon) {
        badge = document.createElement('img');
        badge.className = 'tile-icon';
        badge.src = item.icon;
      } else {
        badge = document.createElement('div');
        badge.className = 'tile-badge';
        badge.style.background = colorFor(item.name || '?');
        badge.textContent = (item.name || '?').trim().charAt(0).toUpperCase();
      }
      const label = document.createElement('div');
      label.className = 'tile-name';
      label.textContent = item.name;
      const typeTag = document.createElement('div');
      typeTag.className = 'tile-type';
      typeTag.textContent = item.type === 'url' ? 'Web' : 'App';
      tile.appendChild(typeTag);
      tile.appendChild(badge);
      tile.appendChild(label);
      tile.addEventListener('click', () => {
        focusIndex = i;
        launchFocused();
      });
      grid.appendChild(tile);
    });
    if (focusIndex >= items.length) focusIndex = Math.max(0, items.length - 1);
  }

  function moveFocus(delta) {
    const items = config.items || [];
    if (!items.length) return;
    focusIndex = (focusIndex + delta + items.length) % items.length;
    renderGrid();
  }

  function moveFocusGrid(dx, dy) {
    const items = config.items || [];
    if (!items.length) return;
    const cols = Math.max(1, Math.floor(grid.clientWidth / 248));
    let next = focusIndex + dx + dy * cols;
    if (next < 0) next = 0;
    if (next > items.length - 1) next = items.length - 1;
    focusIndex = next;
    renderGrid();
  }

  function launchFocused() {
    const items = config.items || [];
    const item = items[focusIndex];
    if (!item) return;
    api.launchItem(item);
  }

  // ---- keyboard navigation + combo detection ----

  function keyToAccelerator(e) {
    const key = e.key;
    const map = {
      ' ': 'Space', 'Enter': 'Return', 'Escape': 'Escape',
      'ArrowUp': 'Up', 'ArrowDown': 'Down', 'ArrowLeft': 'Left', 'ArrowRight': 'Right',
      'Backspace': 'Backspace', 'Delete': 'Delete', 'Insert': 'Insert', 'Tab': 'Tab',
      'Home': 'Home', 'End': 'End', 'PageUp': 'PageUp', 'PageDown': 'PageDown',
    };
    if (map[key]) return map[key];
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(key)) return key;
    if (/^[a-zA-Z0-9]$/.test(key)) return key.toUpperCase();
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(key)) return null;
    if (key.length === 1) return key;
    return null;
  }

  let listeningForHome = null; // callback
  let listeningForCombo = false;
  let comboCapture = new Set();
  let comboBaseline = new Set(); // ids already held when capture started (e.g. the button used to open the dialog)
  let comboCaptureTimer = null;

  function isFallbackOverride(e) {
    return e.ctrlKey && e.altKey && e.shiftKey && e.code === 'KeyS';
  }

  window.addEventListener('keydown', (e) => {
    if (listeningForHome) {
      e.preventDefault();
      const accel = keyToAccelerator(e);
      if (accel) {
        listeningForHome(accel);
        listeningForHome = null;
      }
      return;
    }

    if (listeningForCombo) {
      e.preventDefault();
      comboCapture.add(e.code);
      renderComboCaptureDisplay();
      clearTimeout(comboCaptureTimer);
      comboCaptureTimer = setTimeout(() => finishComboCapture(), 500);
      return;
    }

    heldCodes.add(e.code);

    if (isFallbackOverride(e)) {
      openSettings();
      return;
    }

    if (!settingsEl.classList.contains('hidden')) return; // settings open, don't nav grid

    checkComboHeld();

    if (e.code === 'ArrowLeft') { e.preventDefault(); moveFocusGrid(-1, 0); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); moveFocusGrid(1, 0); }
    else if (e.code === 'ArrowUp') { e.preventDefault(); moveFocusGrid(0, -1); }
    else if (e.code === 'ArrowDown') { e.preventDefault(); moveFocusGrid(0, 1); }
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); launchFocused(); }
  });

  window.addEventListener('keyup', (e) => {
    heldCodes.delete(e.code);
    cancelComboHold();
  });

  window.addEventListener('blur', () => {
    heldCodes.clear();
    cancelComboHold();
  });

  function gamepadHeldIds() {
    const ids = [];
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad) continue;
      pad.buttons.forEach((b, i) => { if (b && b.pressed) ids.push('GP' + i); });
    }
    return ids;
  }

  function currentHeldIds() {
    const ids = new Set(heldCodes);
    gamepadHeldIds().forEach((id) => ids.add(id));
    return ids;
  }

  function checkComboHeld() {
    const combo = config.settingsCombo || [];
    if (!combo.length) return;
    const held = currentHeldIds();
    const allHeld = combo.every((c) => held.has(c));
    if (allHeld && !comboTimer) {
      startComboHold();
    }
  }

  function startComboHold() {
    comboStart = performance.now();
    comboOverlay.classList.remove('hidden');
    const holdMs = config.settingsHoldMs || 1200;
    const tick = () => {
      const elapsed = performance.now() - comboStart;
      const pct = Math.min(1, elapsed / holdMs);
      comboFill.style.strokeDashoffset = String(283 - 283 * pct);
      const combo = config.settingsCombo || [];
      const held = currentHeldIds();
      const stillHeld = combo.every((c) => held.has(c));
      if (!stillHeld) { cancelComboHold(); return; }
      if (pct >= 1) {
        cancelComboHold();
        openSettings();
        return;
      }
      comboRaf = requestAnimationFrame(tick);
    };
    comboTimer = true;
    comboRaf = requestAnimationFrame(tick);
  }

  function cancelComboHold() {
    comboTimer = null;
    if (comboRaf) cancelAnimationFrame(comboRaf);
    comboRaf = null;
    comboOverlay.classList.add('hidden');
    comboFill.style.strokeDashoffset = '283';
  }

  // ---- gamepad polling (bonus nav for joystick-mode hardware) ----

  function getFocusableEls(container) {
    return Array.from(container.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter((el) => el.offsetParent !== null);
  }

  function gpMoveFocus(container, delta) {
    const els = getFocusableEls(container);
    if (!els.length) return;
    const idx = els.indexOf(document.activeElement);
    const next = (idx + delta + els.length) % els.length;
    els[next].focus();
  }

  function gpFocusFirst(container) {
    const els = getFocusableEls(container);
    if (els.length) els[0].focus();
  }

  function gpActivateFocused(container) {
    const els = getFocusableEls(container);
    const el = document.activeElement;
    if (!el || !els.includes(el)) return;
    if (el.tagName === 'INPUT' && el.type === 'checkbox') el.click();
    else if (el.tagName === 'BUTTON') el.click();
    else el.focus();
  }

  const gpState = { lastMove: 0, lastButtons: [] };
  function pollGamepads() {
    if (listeningForCombo) {
      const pressed = gamepadHeldIds().filter((id) => !comboBaseline.has(id));
      if (pressed.length) {
        pressed.forEach((id) => comboCapture.add(id));
        renderComboCaptureDisplay();
        clearTimeout(comboCaptureTimer);
        comboCaptureTimer = setTimeout(() => finishComboCapture(), 500);
      }
      requestAnimationFrame(pollGamepads);
      return;
    }

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const now = performance.now();

    if (!listeningForHome && settingsEl.classList.contains('hidden') && modalRoot.children.length === 0) {
      checkComboHeld();
    }

    for (const pad of pads) {
      if (!pad) continue;
      if (listeningForHome) continue;
      const ax = pad.axes[0] || 0;
      const ay = pad.axes[1] || 0;
      const dpadLeft = pad.buttons[14] && pad.buttons[14].pressed;
      const dpadRight = pad.buttons[15] && pad.buttons[15].pressed;
      const dpadUp = pad.buttons[12] && pad.buttons[12].pressed;
      const dpadDown = pad.buttons[13] && pad.buttons[13].pressed;
      const aBtn = pad.buttons[0] && pad.buttons[0].pressed;
      const bBtn = pad.buttons[1] && pad.buttons[1].pressed;

      const modalOpen = modalRoot.children.length > 0;
      const settingsOpen = !settingsEl.classList.contains('hidden');

      if (modalOpen || settingsOpen) {
        const container = modalOpen ? modalRoot : settingsEl;
        if (now - gpState.lastMove > 220) {
          if (ay < -0.5 || dpadUp) { gpMoveFocus(container, -1); gpState.lastMove = now; }
          else if (ay > 0.5 || dpadDown) { gpMoveFocus(container, 1); gpState.lastMove = now; }
        }
        if (aBtn && !gpState.lastButtons[0]) gpActivateFocused(container);
        if (bBtn && !gpState.lastButtons[1]) {
          if (modalOpen) closeModal();
          else closeSettings();
        }
      } else {
        if (now - gpState.lastMove > 220) {
          if (ax < -0.5 || dpadLeft) { moveFocusGrid(-1, 0); gpState.lastMove = now; }
          else if (ax > 0.5 || dpadRight) { moveFocusGrid(1, 0); gpState.lastMove = now; }
          else if (ay < -0.5 || dpadUp) { moveFocusGrid(0, -1); gpState.lastMove = now; }
          else if (ay > 0.5 || dpadDown) { moveFocusGrid(0, 1); gpState.lastMove = now; }
        }
        if (aBtn && !gpState.lastButtons[0]) launchFocused();
      }
      gpState.lastButtons[0] = aBtn;
      gpState.lastButtons[1] = bBtn;
    }
    requestAnimationFrame(pollGamepads);
  }
  requestAnimationFrame(pollGamepads);

  api.onReturnedHome(() => {
    closeSettings();
  });

  // ---- settings panel ----

  function openSettings() {
    settingsEl.classList.remove('hidden');
    heldCodes.clear();
    renderItemList();
    gpFocusFirst(settingsEl);
  }
  function closeSettings() {
    settingsEl.classList.add('hidden');
  }

  document.getElementById('close-settings').addEventListener('click', closeSettings);

  function renderSettingsFields() {
    document.getElementById('home-key-display').textContent = config.homeAccelerator || 'Not set';
    document.getElementById('close-on-home').checked = !!config.closeAppOnHome;
    document.getElementById('autostart').checked = !!config.autoLaunchEnabled;
    const combo = config.settingsCombo || [];
    document.getElementById('combo-display').textContent = combo.length ? combo.join(' + ') : 'Not set';
    document.getElementById('logo-status').textContent = config.logo ? 'Set' : 'Not set';
    document.getElementById('wallpaper-status').textContent = config.wallpaper ? 'Set' : 'Not set';
  }

  document.getElementById('pick-logo').addEventListener('click', async () => {
    const picked = await api.pickImage({ title: 'Choose a logo image', maxWidth: 600, maxHeight: 160 });
    if (picked) {
      config = await api.saveConfig({ logo: picked.dataUrl });
      renderSettingsFields();
      applyAppearance();
    }
  });
  document.getElementById('clear-logo').addEventListener('click', async () => {
    config = await api.saveConfig({ logo: null });
    renderSettingsFields();
    applyAppearance();
  });
  document.getElementById('pick-wallpaper').addEventListener('click', async () => {
    const picked = await api.pickImage({ title: 'Choose a wallpaper image', maxWidth: 1920, maxHeight: 1080 });
    if (picked) {
      config = await api.saveConfig({ wallpaper: picked.dataUrl });
      renderSettingsFields();
      applyAppearance();
    }
  });
  document.getElementById('clear-wallpaper').addEventListener('click', async () => {
    config = await api.saveConfig({ wallpaper: null });
    renderSettingsFields();
    applyAppearance();
  });

  document.getElementById('close-on-home').addEventListener('change', async (e) => {
    config = await api.saveConfig({ closeAppOnHome: e.target.checked });
  });
  document.getElementById('autostart').addEventListener('change', async (e) => {
    config = await api.saveConfig({ autoLaunchEnabled: e.target.checked });
  });

  document.getElementById('bind-home').addEventListener('click', (e) => {
    const btn = e.target;
    btn.textContent = 'Press your Home button now...';
    btn.classList.add('listening');
    listeningForHome = async (accel) => {
      btn.classList.remove('listening');
      const result = await api.setHomeKey(accel);
      if (result.ok) {
        config = await api.getConfig();
        renderSettingsFields();
        btn.textContent = 'Set Home Button';
      } else {
        btn.textContent = 'Set Home Button';
        alert(result.error || 'Could not bind that key.');
      }
    };
  });

  document.getElementById('bind-combo').addEventListener('click', (e) => {
    const btn = e.target;
    btn.textContent = 'Hold your combo now...';
    btn.classList.add('listening');
    comboCapture = new Set();
    comboBaseline = new Set(gamepadHeldIds());
    listeningForCombo = true;
    clearTimeout(comboCaptureTimer);
    comboCaptureTimer = setTimeout(() => finishComboCapture(), 20000);
  });

  function renderComboCaptureDisplay() {
    document.getElementById('combo-display').textContent = Array.from(comboCapture).join(' + ') || '...';
  }

  async function finishComboCapture() {
    listeningForCombo = false;
    comboBaseline = new Set();
    const btn = document.getElementById('bind-combo');
    btn.classList.remove('listening');
    btn.textContent = 'Set Combo';
    if (comboCapture.size >= 1) {
      config = await api.saveConfig({ settingsCombo: Array.from(comboCapture) });
    }
    renderSettingsFields();
  }

  document.getElementById('quit-app').addEventListener('click', () => {
    showConfirm('Quit CNArcade?', 'This will fully exit the launcher.', () => api.quitApp());
  });

  document.getElementById('add-app').addEventListener('click', () => openAppModal());
  document.getElementById('add-url').addEventListener('click', () => openUrlModal());

  function renderItemList() {
    const list = document.getElementById('item-list');
    list.innerHTML = '';
    const items = config.items || [];
    if (!items.length) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = 'Nothing added yet.';
      list.appendChild(p);
      return;
    }
    items.forEach((item, i) => {
      const row = document.createElement('div');
      row.className = 'item-row';
      row.innerHTML = `
        <img class="thumb" />
        <span class="type-pill">${item.type === 'url' ? 'Web' : 'App'}</span>
        <div class="info">
          <div class="name"></div>
          <div class="target"></div>
        </div>
      `;
      const thumb = row.querySelector('.thumb');
      if (item.icon) {
        thumb.src = item.icon;
      } else {
        thumb.style.display = 'none';
      }
      row.querySelector('.name').textContent = item.name;
      row.querySelector('.target').textContent = item.target;
      const editBtn = document.createElement('button');
      editBtn.textContent = 'Edit';
      editBtn.className = 'ghost';
      editBtn.addEventListener('click', () => {
        if (item.type === 'url') openUrlModal(i);
        else openAppModal(i);
      });
      const delBtn = document.createElement('button');
      delBtn.textContent = 'Remove';
      delBtn.className = 'danger';
      delBtn.addEventListener('click', () => {
        showConfirm(`Remove "${item.name}"?`, '', async () => {
          const items2 = (config.items || []).filter((_, idx) => idx !== i);
          config = await api.saveConfig({ items: items2 });
          renderItemList();
          renderGrid();
        });
      });
      row.appendChild(editBtn);
      row.appendChild(delBtn);
      list.appendChild(row);
    });
  }

  async function saveItem(index, item) {
    const items = (config.items || []).slice();
    if (index === null || index === undefined) items.push(item);
    else items[index] = item;
    config = await api.saveConfig({ items });
    renderItemList();
    renderGrid();
  }

  function closeModal() { modalRoot.innerHTML = ''; }

  function iconRowHtml(iconDataUrl) {
    return `
      <label>Icon</label>
      <div class="icon-row">
        <img id="m-icon-preview" class="icon-preview" src="${iconDataUrl || ''}" style="${iconDataUrl ? '' : 'visibility:hidden;'}" />
        <button id="m-pick-icon" type="button" class="ghost">Choose Custom Icon&hellip;</button>
        <button id="m-clear-icon" type="button" class="ghost">Clear</button>
      </div>
    `;
  }

  function wireIconRow(getDraftIcon, setDraftIcon) {
    const preview = document.getElementById('m-icon-preview');
    document.getElementById('m-pick-icon').addEventListener('click', async () => {
      const picked = await api.pickImage({ title: 'Choose an icon image', maxWidth: 128, maxHeight: 128 });
      if (picked) {
        setDraftIcon(picked.dataUrl);
        preview.src = picked.dataUrl;
        preview.style.visibility = 'visible';
      }
    });
    document.getElementById('m-clear-icon').addEventListener('click', () => {
      setDraftIcon(null);
      preview.src = '';
      preview.style.visibility = 'hidden';
    });
  }

  function openAppModal(index) {
    const existing = index !== undefined ? config.items[index] : null;
    let draftIcon = existing ? existing.icon || null : null;
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal">
          <h2>${existing ? 'Edit Application' : 'Add Application'}</h2>
          <label>Name</label>
          <input type="text" id="m-name" value="${existing ? escapeAttr(existing.name) : ''}" />
          <label>Executable</label>
          <div class="pick-row">
            <input type="text" id="m-target" value="${existing ? escapeAttr(existing.target) : ''}" />
            <button id="m-browse">Browse&hellip;</button>
          </div>
          <label>Arguments (optional)</label>
          <input type="text" id="m-args" value="${existing ? escapeAttr(existing.args || '') : ''}" />
          <label>Working directory (optional)</label>
          <input type="text" id="m-cwd" value="${existing ? escapeAttr(existing.workingDir || '') : ''}" />
          ${iconRowHtml(draftIcon)}
          <div class="actions">
            <button id="m-cancel" class="ghost">Cancel</button>
            <button id="m-save">Save</button>
          </div>
        </div>
      </div>
    `;
    wireIconRow(() => draftIcon, (v) => { draftIcon = v; });
    document.getElementById('m-browse').addEventListener('click', async () => {
      const picked = await api.pickExecutable();
      if (picked) {
        document.getElementById('m-target').value = picked;
        if (!document.getElementById('m-name').value) {
          const base = picked.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
          document.getElementById('m-name').value = base;
        }
        const extracted = await api.extractExeIcon(picked);
        if (extracted) {
          draftIcon = extracted;
          const preview = document.getElementById('m-icon-preview');
          preview.src = extracted;
          preview.style.visibility = 'visible';
        }
      }
    });
    document.getElementById('m-cancel').addEventListener('click', closeModal);
    document.getElementById('m-save').addEventListener('click', () => {
      const name = document.getElementById('m-name').value.trim();
      const target = document.getElementById('m-target').value.trim();
      if (!name || !target) { alert('Name and executable are required.'); return; }
      const item = {
        id: existing ? existing.id : cryptoRandomId(),
        type: 'app',
        name,
        target,
        args: document.getElementById('m-args').value.trim(),
        workingDir: document.getElementById('m-cwd').value.trim(),
        icon: draftIcon,
      };
      saveItem(index, item);
      closeModal();
    });
    gpFocusFirst(modalRoot);
  }

  function openUrlModal(index) {
    const existing = index !== undefined ? config.items[index] : null;
    let draftIcon = existing ? existing.icon || null : null;
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal">
          <h2>${existing ? 'Edit Website' : 'Add Website'}</h2>
          <label>Name</label>
          <input type="text" id="m-name" value="${existing ? escapeAttr(existing.name) : ''}" />
          <label>URL</label>
          <input type="text" id="m-target" placeholder="https://example.com" value="${existing ? escapeAttr(existing.target) : ''}" />
          ${iconRowHtml(draftIcon)}
          <div class="actions">
            <button id="m-cancel" class="ghost">Cancel</button>
            <button id="m-save">Save</button>
          </div>
        </div>
      </div>
    `;
    wireIconRow(() => draftIcon, (v) => { draftIcon = v; });
    document.getElementById('m-cancel').addEventListener('click', closeModal);
    document.getElementById('m-save').addEventListener('click', () => {
      const name = document.getElementById('m-name').value.trim();
      let target = document.getElementById('m-target').value.trim();
      if (!name || !target) { alert('Name and URL are required.'); return; }
      if (!/^https?:\/\//i.test(target)) target = 'https://' + target;
      const item = {
        id: existing ? existing.id : cryptoRandomId(),
        type: 'url',
        name,
        target,
        icon: draftIcon,
      };
      saveItem(index, item);
      closeModal();
    });
    gpFocusFirst(modalRoot);
  }

  function showConfirm(title, body, onConfirm) {
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal">
          <h2>${title}</h2>
          ${body ? `<p class="muted">${body}</p>` : ''}
          <div class="actions">
            <button id="c-cancel" class="ghost">Cancel</button>
            <button id="c-ok" class="danger">Confirm</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById('c-cancel').addEventListener('click', closeModal);
    document.getElementById('c-ok').addEventListener('click', () => { closeModal(); onConfirm(); });
    gpFocusFirst(modalRoot);
  }

  function escapeAttr(s) {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }
  function cryptoRandomId() {
    return 'i' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  }

  refreshConfig();
  grid.focus();
})();
