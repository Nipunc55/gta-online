import { joinRoom } from 'trystero';

const PLAYER_PALETTE = [
  { name: 'Cyan', hex: 0x00e5ff, css: '#00e5ff' },
  { name: 'Neon Pink', hex: 0xff2a85, css: '#ff2a85' },
  { name: 'Lime', hex: 0x2ecc71, css: '#2ecc71' },
  { name: 'Gold', hex: 0xf1c40f, css: '#f1c40f' },
  { name: 'Electric Purple', hex: 0x9b59b6, css: '#9b59b6' },
  { name: 'Sunset Orange', hex: 0xff6b35, css: '#ff6b35' },
  { name: 'Hot Coral', hex: 0xff4757, css: '#ff4757' },
  { name: 'Aqua Mint', hex: 0x1abc9c, css: '#1abc9c' }
];

const CALLSIGN_PREFIXES = ['VICE', 'NEON', 'APEX', 'DRIFT', 'GHOST', 'TURBO', 'MIAMI', 'ROGUE'];

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Zero-login per-session Multiplayer Network Manager.
 * Combines:
 * 1) WebRTC P2P DataChannels (via Trystero) for global serverless Vercel deployments.
 * 2) BroadcastChannel for <1ms zero-setup multi-tab sync on the same device.
 * 3) Background-tab resilient heartbeat timer so unfocused browser tabs stay synced.
 */
export class NetworkManager {
  constructor(events) {
    this.events = events;

    // Generate unique per-tab session ID (each tab is a new player)
    const randHex = Array.from({ length: 6 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
    this.sessionId = `p_${randHex}`;

    const hash = hashString(this.sessionId);
    this.palette = PLAYER_PALETTE[hash % PLAYER_PALETTE.length];
    const prefix = CALLSIGN_PREFIXES[(hash >>> 4) % CALLSIGN_PREFIXES.length];
    const num = 100 + (hash % 900);
    this.callsign = `${prefix}-${num}`;

    // Parse optional ?room= query param (defaults to 'vice-city-global')
    const urlParams = new URLSearchParams(window.location.search);
    this.roomId = (urlParams.get('room') || 'vice-city-global').trim().toLowerCase();

    // Non-overlapping spawn slot (0..7) derived from session hash
    this.spawnSlot = hash % 8;

    this.seq = 0;
    this.sendAccum = 0;
    this.pingAccum = 0;
    this.sendInterval = 0.05; // 20 Hz state sync

    // Track known peers: sessionId -> { lastSeen, rtt, rtcPeerId, name, colorCss, colorHex }
    this.peers = new Map();
    this.peerSeq = new Map();

    // References to local game entities so background timer can still broadcast state
    this.boundPlayer = null;
    this.boundCarGetter = null;
    this.boundWeapons = null;
    this._bgInterval = null;

    this.bc = null;
    this.room = null;
    this.sendRtcState = null;
    this.sendRtcEvent = null;
    this.sendRtcPing = null;
    this.isConnected = false;
  }

  bindLocalEntities(player, carGetter, weaponSystem) {
    this.boundPlayer = player;
    this.boundCarGetter = carGetter;
    this.boundWeapons = weaponSystem;
  }

  setProfile(callsign, roomId) {
    if (callsign && callsign.trim().length > 0) {
      this.callsign = callsign.trim().slice(0, 16).toUpperCase();
    }
    if (roomId && roomId.trim().length > 0) {
      const cleaned = roomId.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '');
      if (cleaned && cleaned !== this.roomId) {
        this.roomId = cleaned;
        const url = new URL(window.location.href);
        if (this.roomId === 'vice-city-global') url.searchParams.delete('room');
        else url.searchParams.set('room', this.roomId);
        window.history.replaceState({}, '', url.toString());
        if (this.isConnected) {
          this.disconnect();
          this.connect();
        }
      }
    }
  }

  /**
   * Returns a safe road/sidewalk spawn along the central Avenue (x = 0, z = 18..65).
   * Note: Road x = 0 has asphalt in [-8, +8] and sidewalks at x = -9.5 and x = +9.5.
   * Never place x > 10.5 or x < -10.5 because city buildings start at |x| = 11!
   */
  getSpawnTransform() {
    const slot = this.spawnSlot; // 0..7
    const side = slot % 2 === 0 ? 1 : -1;
    const row = Math.floor(slot / 2); // 0..3
    const zPos = 18 + row * 10; // z = 18, 28, 38, 48 (well clear of intersections at z=0 and z=90)

    return {
      playerX: side * 9.2, // safely on the sidewalk curb (|x| = 9.2)
      playerZ: zPos,
      carX: side * 5.2,    // parked in the outer road lane right next to the player (|x| = 5.2)
      carZ: zPos
    };
  }

  connect() {
    if (this.isConnected) return;
    this.isConnected = true;

    // 1. Local BroadcastChannel for instant multi-tab sync
    if (typeof BroadcastChannel !== 'undefined') {
      this.bc = new BroadcastChannel(`gta6_net_${this.roomId}`);
      this.bc.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg || msg.sid === this.sessionId) return;
        this.handleIncomingPacket(msg.type, msg.payload, msg.sid);
      };
    }

    // 2. Global WebRTC P2P Mesh via Trystero (works automatically on Vercel)
    try {
      this.room = joinRoom({ appId: 'gta6-vice-city-web-mp-v1' }, this.roomId);

      const [sendState, getState] = this.room.makeAction('state');
      const [sendEvent, getEvent] = this.room.makeAction('event');
      const [sendPing, getPing] = this.room.makeAction('ping');

      this.sendRtcState = sendState;
      this.sendRtcEvent = sendEvent;
      this.sendRtcPing = sendPing;

      getState((data, rtcPeerId) => {
        if (!data || data.sid === this.sessionId) return;
        this.handleIncomingPacket('state', data, data.sid, rtcPeerId);
      });

      getEvent((data, rtcPeerId) => {
        if (!data || data.sid === this.sessionId) return;
        this.handleIncomingPacket('event', data, data.sid, rtcPeerId);
      });

      getPing((data, rtcPeerId) => {
        if (!data || data.sid === this.sessionId) return;
        this.handleIncomingPacket('ping', data, data.sid, rtcPeerId);
      });

      this.room.onPeerJoin(() => {
        this.broadcastEvent('join', {
          name: this.callsign,
          colorHex: this.palette.hex,
          colorCss: this.palette.css
        });
        this.sendStateSnapshot();
      });
    } catch (err) {
      console.warn('[NetworkManager] WebRTC P2P init warning (falling back to BroadcastChannel):', err);
    }

    // Announce join and initial state immediately
    this.broadcastEvent('join', {
      name: this.callsign,
      colorHex: this.palette.hex,
      colorCss: this.palette.css
    });
    this.sendStateSnapshot();

    // 3. Background-resilient heartbeat timer (runs even when tab is unfocused and rAF pauses!)
    this._bgInterval = setInterval(() => {
      if (!this.isConnected) return;
      if (document.hidden) {
        this.sendStateSnapshot();
      }
      this.checkPingAndPrune();
    }, 500);

    // Clean disconnect when closing/refreshing tab
    this._onUnload = () => this.disconnect();
    window.addEventListener('beforeunload', this._onUnload);
    window.addEventListener('pagehide', this._onUnload);
  }

  disconnect() {
    if (!this.isConnected) return;
    this.broadcastEvent('leave', { name: this.callsign });
    this.isConnected = false;

    if (this._bgInterval) {
      clearInterval(this._bgInterval);
      this._bgInterval = null;
    }
    if (this.bc) {
      this.bc.close();
      this.bc = null;
    }
    if (this.room) {
      try {
        this.room.leave();
      } catch (_) {}
      this.room = null;
    }
    this.peers.clear();
    this.peerSeq.clear();
  }

  sendRaw(type, payload) {
    if (!this.isConnected) return;
    payload.sid = this.sessionId;

    if (this.bc) {
      try {
        this.bc.postMessage({ type, sid: this.sessionId, payload });
      } catch (_) {}
    }

    try {
      if (type === 'state' && this.sendRtcState) {
        this.sendRtcState(payload);
      } else if (type === 'event' && this.sendRtcEvent) {
        this.sendRtcEvent(payload);
      } else if (type === 'ping' && this.sendRtcPing) {
        this.sendRtcPing(payload);
      }
    } catch (_) {}
  }

  broadcastEvent(eventType, data = {}) {
    this.seq++;
    this.sendRaw('event', {
      seq: this.seq,
      evt: eventType,
      name: this.callsign,
      colorHex: this.palette.hex,
      colorCss: this.palette.css,
      ...data
    });
  }

  handleIncomingPacket(type, payload, senderSid, rtcPeerId = null) {
    if (!senderSid || senderSid === this.sessionId) return;

    const now = performance.now();
    let peer = this.peers.get(senderSid);
    const isNewPeer = !peer;

    if (!peer) {
      peer = {
        sid: senderSid,
        rtcPeerId,
        name: payload.name || `VICE-${senderSid.slice(2, 5).toUpperCase()}`,
        colorHex: payload.colorHex || 0x00e5ff,
        colorCss: payload.colorCss || '#00e5ff',
        lastSeen: now,
        rtt: rtcPeerId ? 28 : 1
      };
      this.peers.set(senderSid, peer);
    } else {
      peer.lastSeen = now;
      if (rtcPeerId) peer.rtcPeerId = rtcPeerId;
      if (payload.name) peer.name = payload.name;
      if (payload.colorHex) peer.colorHex = payload.colorHex;
      if (payload.colorCss) peer.colorCss = payload.colorCss;
    }

    if (isNewPeer && this.events) {
      this.events.emit('net:peer_join', peer);
      // Reply immediately with our join_ack AND our current 3D position snapshot!
      if (payload.evt !== 'join_ack') {
        this.broadcastEvent('join_ack', {
          name: this.callsign,
          colorHex: this.palette.hex,
          colorCss: this.palette.css
        });
      }
      this.sendStateSnapshot();
    } else if (payload.evt === 'join' || payload.evt === 'join_ack') {
      // Even if we already knew this peer, send a fresh snapshot when they announce join
      this.sendStateSnapshot();
    }

    if (type === 'state') {
      const lastSeq = this.peerSeq.get(senderSid) || 0;
      if (payload.seq && payload.seq <= lastSeq) return;
      if (payload.seq) this.peerSeq.set(senderSid, payload.seq);

      if (this.events) {
        this.events.emit('net:state', { peer, state: payload });
      }
      return;
    }

    if (type === 'event') {
      const evtKey = `${senderSid}_${payload.seq}`;
      if (this._lastEvtKey === evtKey) return;
      this._lastEvtKey = evtKey;

      if (payload.evt === 'leave') {
        this.peers.delete(senderSid);
        this.peerSeq.delete(senderSid);
        if (this.events) this.events.emit('net:peer_leave', peer);
        return;
      }

      if (this.events) {
        this.events.emit(`net:${payload.evt}`, { peer, data: payload });
      }
      return;
    }

    if (type === 'ping') {
      if (payload.kind === 'req') {
        this.sendRaw('ping', { kind: 'res', targetSid: senderSid, t0: payload.t0 });
      } else if (payload.kind === 'res' && payload.targetSid === this.sessionId) {
        peer.rtt = Math.max(1, Math.round(now - payload.t0));
      }
    }
  }

  sendStateSnapshot(player = this.boundPlayer, activeCar = null, weaponSystem = this.boundWeapons) {
    if (!this.isConnected || !player) return;
    if (!activeCar && this.boundCarGetter) {
      activeCar = this.boundCarGetter();
    }

    this.seq++;
    const r2 = (n) => Math.round(n * 100) / 100;
    const flags =
      (player.isAlive ? 1 : 0) |
      (player.inVehicle ? 2 : 0) |
      (player.isMoving ? 4 : 0) |
      (player.isSprinting ? 8 : 0) |
      (player.isAiming ? 16 : 0) |
      (player.isFiring ? 32 : 0) |
      (player.punchTimer > 0.1 ? 64 : 0);

    const packet = {
      seq: this.seq,
      name: this.callsign,
      colorHex: this.palette.hex,
      colorCss: this.palette.css,
      p: [
        r2(player.position.x),
        r2(player.position.y),
        r2(player.position.z),
        r2(player.velocity.x),
        r2(player.velocity.z),
        r2(player.rotationY),
        Math.round(player.health),
        Math.round(player.armor),
        weaponSystem ? weaponSystem.currentIndex : 1,
        flags
      ]
    };

    if (activeCar) {
      const cFlags =
        (activeCar.isDestroyed ? 1 : 0) |
        (activeCar.sirenOn ? 2 : 0) |
        (activeCar.headlightsOn ? 4 : 0) |
        (activeCar.isHandbraking ? 8 : 0) |
        (player.inVehicle && player.currentVehicle === activeCar ? 16 : 0);

      packet.c = [
        r2(activeCar.position.x),
        r2(activeCar.position.y),
        r2(activeCar.position.z),
        r2(activeCar.velocity.x),
        r2(activeCar.velocity.y),
        r2(activeCar.rotationY),
        r2(activeCar.speed),
        r2(activeCar.steerAngle),
        Math.round(activeCar.health),
        activeCar.typeKey || 'sport',
        activeCar.model.bodyMat ? activeCar.model.bodyMat.color.getHex() : this.palette.hex,
        cFlags
      ];
    }

    this.sendRaw('state', packet);
  }

  checkPingAndPrune() {
    const now = performance.now();
    if (now - (this._lastPingSent || 0) >= 2000) {
      this._lastPingSent = now;
      this.sendRaw('ping', { kind: 'req', t0: now });

      for (const [sid, peer] of this.peers.entries()) {
        // Allow up to 15s for heavily throttled background tabs before pruning
        if (now - peer.lastSeen > 15000) {
          this.peers.delete(sid);
          this.peerSeq.delete(sid);
          if (this.events) this.events.emit('net:peer_leave', peer);
        }
      }
    }
  }

  /**
   * Called every frame from Game.animate(dt).
   */
  update(dt, player, activeCar, weaponSystem) {
    if (!this.isConnected) return;
    this.sendAccum += dt;
    if (this.sendAccum >= this.sendInterval) {
      this.sendAccum = 0;
      this.sendStateSnapshot(player, activeCar, weaponSystem);
    }
  }

  getAveragePing() {
    if (this.peers.size === 0) return 0;
    let sum = 0;
    for (const p of this.peers.values()) sum += p.rtt || 1;
    return Math.round(sum / this.peers.size);
  }
}
