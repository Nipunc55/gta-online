import * as THREE from 'three';
import { clamp, lerp, lerpAngle, damp, yawFromDir } from '../core/MathUtils.js';
import { NIGHTLIFE_VENUES } from '../world/CityLayout.js';

export const KISS_SEPARATION = 0.46;

const FEMALE_NAMES = [
  'Chloe', 'Elena', 'Maya', 'Sofia', 'Lexi', 'Natalie', 'Sierra', 'Camila',
  'Aria', 'Valentina', 'Jade', 'Sasha', 'Brooklyn', 'Brianna', 'Carmen', 'Kylie'
];

const CLUB_GREETINGS = [
  'Hey handsome~ Buying me a drink, or just staring?',
  'Mmm, this bass is hitting... Come dance with me!',
  'Whoa, you look cute under these neon lights~',
  'Hehe, finally someone fun outside the club!'
];

const CLUB_FLIRTS = [
  'Hehe, stop it, you are making me blush~',
  'Ooh, smooth talker! I like your vibe~',
  'Mmm, keep talking like that and I am all yours~'
];

const CLUB_KISS_ACCEPTS = [
  'Mmm... come right here, handsome~',
  'Hehe, I thought you would never ask! Kiss me~',
  'Ooh yes~ Come closer...'
];

const NORMAL_GREETINGS = [
  'Um, hi? Can I help you with something?',
  'Hey... Wait, do I know you from somewhere?',
  'Oh, hey there. Nice day out, huh?'
];

const NORMAL_FLIRT_REPLIES = [
  'Oh! Well... thank you, that is actually pretty sweet.',
  'Haha, okay, you are kinda charming, I will give you that.',
  'Whoa, smooth line. You do this often?'
];

const NORMAL_REJECTS_POLITE = [
  'Whoa, slow down! I literally just met you.',
  'Flattering, really, but I am not kissing a stranger.',
  'Nice try, buddy. Maybe buy me coffee first!'
];

const NORMAL_REJECTS_SLAP = [
  'Excuse me?! Back off, creep!',
  'In your dreams! Keep your hands to yourself!',
  'Seriously?! Learn some boundaries!'
];

const ARMED_REJECTS = [
  'Are you insane?! Put that weapon away!',
  'Whoa, get that gun out of my face, psycho!'
];

const NORMAL_ACCEPTS = [
  'Okay... you know what? Just one quick kiss.',
  'Fine, you talked me into it... come here.'
];

function createHeartTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 64);

  const grad = g.createRadialGradient(32, 30, 4, 32, 32, 28);
  grad.addColorStop(0, '#ff80ab');
  grad.addColorStop(0.65, '#ff1744');
  grad.addColorStop(1, 'rgba(255, 23, 68, 0)');

  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(32, 52);
  g.bezierCurveTo(10, 38, 6, 18, 19, 12);
  g.bezierCurveTo(27, 8, 32, 16, 32, 20);
  g.bezierCurveTo(32, 16, 37, 8, 45, 12);
  g.bezierCurveTo(58, 18, 54, 38, 32, 52);
  g.closePath();
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class RomanceSystem {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.player = game.player;
    this.pedestrians = game.pedestrians;
    this.cameraController = game.cameraController;
    this.hud = game.hud;
    this.audio = game.audio;
    this.input = game.input;
    this.layout = game.layout;

    // 'IDLE' | 'CHATTING' | 'ALIGNING' | 'KISSING'
    this.phase = 'IDLE';
    this.partner = null;
    this.phaseTimer = 0;
    this.kissDuration = 4.0;
    this.alignDuration = 0.45;
    this.kissProgress = 0;
    this._kissSfxPlayed = false;

    this._playerStartPos = new THREE.Vector3();
    this._playerTargetPos = new THREE.Vector3();
    this._partnerStartPos = new THREE.Vector3();
    this._partnerTargetPos = new THREE.Vector3();
    this._playerStartYaw = 0;
    this._playerTargetYaw = 0;
    this._partnerStartYaw = 0;
    this._partnerTargetYaw = 0;
    this._midPos = new THREE.Vector3();
    this._baseOrbitYaw = 0;

    this.hearts = [];
    this._heartTex = createHeartTexture();
    this._heartSpawnTimer = 0;

    this.dialogueEl = null;
    this.dialogueSpeakerEl = null;
    this.dialogueLineEl = null;
    this._dialogueTimeout = null;
    this._buildDialogueUI();
  }

  get isKissing() {
    return this.phase === 'ALIGNING' || this.phase === 'KISSING';
  }

  get isChatting() {
    return this.phase === 'CHATTING';
  }

  _buildDialogueUI() {
    if (typeof document === 'undefined') return;
    let el = document.getElementById('romance-dialogue');
    if (!el) {
      el = document.createElement('div');
      el.id = 'romance-dialogue';
      el.className = 'romance-dialogue romance-hidden';
      el.innerHTML = `
        <span class="romance-speaker" id="romance-speaker"></span>
        <span class="romance-line" id="romance-line"></span>
      `;
      const container = document.getElementById('game-container') || document.body;
      container.appendChild(el);
    }
    this.dialogueEl = el;
    this.dialogueSpeakerEl = document.getElementById('romance-speaker');
    this.dialogueLineEl = document.getElementById('romance-line');
  }

  showDialogue(speaker, line, isClub = false, autoHideMs = 0) {
    if (!this.dialogueEl) return;
    if (this._dialogueTimeout) {
      clearTimeout(this._dialogueTimeout);
      this._dialogueTimeout = null;
    }
    if (this.dialogueSpeakerEl) {
      this.dialogueSpeakerEl.innerText = isClub ? `${speaker} (TIPSY)` : speaker;
      this.dialogueSpeakerEl.style.color = isClub ? '#ff6ec7' : '#38bdf8';
    }
    if (this.dialogueLineEl) {
      this.dialogueLineEl.innerText = `"${line}"`;
    }
    this.dialogueEl.classList.remove('romance-hidden');
    if (autoHideMs > 0) {
      this._dialogueTimeout = setTimeout(() => this.hideDialogue(), autoHideMs);
    }
  }

  hideDialogue() {
    if (this._dialogueTimeout) {
      clearTimeout(this._dialogueTimeout);
      this._dialogueTimeout = null;
    }
    if (this.dialogueEl) {
      this.dialogueEl.classList.add('romance-hidden');
    }
  }

  isNearNightlifeVenue(pos) {
    for (const v of NIGHTLIFE_VENUES) {
      const d = Math.hypot(pos.x - v.cx, pos.z - v.cz);
      if (d <= v.radius) return true;
    }
    return false;
  }

  ensurePersona(npc) {
    if (!npc._romance) {
      const hash = Math.abs(Math.round((npc.position.x * 13 + npc.position.z * 7) * 10));
      const isTipsyClub = !!(npc.isTipsy || npc.isClubRegular || this.isNearNightlifeVenue(npc.position));
      npc._romance = {
        name: FEMALE_NAMES[hash % FEMALE_NAMES.length],
        isTipsyClub,
        affection: isTipsyClub ? 100 : (10 + (hash % 15)),
        flirtCount: 0,
        cooldown: 0,
      };
    } else {
      // Dynamically refresh club/tipsy check if NPC walked near a bar/club
      if (npc.isTipsy || npc.isClubRegular || this.isNearNightlifeVenue(npc.position)) {
        npc._romance.isTipsyClub = true;
      }
    }
    return npc._romance;
  }

  isEligiblePartner(npc) {
    if (!npc || !npc.rigOpts || npc.rigOpts.gender !== 'female') return false;
    if (npc.health <= 0) return false;
    if (
      npc.state === 'DEAD' ||
      npc.state === 'RAGDOLL' ||
      npc.state === 'IN_PLAYER_CAR' ||
      npc.state === 'CARRIED' ||
      npc.state === 'IN_TRUNK' ||
      npc.state === 'FLEE' ||
      npc.state === 'HANDS_UP' ||
      npc.state === 'COMBAT' ||
      npc.state === 'BRAWL' ||
      npc.state === 'REJECT_SLAP'
    ) {
      return false;
    }
    if (npc.state === 'PERFORM_GOAL' && npc.brain && npc.brain.activity === 'SUNBATHE') {
      return false;
    }
    if (npc._romance && npc._romance.cooldown > 0) return false;
    return true;
  }

  findNearbyWoman(maxDist = 2.75) {
    if (!this.pedestrians?.pedestrians) return null;
    const pPos = this.player.position;
    let best = null;
    let bestD = maxDist;
    for (let i = 0; i < this.pedestrians.pedestrians.length; i++) {
      const npc = this.pedestrians.pedestrians[i];
      if (!this.isEligiblePartner(npc)) continue;
      if (Math.abs(npc.position.y - pPos.y) > 1.5) continue;
      const d = Math.hypot(npc.position.x - pPos.x, npc.position.z - pPos.z);
      if (d < bestD) {
        bestD = d;
        best = npc;
      }
    }
    return best;
  }

  startChat(npc) {
    if (!npc) return;
    const persona = this.ensurePersona(npc);
    if (npc.brain) npc.brain.cleanup();
    this.partner = npc;
    this.phase = 'CHATTING';
    npc._preChatState = npc.isClubRegular ? 'CLUB_HANGOUT' : 'WALK';
    npc.state = 'FLIRT_CHAT';
    npc.speakFlirtTimer = 1.6;
    this.player.isFlirting = true;
    if (this.game.weapons && this.game.weapons.currentIndex > 0 && !this.player.isAiming) {
      this.game.weapons.equipWeapon(0);
    }

    const pool = persona.isTipsyClub ? CLUB_GREETINGS : NORMAL_GREETINGS;
    const line = pool[Math.floor(Math.random() * pool.length)];
    this.showDialogue(persona.name, line, persona.isTipsyClub);
    if (this.audio?.playFlirtChime) this.audio.playFlirtChime();
  }

  endChat(restoreNpc = true) {
    if (this.partner && restoreNpc && this.partner.state === 'FLIRT_CHAT') {
      this.partner.state = this.partner.isClubRegular ? 'CLUB_HANGOUT' : 'WALK';
    }
    this.partner = null;
    this.phase = 'IDLE';
    this.player.isFlirting = false;
    this.hideDialogue();
  }

  handleFlirtCompliment() {
    if (this.phase !== 'CHATTING' || !this.partner) return;
    const persona = this.ensurePersona(this.partner);
    this.partner.speakFlirtTimer = 1.8;
    if (this.audio?.playFlirtChime) this.audio.playFlirtChime();

    if (persona.isTipsyClub) {
      const line = CLUB_FLIRTS[persona.flirtCount % CLUB_FLIRTS.length];
      persona.flirtCount++;
      this.showDialogue(persona.name, line, true);
      return;
    }

    if (persona.flirtCount < 3) {
      persona.flirtCount++;
      persona.affection = clamp(persona.affection + 14 + Math.floor(Math.random() * 6), 0, 52);
      const line = NORMAL_FLIRT_REPLIES[(persona.flirtCount - 1) % NORMAL_FLIRT_REPLIES.length];
      this.showDialogue(persona.name, line, false);
    } else {
      this.showDialogue(persona.name, 'Okay, okay, you are sweet — so what do you want?', false);
    }
  }

  askForKiss() {
    if (this.phase !== 'CHATTING' || !this.partner) return;
    const npc = this.partner;
    const persona = this.ensurePersona(npc);
    const weapons = this.game.weapons;
    const police = this.game.police;

    // 1. Armed / Wanted safety check
    const holdingGun = weapons && weapons.currentIndex > 0;
    const isWanted = police && police.wantedLevel >= 1;
    if (holdingGun || isWanted) {
      const line = ARMED_REJECTS[Math.floor(Math.random() * ARMED_REJECTS.length)];
      this.triggerRejection(npc, persona, line, true);
      return;
    }

    // 2. Nightclub & Bar Tipsy Women ALWAYS accept!
    if (persona.isTipsyClub) {
      const line = CLUB_KISS_ACCEPTS[Math.floor(Math.random() * CLUB_KISS_ACCEPTS.length)];
      this.showDialogue(persona.name, line, true);
      this.beginKissSequence(npc);
      return;
    }

    // 3. Everyday Western Women (low realistic acceptance)
    const acceptChance = persona.flirtCount === 0
      ? 0.10
      : clamp(0.10 + persona.affection * 0.0055, 0.10, 0.36);

    if (Math.random() < acceptChance) {
      const line = NORMAL_ACCEPTS[Math.floor(Math.random() * NORMAL_ACCEPTS.length)];
      this.showDialogue(persona.name, line, false);
      this.beginKissSequence(npc);
    } else {
      // Reject: higher slap probability if asked cold without flirting
      const slapChance = persona.flirtCount === 0 ? 0.55 : 0.35;
      const doSlap = Math.random() < slapChance;
      const pool = doSlap ? NORMAL_REJECTS_SLAP : NORMAL_REJECTS_POLITE;
      const line = pool[Math.floor(Math.random() * pool.length)];
      this.triggerRejection(npc, persona, line, doSlap);
    }
  }

  triggerRejection(npc, persona, line, doSlap) {
    persona.cooldown = 32;
    this.player.isFlirting = false;
    this.partner = null;
    this.phase = 'IDLE';

    this.showDialogue(persona.name, line, persona.isTipsyClub, 2800);

    if (doSlap) {
      npc.state = 'REJECT_SLAP';
      npc.rejectSlapTimer = 1.0;
      if (this.audio?.playSlapSound) this.audio.playSlapSound();
      if (this.cameraController) this.cameraController.addShake(0.32);
      this.player.takeDamage(2, 'slap');
      if (this.hud) this.hud.showToast(`${persona.name} SLAPPED YOU! (-2 HP)`, 2200);
    } else {
      npc.state = npc.isClubRegular ? 'CLUB_HANGOUT' : 'WALK';
      if (this.hud) this.hud.showToast(`${persona.name} TURNED YOU DOWN`, 2000);
    }
  }

  beginKissSequence(npc) {
    this.partner = npc;
    this.phase = 'ALIGNING';
    this.phaseTimer = 0;
    this.kissProgress = 0;
    this._kissSfxPlayed = false;
    this._heartSpawnTimer = 0;

    this.player.isFlirting = false;
    this.player.isKissing = true;
    this.player.kissProgress = 0;
    this.player.isAiming = false;
    this.player.isFiring = false;

    npc.state = 'KISSING';
    npc.kissProgress = 0;

    // Compute midpoint between player & partner, and place them exactly KISS_SEPARATION apart
    this._playerStartPos.copy(this.player.position);
    this._partnerStartPos.copy(npc.position);
    this._playerStartYaw = this.player.rotationY;
    this._partnerStartYaw = npc.rotationY;

    let dx = npc.position.x - this.player.position.x;
    let dz = npc.position.z - this.player.position.z;
    let dist = Math.hypot(dx, dz);
    if (dist < 1e-4) {
      dx = -Math.sin(this.player.rotationY);
      dz = -Math.cos(this.player.rotationY);
      dist = 1;
    }
    const nx = dx / dist;
    const nz = dz / dist;

    // Anchor closer to partner if partner is on sidewalk/patio so we stay clear of roads
    const midX = lerp(this.player.position.x, npc.position.x, 0.55);
    const midZ = lerp(this.player.position.z, npc.position.z, 0.55);
    const halfSep = KISS_SEPARATION * 0.5;

    const px = midX - nx * halfSep;
    const pz = midZ - nz * halfSep;
    const wx = midX + nx * halfSep;
    const wz = midZ + nz * halfSep;

    const py = Math.max(-0.35, this.layout.getGroundHeight(px, pz, this.player.position.y));
    const wy = Math.max(-0.35, this.layout.getGroundHeight(wx, wz, npc.position.y));

    this._playerTargetPos.set(px, py, pz);
    this._partnerTargetPos.set(wx, wy, wz);
    this._playerTargetYaw = yawFromDir(nx, nz);
    this._partnerTargetYaw = yawFromDir(-nx, -nz);

    this._midPos.set(midX, (py + wy) * 0.5, midZ);
    // Side-3/4 romantic orbit starting angle perpendicular to kiss axis
    this._baseOrbitYaw = this._playerTargetYaw + Math.PI * 0.55;

    if (this.cameraController) {
      this.cameraController.setMode('ROMANCE', this._baseOrbitYaw);
      this.cameraController.setRomanceTarget(this._midPos, this._baseOrbitYaw, 0);
    }
  }

  cancelKiss(reason = null) {
    if (!this.isKissing) return;
    if (this.partner) {
      if (this.partner.state === 'KISSING') {
        this.partner.state = this.partner.isClubRegular ? 'CLUB_HANGOUT' : 'WALK';
        this.partner.kissProgress = 0;
      }
      const persona = this.ensurePersona(this.partner);
      persona.cooldown = 10;
    }
    this.partner = null;
    this.phase = 'IDLE';
    this.kissProgress = 0;
    this.player.isKissing = false;
    this.player.kissProgress = 0;
    this.hideDialogue();
    if (this.cameraController) {
      this.cameraController.setMode('FOOT', this.cameraController.yaw);
    }
    if (reason && this.hud) {
      this.hud.showToast(reason, 1800);
    }
  }

  completeKiss() {
    const npc = this.partner;
    const persona = npc ? this.ensurePersona(npc) : null;
    if (npc) {
      npc.state = npc.isClubRegular ? 'CLUB_HANGOUT' : 'WALK';
      npc.kissProgress = 0;
      if (persona) {
        persona.cooldown = persona.isTipsyClub ? 10 : 25;
      }
    }
    this.partner = null;
    this.phase = 'IDLE';
    this.kissProgress = 0;
    this.player.isKissing = false;
    this.player.kissProgress = 0;

    // GTA Reward: +25 HP & full stamina + save stat
    const beforeHp = this.player.health;
    this.player.health = Math.min(this.player.maxHealth, this.player.health + 25);
    this.player.stamina = this.player.maxStamina;
    const healed = Math.round(this.player.health - beforeHp);

    if (this.game.saveManager) {
      this.game.saveManager.state.totalKisses = (this.game.saveManager.state.totalKisses || 0) + 1;
      this.game.saveManager.save('kiss');
    }

    if (this.cameraController) {
      this.cameraController.setMode('FOOT', this.cameraController.yaw);
    }

    if (persona) {
      const closing = persona.isTipsyClub
        ? 'Mmm~ Come back anytime, cutie!'
        : 'That was actually really nice. See you around!';
      this.showDialogue(persona.name, closing, persona.isTipsyClub, 2400);
      if (this.hud) {
        const hpTag = healed > 0 ? ` • +${healed} HP` : ' • FULL STAMINA';
        this.hud.showToast(`KISSED ${persona.name.toUpperCase()}${hpTag}`, 2600);
      }
    } else {
      this.hideDialogue();
    }
  }

  spawnHeartParticle() {
    if (!this._heartTex || !this.scene) return;
    const mat = new THREE.SpriteMaterial({
      map: this._heartTex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false
    });
    const sprite = new THREE.Sprite(mat);
    const angle = Math.random() * Math.PI * 2;
    const r = 0.14 + Math.random() * 0.24;
    sprite.position.set(
      this._midPos.x + Math.cos(angle) * r,
      this._midPos.y + 1.56 + Math.random() * 0.16,
      this._midPos.z + Math.sin(angle) * r
    );
    const baseScale = 0.16 + Math.random() * 0.12;
    sprite.scale.set(baseScale, baseScale, 1);
    this.scene.add(sprite);
    this.hearts.push({
      sprite,
      vy: 0.42 + Math.random() * 0.25,
      vx: (Math.random() - 0.5) * 0.16,
      vz: (Math.random() - 0.5) * 0.16,
      age: 0,
      life: 1.3 + Math.random() * 0.45,
      baseScale
    });
  }

  updateHearts(dt) {
    for (let i = this.hearts.length - 1; i >= 0; i--) {
      const h = this.hearts[i];
      h.age += dt;
      const t = h.age / h.life;
      if (t >= 1) {
        this.scene.remove(h.sprite);
        h.sprite.material.dispose();
        this.hearts.splice(i, 1);
        continue;
      }
      h.sprite.position.x += h.vx * dt + Math.sin(h.age * 5.0) * 0.08 * dt;
      h.sprite.position.y += h.vy * dt;
      h.sprite.position.z += h.vz * dt;
      const s = h.baseScale * (1 + t * 0.45);
      h.sprite.scale.set(s, s, 1);
      h.sprite.material.opacity = (1 - t) * 0.92;
    }
  }

  update(dt) {
    // Tick per-NPC romance cooldowns
    if (this.pedestrians?.pedestrians) {
      const list = this.pedestrians.pedestrians;
      for (let i = 0; i < list.length; i++) {
        const npc = list[i];
        if (npc._romance && npc._romance.cooldown > 0) {
          npc._romance.cooldown = Math.max(0, npc._romance.cooldown - dt);
        }
      }
    }

    this.updateHearts(dt);

    if (this.phase === 'CHATTING') {
      if (
        !this.partner ||
        !this.player.isAlive ||
        this.player.inVehicle ||
        this.partner.health <= 0 ||
        this.partner.state !== 'FLIRT_CHAT'
      ) {
        this.endChat(true);
        return;
      }
      const dist = Math.hypot(
        this.partner.position.x - this.player.position.x,
        this.partner.position.z - this.player.position.z
      );
      if (dist > 3.8 || this.player.isAiming) {
        this.endChat(true);
        return;
      }
      // Smoothly turn player toward partner while chatting
      const targetYaw = yawFromDir(
        this.partner.position.x - this.player.position.x,
        this.partner.position.z - this.player.position.z
      );
      this.player.rotationY = lerpAngle(this.player.rotationY, targetYaw, damp(8, dt));
      return;
    }

    if (this.phase === 'ALIGNING') {
      if (!this.partner || !this.player.isAlive || this.partner.health <= 0 || this.partner.state !== 'KISSING') {
        this.cancelKiss();
        return;
      }
      if (this.input.wasKeyJustPressed('Space') || this.input.wasKeyJustPressed('Escape')) {
        this.cancelKiss();
        return;
      }
      this.phaseTimer += dt;
      const t = clamp(this.phaseTimer / this.alignDuration, 0, 1);
      const e = t * t * (3 - 2 * t);

      this.player.position.lerpVectors(this._playerStartPos, this._playerTargetPos, e);
      this.player.rotationY = lerpAngle(this._playerStartYaw, this._playerTargetYaw, e);
      this.partner.position.lerpVectors(this._partnerStartPos, this._partnerTargetPos, e);
      this.partner.rotationY = lerpAngle(this._partnerStartYaw, this._partnerTargetYaw, e);

      if (this.cameraController) {
        this.cameraController.setRomanceTarget(this._midPos, this._baseOrbitYaw, 0);
      }
      if (t >= 1) {
        this.phase = 'KISSING';
        this.phaseTimer = 0;
      }
      return;
    }

    if (this.phase === 'KISSING') {
      if (!this.partner || !this.player.isAlive || this.partner.health <= 0 || this.partner.state !== 'KISSING') {
        this.cancelKiss();
        return;
      }
      if (this.input.wasKeyJustPressed('Space') || this.input.wasKeyJustPressed('Escape')) {
        this.cancelKiss();
        return;
      }

      this.phaseTimer += dt;
      this.kissProgress = clamp(this.phaseTimer / this.kissDuration, 0, 1);
      this.player.kissProgress = this.kissProgress;
      this.partner.kissProgress = this.kissProgress;

      // Lock aligned positions
      this.player.position.copy(this._playerTargetPos);
      this.player.rotationY = this._playerTargetYaw;
      this.partner.position.copy(this._partnerTargetPos);
      this.partner.rotationY = this._partnerTargetYaw;

      if (this.cameraController) {
        this.cameraController.setRomanceTarget(this._midPos, this._baseOrbitYaw, this.kissProgress);
      }

      // Kiss sound + floating hearts during peak hold (0.30..0.78)
      if (!this._kissSfxPlayed && this.kissProgress >= 0.30) {
        this._kissSfxPlayed = true;
        if (this.audio?.playKissSound) this.audio.playKissSound();
      }
      if (this.kissProgress >= 0.28 && this.kissProgress <= 0.78) {
        this._heartSpawnTimer -= dt;
        if (this._heartSpawnTimer <= 0) {
          this._heartSpawnTimer = 0.22;
          this.spawnHeartParticle();
        }
      }

      if (this.kissProgress >= 1) {
        this.completeKiss();
      }
    }
  }

  /**
   * Called inside main.js updateInteractiveZonesAndPrompts() when player is on foot.
   * Returns true if RomanceSystem claimed the HUD prompt / input this frame.
   */
  handleInteractionAndPrompt() {
    if (this.isKissing) {
      this.hud.showActionPrompt('KISSING... PRESS [SPACE] TO STOP');
      return true;
    }

    if (this.phase === 'CHATTING' && this.partner) {
      this.hud.showActionPrompt('[E] FLIRT / COMPLIMENT  •  [Q] ASK FOR A KISS  •  [X] LEAVE');
      if (this.input.wasKeyJustPressed('KeyX')) {
        this.endChat(true);
      } else if (this.input.wasKeyJustPressed('KeyE')) {
        this.handleFlirtCompliment();
      } else if (this.input.wasKeyJustPressed('KeyQ')) {
        this.askForKiss();
      }
      return true;
    }

    if (this.player.inVehicle || !this.player.isAlive || this.player.isCarryingBody || this.player.isAiming) {
      return false;
    }

    const nearbyWoman = this.findNearbyWoman(2.75);
    if (!nearbyWoman) return false;

    const persona = this.ensurePersona(nearbyWoman);
    const tag = persona.isTipsyClub ? ' (CLUB / TIPSY)' : '';
    this.hud.showActionPrompt(`PRESS [E] TO TALK TO ${persona.name.toUpperCase()}${tag}`);
    if (this.input.wasKeyJustPressed('KeyE')) {
      this.startChat(nearbyWoman);
    }
    return true;
  }
}
