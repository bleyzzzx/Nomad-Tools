// HUD и меню: единая точка обновления интерфейса.
export class UI {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      hud: $('hud'),
      menu: $('menu'),
      pause: $('pause'),
      settings: $('settings'),
      presetRow: $('presetRow'),
      brightnessRange: $('brightnessRange'),
      brightnessVal: $('brightnessVal'),
      gammaRange: $('gammaRange'),
      gammaVal: $('gammaVal'),
      saturationRange: $('saturationRange'),
      saturationVal: $('saturationVal'),
      fovRange: $('fovRange'),
      fovVal: $('fovVal'),
      death: $('death'),
      upgrade: $('upgrade'),
      upgradeCards: $('upgradeCards'),
      upgradeSub: $('upgradeSub'),
      hpFill: $('hpFill'),
      hpVal: $('hpVal'),
      armorFill: $('armorFill'),
      armorVal: $('armorVal'),
      hpBar: $('hpBar'),
      dashFill: $('dashFill'),
      dashVal: $('dashVal'),
      ammoVal: $('ammoVal'),
      ammoName: $('ammoName'),
      slots: Array.from(document.querySelectorAll('#weaponSlots .slot')),
      waveNum: $('waveNum'),
      enemyNum: $('enemyNum'),
      enemyBox: $('enemyBox'),
      killNum: $('killNum'),
      crosshair: $('crosshair'),
      hitmarker: $('hitmarker'),
      damageFlash: $('damageFlash'),
      toast: $('toast'),
      banner: $('banner'),
      bannerMain: $('bannerMain'),
      bannerSub: $('bannerSub'),
      touch: $('touch'),
      deathWave: $('deathWave'),
      deathKills: $('deathKills'),
      deathTime: $('deathTime'),
      deathAcc: $('deathAcc'),
    };

    this.state = 'menu';
    this.lastHp = -1;
    this.lastArmor = -1;
    this.lastHpMax = -1;
    this.lastArmorMax = -1;
    this.lastAmmo = '';
    this.lastSlot = -1;
    this.lastKills = -1;
    this.lastRemaining = -1;

    this.damageT = 0;
    this.toastT = 0;
    this.bannerT = 0;
    this.hitT = 0;
    this.spread = 5;
    this.spreadTarget = 5;
    this.soundButtons = [$('menuSoundBtn'), $('pauseSoundBtn')];
    this.muted = false;

    this.upgradePerks = [];
    this.upgradePick = null;
  }

  bindGraphics({ onChange, onPreset, onReset }) {
    this.onGraphicsChange = onChange;
    this.onPreset = onPreset;

    const pairs = [
      ['brightness', this.el.brightnessRange, this.el.brightnessVal, (v) => `${Math.round(v * 100)}%`, 100],
      ['gamma', this.el.gammaRange, this.el.gammaVal, (v) => v.toFixed(2), 100],
      ['saturation', this.el.saturationRange, this.el.saturationVal, (v) => `${Math.round(v * 100)}%`, 100],
      ['fov', this.el.fovRange, this.el.fovVal, (v) => `${Math.round(v)}°`, 1],
    ];
    for (const [key, range, label, fmt, scale] of pairs) {
      range.addEventListener('input', () => {
        const value = Number(range.value) / scale;
        label.textContent = fmt(value);
        this.onGraphicsChange({ [key]: value });
      });
    }

    for (const btn of this.el.presetRow.querySelectorAll('.preset')) {
      btn.addEventListener('click', () => this.onPreset(btn.dataset.preset));
    }

    const open = () => this.showSettings();
    const back = () => this.hideSettings();
    document.getElementById('settingsBackBtn').addEventListener('click', back);
    document.getElementById('settingsResetBtn').addEventListener('click', () => {
      onReset();
      back();
    });
    document.getElementById('menuSettingsBtn').addEventListener('click', open);
    document.getElementById('pauseSettingsBtn').addEventListener('click', open);
  }

  showSettings() {
    this._settingsFrom = this.state;
    this.el.menu.classList.add('hidden');
    this.el.pause.classList.add('hidden');
    this.el.settings.classList.remove('hidden');
  }

  hideSettings() {
    this.el.settings.classList.add('hidden');
    this.setState(this._settingsFrom || this.state);
  }

  setGraphics(settings, quality) {
    const set = (range, label, text, ratio) => {
      if (!range) return;
      range.value = String(Math.round(ratio));
      label.textContent = text;
    };
    set(this.el.brightnessRange, this.el.brightnessVal, `${Math.round(settings.brightness * 100)}%`, settings.brightness * 100);
    set(this.el.gammaRange, this.el.gammaVal, settings.gamma.toFixed(2), settings.gamma * 100);
    set(this.el.saturationRange, this.el.saturationVal, `${Math.round(settings.saturation * 100)}%`, settings.saturation * 100);
    set(this.el.fovRange, this.el.fovVal, `${Math.round(settings.fov)}°`, settings.fov);
    for (const btn of this.el.presetRow.querySelectorAll('.preset')) {
      btn.classList.toggle('active', btn.dataset.preset === settings.preset);
    }
    if (quality) this.el.presetRow.dataset.pixelRatio = String(quality.pixelRatio);
  }

  bind({ onStart, onResume, onRestart, onMute }) {
    document.getElementById('startBtn').addEventListener('click', onStart);
    document.getElementById('againBtn').addEventListener('click', onStart);
    document.getElementById('resumeBtn').addEventListener('click', onResume);
    document.getElementById('restartBtn').addEventListener('click', onRestart);
    for (const btn of this.soundButtons) {
      btn.addEventListener('click', onMute);
    }
  }

  setMuted(muted) {
    this.muted = muted;
    for (const b of this.soundButtons) b.textContent = muted ? 'Звук: выкл' : 'Звук: вкл';
  }

  setTouch(on) {
    this.touchOn = !!on;
    this.el.hud.classList.toggle('touch-on', this.touchOn);
    if (!this.touchOn) this.el.touch.classList.add('hidden');
  }

  setState(state) {
    this.state = state;
    this.el.menu.classList.toggle('hidden', state !== 'menu');
    this.el.pause.classList.toggle('hidden', state !== 'paused');
    this.el.settings.classList.toggle('hidden', state !== 'settings');
    this.el.death.classList.toggle('hidden', state !== 'dead');
    this.el.upgrade.classList.toggle('hidden', state !== 'upgrade');
    this.el.hud.classList.toggle('hidden', state === 'menu' || state === 'settings');
    this.el.touch.classList.toggle('hidden', !(state === 'playing' && this.touchOn));
    if (state === 'playing') {
      this.el.damageFlash.style.opacity = 0;
    }
    if (state !== 'upgrade') {
      this.upgradePerks = [];
      this.upgradePick = null;
    }
  }

  setHealth(hp, armor, hpMax = 100, armorMax = 100) {
    const h = Math.max(0, Math.round(hp));
    const a = Math.max(0, Math.round(armor));
    const hm = Math.max(1, Math.round(hpMax));
    const am = Math.max(1, Math.round(armorMax));
    if (h !== this.lastHp || hm !== this.lastHpMax) {
      this.lastHp = h;
      this.lastHpMax = hm;
      this.el.hpFill.style.width = `${Math.min(100, (h / hm) * 100)}%`;
      this.el.hpVal.textContent = `${h}/${hm}`;
      this.el.hpBar.classList.toggle('low', h / hm <= 0.3);
    }
    if (a !== this.lastArmor || am !== this.lastArmorMax) {
      this.lastArmor = a;
      this.lastArmorMax = am;
      this.el.armorFill.style.width = `${Math.min(100, (a / am) * 100)}%`;
      this.el.armorVal.textContent = `${a}/${am}`;
    }
  }

  setDash(ratio, ready) {
    const pct = Math.max(0, Math.min(1, ratio)) * 100;
    this.el.dashFill.style.width = `${pct}%`;
    this.el.dashVal.textContent = ready ? 'ГОТОВ' : `${Math.round((1 - ratio) * 10) / 10}с`;
  }

  setAmmo(name, value) {
    const key = `${name}:${value}`;
    if (key === this.lastAmmo) return;
    this.lastAmmo = key;
    this.el.ammoName.textContent = name;
    this.el.ammoVal.textContent = value;
  }

  setWeaponSlot(slot) {
    if (slot === this.lastSlot) return;
    this.lastSlot = slot;
    this.el.slots.forEach((el, i) => el.classList.toggle('active', i === slot));
    this.lastAmmo = '';
  }

  setWave(n, remaining) {
    if (this.el.waveNum.textContent !== String(n)) this.el.waveNum.textContent = String(n);
    if (remaining !== this.lastRemaining) {
      this.lastRemaining = remaining;
      this.el.enemyNum.textContent = String(remaining);
      this.el.enemyBox.classList.toggle('clean', remaining === 0);
    }
  }

  setKills(n) {
    if (n === this.lastKills) return;
    this.lastKills = n;
    this.el.killNum.textContent = String(n);
  }

  setCrosshair(spread) {
    this.spreadTarget = Math.max(3, Math.min(16, spread));
  }

  hitmarker(head) {
    this.hitT = 0.14;
    this.el.hitmarker.classList.add('show');
    this.el.hitmarker.style.filter = head ? 'brightness(1.6) drop-shadow(0 0 6px #ff6a1a)' : '';
  }

  damage() {
    this.damageT = 1;
  }

  toast(text, time = 1.5) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add('show');
    this.toastT = time;
  }

  banner(main, sub, time = 2.2) {
    this.el.bannerMain.textContent = main;
    this.el.bannerSub.textContent = sub || '';
    this.el.banner.classList.add('show');
    this.bannerT = time;
  }

  showUpgrades(perks, wave, onPick) {
    this.upgradePerks = perks;
    this.upgradePick = onPick;
    this.el.upgradeSub.textContent = `Волна ${wave} зачищена. Бездна предлагает три дара — возьми один.`;
    this.el.upgradeCards.textContent = '';
    perks.forEach((perk, i) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'perk';
      const icon = document.createElement('span');
      icon.className = 'perk-icon';
      icon.textContent = perk.icon;
      const name = document.createElement('b');
      name.className = 'perk-name';
      name.textContent = perk.name;
      const desc = document.createElement('span');
      desc.className = 'perk-desc';
      desc.textContent = perk.desc;
      const key = document.createElement('em');
      key.className = 'perk-key';
      key.textContent = String(i + 1);
      card.append(icon, name, desc, key);
      card.addEventListener('click', () => this.pickUpgrade(i));
      this.el.upgradeCards.appendChild(card);
    });
  }

  pickUpgrade(index) {
    if (this.state !== 'upgrade' || !this.upgradePick) return;
    const perk = this.upgradePerks[index];
    if (!perk) return;
    const cb = this.upgradePick;
    this.upgradePick = null;
    cb(perk);
  }

  showDeathStats({ wave, kills, time, accuracy }) {
    this.el.deathWave.textContent = String(wave);
    this.el.deathKills.textContent = String(kills);
    const mins = Math.floor(time / 60);
    const secs = Math.floor(time % 60);
    this.el.deathTime.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    this.el.deathAcc.textContent = `${accuracy}%`;
  }

  update(dt) {
    if (this.damageT > 0) {
      this.damageT = Math.max(0, this.damageT - dt * 2.2);
      this.el.damageFlash.style.opacity = (this.damageT * 0.85).toFixed(3);
    }
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) this.el.toast.classList.remove('show');
    }
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.el.banner.classList.remove('show');
    }
    if (this.hitT > 0) {
      this.hitT -= dt;
      if (this.hitT <= 0) this.el.hitmarker.classList.remove('show');
    }

    this.spread += (this.spreadTarget - this.spread) * Math.min(1, dt * 14);
    this.el.crosshair.style.setProperty('--spread', `${this.spread.toFixed(1)}px`);
    this.el.crosshair.style.opacity = this.state === 'playing' ? '1' : '0';
  }
}
