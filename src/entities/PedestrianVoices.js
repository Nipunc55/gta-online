import { yawFromDir } from '../core/MathUtils.js';
import { ARCHETYPES } from './NPCBrain.js';

// Real voice audio cut variations stored in public/audio/voice/
export const HOTHEAD_VOICE_CLIPS = [
  '/audio/voice/where_the_hell.mp3',
  '/audio/voice/piece_of_me.mp3',
  '/audio/voice/you_want_a_piece_of_me.mp3',
  '/audio/voice/wrong_guy_to_shove.mp3'
];

export const CIVILIAN_MALE_CLIPS = [
  '/audio/voice/where_the_hell.mp3',
  '/audio/voice/where_are_you_going.mp3',
  '/audio/voice/watch_the_suit.mp3',
  '/audio/voice/watch_it.mp3',
  '/audio/voice/watch_where_you_walking.mp3',
  '/audio/voice/are_you_blind.mp3',
  '/audio/voice/get_out_of_way.mp3',
  '/audio/voice/what_the_hell.mp3'
];

export const CIVILIAN_FEMALE_CLIPS = [
  '/audio/voice/where_the_hell.mp3',
  '/audio/voice/female_watch_it.mp3',
  '/audio/voice/female_excuse_you.mp3',
  '/audio/voice/watch_it.mp3'
];

export const PANIC_CLIPS = [
  '/audio/voice/female_get_away.mp3',
  '/audio/voice/get_out_of_way.mp3',
  '/audio/voice/what_the_hell.mp3'
];

export const POLICE_CLIPS = [
  '/audio/voice/cop_step_back.mp3',
  '/audio/voice/watch_it.mp3'
];

export const GANG_CLIPS = [
  '/audio/voice/wrong_guy_to_shove.mp3',
  '/audio/voice/piece_of_me.mp3',
  '/audio/voice/what_the_hell.mp3'
];

/**
 * VoiceClipManager:
 * Preloads and plays real audio voice cuts with zero latency.
 */
export class VoiceClipManager {
  constructor(audioManager) {
    this.audio = audioManager;
    this.preloaded = new Map();
    this.preloadAll();
  }

  preloadAll() {
    if (typeof window === 'undefined') return;
    const allClips = [
      ...HOTHEAD_VOICE_CLIPS,
      ...CIVILIAN_MALE_CLIPS,
      ...CIVILIAN_FEMALE_CLIPS,
      ...PANIC_CLIPS,
      ...POLICE_CLIPS,
      ...GANG_CLIPS
    ];
    const unique = [...new Set(allClips)];
    for (const url of unique) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.src = url;
      this.preloaded.set(url, audio);
    }
  }

  play(clipUrl, volume = 0.95) {
    try {
      const audio = new Audio(clipUrl);
      audio.volume = Math.min(volume, 1.0);
      audio.play().catch(() => {});
    } catch (err) {
      // Audio playback failed or blocked
    }
  }

  update(dt) {
    // No-op for now; kept for interface compatibility
  }
}

/**
 * Triggers an authentic voice cut & randomized behavioral state change.
 * Subtitles are hidden as requested.
 */
export function triggerPedestrianBumpReaction(p, player, dx, dz, audio, voiceManager) {
  const isFemale = p.rigOpts && p.rigOpts.gender === 'female';
  const playerSpeed = Math.hypot(player.velocity.x, player.velocity.z);
  const isHardBump = player.isSprinting || playerSpeed > 3.0;

  // 1. Hothead Civilian: Always fights back with fists!
  if (p.brain && p.brain.archetype === ARCHETYPES.HOTHEAD) {
    if (p.brain) p.brain.cleanup();
    p.state = 'BRAWL';
    p.stateTimer = 16.0;
    p.punchCooldown = 0.25;
    p.rotationY = yawFromDir(dx, dz);

    const clip = HOTHEAD_VOICE_CLIPS[Math.floor(Math.random() * HOTHEAD_VOICE_CLIPS.length)];
    if (voiceManager) voiceManager.play(clip, 1.0);
    if (audio) audio.play('pedestrianGrunt', 0.85, isFemale, true);
    return;
  }

  // 2. Police Officer
  if (p.role === 'police') {
    p.rotationY = yawFromDir(dx, dz);
    const clip = POLICE_CLIPS[Math.floor(Math.random() * POLICE_CLIPS.length)];
    if (voiceManager) voiceManager.play(clip, 0.95);
    if (audio) audio.play('pedestrianGrunt', 0.8, false, true);
    return;
  }

  // 3. Gang Member
  if (p.role === 'gang') {
    p.rotationY = yawFromDir(dx, dz);
    if (isHardBump || Math.random() < 0.45) {
      if (p.brain) p.brain.cleanup();
      p.state = 'COMBAT';
      p.stateTimer = 18.0;
    }
    const clip = GANG_CLIPS[Math.floor(Math.random() * GANG_CLIPS.length)];
    if (voiceManager) voiceManager.play(clip, 0.95);
    if (audio) audio.play('pedestrianGrunt', 0.85, false, true);
    return;
  }

  // 4. Standard Civilians: Randomized reactions
  const roll = Math.random();

  // (a) Panic & Flee (~30% or when player sprinted / hard collision)
  if (roll < 0.30 || (isHardBump && Math.random() < 0.55)) {
    if (p.brain) p.brain.cleanup();
    p.state = 'FLEE';
    p.stateTimer = 6.0 + Math.random() * 3.5;
    p.rotationY = yawFromDir(-dx, -dz);

    const clip = PANIC_CLIPS[Math.floor(Math.random() * PANIC_CLIPS.length)];
    if (voiceManager) voiceManager.play(clip, 0.9);
    if (audio) audio.play('pedestrianGrunt', 0.8, isFemale, false);
    return;
  }

  // (b) Indignant Turn & Voice Reaction (~70%)
  p.rotationY = yawFromDir(dx, dz);
  const pool = isFemale ? CIVILIAN_FEMALE_CLIPS : CIVILIAN_MALE_CLIPS;
  const clip = pool[Math.floor(Math.random() * pool.length)];
  if (voiceManager) voiceManager.play(clip, 0.9);
  if (audio) audio.play('pedestrianGrunt', 0.75, isFemale, false);
}
