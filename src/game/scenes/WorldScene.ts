import Phaser from 'phaser';
import { HandText } from '../handtext';
import {
  ARROW_RIGHT,
  EYE,
  MARKER_DOWN,
  SELECT,
  SQUIGGLE,
  UI_FRAME_MS,
} from '../ui-art';
import {
  EVT_CHOICE_CONFIRMED,
  EVT_HIDE_CHOICES,
  EVT_INTERACT,
  EVT_MODAL_CLOSED,
  EVT_NEAREST_CHANGED,
  EVT_NPC_REACT,
  EVT_SHOW_CHOICES,
  interactionState,
  type ChoiceConfirmedDetail,
  type InteractDetail,
  type NearestChangedDetail,
  type NpcReactDetail,
  type ShowChoicesDetail,
} from '../state';
import {
  CLAUDE_IDLE_KEY,
  BIG_NPC_SHEET_KEY,
  BUSH_SHEET_KEY,
  NO_FACE_REACT_KEY,
  TRASHCAN_CLOSED_FRAME,
  TRASHCAN_OPEN_FRAME,
  CROSS_ANIM_KEY,
  GOJOCAT_IDLE_KEY,
  GOLANG_IDLE_KEY,
  MAP_SHEET_KEY,
  MUSIC_PLAYER_ANIM_KEY,
  N_IDLE_KEY,
  NPC_SHEET_KEY,
  POMPOMPURIN_IDLE_KEY,
  PROP_SHEET_KEY,
  DIALOGUE_SFX_KEY,
  SELECT_SFX_KEY,
  SHOYA_IDLE_KEY,
} from './BootScene';
import { isTouchDevice } from '../device';
import {
  TOUCH_DEAD_ZONE_PX,
  TOUCH_HYSTERESIS_PX,
  TOUCH_TARGET_PADDING_PX,
  indexOfRectAt,
  isWithinPaddedRect,
  steadyDirection,
  type Direction,
} from '../input/touch';

const PLAYER_SIZE = 32; // 32×32 sprite frame
const PLAYER_BODY_WIDTH = 20; // slim horizontal footprint — walls feel like they end at the character's visible edges
const PLAYER_BODY_HEIGHT = 19; // ~bottom 60% of the frame — feet to mid-torso; head slips behind foliage
const PLAYER_SPRITE_SCALE = 1.25; // visual only — body dimensions stay in world units
const PLAYER_SPEED = 76;
const INTERACT_RADIUS = 22;
const MIN_CAMERA_ZOOM = 2; // floor zoom so pixels stay chunky on small viewports
const CAMERA_LERP = 0.35; // higher = snappier follow; low values look laggy on fast movement
// Map overlay image is scaled (up or down) to fill ~80% of the current
// canvas width. MAP_OVERLAY_HEIGHT_RATIO is a safety cap so a tall/narrow
// viewport can't stretch it past 80% of the height either — whichever ratio
// is tighter wins, so aspect ratio is always preserved.
const MAP_OVERLAY_WIDTH_RATIO = 0.8;
const MAP_OVERLAY_HEIGHT_RATIO = 0.8;
const MAP_DOT_RADIUS = 3;
const MAP_DOT_COLOR = 0x8a7a94; // desaturated purple
const MAP_LABEL_TEXT = 'MAP';
const MAP_LABEL_SIZE = 18;
const MAP_LABEL_MARGIN = 16; // from the top-left corner of the screen
const MAP_LABEL_TAP_PADDING_PX = 12;
const MAP_CLOSE_TEXT = 'tap anywhere to close';
const MAP_CLOSE_TEXT_SIZE = 16;
const MAP_CLOSE_TEXT_GAP = 12; // below the map image
// Negative offset shifts the follow focus below the player, biasing the viewport
// down so the player sits higher on screen (undoes visible top padding).
const CAMERA_FOLLOW_OFFSET_Y = -40;

// Choice UI — pure Phaser (on the UI camera), no DOM. Options float in the
// top-right corner of the screen: no box, all written at the dialogue's size
// with a soft white glow so black ink stays readable over grass and path.
// The selected option gets Josh's lavender sprig growing in behind it.
const CHOICE_FONT_SIZE = 20; // cap height, same as the dialogue text
const CHOICE_ROW_GAP = 8;
const CHOICE_MARGIN_TOP = 28;
const CHOICE_MARGIN_RIGHT = 32;
const CHOICE_TEXT_START_X = 32; // leaves room for the arrow
const CHOICE_TEXT_COLOR = '#000000';
const CHOICE_HIGHLIGHT_PAD_X = 16; // sprig extends this far past the text
const CHOICE_HIGHLIGHT_PAD_Y = 14;
// Half the row gap, so neighbouring options' tap areas meet but never overlap.
const CHOICE_TAP_PADDING_PX = CHOICE_ROW_GAP / 2;
const KEYBOARD_MOVE_PROMPT = "damn, I'd like to move, maybe i should press c";
const TOUCH_MOVE_PROMPT = "damn, I'd like to move, maybe i should tap in the direction i wanna go";
const TOUCH_TALK_PROMPT = 'maybe i should tap on them to talk';
const PROMPT_SIDE_PADDING = 24; // keeps the bottom prompt off the screen edges
const PROMPT_MIN_WRAP_WIDTH = 120;

// Wind sway — foliage layers get a subtle intermittent horizontal swing.
// Amplitudes stay in single-pixel territory so any player-vs-wall collision
// wobble stays below what pixel-art rendering can even resolve.
const WIND_SWING_PERIOD_MS = 320;
const TREE_FRAME_MS = 140;
const TREE_FRAME_COUNT = 14;
const WIND_AMP_BUSHES = 1.1;

// Intro reveal — Omori-style: everything is set to its final position and scale
// during create(), then character alpha ramps up on a solid white background,
// holds briefly, then the world alpha ramps up around him. Zero motion of any
// game object during the reveal — pure opacity transition.
const INTRO_CHAR_FADE_MS = 800;
const INTRO_CHAR_HOLD_MS = 400;
const INTRO_WORLD_REVEAL_MS = 800;
const INTRO_WORLD_START_MS = INTRO_CHAR_FADE_MS + INTRO_CHAR_HOLD_MS;

// NPCs — placed in tile coords (converted to world pixels via TILE_SIZE) so the
// authoring position matches what's visible in Tiled.
const TILE_SIZE = 32;
// Wall/wall2/wal3 tiles (trees, bushes) collide only on their bottom slice so
// the player can walk behind the foliage tops for a 2.5D depth effect.
const WALL_COLLISION_HEIGHT = 12;
// miditems.png bushes span two 32px tiles. Visible pixels occupy sheet rows
// 24–44; collide only with rows 33–44 (the lower 57%). These horizontal
// bands follow the alpha silhouette, excluding transparent sides/corners.
const BUSH_BASE_BANDS = [
  { x: 8, y: 1, width: 21, height: 1 },
  { x: 7, y: 2, width: 22, height: 1 },
  { x: 6, y: 3, width: 23, height: 2 },
  { x: 7, y: 5, width: 21, height: 3 },
  { x: 8, y: 8, width: 19, height: 1 },
  { x: 9, y: 9, width: 17, height: 1 },
  { x: 11, y: 10, width: 14, height: 1 },
  { x: 12, y: 11, width: 11, height: 1 },
  { x: 14, y: 12, width: 7, height: 1 },
] as const;
// Verified against map.tmj: a 7×7 block of plain grass tiles (id 15), clear
// of wall/wall2/wal3 collision and dirt-path tiles, and away from the other
// interactables/spawn.
const GOJOCAT_TILE_X = 12;
const GOJOCAT_TILE_Y = 12;
const GOJOCAT_ID = 'gojocat';
// Collision box on gojocat's base/body only — the transparent top and the
// visible head/ears have no collision, so the player's body slides past them
// cleanly instead of catching on empty pixels.
const GOJOCAT_BODY_WIDTH = 20;
const GOJOCAT_BODY_HEIGHT = 14;
// Frame indices into NPC_SHEET_KEY for each NPC's first idle frame (matches
// the anim's first frame, used as the sprite's initial static frame before
// the looping anim takes over).
const GOJOCAT_FRAME = 0;

// Verified against map.tmj: a 7×7 block of plain grass tiles (id 15), clear
// of wall/wall2/wal3 collision and dirt-path tiles — in the far southeast
// grass field, well separated from gojocat's spot in the northwest.
const POMPOMPURIN_TILE_X = 69;
const POMPOMPURIN_TILE_Y = 48;
const POMPOMPURIN_ID = 'pompompurin';
const POMPOMPURIN_BODY_WIDTH = 22;
const POMPOMPURIN_BODY_HEIGHT = 16;
const POMPOMPURIN_FRAME = 2;

// Shoya sits in the "top diamond" alongside the hobby items, on the plaza's
// dirt path itself (verified against map.tmj: ground id 29, unblocked,
// >= 2 tiles from the cross at (40,6)).
const SHOYA_TILE_X = 38;
const SHOYA_TILE_Y = 8;
const SHOYA_ID = 'shoya';
const SHOYA_BODY_WIDTH = 20;
const SHOYA_BODY_HEIGHT = 14;
const SHOYA_FRAME = 4;

// Claude sits in the east diamond plaza (Golang joins him there too, see
// below), verified directly against map.tmj: ground id 29 (dirt) from
// x=66-73 across rows 20-28/31-32, unblocked (wall/wall2/wal3 all 0), well
// clear of the corridor at rows 29-30 and the project_sidequest fallback
// interactable point near (70,30).
const CLAUDE_TILE_X = 70;
const CLAUDE_TILE_Y = 26;
const CLAUDE_ID = 'claude';
// Trimmed to Claude's small blob silhouette (full sprite bbox is only 16×12px,
// vs. Shoya's near-full-frame 22×32px) — base-only, same "no collision on the
// head" convention as the other NPCs.
const CLAUDE_BODY_WIDTH = 14;
const CLAUDE_BODY_HEIGHT = 8;
const CLAUDE_FRAME = 7;

// Golang sits in the east diamond plaza alongside Claude (verified against
// map.tmj: ground id 29 (dirt) at (72,22), zero wall/wall2/wal3 collision,
// inside the east diamond's column range (66-73), and 4.47 tiles from
// Claude's (70,26) spot — well clear of overlap while staying in the same
// plaza).
const GOLANG_TILE_X = 72;
const GOLANG_TILE_Y = 22;
const GOLANG_ID = 'golang';
// Golang is a near-full-frame character like Shoya (not a small blob like
// Claude) — alpha-channel bounds on the idle frame are (l3,t0,r29,b32); body
// box covers the torso/legs below the ears/hands (which peak around row 15),
// excluding the drop shadow at the very bottom, sized to match Shoya's.
const GOLANG_BODY_WIDTH = 20;
const GOLANG_BODY_HEIGHT = 14;
// Frame indices within the shared NPC sheet (see BootScene's sheet comment):
// 9=idle (played as an animation), 10/11=look-left/right (set directly via
// setFrame() on interact, based on which side the player approaches from),
// 12/13=annoyed-left/right (set on picking a "No" choice).
const GOLANG_FRAME_IDLE = 9;
const GOLANG_FRAME_LOOK_LEFT = 10;
const GOLANG_FRAME_LOOK_RIGHT = 11;
const GOLANG_FRAME_ANNOYED_LEFT = 12;
const GOLANG_FRAME_ANNOYED_RIGHT = 13;

// Clear dirt tiles in the west plaza, near each other.
const RED_TILE_X = 8;
const RED_TILE_Y = 26;
const N_TILE_X = 11;
const N_TILE_Y = 26;
const TRASHCAN_TILE_X = 42;
const TRASHCAN_TILE_Y = 54;
const NO_FACE_TILE_X = 35;
const NO_FACE_TILE_Y = 44;

// All NPCs use a collision box covering only their base/body — the
// transparent top and visible head have no collision, so the player's body
// slides past them cleanly instead of catching on empty pixels. That base-only
// box means the player can approach much closer from the top (no collision
// there) than from the sides/bottom (blocked by the box); a radius sized for
// the tight approach directions would put the loose one out of INTERACT_RADIUS,
// so NPCs get a wider radius covering the farthest reachable point (the
// blocked approach) so "press E" works from all 4 sides.
const NPC_INTERACT_RADIUS = 30;
const SELECT_SFX_VOLUME = 0.45;

// Decorative props from the smollitems spritesheet. Each bbox is the trimmed
// pixel bounds of that prop's first/only frame within its 32×32 cell (top,
// bottom, left, right — all inclusive), used to size and position a
// pixel-accurate static collision box instead of colliding on the full
// transparent frame.
type PropBBox = { top: number; bottom: number; left: number; right: number };
type PropDef = {
  frame: number;
  animKey?: string;
  bbox: PropBBox;
  scale?: number; // defaults to 1
  collides?: boolean; // defaults to true; false = purely decorative, no physics body
  interactable?: boolean; // defaults to true for hobby items; flowers never register one regardless
  offsetX?: number; // sub-tile pixel nudge applied after tile-to-pixel conversion; defaults to 0
  offsetY?: number; // same, vertical; defaults to 0
  // Overrides NPC_INTERACT_RADIUS. Needed for items whose collision box (at
  // their `scale`) is big enough that the interactable's center point ends
  // up inside the solid body — the player can never close the remaining
  // gap on the side where the box extends furthest, so the default radius
  // is unreachable from that direction no matter how the player approaches.
  interactRadius?: number;
};

// Flowers (and the small grass-detail tuft) scatter across every grass tile
// on the map and are purely decorative — collides:false means no physics
// body at all, so the player walks through them freely. Frames 0 and 1 are
// two distinct static flowers (sparse single-stalk lavender vs. a fuller
// bushy one) — not sway-frames of one plant.
const FLOWER_DEFS = {
  lavenderSparse: { frame: 0, bbox: { top: 11, bottom: 26, left: 11, right: 18 }, collides: false, interactable: false },
  lavenderBushy: { frame: 1, bbox: { top: 7, bottom: 25, left: 13, right: 19 }, collides: false, interactable: false },
  forgetMeNot: { frame: 2, bbox: { top: 11, bottom: 25, left: 12, right: 18 }, collides: false, interactable: false },
  marigold: { frame: 3, bbox: { top: 18, bottom: 27, left: 12, right: 18 }, collides: false, interactable: false },
  daisy: { frame: 4, bbox: { top: 17, bottom: 27, left: 13, right: 16 }, collides: false, interactable: false },
  // Small green grass tuft/mark — no bloom, just ground texture detail.
  grassDetail: { frame: 6, bbox: { top: 15, bottom: 22, left: 10, right: 17 }, collides: false, interactable: false },
} as const satisfies Record<string, PropDef>;

// Hobby items are confined to the top diamond's dirt path only (never grass).
const HOBBY_DEFS = {
  cross: {
    frame: 11,
    animKey: CROSS_ANIM_KEY,
    bbox: { top: 4, bottom: 31, left: 7, right: 24 },
    scale: 2,
    collides: true,
    interactable: true,
    offsetX: -50, // -25 previously, nudged another 25px further left
    offsetY: -5,
    // At scale 2 the collision box is 36×56px, big enough that the
    // interactable center sits inside it — approaching from the north, the
    // closest the player's body can get is 49.5px away (verified by
    // computing the box's actual scaled bounds), so the default
    // NPC_INTERACT_RADIUS (30) is geometrically unreachable from that side
    // no matter how the player approaches. This is comfortably above that.
    interactRadius: 55,
  },
  // Sheet's closest sports/achievement icon is a boxing glove — used here for "trophy".
  trophy: { frame: 8, bbox: { top: 2, bottom: 23, left: 6, right: 23 }, collides: true, interactable: true },
  bookDark: { frame: 9, bbox: { top: 5, bottom: 24, left: 1, right: 27 }, collides: true, interactable: true },
  bookPurple: { frame: 10, bbox: { top: 5, bottom: 23, left: 4, right: 30 }, collides: true, interactable: true },
  basketballVolleyball: {
    frame: 28,
    bbox: { top: 9, bottom: 26, left: 2, right: 30 },
    collides: true,
    interactable: true,
  },
  boba: { frame: 29, bbox: { top: 10, bottom: 27, left: 7, right: 24 }, collides: true, interactable: true },
  musicPlayer: {
    frame: 30,
    animKey: MUSIC_PLAYER_ANIM_KEY,
    bbox: { top: 4, bottom: 26, left: 2, right: 26 },
    collides: true,
    interactable: true,
  },
} as const satisfies Record<string, PropDef>;

const PROP_DEFS = { ...FLOWER_DEFS, ...HOBBY_DEFS };
type PropKind = keyof typeof PROP_DEFS;

// All hobby items (including the cross) are interactable; flowers are not.
const HOBBY_KIND_SET = new Set<PropKind>(Object.keys(HOBBY_DEFS) as PropKind[]);
function isHobbyKind(kind: PropKind): boolean {
  return HOBBY_KIND_SET.has(kind);
}

// One of each hobby item except the cross and boba, which get fixed
// positions below.
const HOBBY_SCATTER_KINDS = [
  'trophy',
  'bookDark',
  'bookPurple',
  'basketballVolleyball',
  'musicPlayer',
] as const satisfies ReadonlyArray<keyof typeof HOBBY_DEFS>;

// Lavender (both variants combined) makes up ~50% of all flowers (100 of
// 200); the other 50% splits evenly across forget-me-not/marigold/daisy
// (~33 each). grassDetail is ground texture, not a "flower", so it keeps its
// own count independent of the lavender-dominance ask.
const FLOWER_KIND_INSTANCE_COUNTS: Record<keyof typeof FLOWER_DEFS, number> = {
  lavenderSparse: 50,
  lavenderBushy: 50,
  forgetMeNot: 34,
  marigold: 33,
  daisy: 33,
  grassDetail: 25,
};
const FLOWER_SCATTER_KINDS: ReadonlyArray<keyof typeof FLOWER_DEFS> = (
  Object.keys(FLOWER_DEFS) as Array<keyof typeof FLOWER_DEFS>
).flatMap((kind) => Array(FLOWER_KIND_INSTANCE_COUNTS[kind]).fill(kind));

// Cross and boba swapped spots — boba now sits where the cross used to (dead
// center of the plaza). Row 1 (the diamond's tip) only has 2 valid dirt
// cells (39-40), so there's no room to nudge right while staying there;
// moved one row down to row 2 (dirt cols 38-41) at col 41 — still right at
// the top of the diamond, verified clear dirt, well spaced from boba/Shoya.
const CROSS_TILE_X = 41;
const CROSS_TILE_Y = 2;
const BOBA_TILE_X = 40;
const BOBA_TILE_Y = 6;

// Hard-coded boundary of the top diamond's dirt path, one entry per row —
// verified directly against map.tmj's ground layer: the plaza's path is a
// true rhombus, a 2-tile-wide point at rows 1/10 widening to 10 tiles at
// rows 5-6, centered on col 40. These are the path's own cells (no margin —
// hobby items belong ON the dirt, not the grass around it). Any tile outside
// these exact ranges is never a placement candidate for a hobby item.
const DIAMOND_ROW_BOUNDS: ReadonlyArray<{ row: number; colMin: number; colMax: number }> = [
  { row: 1, colMin: 39, colMax: 40 },
  { row: 2, colMin: 38, colMax: 41 },
  { row: 3, colMin: 37, colMax: 42 },
  { row: 4, colMin: 36, colMax: 43 },
  { row: 5, colMin: 35, colMax: 44 },
  { row: 6, colMin: 35, colMax: 44 },
  { row: 7, colMin: 36, colMax: 43 },
  { row: 8, colMin: 37, colMax: 42 },
  { row: 9, colMin: 38, colMax: 41 },
  { row: 10, colMin: 39, colMax: 40 },
];

// Ground layer tile ids (verified against map.tmj): 15 is plain grass, 29 is
// the dirt/path tile used for the diamond plaza.
const GRASS_TILE_INDEX = 15;
const PATH_TILE_INDEX = 29;

const MIN_PROP_SPACING_TILES = 2;
// Fixed seed so the "natural" scatter is stable across reloads instead of
// reshuffling on every page load.
const PROP_PLACEMENT_SEED = 1337;

type TilePos = { col: number; row: number };

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Ground tile at (col, row) matches expectedIndex and isn't blocked by any of
// the collidable tile layers. Used both to build candidate pools and, again,
// as the "read the tile ID and confirm before spawning" check placeKinds
// runs on every candidate it draws.
function hasTerrain(
  map: Phaser.Tilemaps.Tilemap,
  col: number,
  row: number,
  expectedIndex: number
): boolean {
  const ground = map.getTileAt(col, row, false, 'ground');
  if (!ground || ground.index !== expectedIndex) return false;
  // Keep a full grass tile between swaying flowers and every road edge,
  // including diagonal corners and mixed grass/dirt transition tiles.
  if (expectedIndex === GRASS_TILE_INDEX) {
    for (let y = Math.max(0, row - 1); y <= Math.min(map.height - 1, row + 1); y++) {
      for (let x = Math.max(0, col - 1); x <= Math.min(map.width - 1, col + 1); x++) {
        if (map.getTileAt(x, y, false, 'ground')?.index !== GRASS_TILE_INDEX) return false;
      }
    }
  }
  const blockedOn = (layerName: string) => {
    const tile = map.getTileAt(col, row, false, layerName);
    return !!tile && tile.index > 0;
  };
  return !blockedOn('wall') && !blockedOn('wall2') && !blockedOn('wal3');
}

function collectWholeMapGrassCandidates(map: Phaser.Tilemaps.Tilemap): TilePos[] {
  const candidates: TilePos[] = [];
  for (let row = 0; row < map.height; row++) {
    for (let col = 0; col < map.width; col++) {
      if (hasTerrain(map, col, row, GRASS_TILE_INDEX)) candidates.push({ col, row });
    }
  }
  return candidates;
}

// Candidates are only ever generated from DIAMOND_ROW_BOUNDS's exact per-row
// ranges — a tile outside those ranges can never be produced here.
function collectDiamondDirtCandidates(map: Phaser.Tilemaps.Tilemap): TilePos[] {
  const candidates: TilePos[] = [];
  for (const bound of DIAMOND_ROW_BOUNDS) {
    for (let col = bound.colMin; col <= bound.colMax; col++) {
      if (hasTerrain(map, col, bound.row, PATH_TILE_INDEX)) candidates.push({ col, row: bound.row });
    }
  }
  return candidates;
}

function isFarEnough(pos: TilePos, occupied: readonly TilePos[]): boolean {
  const minSq = MIN_PROP_SPACING_TILES * MIN_PROP_SPACING_TILES;
  return occupied.every((o) => {
    const dx = o.col - pos.col;
    const dy = o.row - pos.row;
    return dx * dx + dy * dy >= minSq;
  });
}

// Greedily walks a shuffled candidate pool, handing each requested kind the
// first candidate that (a) still has the expected terrain underneath — read
// fresh from the ground layer and rejected/retried with the next candidate
// if it doesn't match — and (b) is at least MIN_PROP_SPACING_TILES from
// every position already occupied (previously placed items included).
// `occupied` is mutated as placements are accepted so later calls (e.g.
// flowers placed after hobby items) keep respecting earlier ones.
function placeKinds<K extends PropKind>(
  map: Phaser.Tilemaps.Tilemap,
  expectedTileIndex: number,
  kinds: readonly K[],
  candidates: readonly TilePos[],
  occupied: TilePos[],
  rng: () => number
): Array<{ kind: K; tileX: number; tileY: number }> {
  const pool = shuffled(candidates, rng);
  const placements: Array<{ kind: K; tileX: number; tileY: number }> = [];
  let cursor = 0;
  for (const kind of kinds) {
    while (cursor < pool.length) {
      const candidate = pool[cursor++];
      if (!hasTerrain(map, candidate.col, candidate.row, expectedTileIndex)) continue;
      if (isFarEnough(candidate, occupied)) {
        placements.push({ kind, tileX: candidate.col, tileY: candidate.row });
        occupied.push(candidate);
        break;
      }
    }
  }
  return placements;
}

type Interactable = {
  sprite?: Phaser.GameObjects.Sprite;
  id: string;
  centerX: number;
  centerY: number;
  radius?: number; // defaults to INTERACT_RADIUS when omitted
};

// Fallback interactables used when the map has no "objects" layer yet.
// Coords are the centers (in world pixels) of the cross-arm platforms on
// mapv1. Once the tmj ships an "objects" layer, these get ignored. The old
// "about" placeholder (top diamond, empty dirt) was removed — that spot is
// now occupied by the real cross interactable.
const FALLBACK_INTERACTABLES: ReadonlyArray<Interactable> = [
];

type Facing = 'down' | 'left' | 'right' | 'up';

export class WorldScene extends Phaser.Scene {
  private player!: Phaser.Physics.Arcade.Sprite;
  private facing: Facing = 'down';
  // Wording and UI only; touch input is always listened for.
  private readonly isTouch = isTouchDevice();
  // The finger currently steering the character, if any. Set only by a touch
  // that started in free roam, so the tap that closes a dialogue or the map
  // never turns into a walk.
  private movePointer: Phaser.Input.Pointer | null = null;
  // Direction the steering finger gave last frame, so a hold near a diagonal
  // keeps its heading instead of flipping (see steadyDirection).
  private touchHeading: Direction | null = null;
  // Choice the finger went down on. It is confirmed on release, not on press:
  // browsers only let a tap open a link (window.open) from the release.
  private pressedChoiceIndex: number | null = null;
  // The talk prompt is written once per page load, the first time something
  // comes into reach on a touch device.
  private talkPromptShown = false;
  private talkPromptActive = false;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: {
    up: Phaser.Input.Keyboard.Key;
    down: Phaser.Input.Keyboard.Key;
    left: Phaser.Input.Keyboard.Key;
    right: Phaser.Input.Keyboard.Key;
  };
  private keyE!: Phaser.Input.Keyboard.Key;
  private keySpace!: Phaser.Input.Keyboard.Key;
  private keyC!: Phaser.Input.Keyboard.Key;
  private keyM!: Phaser.Input.Keyboard.Key;
  private keyEsc!: Phaser.Input.Keyboard.Key;
  private interactables: Interactable[] = [];
  private marker?: Phaser.GameObjects.Sprite;
  private visibleTopCache = new WeakMap<Phaser.Textures.Frame, number>();
  private hint?: Phaser.GameObjects.Sprite;
  private hintFrame = -1;
  private hintState: 'hidden' | 'opening' | 'open' | 'closing' = 'hidden';
  // First-time prompt at the bottom middle, written out after the intro
  // reveal; movement stays locked until C is pressed once.
  private controlsHint?: HandText;
  private controlsHintSquiggle?: Phaser.GameObjects.Sprite;
  private controlsHintTyped = 0;
  private controlsHintTimer?: Phaser.Time.TimerEvent;
  private awaitingFirstControls = true;
  private promptSfx?: Phaser.Sound.BaseSound;
  private controlsOverlayBg?: Phaser.GameObjects.Rectangle;
  private controlsOverlayText?: HandText;
  private controlsOpen = false;
  private mapOverlayBg?: Phaser.GameObjects.Rectangle;
  private mapImage?: Phaser.GameObjects.Image;
  private mapDot?: Phaser.GameObjects.Arc;
  private mapOpen = false;
  // Touch only: the corner label that opens the map, and the line under it.
  private mapLabel?: HandText;
  private mapCloseText?: HandText;
  private choiceArrow?: Phaser.GameObjects.Sprite;
  private choiceHighlight?: Phaser.GameObjects.Sprite;
  private choiceHighlightTimer?: Phaser.Time.TimerEvent;
  private choiceColumnX = 0;
  private uiBoilTick = 0;
  private selectSfx?: Phaser.Sound.BaseSound;
  private choiceTexts: HandText[] = [];
  private choiceLabels: string[] = [];
  private selectedChoiceIndex = 0;
  private markerBaseY = 0;
  private modalWasOpen = false;
  private readonly meadowPlants: {
    sprite: Phaser.GameObjects.Sprite;
    base: number;
    stride: number;
  }[] = [];
  private meadowDetails?: Phaser.Tilemaps.TilemapLayer;
  private groundLayer?: Phaser.Tilemaps.TilemapLayer;
  private wallLayer?: Phaser.Tilemaps.TilemapLayer;
  private wall2Layer?: Phaser.Tilemaps.TilemapLayer;
  private wal3Layer?: Phaser.Tilemaps.TilemapLayer;
  private trees: Phaser.GameObjects.Image[] = [];
  private bushTiles: Array<{ image: Phaser.GameObjects.Image; baseX: number; layer: Phaser.Tilemaps.TilemapLayer }> = [];
  private mapWidthPx = 0;
  private mapHeightPx = 0;
  private wind = { amp: 0 };
  private uiCamera?: Phaser.Cameras.Scene2D.Camera;
  private gojocat?: Phaser.Types.Physics.Arcade.SpriteWithStaticBody;
  private pompompurin?: Phaser.Types.Physics.Arcade.SpriteWithStaticBody;
  private shoya?: Phaser.Types.Physics.Arcade.SpriteWithStaticBody;
  private claude?: Phaser.Types.Physics.Arcade.SpriteWithStaticBody;
  private golang?: Phaser.Types.Physics.Arcade.SpriteWithStaticBody;
  private red?: Phaser.Types.Physics.Arcade.SpriteWithStaticBody;
  private n?: Phaser.Types.Physics.Arcade.SpriteWithStaticBody;
  private trashcan?: Phaser.Types.Physics.Arcade.SpriteWithStaticBody;
  private noFace?: Phaser.Types.Physics.Arcade.SpriteWithStaticBody;
  // Which side the player was on the last time Golang's look/annoyed frame
  // was set on interact — reused when a "No" choice picks the matching
  // annoyed frame later in the same conversation.
  private golangLooksLeft = false;
  private props: Phaser.GameObjects.Sprite[] = [];
  private introComplete = false;

  constructor() {
    super({ key: 'World' });
  }

  create(): void {
    // White during intro (the world layers cover the viewport once the reveal
    // completes, so this stays white for the rest of the session — never seen).
    this.cameras.main.setBackgroundColor('#ffffff');

    this.meadowPlants.length = 0;
    const map = this.make.tilemap({ key: 'map' });
    const details = map.addTilesetImage('meadow-details', 'meadow-details');
    const grassdirt = map.addTilesetImage('grassdirt', 'tiles-grassdirt');
    const largeitem = map.addTilesetImage('largeitem', 'tiles-largeitem');
    const miditem = map.addTilesetImage('miditem', 'tiles-miditem');
    const smallitems = map.addTilesetImage('smallitems', 'tiles-smallitems');
    if (!details || !grassdirt || !largeitem || !miditem || !smallitems) {
      throw new Error('Failed to bind one or more tilesets to the tilemap.');
    }

    const allTilesets = [grassdirt, largeitem, miditem, smallitems];
    const ground = map.createLayer('ground', allTilesets, 0, 0);
    const meadowDetails = map.createLayer('meadow-details', details, 0, 0);
    const wall = map.createLayer('wall', allTilesets, 0, 0);
    const wall2 = map.createLayer('wall2', allTilesets, 0, 0);
    const wal3 = map.createLayer('wal3', allTilesets, 0, 0);
    if (!ground || !meadowDetails || !wall || !wall2 || !wal3) {
      throw new Error('Missing one or more expected tile layers in map.');
    }
    // Collision on wall/wall2/wal3 is handled by a trimmed static group built
    // below: trees use a bottom slice, bushes use their visible lower outline.
    // We deliberately skip setCollisionByExclusion
    // and don't register a collider against the layer itself, so the tops of
    // trees and bushes have no collision at all.

    this.groundLayer = ground;
    this.meadowDetails = meadowDetails;
    this.wallLayer = wall;
    this.wall2Layer = wall2;
    this.wal3Layer = wal3;
    this.mapWidthPx = map.widthInPixels;
    this.mapHeightPx = map.heightInPixels;

    const { spawn, interactables } = this.parseObjects(map);
    this.interactables = interactables;

    this.player = this.spawnPlayer(spawn.x, spawn.y);
    const wallColliders = this.buildTrimmedWallColliders(
      [wall, wall2, wal3],
      WALL_COLLISION_HEIGHT
    );
    this.physics.add.collider(this.player, wallColliders);
    this.createDepthSortedFoliage([wall, wall2, wal3]);

    this.gojocat = this.spawnGojocat();
    this.physics.add.collider(this.player, this.gojocat);
    this.interactables.push({
      id: GOJOCAT_ID,
      // Anchor the interact marker vertically at the gojocat frame center
      // (independent of the trimmed collision box) so the "↓" hovers over the
      // sprite's body, not down at his feet.
      centerX: this.gojocat.x,
      centerY: this.gojocat.y - TILE_SIZE / 2,
      radius: NPC_INTERACT_RADIUS,
    });

    this.pompompurin = this.spawnPompompurin();
    this.physics.add.collider(this.player, this.pompompurin);
    this.interactables.push({
      id: POMPOMPURIN_ID,
      centerX: this.pompompurin.x,
      centerY: this.pompompurin.y - TILE_SIZE / 2,
      radius: NPC_INTERACT_RADIUS,
    });

    this.shoya = this.spawnShoya();
    this.physics.add.collider(this.player, this.shoya);
    this.interactables.push({
      id: SHOYA_ID,
      centerX: this.shoya.x,
      centerY: this.shoya.y - TILE_SIZE / 2,
      radius: NPC_INTERACT_RADIUS,
    });

    this.claude = this.spawnClaude();
    this.physics.add.collider(this.player, this.claude);
    this.interactables.push({
      id: CLAUDE_ID,
      centerX: this.claude.x,
      centerY: this.claude.y - TILE_SIZE / 2,
      radius: NPC_INTERACT_RADIUS,
    });

    this.golang = this.spawnGolang();
    this.physics.add.collider(this.player, this.golang);
    this.interactables.push({
      id: GOLANG_ID,
      centerX: this.golang.x,
      centerY: this.golang.y - TILE_SIZE / 2,
      radius: NPC_INTERACT_RADIUS,
    });

    // Red is sheet cell 15 (zero-based frame 14), with no animation.
    this.red = this.spawnNpc(RED_TILE_X, RED_TILE_Y, 14, 14, 12, undefined, PLAYER_SPRITE_SCALE);
    this.n = this.spawnNpc(N_TILE_X, N_TILE_Y, 15, 16, 12, N_IDLE_KEY, PLAYER_SPRITE_SCALE);
    for (const [id, npc] of [['red', this.red], ['n', this.n]] as const) {
      this.physics.add.collider(this.player, npc);
      this.interactables.push({
        id,
        centerX: npc.x,
        centerY: npc.y - TILE_SIZE / 2,
        radius: NPC_INTERACT_RADIUS,
      });
    }

    this.trashcan = this.spawnNpc(TRASHCAN_TILE_X, TRASHCAN_TILE_Y, TRASHCAN_CLOSED_FRAME, 20, 14, undefined, PLAYER_SPRITE_SCALE);
    // Natural 64×128 size, with a base-only collision footprint.
    this.noFace = this.spawnNpc(NO_FACE_TILE_X, NO_FACE_TILE_Y, 0, 44, 22, undefined, 1, 0, 0, BIG_NPC_SHEET_KEY);
    // Visible feet end at row 117; anchor there rather than in the 10px padding.
    // The manually positioned collision base and Y-depth now match the artwork.
    this.noFace.setOrigin(0.5, 118 / 128);
    this.noFace.on('animationcomplete', () => this.noFace?.setFrame(0));
    for (const [id, npc, radius] of [
      ['trashcan', this.trashcan, NPC_INTERACT_RADIUS],
      ['no-face', this.noFace, 44],
    ] as const) {
      this.physics.add.collider(this.player, npc);
      this.interactables.push({ id, centerX: npc.x, centerY: npc.y - TILE_SIZE / 2, radius });
    }

    // Flowers/grass-detail have no physics body at all (collides:false), so
    // only the subset that does collide (hobby items) goes into the collider.
    const collidableProps: Phaser.Types.Physics.Arcade.SpriteWithStaticBody[] = [];
    this.props = this.buildPropPlacements(map)
      // Final read-the-tile-ID-and-confirm pass, including the fixed cross
      // entry (which skips placeKinds' own check since it isn't drawn from a
      // candidate pool) — reject anything whose ground tile doesn't match
      // its kind's expected terrain right before spawning it.
      .filter((placement) =>
        hasTerrain(
          map,
          placement.tileX,
          placement.tileY,
          isHobbyKind(placement.kind) ? PATH_TILE_INDEX : GRASS_TILE_INDEX
        )
      )
      .map((placement) => {
        // Explicit PropDef annotation: PROP_DEFS' `as const satisfies` typing
        // keeps each entry's narrow literal type (only the keys it actually
        // wrote), so indexing by the PropKind union errors on any optional
        // field not present on every entry. Widening to PropDef here (a
        // valid upcast) restores normal optional-field semantics.
        const def: PropDef = PROP_DEFS[placement.kind];
        const sprite = this.spawnProp(placement.tileX, placement.tileY, def);
        if (def.collides !== false) {
          collidableProps.push(sprite as Phaser.Types.Physics.Arcade.SpriteWithStaticBody);
        }
        if (isHobbyKind(placement.kind) && def.interactable !== false) {
          this.interactables.push({
            id: placement.kind,
            sprite,
            centerX: sprite.x,
            centerY: sprite.y - TILE_SIZE / 2,
            radius: def.interactRadius ?? NPC_INTERACT_RADIUS,
          });
        }
        return sprite;
      });
    this.physics.add.collider(this.player, collidableProps);

    this.cameras.main.setBounds(0, 0, this.mapWidthPx, this.mapHeightPx);
    this.physics.world.setBounds(0, 0, this.mapWidthPx, this.mapHeightPx);

    // Set final zoom BEFORE follow/centerOn — Phaser's scroll math for both
    // uses the current zoom, so applying zoom last would leave centerOn's
    // scroll wrong on frame 1 and cause a visible camera jump into place.
    this.createMarker();
    this.createHint();
    this.createControlsHint();
    this.createControlsOverlay();
    this.createMapOverlay();
    this.createChoiceUI();
    this.startUiBoil();
    this.setupUICamera();
    this.updateCameraZoom();

    this.cameras.main.startFollow(
      this.player,
      true,
      CAMERA_LERP,
      CAMERA_LERP,
      0,
      CAMERA_FOLLOW_OFFSET_Y
    );
    // Snap the camera onto the follow target immediately so the player's
    // screen position matches its final gameplay position from frame 1.
    // Without this, lerp eases scroll from (0,0) toward spawn over several
    // frames and the player visibly slides into place during the reveal.
    this.cameras.main.centerOn(
      this.player.x,
      this.player.y - CAMERA_FOLLOW_OFFSET_Y
    );

    this.setupInput();
    this.setupWind();
    this.setupChoiceEvents();
    this.setupNpcReactionEvents();
    this.selectSfx = this.sound.add(SELECT_SFX_KEY, { volume: SELECT_SFX_VOLUME });

    this.scale.on('resize', this.handleResize, this);
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.handleResize, this);
    });

    interactionState.modalOpen = false;
    interactionState.nearestInteractable = null;

    this.startIntroReveal();
  }

  private startIntroReveal(): void {
    // Everything is already at its final position/scale in the scene graph.
    // We only manipulate alpha — no repositioning, no rescaling.
    const worldTargets = [
      this.groundLayer,
      this.meadowDetails,
      this.wallLayer,
      this.wall2Layer,
      this.wal3Layer,
      ...this.trees,
      ...this.bushTiles.map(({ image }) => image),
      this.gojocat,
      this.pompompurin,
      this.shoya,
      this.claude,
      this.golang,
      this.red,
      this.n,
      this.trashcan,
      this.noFace,
      ...this.props,
    ].filter((t): t is NonNullable<typeof t> => t !== undefined);

    for (const target of worldTargets) target.setAlpha(0);
    this.player.setAlpha(0);

    // Phase 1: character-only reveal on white.
    this.tweens.add({
      targets: this.player,
      alpha: 1,
      duration: INTRO_CHAR_FADE_MS,
    });

    // Phase 2 (implicit hold) then Phase 3: world reveals around the character.
    this.time.delayedCall(INTRO_WORLD_START_MS, () => {
      this.tweens.add({
        targets: worldTargets,
        alpha: 1,
        duration: INTRO_WORLD_REVEAL_MS,
        onComplete: () => {
          this.introComplete = true;
          this.startControlsPrompt();
        },
      });
    });
  }

  update(): void {
    if (!this.player?.body) return;

    this.updateDepthSort();
    this.mapLabel?.setVisible(this.isFreeRoam());

    if (!this.introComplete) {
      // Freeze the world during the reveal. Player anim (idle-down) keeps
      // playing because it was started in spawnPlayer(); wind/tile positions
      // stay put because applyWindSway() never runs; input is ignored.
      (this.player.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
      return;
    }

    if (this.awaitingFirstControls) {
      // Locked in place until the player presses C for the first time.
      (this.player.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
      this.player.anims.play(`idle-${this.facing}`, true);
      if (Phaser.Input.Keyboard.JustDown(this.keyC)) {
        this.dismissControlsPrompt();
        this.openControls();
      }
      return;
    }

    if (this.controlsOpen) {
      (this.player.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
      this.player.anims.play(`idle-${this.facing}`, true);
      this.setMarkerTarget(null);
      this.setHintVisible(false);
      if (
        Phaser.Input.Keyboard.JustDown(this.keyC) ||
        Phaser.Input.Keyboard.JustDown(this.keyEsc)
      ) {
        this.closeControls();
      }
      return;
    }

    if (this.mapOpen) {
      (this.player.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
      this.player.anims.play(`idle-${this.facing}`, true);
      this.setMarkerTarget(null);
      this.setHintVisible(false);
      if (
        Phaser.Input.Keyboard.JustDown(this.keyM) ||
        Phaser.Input.Keyboard.JustDown(this.keyEsc)
      ) {
        this.closeMap();
      }
      return;
    }

    if (interactionState.modalOpen) {
      this.modalWasOpen = true;
      (this.player.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
      this.player.anims.play(`idle-${this.facing}`, true);
      this.setMarkerTarget(null);
      this.setHintVisible(false);
      if (interactionState.choicesOpen) {
        this.handleChoiceInput();
      }
      return;
    }

    if (Phaser.Input.Keyboard.JustDown(this.keyC)) {
      this.openControls();
      return;
    }

    if (Phaser.Input.Keyboard.JustDown(this.keyM)) {
      this.openMap();
      return;
    }

    this.handleMovement();
    this.applyWindSway();
    const nearest = this.findNearestInteractable();
    this.syncNearest(nearest);

    if (this.modalWasOpen) {
      // The keypress that closed the dialogue also flipped Phaser's just-down
      // flag on E/Space. Consume them this frame so we don't immediately
      // re-trigger interact on the same press.
      this.modalWasOpen = false;
      Phaser.Input.Keyboard.JustDown(this.keyE);
      Phaser.Input.Keyboard.JustDown(this.keySpace);
      return;
    }

    this.handleInteractKeys(nearest);
  }

  // Walking around with nothing open: the only time the map label shows.
  private isFreeRoam(): boolean {
    return (
      this.introComplete &&
      !this.awaitingFirstControls &&
      !this.controlsOpen &&
      !this.mapOpen &&
      !interactionState.modalOpen
    );
  }

  private updateDepthSort(): void {
    // Y-sort: whoever is lower on screen (larger y) renders in front, so the
    // player, NPCs, and props occlude each other correctly as they cross paths.
    this.player.setDepth(this.player.y);
    for (const { image } of this.bushTiles) image.setDepth(image.y);
    this.gojocat?.setDepth(this.gojocat.y);
    this.pompompurin?.setDepth(this.pompompurin.y);
    this.shoya?.setDepth(this.shoya.y);
    this.claude?.setDepth(this.claude.y);
    this.golang?.setDepth(this.golang.y);
    this.red?.setDepth(this.red.y);
    this.n?.setDepth(this.n.y);
    this.trashcan?.setDepth(this.trashcan.y);
    this.noFace?.setDepth(this.noFace.y);
    for (const prop of this.props) prop.setDepth(prop.y);
  }

  private setupInput(): void {
    const kb = this.input.keyboard;
    if (!kb) throw new Error('Keyboard input unavailable.');
    this.cursors = kb.createCursorKeys();
    this.wasd = {
      up: kb.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      down: kb.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      left: kb.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      right: kb.addKey(Phaser.Input.Keyboard.KeyCodes.D),
    };
    this.keyE = kb.addKey(Phaser.Input.Keyboard.KeyCodes.E);
    this.keySpace = kb.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    this.keyC = kb.addKey(Phaser.Input.Keyboard.KeyCodes.C);
    this.keyM = kb.addKey(Phaser.Input.Keyboard.KeyCodes.M);
    this.keyEsc = kb.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);

    this.input.on('pointerdown', this.handlePointerDown, this);
    this.input.on('pointerup', this.handlePointerUp, this);
    this.input.on('pointerupoutside', this.handlePointerUpOutside, this);
  }

  // One entry point for every touch: the first matching branch wins, and only
  // a touch that falls through to the end starts steering the character.
  private handlePointerDown(pointer: Phaser.Input.Pointer): void {
    if (!pointer.wasTouch) return;
    this.movePointer = null;
    if (!this.introComplete) return;

    if (this.awaitingFirstControls) {
      // An early tap finishes writing the line; the next one dismisses it,
      // so an impatient thumb never throws away the only instruction.
      if (this.controlsHintTyped < this.controlsPromptText.length) {
        this.finishControlsPrompt();
      } else {
        this.dismissControlsPrompt();
      }
      return;
    }
    if (this.controlsOpen) {
      this.closeControls();
      return;
    }
    if (this.mapOpen) {
      this.closeMap();
      return;
    }
    if (interactionState.modalOpen) {
      if (interactionState.choicesOpen) this.pressChoice(pointer.x, pointer.y);
      return;
    }

    if (this.isTouchOnMapLabel(pointer)) {
      this.openMap();
      return;
    }

    const nearest = this.findNearestInteractable();
    if (nearest && this.isTouchOnInteractable(pointer, nearest)) {
      this.interactWith(nearest);
      return;
    }

    this.movePointer = pointer;
  }

  private handlePointerUp(pointer: Phaser.Input.Pointer): void {
    if (pointer === this.movePointer) this.movePointer = null;
    if (pointer.wasTouch) this.releaseChoice(pointer.x, pointer.y);
  }

  private handlePointerUpOutside(pointer: Phaser.Input.Pointer): void {
    if (pointer === this.movePointer) this.movePointer = null;
    this.pressedChoiceIndex = null;
  }

  // Direction of the steering finger relative to the character's position on
  // screen. The camera follows with an offset and clamps at the map edges, so
  // the character is often not at the screen centre.
  private touchDirection(): Direction | null {
    const pointer = this.movePointer;
    if (!pointer || !pointer.isDown) {
      this.touchHeading = null;
      return null;
    }
    const cam = this.cameras.main;
    const originX = (this.player.x - cam.worldView.x) * cam.zoom;
    const originY = (this.player.y - PLAYER_BODY_HEIGHT / 2 - cam.worldView.y) * cam.zoom;
    this.touchHeading = steadyDirection(
      this.touchHeading,
      pointer.x,
      pointer.y,
      originX,
      originY,
      TOUCH_DEAD_ZONE_PX,
      TOUCH_HYSTERESIS_PX
    );
    return this.touchHeading;
  }

  private parseObjects(map: Phaser.Tilemaps.Tilemap): {
    spawn: { x: number; y: number };
    interactables: Interactable[];
  } {
    // Center-of-map fallback used when the map has no "objects" layer yet
    // — the interaction system stays wired, there just aren't any targets.
    const centerSpawn = {
      x: map.widthInPixels / 2,
      y: map.heightInPixels / 2,
    };
    const objectLayer = map.getObjectLayer('objects');
    if (!objectLayer) {
      return { spawn: centerSpawn, interactables: [...FALLBACK_INTERACTABLES] };
    }

    let spawn = centerSpawn;
    const interactables: Interactable[] = [];

    for (const obj of objectLayer.objects) {
      const cx = (obj.x ?? 0) + (obj.width ?? 0) / 2;
      const cy = (obj.y ?? 0) + (obj.height ?? 0) / 2;

      if (obj.type === 'spawn') {
        spawn = { x: cx, y: (obj.y ?? 0) + (obj.height ?? 0) };
        continue;
      }
      if (obj.type === 'interactable') {
        const idProp = (obj.properties as Array<{ name: string; value: unknown }> | undefined)?.find(
          (p) => p.name === 'id'
        );
        const id = typeof idProp?.value === 'string' ? idProp.value : obj.name;
        if (!id) continue;
        interactables.push({ id, centerX: cx, centerY: cy });
      }
    }

    return { spawn, interactables };
  }

  private spawnPlayer(x: number, y: number): Phaser.Physics.Arcade.Sprite {
    // Sprite origin (0.5, 1) → bottom-center of the visual sits at (x, y) (the "feet").
    // Body dimensions are in world units (unaffected by sprite scale); the offset
    // is texture-local, so we center horizontally and anchor the body at the feet
    // inside the 32×32 frame. Body is narrower than the frame and only ~60% of
    // its height (feet through mid-torso), so the head slips behind foliage.
    const sprite = this.physics.add
      .sprite(x, y, 'player', 0)
      .setOrigin(0.5, 1)
      .setScale(PLAYER_SPRITE_SCALE);
    const body = sprite.body as Phaser.Physics.Arcade.Body;
    body.setSize(PLAYER_BODY_WIDTH, PLAYER_BODY_HEIGHT, false);
    body.setOffset(
      (PLAYER_SIZE - PLAYER_BODY_WIDTH) / 2,
      PLAYER_SIZE - PLAYER_BODY_HEIGHT
    );
    body.setCollideWorldBounds(true);
    sprite.anims.play(`idle-${this.facing}`);
    return sprite;
  }

  private createDepthSortedFoliage(layers: Phaser.Tilemaps.TilemapLayer[]): void {
    this.trees = [];
    this.bushTiles = [];
    for (const layer of layers) {
      layer.forEachTile((tile) => {
        if (tile.index <= 0) return;
        if (tile.tileset?.name === 'largeitem') {
          // One animated crown per 2×2 tree. Keep the original collision tiles.
          if (tile.index === tile.tileset.firstgid) {
            const tree = this.add.image(tile.pixelX, tile.pixelY, 'approved-tree', 0)
              .setOrigin(0, 0)
              .setDepth(tile.pixelY + 56);
            this.trees.push(tree);
          }
          tile.alpha = 0;
          return;
        }
        if (tile.tileset?.name !== 'miditem') return;
        const frame = tile.index - tile.tileset.firstgid;
        if (frame !== 0 && frame !== 1) return;
        // The 64px bush's visible base is at y=45, matching the bottom of
        // BUSH_BASE_BANDS. Both halves share that feet anchor and depth.
        const baseOffset = frame === 0 ? 45 : 13;
        const image = this.add.image(tile.pixelX, tile.pixelY + baseOffset, BUSH_SHEET_KEY, frame)
          .setOrigin(0, baseOffset / TILE_SIZE)
          .setDepth(tile.pixelY + baseOffset);
        this.bushTiles.push({ image, baseX: tile.pixelX, layer });
        // Retain tile data for collision/placement, but draw it only once.
        tile.alpha = 0;
      });
    }
  }

  private buildTrimmedWallColliders(
    layers: Phaser.Tilemaps.TilemapLayer[],
    bodyHeight: number
  ): Phaser.Physics.Arcade.StaticGroup {
    // Use tile world coords, independent of the decorative wind sway.
    const group = this.physics.add.staticGroup();
    for (const layer of layers) {
      layer.forEachTile((tile) => {
        if (tile.index <= 0) return;
        if (tile.tileset?.name === 'miditem') {
          const frame = tile.index - tile.tileset.firstgid;
          // The upper bush tile is all padding/canopy, with no solid base.
          if (frame === 0) return;
          if (frame === 1) {
            for (const band of BUSH_BASE_BANDS) {
              const rect = this.add.rectangle(tile.pixelX, tile.pixelY, TILE_SIZE, TILE_SIZE)
                .setOrigin(0, 0).setVisible(false);
              this.physics.add.existing(rect, true);
              group.add(rect);
              const body = rect.body as Phaser.Physics.Arcade.StaticBody;
              body.setSize(band.width, band.height, false);
              body.setOffset(band.x, band.y);
            }
            return;
          }
        }
        const cx = tile.pixelX + TILE_SIZE / 2;
        const cy = tile.pixelY + TILE_SIZE - bodyHeight / 2;
        const rect = this.add.rectangle(cx, cy, TILE_SIZE, bodyHeight);
        rect.setVisible(false);
        this.physics.add.existing(rect, true);
        group.add(rect);
      });
    }
    return group;
  }

  private spawnNpc(
    tileX: number,
    tileY: number,
    frame: number,
    bodyWidth: number,
    bodyHeight: number,
    idleKey: string | undefined,
    scale: number = 1,
    offsetY: number = 0,
    offsetX: number = 0,
    textureKey: string = NPC_SHEET_KEY
  ): Phaser.Types.Physics.Arcade.SpriteWithStaticBody {
    // Origin (0.5, 1) matches the player convention: (x, y) is the feet, so the
    // sprite sits flush on the tile row it's placed on — feet land on the
    // bottom edge of (tileX, tileY). offsetX/offsetY nudge the feet position
    // in pixels for fine visual placement without changing the occupied tile.
    const feetX = tileX * TILE_SIZE + TILE_SIZE / 2 + offsetX;
    const feetY = (tileY + 1) * TILE_SIZE + offsetY;

    const sprite = this.physics.add
      .staticSprite(feetX, feetY, textureKey, frame)
      .setOrigin(0.5, 1)
      .setScale(scale);

    // StaticBody note: `updateFromGameObject()` overwrites width/height back to
    // the sprite's full displayWidth/displayHeight, undoing setSize. So we size
    // the body, then manually place its top-left based on the feet anchor, and
    // call `updateCenter()` (which just rebuilds the center from position + half
    // dimensions). This gives a slim collision box the player can push against
    // without walking through. bodyWidth/bodyHeight are unscaled (32px-frame)
    // measurements, so they're scaled here to match the visually resized sprite.
    const scaledWidth = bodyWidth * scale;
    const scaledHeight = bodyHeight * scale;
    sprite.body.setSize(scaledWidth, scaledHeight);
    sprite.body.position.set(feetX - scaledWidth / 2, feetY - scaledHeight);
    sprite.body.updateCenter();

    // Static NPCs keep their initial frame; others play their idle in place.
    if (idleKey) sprite.anims.play(idleKey);

    return sprite;
  }

  private spawnGojocat(): Phaser.Types.Physics.Arcade.SpriteWithStaticBody {
    return this.spawnNpc(
      GOJOCAT_TILE_X,
      GOJOCAT_TILE_Y,
      GOJOCAT_FRAME,
      GOJOCAT_BODY_WIDTH,
      GOJOCAT_BODY_HEIGHT,
      GOJOCAT_IDLE_KEY
    );
  }

  private spawnPompompurin(): Phaser.Types.Physics.Arcade.SpriteWithStaticBody {
    return this.spawnNpc(
      POMPOMPURIN_TILE_X,
      POMPOMPURIN_TILE_Y,
      POMPOMPURIN_FRAME,
      POMPOMPURIN_BODY_WIDTH,
      POMPOMPURIN_BODY_HEIGHT,
      POMPOMPURIN_IDLE_KEY
    );
  }

  private spawnShoya(): Phaser.Types.Physics.Arcade.SpriteWithStaticBody {
    // Scaled to match the player's own sprite scale (both are 32×32 source
    // frames, so the same factor makes them read as the same size on screen).
    return this.spawnNpc(
      SHOYA_TILE_X,
      SHOYA_TILE_Y,
      SHOYA_FRAME,
      SHOYA_BODY_WIDTH,
      SHOYA_BODY_HEIGHT,
      SHOYA_IDLE_KEY,
      PLAYER_SPRITE_SCALE
    );
  }

  private spawnClaude(): Phaser.Types.Physics.Arcade.SpriteWithStaticBody {
    // Scaled to match the player's own sprite scale (both are 32×32 source
    // frames, so the same factor makes them read as the same size on screen).
    // Nudged up 22px and right 8px from the tile's natural feet position for
    // visual placement within the plaza.
    return this.spawnNpc(
      CLAUDE_TILE_X,
      CLAUDE_TILE_Y,
      CLAUDE_FRAME,
      CLAUDE_BODY_WIDTH,
      CLAUDE_BODY_HEIGHT,
      CLAUDE_IDLE_KEY,
      PLAYER_SPRITE_SCALE,
      -22,
      8
    );
  }

  private spawnGolang(): Phaser.Types.Physics.Arcade.SpriteWithStaticBody {
    // Scaled to match the player's own sprite scale, same as Shoya/Claude
    // (Golang is a near-full-frame character, not a small blob).
    return this.spawnNpc(
      GOLANG_TILE_X,
      GOLANG_TILE_Y,
      GOLANG_FRAME_IDLE,
      GOLANG_BODY_WIDTH,
      GOLANG_BODY_HEIGHT,
      GOLANG_IDLE_KEY,
      PLAYER_SPRITE_SCALE
    );
  }

  private spawnProp(tileX: number, tileY: number, def: PropDef): Phaser.GameObjects.Sprite {
    const scale = def.scale ?? 1;
    const feetX = tileX * TILE_SIZE + TILE_SIZE / 2 + (def.offsetX ?? 0);
    const feetY = (tileY + 1) * TILE_SIZE + (def.offsetY ?? 0);

    if (def.collides === false) {
      // Each pose occupies a complete grid of plant variants in its sheet.
      const grass = def.frame === FLOWER_DEFS.grassDetail.frame;
      const variants = [[0, 2, 3, 5], [1, 4, 6, 7], [11, 15], [10, 13], [8, 9, 12, 14]];
      const choices = grass ? [8, 9, 10, 11, 18, 19] : variants[def.frame];
      const base = choices[(tileX * 17 + tileY * 31) % choices.length];
      const sprite = this.add.sprite(feetX, feetY, grass ? 'plants' : 'garden', base)
        .setOrigin(0.5, 1)
        .setScale(scale);
      this.meadowPlants.push({ sprite, base, stride: grass ? 20 : 16 });
      return sprite;
    }

    // Collision box is sized and positioned directly from the prop's trimmed
    // pixel bbox (rather than a hand-tuned "base only" box) so small static
    // props collide exactly on their visible silhouette and nothing more.
    // With origin (0.5, 1), the frame's top-left in world space is
    // (feetX - 16*scale, feetY - 32*scale) — bbox offsets are in the
    // original 32px frame's local coordinates, so they're scaled the same
    // way before being added to that corner.
    const sprite = this.physics.add
      .staticSprite(feetX, feetY, PROP_SHEET_KEY, def.frame)
      .setOrigin(0.5, 1)
      .setScale(scale);

    const { top, bottom, left, right } = def.bbox;
    const frameTopLeftX = feetX - (TILE_SIZE / 2) * scale;
    const frameTopLeftY = feetY - TILE_SIZE * scale;
    sprite.body.setSize((right - left + 1) * scale, (bottom - top + 1) * scale);
    sprite.body.position.set(frameTopLeftX + left * scale, frameTopLeftY + top * scale);
    sprite.body.updateCenter();

    if (def.animKey) sprite.anims.play(def.animKey);

    return sprite;
  }

  private buildPropPlacements(
    map: Phaser.Tilemaps.Tilemap
  ): Array<{ kind: PropKind; tileX: number; tileY: number }> {
    const rng = createSeededRng(PROP_PLACEMENT_SEED);

    // Fixed positions (NPCs + the cross + boba) are registered as occupied
    // before any algorithmic placement runs, so nothing spawns within
    // MIN_PROP_SPACING_TILES of them.
    const occupied: TilePos[] = [
      { col: GOJOCAT_TILE_X, row: GOJOCAT_TILE_Y },
      { col: POMPOMPURIN_TILE_X, row: POMPOMPURIN_TILE_Y },
      { col: SHOYA_TILE_X, row: SHOYA_TILE_Y },
      { col: CLAUDE_TILE_X, row: CLAUDE_TILE_Y },
      { col: GOLANG_TILE_X, row: GOLANG_TILE_Y },
      { col: RED_TILE_X, row: RED_TILE_Y },
      { col: N_TILE_X, row: N_TILE_Y },
      { col: TRASHCAN_TILE_X, row: TRASHCAN_TILE_Y },
      { col: NO_FACE_TILE_X, row: NO_FACE_TILE_Y },
      { col: CROSS_TILE_X, row: CROSS_TILE_Y },
      { col: BOBA_TILE_X, row: BOBA_TILE_Y },
    ];

    // Hobby items draw only from the diamond's dirt-path tiles; flowers draw
    // from grass clear of road edges. The two pools never overlap (a tile
    // is either grass or path, never both), so they can't collide with each
    // other, but both still respect `occupied` (NPCs, the cross, and prior
    // placements) via MIN_PROP_SPACING_TILES.
    const dirtCandidates = collectDiamondDirtCandidates(map);
    const hobbyPlacements = placeKinds(
      map,
      PATH_TILE_INDEX,
      HOBBY_SCATTER_KINDS,
      dirtCandidates,
      occupied,
      rng
    );

    const grassCandidates = collectWholeMapGrassCandidates(map);
    const flowerPlacements = placeKinds(
      map,
      GRASS_TILE_INDEX,
      FLOWER_SCATTER_KINDS,
      grassCandidates,
      occupied,
      rng
    );

    return [
      { kind: 'cross', tileX: CROSS_TILE_X, tileY: CROSS_TILE_Y },
      { kind: 'boba', tileX: BOBA_TILE_X, tileY: BOBA_TILE_Y },
      ...hobbyPlacements,
      ...flowerPlacements,
    ];
  }

  private createMarker(): void {
    // Josh's hand-drawn down arrow, boiling like the text. ~11 world px wide.
    const marker = this.add
      .sprite(0, 0, MARKER_DOWN.key, 0)
      .setOrigin(0.5, 0.5)
      .setScale(11 / MARKER_DOWN.frameWidth)
      .setVisible(false);
    // World sprites sort by feet Y; keep the indicator above all of them.
    marker.setDepth(this.mapHeightPx + TILE_SIZE);
    this.marker = marker;
  }

  // One shared 8fps tick for every hand-drawn UI piece in the world.
  private startUiBoil(): void {
    this.time.addEvent({
      delay: UI_FRAME_MS,
      loop: true,
      callback: () => {
        this.uiBoilTick += 1;
        const t = this.uiBoilTick;
        this.marker?.setFrame(t % MARKER_DOWN.frames);
        this.choiceArrow?.setFrame((t + 2) % ARROW_RIGHT.frames);
        this.stepHintEye();
        if (
          this.controlsHintSquiggle &&
          this.controlsHintTyped >= this.controlsPromptText.length
        ) {
          this.controlsHintSquiggle.setFrame(SQUIGGLE.growth + (t % SQUIGGLE.complete));
        }
      },
    });
  }

  private createHint(): void {
    // The "look" prompt: Josh's eye with an E in it, ~64px wide. It opens when
    // something is in reach, then keeps blinking between the open frames.
    const eye = this.add
      .sprite(this.scale.width / 2, this.scale.height - 24, EYE.key, 0)
      .setOrigin(0.5, 0.5)
      .setScale(64 / EYE.frameWidth)
      .setDepth(20);
    eye.setVisible(false);
    this.hint = eye;
  }

  private stepHintEye(): void {
    if (!this.hint) return;
    switch (this.hintState) {
      case 'opening':
        if (this.hintFrame < EYE.opening - 1) {
          this.hintFrame += 1;
        } else {
          this.hintState = 'open';
          this.hintFrame = EYE.opening;
        }
        break;
      case 'open': {
        const open = EYE.frames - EYE.opening;
        this.hintFrame = EYE.opening + ((this.hintFrame - EYE.opening + 1) % open);
        break;
      }
      case 'closing':
        if (this.hintFrame > 0) {
          this.hintFrame -= 1;
        } else {
          this.hintState = 'hidden';
          this.hintFrame = -1;
          this.hint.setVisible(false);
          return;
        }
        break;
      default:
        return;
    }
    this.hint.setFrame(this.hintFrame);
  }

  private setupUICamera(): void {
    // A second camera at zoom 1 with no scroll renders fixed UI (the hint)
    // at native viewport coords, regardless of the main camera's zoom/follow.
    this.uiCamera = this.cameras.add(0, 0, this.scale.width, this.scale.height);
    this.uiCamera.setZoom(1);
    this.uiCamera.setScroll(0, 0);

    if (this.hint) this.cameras.main.ignore(this.hint);
    if (this.controlsHint) this.cameras.main.ignore(this.controlsHint);
    if (this.controlsHintSquiggle) this.cameras.main.ignore(this.controlsHintSquiggle);
    if (this.controlsOverlayBg) this.cameras.main.ignore(this.controlsOverlayBg);
    if (this.controlsOverlayText) this.cameras.main.ignore(this.controlsOverlayText);
    if (this.mapOverlayBg) this.cameras.main.ignore(this.mapOverlayBg);
    if (this.mapImage) this.cameras.main.ignore(this.mapImage);
    if (this.mapDot) this.cameras.main.ignore(this.mapDot);
    if (this.mapLabel) this.cameras.main.ignore(this.mapLabel);
    if (this.mapCloseText) this.cameras.main.ignore(this.mapCloseText);
    if (this.choiceArrow) this.cameras.main.ignore(this.choiceArrow);
    if (this.choiceHighlight) this.cameras.main.ignore(this.choiceHighlight);

    const worldObjects: Phaser.GameObjects.GameObject[] = [];
    if (this.groundLayer) worldObjects.push(this.groundLayer);
    if (this.meadowDetails) worldObjects.push(this.meadowDetails);
    if (this.wallLayer) worldObjects.push(this.wallLayer);
    if (this.wall2Layer) worldObjects.push(this.wall2Layer);
    if (this.wal3Layer) worldObjects.push(this.wal3Layer);
    worldObjects.push(...this.trees);
    worldObjects.push(...this.bushTiles.map(({ image }) => image));
    if (this.player) worldObjects.push(this.player);
    if (this.gojocat) worldObjects.push(this.gojocat);
    if (this.pompompurin) worldObjects.push(this.pompompurin);
    if (this.shoya) worldObjects.push(this.shoya);
    if (this.claude) worldObjects.push(this.claude);
    if (this.golang) worldObjects.push(this.golang);
    if (this.red) worldObjects.push(this.red);
    if (this.n) worldObjects.push(this.n);
    if (this.trashcan) worldObjects.push(this.trashcan);
    if (this.noFace) worldObjects.push(this.noFace);
    worldObjects.push(...this.props);
    if (this.marker) worldObjects.push(this.marker);
    this.uiCamera.ignore(worldObjects);
  }

  private updateCameraZoom(): void {
    // Pick the smallest zoom that still keeps the camera within world bounds
    // on both axes, floored to an integer so tile samples land on whole pixels
    // (fractional zoom is the other classic cause of visible tile-edge seams).
    const minZoomX = this.scale.width / this.mapWidthPx;
    const minZoomY = this.scale.height / this.mapHeightPx;
    const zoom = Math.floor(Math.max(MIN_CAMERA_ZOOM, minZoomX, minZoomY));
    this.cameras.main.setZoom(zoom);
  }

  private handleResize(): void {
    this.updateCameraZoom();
    if (this.uiCamera) {
      this.uiCamera.setSize(this.scale.width, this.scale.height);
    }
    if (this.hint) {
      this.hint.setPosition(this.scale.width / 2, this.scale.height - 24);
    }
    this.positionControlsPrompt();
    if (this.controlsOverlayBg) {
      this.controlsOverlayBg.setSize(this.scale.width, this.scale.height);
    }
    if (this.controlsOverlayText) {
      this.controlsOverlayText.setPosition(this.scale.width / 2, this.scale.height / 2);
    }
    if (this.mapOverlayBg) {
      this.mapOverlayBg.setSize(this.scale.width, this.scale.height);
    }
    if (this.mapImage) {
      this.mapImage.setPosition(this.scale.width / 2, this.scale.height / 2);
      this.updateMapImageScale();
      this.updateMapDot();
    }
    if (this.choiceLabels.length > 0) {
      // Simplest correct fix: rebuild at the freshly computed layout rather
      // than patching each text's position by hand.
      this.showChoiceOptions(this.choiceLabels, true);
    }
  }

  private handleMovement(): void {
    const body = this.player.body as Phaser.Physics.Arcade.Body;
    const touch = this.touchDirection();
    const left = this.cursors.left?.isDown || this.wasd.left.isDown || touch === 'left';
    const right = this.cursors.right?.isDown || this.wasd.right.isDown || touch === 'right';
    const up = this.cursors.up?.isDown || this.wasd.up.isDown || touch === 'up';
    const down = this.cursors.down?.isDown || this.wasd.down.isDown || touch === 'down';

    let vx = 0;
    let vy = 0;
    if (left) vx -= PLAYER_SPEED;
    if (right) vx += PLAYER_SPEED;
    if (up) vy -= PLAYER_SPEED;
    if (down) vy += PLAYER_SPEED;

    if (vx !== 0 && vy !== 0) {
      const inv = 1 / Math.sqrt(2);
      vx *= inv;
      vy *= inv;
    }

    body.setVelocity(vx, vy);
    this.updatePlayerAnimation(vx, vy);
  }

  private updatePlayerAnimation(vx: number, vy: number): void {
    if (vx === 0 && vy === 0) {
      this.player.anims.play(`idle-${this.facing}`, true);
      return;
    }
    // Horizontal wins ties on diagonals — feels more natural for 4-dir sprites.
    if (Math.abs(vx) >= Math.abs(vy)) {
      this.facing = vx > 0 ? 'right' : 'left';
    } else {
      this.facing = vy > 0 ? 'down' : 'up';
    }
    this.player.anims.play(`walk-${this.facing}`, true);
  }

  private findNearestInteractable(): Interactable | null {
    // Proximity is measured from the collision body's center (one tile above feet),
    // so "near a sign" means standing next to it on the tile grid — not based on the
    // top of the 32-px-tall sprite. Each item is checked against its own radius (a
    // simple omnidirectional distance check — no facing/direction involved) so an
    // item like gojocat can define a wider radius to stay reachable from every side.
    const px = this.player.x;
    const py = this.player.y - PLAYER_BODY_HEIGHT / 2;
    let best: Interactable | null = null;
    let bestDist = Infinity;
    for (const item of this.interactables) {
      const dx = item.centerX - px;
      const dy = item.centerY - py;
      const dist = dx * dx + dy * dy;
      const radius = item.radius ?? INTERACT_RADIUS;
      if (dist < radius * radius && dist < bestDist) {
        bestDist = dist;
        best = item;
      }
    }
    return best;
  }

  private syncNearest(nearest: Interactable | null): void {
    const previous = interactionState.nearestInteractable;
    const currentId = nearest?.id ?? null;

    if (previous !== currentId) {
      interactionState.nearestInteractable = currentId;
      window.dispatchEvent(
        new CustomEvent<NearestChangedDetail>(EVT_NEAREST_CHANGED, {
          detail: { id: currentId },
        })
      );
    }

    this.setMarkerTarget(nearest);
    // The eye has an E drawn in it, so touch devices get a written line instead.
    this.setHintVisible(nearest !== null && !this.isTouch);
    if (this.isTouch) this.syncTalkPrompt(nearest !== null);
  }

  private getVisibleTop(sprite: Phaser.GameObjects.Sprite): number {
    const frame = sprite.frame;
    let top = this.visibleTopCache.get(frame);
    if (top === undefined) {
      const canvas = document.createElement('canvas');
      canvas.width = frame.cutWidth;
      canvas.height = frame.cutHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Unable to inspect sprite alpha.');
      context.drawImage(
        frame.source.image as CanvasImageSource,
        frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight,
        0, 0, frame.cutWidth, frame.cutHeight
      );
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      top = 0;
      scan: for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
          if (pixels[(y * canvas.width + x) * 4 + 3] > 0) {
            top = y;
            break scan;
          }
        }
      }
      this.visibleTopCache.set(frame, top);
    }
    return sprite.y + (top - sprite.displayOriginY) * sprite.scaleY;
  }

  private spriteFor(item: Interactable): Phaser.GameObjects.Sprite | undefined {
    const npcs: Record<string, Phaser.GameObjects.Sprite | undefined> = {
      gojocat: this.gojocat,
      pompompurin: this.pompompurin,
      shoya: this.shoya,
      claude: this.claude,
      golang: this.golang,
      red: this.red,
      n: this.n,
      trashcan: this.trashcan,
      'no-face': this.noFace,
    };
    return item.sprite ?? npcs[item.id];
  }

  private setMarkerTarget(nearest: Interactable | null): void {
    if (!this.marker) return;
    if (!nearest) {
      this.marker.setVisible(false);
      return;
    }
    const npc = this.spriteFor(nearest);
    // Anchor to the current frame's visible pixels in scaled world space.
    // 10px clearance leaves room for the triangle's height and 2px bob.
    this.markerBaseY = npc ? this.getVisibleTop(npc) - 10 : nearest.centerY - 14;
    this.marker.setVisible(true);
    this.marker.x = npc ? npc.getTopCenter().x : nearest.centerX;
    this.marker.y = this.markerBaseY + Math.sin(this.time.now / 180) * 2;
  }

  // Opens the eye when something comes into reach and plays the opening
  // frames backwards to close it when you walk away (or open a dialogue).
  private setHintVisible(visible: boolean): void {
    if (!this.hint) return;
    if (visible) {
      if (this.hintState === 'hidden') {
        this.hintState = 'opening';
        this.hintFrame = 0;
        this.hint.setFrame(0).setVisible(true);
      } else if (this.hintState === 'closing') {
        this.hintState = 'opening'; // re-open from wherever it got to
      }
    } else if (this.hintState === 'opening' || this.hintState === 'open') {
      this.hintState = 'closing';
      // From the open loop, step back onto the last half-open frame.
      this.hintFrame = Math.min(this.hintFrame, EYE.opening - 1);
      this.hint.setFrame(this.hintFrame);
    }
  }

  private handleInteractKeys(nearest: Interactable | null): void {
    if (!nearest) return;
    const pressedE = Phaser.Input.Keyboard.JustDown(this.keyE);
    const pressedSpace = Phaser.Input.Keyboard.JustDown(this.keySpace);
    if (!pressedE && !pressedSpace) return;
    this.interactWith(nearest);
  }

  // True when a touch lands on the interactable's sprite (or its tile, for
  // ones with no sprite), with a little padding so small props are tappable.
  private isTouchOnInteractable(pointer: Phaser.Input.Pointer, item: Interactable): boolean {
    const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const sprite = this.spriteFor(item);
    const rect = sprite
      ? sprite.getBounds()
      : {
          x: item.centerX - TILE_SIZE / 2,
          y: item.centerY - TILE_SIZE / 2,
          width: TILE_SIZE,
          height: TILE_SIZE,
        };
    return isWithinPaddedRect(world.x, world.y, rect, TOUCH_TARGET_PADDING_PX);
  }

  private isTouchOnMapLabel(pointer: Phaser.Input.Pointer): boolean {
    const label = this.mapLabel;
    if (!label || !label.visible) return false;
    return isWithinPaddedRect(
      pointer.x,
      pointer.y,
      { x: label.x, y: label.y, width: label.width, height: label.height },
      MAP_LABEL_TAP_PADDING_PX
    );
  }

  // Shared by the keyboard (E/Space) and a tap on the thing itself.
  private interactWith(nearest: Interactable): void {
    this.dismissTalkPrompt();
    this.faceInteractable(nearest);
    if (nearest.id === 'no-face') {
      // Repeated input must not restart an in-progress reaction.
      if (this.noFace && !this.noFace.anims.isPlaying) {
        this.noFace.anims.play(NO_FACE_REACT_KEY);
      }
      return;
    }
    if (nearest.id === GOLANG_ID) this.updateGolangLookFrame();

    window.dispatchEvent(
      new CustomEvent<InteractDetail>(EVT_INTERACT, {
        detail: { id: nearest.id },
      })
    );
  }

  // Sets Golang's look-left/look-right frame based on which side the player
  // approached from, and remembers the side so a later "No" pick (see
  // setupNpcReactionEvents) shows the matching annoyed frame.
  private updateGolangLookFrame(): void {
    if (!this.golang) return;
    this.golangLooksLeft = this.player.x < this.golang.x;
    this.golang.anims.stop();
    this.golang.setFrame(
      this.golangLooksLeft ? GOLANG_FRAME_LOOK_LEFT : GOLANG_FRAME_LOOK_RIGHT
    );
  }

  private faceInteractable(target: Interactable): void {
    // Turn Josh toward the interactable at the moment of interaction. Compare
    // player body center (one tile above feet) to the target center; whichever
    // axis has more separation wins, matching the walk-facing tiebreak.
    const dx = target.centerX - this.player.x;
    const dy = target.centerY - (this.player.y - PLAYER_BODY_HEIGHT / 2);
    if (Math.abs(dx) >= Math.abs(dy)) {
      this.facing = dx > 0 ? 'right' : 'left';
    } else {
      this.facing = dy > 0 ? 'down' : 'up';
    }
    this.player.anims.play(`idle-${this.facing}`, true);
  }

  private controlsPromptText = this.isTouch ? TOUCH_MOVE_PROMPT : KEYBOARD_MOVE_PROMPT;
  private static readonly PROMPT_SIZE = 20;
  private static readonly PROMPT_CHAR_MS = 40;

  private createControlsHint(): void {
    // Bottom-middle line in Josh's handwriting; his squiggle is the period.
    // Laid out in full now, revealed a character at a time once the intro
    // reveal ends (startControlsPrompt).
    const text = new HandText(this, 0, 0, this.controlsPromptText, {
      size: WorldScene.PROMPT_SIZE,
      color: '#000000',
      align: 'center',
    })
      .setOrigin(0.5, 1)
      .setDepth(20)
      .setVisibleCount(0)
      .setVisible(false);
    text.postFX?.addGlow(0xffffff, 3, 0, false, 0.1, 10);
    this.controlsHint = text;

    const squiggle = this.add
      .sprite(0, 0, SQUIGGLE.key, 0)
      .setOrigin(0, 1)
      .setScale(0.5)
      .setDepth(20)
      .setVisible(false);
    squiggle.postFX?.addGlow(0xffffff, 3, 0, false, 0.1, 10);
    this.controlsHintSquiggle = squiggle;
    this.positionControlsPrompt();
  }

  private positionControlsPrompt(): void {
    const text = this.controlsHint;
    if (!text) return;
    text.setWordWrapWidth(
      Math.max(PROMPT_MIN_WRAP_WIDTH, this.scale.width - PROMPT_SIDE_PADDING * 2)
    );
    text.setPosition(this.scale.width / 2, this.scale.height - 36);
    // The squiggle sits on the baseline right after the last letter, like a period.
    const left = text.x - text.width / 2;
    const top = text.y - text.height;
    this.controlsHintSquiggle?.setPosition(
      left + text.lastLineRight + 3,
      top + text.lastBaseline + 3
    );
  }

  private startControlsPrompt(): void {
    if (!this.controlsHint) return;
    this.controlsHint.setVisible(true).setAlpha(1);
    this.controlsHintSquiggle?.setFrame(0).setVisible(true);
    if (this.cache.audio.exists(DIALOGUE_SFX_KEY)) {
      this.promptSfx = this.sound.add(DIALOGUE_SFX_KEY, { volume: 0.35 });
    }
    const total = this.controlsPromptText.length;
    this.controlsHintTyped = 0;
    this.controlsHintTimer = this.time.addEvent({
      delay: WorldScene.PROMPT_CHAR_MS,
      repeat: total - 1,
      callback: () => {
        this.controlsHintTyped += 1;
        this.controlsHint?.setVisibleCount(this.controlsHintTyped);
        // Squiggle draws itself in as the line types, like the dialogue box's.
        const grow = Math.min(SQUIGGLE.growth - 1, Math.floor((this.controlsHintTyped / total) * SQUIGGLE.growth));
        this.controlsHintSquiggle?.setFrame(grow);
        if (this.promptSfx) {
          this.promptSfx.stop();
          this.promptSfx.play({ rate: Phaser.Math.FloatBetween(0.9, 1.1) });
        }
      },
    });
  }

  // Skip the typewriter and show the whole line at once.
  private finishControlsPrompt(): void {
    this.controlsHintTimer?.remove(false);
    this.controlsHintTyped = this.controlsPromptText.length;
    this.controlsHint?.setVisibleCount(this.controlsHintTyped);
  }

  private dismissControlsPrompt(): void {
    this.awaitingFirstControls = false;
    this.controlsHintTimer?.remove(false);
    this.promptSfx?.destroy();
    const parts = [this.controlsHint, this.controlsHintSquiggle].filter(
      (p): p is NonNullable<typeof p> => p !== undefined
    );
    this.tweens.add({
      targets: parts,
      alpha: 0,
      duration: 250,
      onComplete: () => parts.forEach((p) => p.destroy()),
    });
    this.controlsHint = undefined;
    this.controlsHintSquiggle = undefined;
  }

  private syncTalkPrompt(inReach: boolean): void {
    if (!inReach) {
      this.dismissTalkPrompt();
      return;
    }
    if (this.talkPromptShown || this.controlsHint) return;
    this.talkPromptShown = true;
    this.talkPromptActive = true;
    this.controlsPromptText = TOUCH_TALK_PROMPT;
    this.createControlsHint();
    // Created after setupUICamera(), so register with the cameras by hand.
    if (this.controlsHint) this.cameras.main.ignore(this.controlsHint);
    if (this.controlsHintSquiggle) this.cameras.main.ignore(this.controlsHintSquiggle);
    this.startControlsPrompt();
  }

  private dismissTalkPrompt(): void {
    if (!this.talkPromptActive) return;
    this.talkPromptActive = false;
    this.dismissControlsPrompt();
  }

  private createControlsOverlay(): void {
    const cx = this.scale.width / 2;
    const cy = this.scale.height / 2;
    const bg = this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0x000000, 0.78)
      .setOrigin(0, 0)
      .setDepth(30)
      .setVisible(false);
    const body =
      'CONTROLS\n\n' +
      'WASD OR ARROW KEYS  —  MOVEMENT\n' +
      'E     —  INTERACT\n' +
      'W/S   —  NAVIGATE CHOICES\n' +
      'E OR SPACE  —  CONFIRM\n' +
      'M     —  MAP\n\n' +
      'PRESS C OR ESC TO CLOSE';
    const text = new HandText(this, cx, cy, body, {
      size: 18,
      color: '#ffffff',
      align: 'center',
      lineSpacing: 4,
    })
      .setOrigin(0.5, 0.5)
      .setDepth(31)
      .setVisible(false);
    this.controlsOverlayBg = bg;
    this.controlsOverlayText = text;
  }

  private openControls(): void {
    if (this.controlsOpen) return;
    this.controlsOpen = true;
    this.controlsOverlayBg?.setVisible(true);
    this.controlsOverlayText?.setVisible(true);
  }

  private closeControls(): void {
    if (!this.controlsOpen) return;
    this.controlsOpen = false;
    this.controlsOverlayBg?.setVisible(false);
    this.controlsOverlayText?.setVisible(false);
  }

  private createMapOverlay(): void {
    const cx = this.scale.width / 2;
    const cy = this.scale.height / 2;

    const bg = this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0x000000, 0.78)
      .setOrigin(0, 0)
      .setDepth(30)
      .setVisible(false);

    const image = this.add
      .image(cx, cy, MAP_SHEET_KEY)
      .setOrigin(0.5, 0.5)
      .setDepth(31)
      .setVisible(false);

    const dot = this.add
      .circle(0, 0, MAP_DOT_RADIUS, MAP_DOT_COLOR)
      .setStrokeStyle(1, 0xffffff)
      .setDepth(32)
      .setVisible(false);

    this.mapOverlayBg = bg;
    this.mapImage = image;
    this.mapDot = dot;

    if (this.isTouch) {
      const label = new HandText(this, MAP_LABEL_MARGIN, MAP_LABEL_MARGIN, MAP_LABEL_TEXT, {
        size: MAP_LABEL_SIZE,
        color: '#000000',
      })
        .setOrigin(0, 0)
        .setDepth(20)
        .setVisible(false);
      label.postFX?.addGlow(0xffffff, 3, 0, false, 0.1, 10);
      this.mapLabel = label;

      this.mapCloseText = new HandText(this, cx, cy, MAP_CLOSE_TEXT, {
        size: MAP_CLOSE_TEXT_SIZE,
        color: '#ffffff',
        align: 'center',
      })
        .setOrigin(0.5, 0)
        .setDepth(32)
        .setVisible(false);
    }

    this.updateMapImageScale();
  }

  private updateMapImageScale(): void {
    if (!this.mapImage) return;
    // Scale to ~80% of the current canvas width, capped by height too so a
    // tall/narrow viewport can't stretch it past 80% of that either —
    // whichever ratio is tighter wins, preserving aspect ratio either way.
    const targetWidth = this.scale.width * MAP_OVERLAY_WIDTH_RATIO;
    // On touch, a short (landscape) screen also has to fit the close line
    // under the map, with a gap above and below it.
    const closeRoom = this.mapCloseText
      ? this.mapCloseText.height + MAP_CLOSE_TEXT_GAP * 2
      : 0;
    const targetHeight = this.scale.height * MAP_OVERLAY_HEIGHT_RATIO - closeRoom;
    const fitScale = Math.min(targetWidth / this.mapImage.width, targetHeight / this.mapImage.height);
    this.mapImage.setScale(fitScale);
    this.mapCloseText?.setPosition(
      this.mapImage.x,
      this.mapImage.y + this.mapImage.displayHeight / 2 + MAP_CLOSE_TEXT_GAP
    );
  }

  private updateMapDot(): void {
    if (!this.mapImage || !this.mapDot || !this.player) return;
    // Proportional position: player's world coords as a 0-1 fraction of the
    // map's pixel bounds, mapped onto the (possibly scaled-down) map image's
    // on-screen rect.
    const ratioX = Phaser.Math.Clamp(this.player.x / this.mapWidthPx, 0, 1);
    const ratioY = Phaser.Math.Clamp(this.player.y / this.mapHeightPx, 0, 1);

    const imgLeft = this.mapImage.x - this.mapImage.displayWidth / 2;
    const imgTop = this.mapImage.y - this.mapImage.displayHeight / 2;

    this.mapDot.setPosition(
      imgLeft + ratioX * this.mapImage.displayWidth,
      imgTop + ratioY * this.mapImage.displayHeight
    );
  }

  private openMap(): void {
    if (this.mapOpen) return;
    this.mapOpen = true;
    this.updateMapDot();
    this.mapOverlayBg?.setVisible(true);
    this.mapImage?.setVisible(true);
    this.mapDot?.setVisible(true);
    this.mapCloseText?.setVisible(true);
  }

  private closeMap(): void {
    if (!this.mapOpen) return;
    this.mapOpen = false;
    this.mapOverlayBg?.setVisible(false);
    this.mapImage?.setVisible(false);
    this.mapDot?.setVisible(false);
    this.mapCloseText?.setVisible(false);
  }

  // Yes/No choice UI — pure Phaser, no DOM/CSS involved. Game.astro (the DOM
  // dialogue) tells us what to show via EVT_SHOW_CHOICES/EVT_HIDE_CHOICES;
  // we own rendering, navigation (W/S/arrows), and confirmation (E/Space),
  // then report the pick back via EVT_CHOICE_CONFIRMED.
  private setupChoiceEvents(): void {
    const onShowChoices = (event: Event) => {
      const detail = (event as CustomEvent<ShowChoicesDetail>).detail;
      if (detail) this.showChoiceOptions(detail.labels);
    };
    const onHideChoices = () => this.hideChoiceOptions();

    window.addEventListener(EVT_SHOW_CHOICES, onShowChoices);
    window.addEventListener(EVT_HIDE_CHOICES, onHideChoices);

    this.events.once('shutdown', () => {
      window.removeEventListener(EVT_SHOW_CHOICES, onShowChoices);
      window.removeEventListener(EVT_HIDE_CHOICES, onHideChoices);
    });
  }

  // Reacts to a picked dialogue choice's `reaction` (see EVT_NPC_REACT) by
  // swapping Golang's frame to the annoyed variant matching the side he was
  // last facing, and resets him back to his idle loop once any dialogue
  // closes (EVT_MODAL_CLOSED fires on every dialogue close, not just his —
  // resuming an already-playing anim with ignoreIfPlaying:true is a no-op).
  private setupNpcReactionEvents(): void {
    const onNpcReact = (event: Event) => {
      const detail = (event as CustomEvent<NpcReactDetail>).detail;
      if (!detail) return;
      if (detail.id === 'trashcan') {
        this.trashcan?.setFrame(detail.reaction === 'reveal' ? TRASHCAN_OPEN_FRAME : TRASHCAN_CLOSED_FRAME);
      }
      if (detail.id === GOLANG_ID && detail.reaction === 'annoyed') {
        this.setGolangAnnoyedFrame();
      }
    };
    const onModalClosed = () => {
      this.golang?.anims.play(GOLANG_IDLE_KEY, true);
      this.trashcan?.setFrame(TRASHCAN_CLOSED_FRAME);
    };

    window.addEventListener(EVT_NPC_REACT, onNpcReact);
    window.addEventListener(EVT_MODAL_CLOSED, onModalClosed);

    this.events.once('shutdown', () => {
      window.removeEventListener(EVT_NPC_REACT, onNpcReact);
      window.removeEventListener(EVT_MODAL_CLOSED, onModalClosed);
    });
  }

  private setGolangAnnoyedFrame(): void {
    if (!this.golang) return;
    this.golang.anims.stop();
    this.golang.setFrame(
      this.golangLooksLeft ? GOLANG_FRAME_ANNOYED_LEFT : GOLANG_FRAME_ANNOYED_RIGHT
    );
  }

  private createChoiceUI(): void {
    const arrow = this.add
      .sprite(0, 0, ARROW_RIGHT.key, 0)
      .setOrigin(0, 0.5)
      .setScale(18 / ARROW_RIGHT.frameHeight)
      .setDepth(42)
      .setVisible(false);
    arrow.postFX?.addGlow(0xffffff, 3, 0, false, 0.1, 10);
    this.choiceArrow = arrow;

    // Lavender sprig behind the selected option; stretched to its width.
    this.choiceHighlight = this.add
      .sprite(0, 0, SELECT.key, 0)
      .setOrigin(0, 0.5)
      .setDepth(40)
      .setVisible(false);
  }

  private clearChoiceTexts(): void {
    for (const t of this.choiceTexts) t.destroy();
    this.choiceTexts = [];
  }

  private showChoiceOptions(labels: string[], keepSelection = false): void {
    this.clearChoiceTexts();
    this.choiceLabels = labels;
    if (!keepSelection) this.selectedChoiceIndex = 0; // first option is the default

    // Every option keeps the same size; on a narrow screen a long one wraps
    // onto a second line instead of shrinking.
    const maxTextWidth = Math.max(
      120,
      this.scale.width - CHOICE_MARGIN_RIGHT * 2 - CHOICE_TEXT_START_X
    );
    let y = CHOICE_MARGIN_TOP;
    this.choiceTexts = labels.map((label) => {
      const text = new HandText(this, 0, y, label, {
        size: CHOICE_FONT_SIZE,
        color: CHOICE_TEXT_COLOR,
        wrapWidth: maxTextWidth,
      })
        .setOrigin(0, 0)
        .setDepth(41);
      text.postFX?.addGlow(0xffffff, 3, 0, false, 0.1, 10);
      y += text.height + CHOICE_ROW_GAP;
      // Dynamic per-render objects — each needs its own ignore registration,
      // unlike the static arrow/highlight handled once in setupUICamera().
      this.cameras.main.ignore(text);
      return text;
    });

    // One left-aligned column whose right edge sits at the screen's right
    // margin, so the arrows line up.
    const columnWidth = CHOICE_TEXT_START_X + Math.max(...this.choiceTexts.map((t) => t.width));
    this.choiceColumnX = this.scale.width - CHOICE_MARGIN_RIGHT - columnWidth;
    for (const t of this.choiceTexts) t.x = this.choiceColumnX + CHOICE_TEXT_START_X;

    this.choiceArrow?.setVisible(true);
    this.repositionChoiceArrow();
  }

  private hideChoiceOptions(): void {
    this.clearChoiceTexts();
    this.choiceLabels = [];
    this.choiceArrow?.setVisible(false);
    this.choiceHighlightTimer?.remove(false);
    this.choiceHighlight?.setVisible(false);
  }

  private repositionChoiceArrow(): void {
    if (!this.choiceArrow) return;
    const target = this.choiceTexts[this.selectedChoiceIndex];
    if (!target) return;
    const centerY = target.y + target.height / 2;
    this.choiceArrow.setPosition(this.choiceColumnX, centerY);
    this.growChoiceHighlight(target, centerY);
  }

  // Quickly grow the lavender sprig in behind the newly selected option.
  private growChoiceHighlight(target: HandText, centerY: number): void {
    const sprig = this.choiceHighlight;
    if (!sprig) return;
    this.choiceHighlightTimer?.remove(false);
    const x = target.x - CHOICE_HIGHLIGHT_PAD_X;
    const scaleY = (target.height + CHOICE_HIGHLIGHT_PAD_Y * 2) / SELECT.frameHeight;
    // Short words ("Yes") still get a sprig-shaped highlight: at least 70% of
    // its drawn proportions, trailing past the word, but never off-screen.
    const minWidth = SELECT.frameWidth * scaleY * 0.7;
    const width = Math.min(
      Math.max(target.width + CHOICE_HIGHLIGHT_PAD_X * 2, minWidth),
      this.scale.width - x - 8
    );
    sprig
      .setPosition(x, centerY)
      .setScale(width / SELECT.frameWidth, scaleY)
      .setFrame(0)
      .setVisible(true);
    this.choiceHighlightTimer = this.time.addEvent({
      delay: SELECT.frameMs,
      repeat: SELECT.frames - 2,
      callback: () => sprig.setFrame(Math.min(SELECT.frames - 1, Number(sprig.frame.name) + 1)),
    });
  }

  // Stop-then-play (rather than letting overlapping presses stack) so rapid
  // up/down mashing stays a crisp single blip per move instead of a mush.
  private playSelectSfx(): void {
    if (!this.selectSfx) return;
    this.selectSfx.stop();
    this.selectSfx.play();
  }

  private handleChoiceInput(): void {
    const count = this.choiceLabels.length;
    if (count === 0) return;

    const upPressed =
      Phaser.Input.Keyboard.JustDown(this.wasd.up) ||
      (this.cursors.up ? Phaser.Input.Keyboard.JustDown(this.cursors.up) : false);
    const downPressed =
      Phaser.Input.Keyboard.JustDown(this.wasd.down) ||
      (this.cursors.down ? Phaser.Input.Keyboard.JustDown(this.cursors.down) : false);

    if (upPressed) {
      const nextIndex = (this.selectedChoiceIndex - 1 + count) % count;
      if (nextIndex !== this.selectedChoiceIndex) this.playSelectSfx();
      this.selectedChoiceIndex = nextIndex;
      this.repositionChoiceArrow();
      return;
    }
    if (downPressed) {
      const nextIndex = (this.selectedChoiceIndex + 1) % count;
      if (nextIndex !== this.selectedChoiceIndex) this.playSelectSfx();
      this.selectedChoiceIndex = nextIndex;
      this.repositionChoiceArrow();
      return;
    }
    if (Phaser.Input.Keyboard.JustDown(this.keyE) || Phaser.Input.Keyboard.JustDown(this.keySpace)) {
      window.dispatchEvent(
        new CustomEvent<ChoiceConfirmedDetail>(EVT_CHOICE_CONFIRMED, {
          detail: { index: this.selectedChoiceIndex },
        })
      );
    }
  }

  // Which option a screen point is on, or -1. Choice texts live on the UI
  // camera (zoom 1, no scroll), so screen coordinates are already theirs. Each
  // row runs from the arrow column to the right edge of the screen, covering
  // the arrow and the highlight as well as the words.
  private choiceIndexAt(x: number, y: number): number {
    const rows = this.choiceTexts.map((t) => ({
      x: this.choiceColumnX,
      y: t.y,
      width: this.scale.width - this.choiceColumnX,
      height: t.height,
    }));
    return indexOfRectAt(x, y, rows, CHOICE_TAP_PADDING_PX);
  }

  // Finger down on an option: highlight it straight away for feedback.
  private pressChoice(x: number, y: number): void {
    const index = this.choiceIndexAt(x, y);
    this.pressedChoiceIndex = index < 0 ? null : index;
    if (index < 0 || index === this.selectedChoiceIndex) return;
    this.selectedChoiceIndex = index;
    this.repositionChoiceArrow();
    this.playSelectSfx();
  }

  // Finger up: confirm only if it is still on the option it went down on, so
  // sliding away cancels.
  private releaseChoice(x: number, y: number): void {
    const pressed = this.pressedChoiceIndex;
    this.pressedChoiceIndex = null;
    if (pressed === null || !interactionState.choicesOpen) return;
    if (this.choiceIndexAt(x, y) !== pressed) return;
    window.dispatchEvent(
      new CustomEvent<ChoiceConfirmedDetail>(EVT_CHOICE_CONFIRMED, {
        detail: { index: pressed },
      })
    );
  }

  private setupWind(): void {
    // Gust envelope: calm → ramp up → hold → ramp down → calm, on repeat.
    // Amp scales the per-frame sinusoid in applyWindSway, so amp=0 is dead calm.
    this.tweens.chain({
      targets: this.wind,
      loop: -1,
      tweens: [
        { amp: 0, duration: 1800 },
        { amp: 1, duration: 1400, ease: 'Sine.easeOut' },
        { amp: 1, duration: 900 },
        { amp: 0, duration: 2200, ease: 'Sine.easeIn' },
      ],
    });
  }

  private applyWindSway(): void {
    // Offset the approved loop across the map without moving the roots.
    for (const tree of this.trees) {
      const tick = Math.floor((this.time.now - tree.x * 4 - tree.y * 2) / TREE_FRAME_MS);
      const frame = Phaser.Math.Wrap(tick, 0, TREE_FRAME_COUNT);
      if (tree.frame.name !== String(frame)) tree.setFrame(frame);
    }
    const time = this.time.now / 1000;
    for (const { sprite, base, stride } of this.meadowPlants) {
      const dx = sprite.x - this.player.x;
      const brushing = Math.abs(dx) < 12 && Math.abs(sprite.y - 5 - this.player.y) < 9;
      const breeze = Math.sin(time * 1.4 - sprite.x * 0.007 - sprite.y * 0.002);
      const lean = brushing ? (dx < 0 ? -2 : 2) : Math.round(breeze);
      const frame = base + ((lean + 8) % 8) * stride;
      if (sprite.frame.name !== String(frame)) sprite.setFrame(frame);
    }
    const swing = Math.sin(this.time.now / WIND_SWING_PERIOD_MS) * this.wind.amp;
    if (this.wal3Layer) this.wal3Layer.x = swing * WIND_AMP_BUSHES;
    for (const { image, baseX, layer } of this.bushTiles) {
      image.x = baseX + layer.x;
    }
  }
}
